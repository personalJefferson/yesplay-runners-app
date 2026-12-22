import type { Workout, WorkoutStatus } from "./domain";

/**
 * Confirmação que o aluno vê ao enviar o feedback do treino.
 * Reenviar (treino que já tinha feedback) vira "atualizado".
 */
export function feedbackSuccessMessage(status: WorkoutStatus, isUpdate: boolean): string {
  if (isUpdate) return "✅ Feedback atualizado e postado";
  if (status === "feito") return "✅ Treino concluído e feedback postado";
  if (status === "adaptado") return "✅ Treino adaptado registrado e feedback postado";
  return "✅ Registro enviado: treino não feito";
}

/** Treino já tem feedback salvo (vale depois de recarregar a página). */
export function hasPostedFeedback(workout: Pick<Workout, "feedbackAt" | "status">): boolean {
  return Boolean(workout.feedbackAt) || workout.status !== "pendente";
}

export interface FeedbackFormValues {
  workoutId: string;
  status: WorkoutStatus;
  actualKm: string;
  pace: string;
  effort: number;
  pain: string;
  comment: string;
}

/**
 * Valores do formulário "Como foi o treino?" ao escolher um treino.
 * Treino que já tem feedback — inclusive o que nasceu da sincronização
 * com o Strava, com distância/pace/FC e sem esforço — abre preenchido
 * com o que já está salvo, para o aluno completar/editar esforço, dor
 * e comentário no mesmo registro em vez de começar do zero mirando no
 * próximo treino pendente.
 */
export function feedbackFormFromWorkout(
  workout: Pick<Workout, "id" | "status" | "actualKm" | "actualPace" | "effort" | "pain" | "feedback">,
): FeedbackFormValues {
  return {
    workoutId: workout.id,
    status: workout.status === "pendente" ? "feito" : workout.status,
    actualKm: workout.actualKm != null ? String(workout.actualKm).replace(".", ",") : "",
    pace: workout.actualPace ? workout.actualPace.replace(/\/km$/, "") : "",
    effort: workout.effort ?? 7,
    pain: workout.pain || "",
    comment: workout.feedback || "",
  };
}

/**
 * Distância/pace que vão para o banco ao salvar. Campo em branco não
 * apaga o resumo que já estava salvo (ex.: o que veio do Strava):
 * completar só o esforço mantém distância e pace como estavam.
 */
export function preservedFeedbackNumbers(
  workout: Pick<Workout, "actualKm" | "actualPaceSeconds">,
  form: Pick<FeedbackFormValues, "actualKm" | "pace">,
  parsePace: (pace: string) => number | null,
): { actualKm: number | null; avgPaceSeconds: number | null } {
  const typedKm = Number(form.actualKm.replace(",", "."));
  return {
    actualKm: typedKm > 0 ? typedKm : workout.actualKm ?? null,
    avgPaceSeconds: parsePace(form.pace) ?? workout.actualPaceSeconds ?? null,
  };
}
