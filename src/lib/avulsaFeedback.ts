// Feedback da atividade avulsa sincronizada (prova/corrida fora da
// planilha): esforço, dor e comentário ficam guardados na própria
// atividade do Strava/Garmin/Polar. Não vira treino planejado e não conta
// no ranking; se depois vincular a um treino pendente, o feedback
// acompanha para o registro daquele treino.

export interface AvulsaFeedback {
  effort?: number;
  pain?: string;
  comment?: string;
}

export type AvulsaFeedbackValidation =
  | { ok: true; feedback: Required<Pick<AvulsaFeedback, "effort">> & { pain: string | null; comment: string | null } }
  | { ok: false; message: string };

export function validateAvulsaFeedback(input: {
  effort?: unknown;
  pain?: unknown;
  comment?: unknown;
}): AvulsaFeedbackValidation {
  const effort = Number(input.effort);
  if (!Number.isInteger(effort) || effort < 1 || effort > 10) {
    return { ok: false, message: "Escolha o esforço percebido de 1 a 10." };
  }
  const pain = typeof input.pain === "string" ? input.pain.trim().slice(0, 300) : "";
  const comment = typeof input.comment === "string" ? input.comment.trim().slice(0, 2000) : "";
  return { ok: true, feedback: { effort, pain: pain || null, comment: comment || null } };
}

export function hasAvulsaFeedback(activity: AvulsaFeedback): boolean {
  return Boolean(activity.effort);
}

export function avulsaFeedbackLabel(activity: AvulsaFeedback): string {
  if (!activity.effort) return "Falta completar esforço e dor";
  const parts = [`Feedback postado ✓ · esforço ${activity.effort}/10`];
  if (activity.pain) parts.push(`dor: ${activity.pain}`);
  if (activity.comment) parts.push(activity.comment);
  return parts.join(" · ");
}

// Prova cadastrada no mesmo dia da atividade: só relação visual,
// sem inventar resultado oficial.
export function raceOnActivityDate<T extends { raceDate: string; name: string }>(
  races: T[],
  localDate: string,
): T | undefined {
  return races.find((race) => race.raceDate === localDate);
}

export const AVULSA_FEEDBACK_SETUP_MESSAGE =
  "Falta ativar o feedback da atividade avulsa: o treinador precisa executar uma vez o SQL yesplay-feedback-avulsa.sql no editor SQL do Supabase. A corrida continua guardada na sua evolução.";
