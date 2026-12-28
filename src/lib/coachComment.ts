// Feedback do treinador sobre um treino feito (pedido de Jefferson em
// 2026-12-27, com foto da tela Treinos do aluno): botão ao lado de
// Editar/Excluir, sem sair para a aba Mensagens. Não confundir com o
// feedback do aluno (esforço/dor/comentário dele), que continua intacto.

export type CoachCommentTarget =
  | { kind: "workout"; workoutId: string }
  | { kind: "activity"; source: "strava" | "garmin" | "polar"; activityId: string };

export interface CoachWorkoutComment {
  id: string;
  studentId: string;
  workoutId: string | null;
  activitySource: "strava" | "garmin" | "polar" | null;
  activityId: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export const COACH_COMMENT_SETUP_MESSAGE =
  "Para dar feedback no treino, execute uma vez o SQL yesplay-feedback-treinador.sql no Supabase. Enquanto isso, nada foi salvo e o aluno não vê nada novo.";

export function coachCommentKey(target: CoachCommentTarget): string {
  return target.kind === "workout"
    ? `workout:${target.workoutId}`
    : `activity:${target.source}:${target.activityId}`;
}

export function commentForTarget(
  comments: CoachWorkoutComment[],
  target: CoachCommentTarget,
): CoachWorkoutComment | undefined {
  return comments.find((comment) =>
    target.kind === "workout"
      ? comment.workoutId === target.workoutId
      : comment.activitySource === target.source && comment.activityId === target.activityId,
  );
}

/**
 * O botão Dar feedback aparece em todo treino registrado, venha o
 * registro de onde vier: manual, Strava, Garmin ou Polar. Não pode depender
 * só do status: treino com atividade do Strava vinculada e dados no
 * cartão (feito, parciais) já apareceu como "pendente" na tela e o
 * botão sumiu, enquanto o do Garmin aparecia (relato de Jefferson em
 * 2026-12-28, treino Rodagem com Dados do Strava). Havendo dado
 * sincronizado ou qualquer registro do aluno, o treinador comenta.
 */
export function canCoachCommentOnWorkout(workout: {
  status: string;
  strava?: unknown;
  garmin?: unknown;
  polar?: unknown;
  feedback?: string;
  effort?: number;
  pain?: string;
  actualKm?: number;
}): boolean {
  return workout.status !== "pendente"
    || Boolean(workout.strava)
    || Boolean(workout.garmin)
    || Boolean(workout.polar)
    || Boolean(workout.feedback)
    || workout.effort != null
    || Boolean(workout.pain)
    || workout.actualKm != null;
}

export function validateCoachComment(body: string): string | null {
  const text = body.trim();
  if (!text) return "Escreva o feedback antes de salvar.";
  if (text.length > 2000) return "Feedback muito longo: no máximo 2000 caracteres.";
  return null;
}

/** Mensagem que cai em Mensagens apontando para o treino comentado. */
export function coachCommentMessageBody(workoutLabel: string, body: string): string {
  const label = workoutLabel.trim();
  const text = body.trim();
  const prefix = label ? `💬 Feedback do treinador no treino ${label}: ` : "💬 Feedback do treinador no seu treino: ";
  return `${prefix}${text}`.slice(0, 2000);
}

export function isCoachCommentsTableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const message = String(error.message || "").toLowerCase();
  return error.code === "42P01"
    || error.code === "PGRST205"
    || message.includes("coach_workout_comments");
}

export function formatCoachCommentWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(date).replace(",", " às");
}
