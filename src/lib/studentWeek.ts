import type { Workout } from "./domain";

/**
 * Semana visível para o aluno.
 *
 * Regra pedida por Jefferson (2026-12-16): mesmo com o ciclo do mês
 * inteiro publicado, o aluno só vê os treinos de segunda a domingo da
 * semana atual; no domingo, a visão já atualiza para a semana seguinte
 * (segunda a domingo seguintes), mas um treino/prova marcado para o
 * próprio domingo continua visível no topo naquele dia, para o aluno
 * não perder justamente o treino de hoje. O dia é decidido no fuso
 * America/Sao_Paulo, independente do fuso do aparelho.
 *
 * Treino sem data prevista (ciclo antigo, publicado antes de a data ser
 * gravada): se o aluno não tem nenhum treino com data, mostra a menor
 * semana publicada (comportamento antigo, nada some). Se já existem
 * treinos com data, os sem data ficam fora da visão semanal para não
 * vazar semana futura nem misturar ciclo antigo; eles continuam no
 * painel do treinador, na evolução e no ranking.
 */

export interface StudentWeekWindow {
  /** Segunda-feira visível (aaaa-mm-dd). */
  mondayISO: string;
  /** Domingo visível (aaaa-mm-dd). */
  sundayISO: string;
  /** true quando hoje é domingo e a janela já é a da semana seguinte. */
  isNextWeek: boolean;
}

const DAY_MS = 86_400_000;

function isoFromUTC(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseISODate(iso: string): Date | null {
  const match = iso.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Data de hoje (aaaa-mm-dd) em America/Sao_Paulo. */
export function todayInSaoPaulo(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts; // en-CA formata como aaaa-mm-dd
}

export function studentWeekWindow(now: Date = new Date()): StudentWeekWindow {
  const today = parseISODate(todayInSaoPaulo(now))!;
  const weekday = today.getUTCDay(); // 0 = domingo
  const isNextWeek = weekday === 0;
  const monday = new Date(today.getTime() + (isNextWeek ? 1 : -((weekday + 6) % 7)) * DAY_MS);
  const sunday = new Date(monday.getTime() + 6 * DAY_MS);
  return { mondayISO: isoFromUTC(monday), sundayISO: isoFromUTC(sunday), isNextWeek };
}

const WEEKDAY_ORDER: Record<string, number> = {
  Segunda: 0, Terça: 1, Quarta: 2, Quinta: 3, Sexta: 4, Sábado: 5, Domingo: 6,
};

/** Treinos que o aluno vê em "Minha semana", ordenados de segunda a domingo. */
export function visibleStudentWorkouts(
  workouts: Workout[],
  studentId: string,
  now: Date = new Date(),
): Workout[] {
  const own = workouts.filter((workout) => workout.studentId === studentId);
  const dated = own.filter((workout) => workout.scheduledOn && parseISODate(workout.scheduledOn));
  const sortWorkouts = (list: Workout[]) =>
    [...list].sort(
      (a, b) =>
        (a.scheduledOn || "").localeCompare(b.scheduledOn || "") ||
        (WEEKDAY_ORDER[a.weekday] ?? 7) - (WEEKDAY_ORDER[b.weekday] ?? 7),
    );
  if (!dated.length) {
    if (!own.length) return [];
    const firstWeek = Math.min(...own.map((workout) => workout.week));
    return sortWorkouts(own.filter((workout) => workout.week === firstWeek));
  }
  const { mondayISO, sundayISO, isNextWeek } = studentWeekWindow(now);
  const todayISO = todayInSaoPaulo(now);
  return sortWorkouts(
    dated.filter(
      (workout) =>
        (workout.scheduledOn! >= mondayISO && workout.scheduledOn! <= sundayISO) ||
        // Domingo: a semana seguinte já abre, mas o treino/prova de hoje
        // (domingo) não some no dia dele.
        (isNextWeek && workout.scheduledOn === todayISO),
    ),
  );
}

/**
 * Treinos que o aluno pode escolher no formulário "Como foi o treino?".
 *
 * É a semana visível mais os treinos pendentes dos últimos 7 dias que já
 * saíram da visão semanal: quem fez o longão de sábado ou a prova de
 * domingo e só foi registrar na segunda não pode perder o registro, senão
 * o treino não entra na evolução nem no ranking. "Minha semana" continua
 * mostrando só a semana atual; isto vale só para o formulário.
 */
export function feedbackStudentWorkouts(
  workouts: Workout[],
  studentId: string,
  now: Date = new Date(),
): Workout[] {
  const todayForFeedback = todayInSaoPaulo(now);
  // Formulário de feedback nunca oferece treino futuro: no domingo a
  // semana visível já é a seguinte e o "próximo pendente" seria o de
  // segunda — feedback da prova de domingo não pode cair nele.
  // Treino sem data (ciclo antigo) continua registrável.
  const visible = visibleStudentWorkouts(workouts, studentId, now).filter(
    // Pendente futuro fora; já registrado (feito/adaptado/não feito)
    // continua editável mesmo com data futura — é o treino de amanhã
    // marcado pela corrida de hoje, cujo esforço/dor o aluno precisa
    // conseguir completar/editar (2026-12-27).
    (workout) => !workout.scheduledOn || workout.scheduledOn <= todayForFeedback
      || workout.status !== "pendente",
  );
  const visibleIds = new Set(visible.map((workout) => workout.id));
  const today = parseISODate(todayInSaoPaulo(now))!;
  const cutoffISO = isoFromUTC(new Date(today.getTime() - 7 * DAY_MS));
  const todayISO = todayInSaoPaulo(now);
  const recentPending = workouts
    .filter(
      (workout) =>
        workout.studentId === studentId &&
        !visibleIds.has(workout.id) &&
        workout.status === "pendente" &&
        workout.scheduledOn &&
        parseISODate(workout.scheduledOn) &&
        workout.scheduledOn >= cutoffISO &&
        workout.scheduledOn < todayISO,
    )
    .sort((a, b) => (a.scheduledOn || "").localeCompare(b.scheduledOn || ""));
  return [...recentPending, ...visible];
}

/** "14/12 a 20/12" para o cabeçalho da semana do aluno. */
export function studentWeekLabel(now: Date = new Date()): string {
  const { mondayISO, sundayISO } = studentWeekWindow(now);
  const short = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return `${short(mondayISO)} a ${short(sundayISO)}`;
}
