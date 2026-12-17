// Exclusão de aluno e de alerta/feedback: lógica pura (confirmação pelo
// nome, remoção do estado local e detecção da função ainda não criada).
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

/**
 * Confirmação forte da exclusão: o treinador digita o nome do aluno.
 * Aceita diferença de acento, maiúscula e espaços a mais, para não
 * travar no celular, mas exige o nome inteiro.
 */
export function deleteConfirmationMatches(typed: string, studentName: string): boolean {
  const expected = normalizePersonName(studentName);
  return expected.length > 0 && normalizePersonName(typed) === expected;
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
