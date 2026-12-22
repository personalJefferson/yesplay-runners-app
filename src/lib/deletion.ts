// Exclusão de aluno e de alerta/feedback: lógica pura (confirmações,
// remoção do estado local e detecção da função ainda não criada).
// A exclusão de verdade acontece no banco, na função delete_student
// (migration 0012), que só o treinador pode executar.

/** Nome comparável: sem acento, minúsculo e com espaços normalizados. */
export function normalizePersonName(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Remove de uma lista tudo que pertence ao aluno excluído. */
export function withoutStudent<T extends { studentId: string }>(items: T[], studentId: string): T[] {
  return items.filter((item) => item.studentId !== studentId);
}

export interface AlertLike {
  id: string;
  studentId?: string;
  studentName: string;
  kind?: string;
}

/**
 * Alertas do aluno excluído somem junto. Alertas antigos podem não ter
 * studentId gravado; nesse caso o nome identifica.
 */
export function withoutStudentAlerts<T extends AlertLike>(alerts: T[], studentId: string, studentName: string): T[] {
  const name = normalizePersonName(studentName);
  return alerts.filter((alert) => {
    if (alert.studentId) return alert.studentId !== studentId;
    return normalizePersonName(alert.studentName) !== name;
  });
}

/** Tipos de alerta que nascem do feedback/treino do aluno. */
export const WORKOUT_ALERT_KINDS = ["feedback", "dor", "treino-perdido", "evolucao", "evolução"];

/**
 * Ao excluir todos os treinos de um aluno (mantendo o cadastro), somem os
 * alertas nascidos do feedback dele — inclusive os montados na tela a
 * partir do feedback (id "feedback-<workoutId>") — para não ficar aviso
 * órfão. Mensagem, pagamento, atraso e novo aluno continuam.
 */
export function withoutStudentWorkoutAlerts<T extends AlertLike>(
  alerts: T[],
  studentId: string,
  studentName: string,
  workoutIds: string[],
): T[] {
  const name = normalizePersonName(studentName);
  const feedbackAlertIds = new Set(workoutIds.map((id) => `feedback-${id}`));
  return alerts.filter((alert) => {
    if (feedbackAlertIds.has(alert.id)) return false;
    const belongs = alert.studentId
      ? alert.studentId === studentId
      : normalizePersonName(alert.studentName) === name;
    if (!belongs) return true;
    return !(alert.kind && WORKOUT_ALERT_KINDS.includes(alert.kind));
  });
}

export type AlertDeletionTarget =
  | { type: "notification"; notificationId: string }
  | { type: "feedback"; workoutId: string };

/**
 * Para onde vai a exclusão de um alerta individual:
 * - alerta vindo de coach_notifications: apaga só o aviso;
 * - alerta montado a partir do feedback (id "feedback-<workoutId>"):
 *   apaga o feedback daquele treino.
 */
export function alertDeletionTarget(alertId: string): AlertDeletionTarget {
  if (alertId.startsWith("feedback-")) {
    return { type: "feedback", workoutId: alertId.slice("feedback-".length) };
  }
  return { type: "notification", notificationId: alertId };
}

/**
 * A função delete_student só existe depois que o treinador executa o SQL
 * yesplay-excluir-aluno.sql. Antes disso o PostgREST devolve erro de
 * função ausente (PGRST202/42883) e o app mostra aviso amigável.
 */
function isRpcFunctionMissing(
  error: { code?: string; message?: string } | null | undefined,
  functionName: string,
): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const message = (error.message || "").toLowerCase();
  return message.includes(functionName)
    && (message.includes("does not exist")
      || message.includes("schema cache")
      || message.includes("could not find")
      || message.includes("not find"));
}

export function isDeleteStudentFunctionMissing(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  return isRpcFunctionMissing(error, "delete_student");
}

/**
 * A função delete_student_workouts só existe depois que o treinador
 * executa o SQL yesplay-excluir-treinos-aluno.sql (migration 0016).
 * Antes disso o app avisa e não finge que apagou.
 */
export function isDeleteStudentWorkoutsFunctionMissing(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  return isRpcFunctionMissing(error, "delete_student_workouts");
}

/**
 * Excluir só a planilha ativa, mantendo o histórico (pedido de Jefferson
 * em 2026-12-18): ele apaga a parte ativa antes de pôr outra planilha,
 * sem perder feitos, feedback, evolução e ranking — diferente de
 * Excluir todos os treinos, que zera tudo.
 *
 * Sai somente treino do aluno com data de hoje em diante (hoje em
 * America/Sao_Paulo, informado pela tela), ainda pendente e sem nenhum
 * feedback registrado. Fica: treino passado, treino de hoje/futuro já
 * registrado (feito/adaptado/não feito), treino sem data e todo o
 * resto do cadastro. A exclusão de verdade acontece no banco, na
 * função delete_student_active_plan (migration 0018), que só o
 * treinador dono executa e que também remove o ciclo que ficar vazio.
 */
export interface ActivePlanWorkoutLike {
  id: string;
  studentId: string;
  status: string;
  scheduledOn?: string;
  feedback?: string;
  feedbackAt?: string;
  effort?: number;
  pain?: string;
  actualKm?: number;
  actualPaceSeconds?: number;
}

function hasRegisteredFeedback(workout: ActivePlanWorkoutLike): boolean {
  return Boolean(
    workout.feedbackAt ||
    workout.feedback?.trim() ||
    workout.effort !== undefined ||
    workout.pain?.trim() ||
    workout.actualKm !== undefined ||
    workout.actualPaceSeconds !== undefined,
  );
}

/** Treinos da planilha ativa que a exclusão apaga, do mais antigo ao mais novo. */
export function activePlanWorkouts<T extends ActivePlanWorkoutLike>(
  workouts: T[],
  studentId: string,
  todayISO: string,
): T[] {
  return workouts
    .filter(
      (workout) =>
        workout.studentId === studentId &&
        workout.status === "pendente" &&
        !!workout.scheduledOn &&
        workout.scheduledOn >= todayISO &&
        !hasRegisteredFeedback(workout),
    )
    .sort((a, b) => (a.scheduledOn || "").localeCompare(b.scheduledOn || ""));
}

export interface ActivePlanSummary {
  count: number;
  /** Primeira data apagada (aaaa-mm-dd), quando há treino ativo. */
  from?: string;
  /** Última data apagada (aaaa-mm-dd), quando há treino ativo. */
  to?: string;
  /** Intervalo em português, ex.: "de 19/12/2026 a 31/12/2026". */
  rangeLabel: string;
}

function formatISODateBR(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export function activePlanSummary(
  workouts: ActivePlanWorkoutLike[],
  studentId: string,
  todayISO: string,
): ActivePlanSummary {
  const active = activePlanWorkouts(workouts, studentId, todayISO);
  if (!active.length) return { count: 0, rangeLabel: "" };
  const from = active[0].scheduledOn!;
  const to = active[active.length - 1].scheduledOn!;
  return {
    count: active.length,
    from,
    to,
    rangeLabel: from === to
      ? `em ${formatISODateBR(from)}`
      : `de ${formatISODateBR(from)} a ${formatISODateBR(to)}`,
  };
}

/** Texto exato da confirmação antes de excluir só a planilha ativa. */
export function activePlanDeletionConfirmation(studentName: string, summary: ActivePlanSummary): string {
  const treinos = summary.count === 1 ? "1 treino" : `${summary.count} treinos`;
  return (
    `Excluir só a planilha ativa de ${studentName}? ` +
    `Serão apagados ${treinos} de hoje em diante sem feedback (${summary.rangeLabel}). ` +
    `Treinos já feitos, feedback, evolução e ranking ficam. ` +
    `Cadastro, zonas, ficha de saúde, mensagens, provas e pagamentos também continuam.`
  );
}

/** Lista sem os treinos da planilha ativa do aluno (estado local após excluir). */
export function withoutActivePlan<T extends ActivePlanWorkoutLike>(
  workouts: T[],
  studentId: string,
  todayISO: string,
): T[] {
  const removeIds = new Set(activePlanWorkouts(workouts, studentId, todayISO).map((workout) => workout.id));
  return workouts.filter((workout) => !removeIds.has(workout.id));
}

/**
 * A função delete_student_active_plan só existe depois que o treinador
 * executa o SQL yesplay-excluir-planilha-ativa.sql (migration 0018).
 * Antes disso o app avisa e não finge que apagou.
 */
export function isDeleteActivePlanFunctionMissing(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  return isRpcFunctionMissing(error, "delete_student_active_plan");
}

/**
 * Confirmação de Excluir aluno e de Excluir todos os treinos (pedidos
 * de Jefferson em 2026-12-19): em vez do nome inteiro do aluno, que é
 * muito grande, ele digita a senha de confirmação combinada, a mesma
 * nos dois. É só trava contra toque acidental dentro da conta do
 * treinador; quem pode excluir continua sendo só o treinador dono, na
 * função do banco. Aceita maiúsculas e espaços nas pontas.
 */
export function deletePasswordMatches(typed: string): boolean {
  return String(typed ?? "").trim().toLowerCase() === "yesplay";
}

/**
 * Excluir um treino só (pedido de Jefferson em 2026-12-22): aluno de
 * 4 dias que vai fazer 3 — ele apaga o dia que sobra sem apagar a
 * planilha inteira. Só o treinador dono, na função do banco
 * delete_student_workout (migration 0026); aluno e professor
 * visitante nunca. Sem senha curta: a confirmação mostra o treino e
 * o que sai junto.
 */
export interface SingleWorkoutLike extends ActivePlanWorkoutLike {
  title: string;
  weekday: string;
  /** Resumo do Strava presente = registro veio sincronizado. */
  strava?: unknown;
}

/** Treino já tem registro do aluno (feito/adaptado/não feito ou feedback). */
export function workoutHasRecord(workout: SingleWorkoutLike): boolean {
  return workout.status !== "pendente" || hasRegisteredFeedback(workout) || !!workout.strava;
}

const STATUS_LABELS: Record<string, string> = {
  feito: "feito",
  adaptado: "adaptado",
  "nao-feito": "não feito",
  pendente: "pendente",
};

/** Texto exato da confirmação antes de excluir um treino só. */
export function singleWorkoutDeletionConfirmation(
  studentName: string,
  workout: SingleWorkoutLike,
): string {
  const when = workout.scheduledOn
    ? `${workout.weekday.toLowerCase()}, ${formatISODateBR(workout.scheduledOn)}`
    : workout.weekday.toLowerCase();
  const base = `Excluir o treino de ${when} (${workout.title}) de ${studentName}? Apaga só esse dia; o resto da planilha continua.`;
  if (!workoutHasRecord(workout)) {
    return `${base} Esse treino ainda não tem registro do aluno.`;
  }
  const status = STATUS_LABELS[workout.status] || workout.status;
  const strava = workout.strava ? " (inclusive o que veio do Strava)" : "";
  return (
    `${base} Atenção: esse treino já está registrado como ${status}${strava} — ` +
    `o registro dele sai junto, e portanto sai da evolução e do ranking desse dia. ` +
    `A atividade do Strava, se houver, fica guardada mas não marca outro treino sozinha.`
  );
}

/**
 * Aviso ao aluno em Mensagens ao excluir um treino: só de hoje em
 * diante (ou sem data), para ele não sair para correr um treino que
 * não existe mais. Treino passado excluído não avisa.
 */
export function workoutDeletionNoticeMessage(
  workout: Pick<SingleWorkoutLike, "title" | "scheduledOn">,
  todayISO: string,
): string | null {
  if (workout.scheduledOn && workout.scheduledOn < todayISO) return null;
  const when = workout.scheduledOn
    ? ` de ${workout.scheduledOn.slice(8, 10)}/${workout.scheduledOn.slice(5, 7)}`
    : "";
  return `Tirei o treino${when} (${workout.title.trim()}) da tua planilha. Confere em Minha semana como ficou a semana.`;
}

/** Lista sem o treino excluído (estado local após excluir). */
export function withoutWorkout<T extends { id: string }>(workouts: T[], workoutId: string): T[] {
  return workouts.filter((workout) => workout.id !== workoutId);
}

/**
 * A função delete_student_workout só existe depois que o treinador
 * executa o SQL yesplay-excluir-um-treino.sql (migration 0026).
 */
export function isDeleteSingleWorkoutFunctionMissing(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  return isRpcFunctionMissing(error, "delete_student_workout");
}
