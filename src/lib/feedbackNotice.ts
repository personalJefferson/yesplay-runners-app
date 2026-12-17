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
