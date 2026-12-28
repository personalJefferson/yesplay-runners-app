import type { SupabaseClient } from "@supabase/supabase-js";
import { mergeCarriedFeedback } from "./unlinkActivity";
import { dbStatusFor, type CorrectableStatus } from "./workoutStatus";

// Corrige o status de um treino no servidor (aluno nos próprios,
// treinador nos alunos dele — a rota confere quem chama).
//
// Voltar para pendente: o registro sai do treino (fora do ranking e da
// evolução daquele dia), mas a corrida sincronizada vinculada NÃO é
// apagada: volta a avulsa extra/prova levando esforço/dor/comentário
// (inclusive texto manual, quando há atividade para guardar). É o mesmo
// estado final do botão "Desvincular — foi extra/prova", só que pelo
// caminho simples que Jefferson pediu no cartão do treino, e vale para
// qualquer dia — futuro marcado feito por engano (28/12) ou passado.
//
// Feito/adaptado/não feito: atualiza o mesmo registro, sem duplicar;
// ranking recalcula (feito e adaptado contam igual; não feito e
// pendente não contam).

const ACTIVITY_TABLES = ["strava_activities", "garmin_activities", "polar_activities"] as const;

export async function correctWorkoutStatus(
  admin: SupabaseClient,
  studentId: string,
  workoutId: string,
  target: CorrectableStatus,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const { data: workout } = await admin
    .from("workouts")
    .select("id, scheduled_on, status")
    .eq("id", workoutId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (!workout) {
    return { ok: false, message: "Treino não encontrado. Recarregue o app e tente de novo." };
  }
  const short = workout.scheduled_on
    ? `${String(workout.scheduled_on).slice(8, 10)}/${String(workout.scheduled_on).slice(5, 7)}`
    : "deste dia";
  const now = new Date().toISOString();

  if (target === "pendente") {
    const { data: feedback } = await admin
      .from("workout_feedback")
      .select("*")
      .eq("workout_id", workoutId)
      .maybeSingle();

    // Corrida(s) sincronizada(s) vinculada(s) volta(m) a avulsa levando
    // o feedback. Se isto falhar, nada mais muda.
    let unlinked = 0;
    for (const table of ACTIVITY_TABLES) {
      const { data: activities } = await admin
        .from(table)
        .select("*")
        .eq("student_id", studentId)
        .eq("workout_id", workoutId);
      for (const activity of activities || []) {
        const carried = mergeCarriedFeedback(
          {
            effort: activity.effort ?? undefined,
            pain: activity.pain || undefined,
            comment: activity.comment || undefined,
          },
          feedback
            ? {
              effort: feedback.effort ?? undefined,
              pain: feedback.pain || undefined,
              comment: feedback.comment || undefined,
            }
            : null,
        );
        const { error } = await admin
          .from(table)
          .update({
            workout_id: null,
            match_kind: "avulso",
            effort: carried.effort,
            pain: carried.pain,
            comment: carried.comment,
            updated_at: now,
          })
          .eq("id", activity.id)
          .eq("student_id", studentId);
        if (error) {
          return { ok: false, message: "Não deu para corrigir agora. Nada foi alterado; tente de novo." };
        }
        unlinked += 1;
      }
    }

    if (feedback) {
      const { error } = await admin.from("workout_feedback").delete().eq("id", feedback.id);
      if (error) {
        return { ok: false, message: "Não deu para corrigir agora. Tente de novo." };
      }
    }
    const { error: workoutError } = await admin
      .from("workouts")
      .update({ status: "pending", updated_at: now })
      .eq("id", workoutId)
      .eq("student_id", studentId);
    if (workoutError) {
      return { ok: false, message: "Não deu para corrigir agora. Tente de novo." };
    }
    return {
      ok: true,
      message: unlinked
        ? `Pronto: o treino de ${short} voltou a pendente e a corrida sincronizada virou extra/prova, fora do ranking, com esforço, dor e comentário preservados.`
        : `Pronto: o treino de ${short} voltou a pendente, sem registro e fora do ranking.`,
    };
  }

  const dbStatus = dbStatusFor(target);
  const { data: feedback } = await admin
    .from("workout_feedback")
    .select("id")
    .eq("workout_id", workoutId)
    .maybeSingle();
  if (feedback) {
    const { error } = await admin
      .from("workout_feedback")
      .update({ status: dbStatus, updated_at: now })
      .eq("id", feedback.id);
    if (error) return { ok: false, message: "Não deu para corrigir agora. Tente de novo." };
  } else {
    const { error } = await admin.from("workout_feedback").insert({
      workout_id: workoutId,
      student_id: studentId,
      status: dbStatus,
      source: "manual",
    });
    if (error) return { ok: false, message: "Não deu para corrigir agora. Tente de novo." };
  }
  const { error: workoutError } = await admin
    .from("workouts")
    .update({ status: dbStatus, updated_at: now })
    .eq("id", workoutId)
    .eq("student_id", studentId);
  if (workoutError) {
    return { ok: false, message: "Não deu para corrigir agora. Tente de novo." };
  }
  const label = target === "feito" ? "feito" : target === "adaptado" ? "adaptado" : "não feito";
  return { ok: true, message: `Pronto: o treino de ${short} agora está como ${label}.` };
}
