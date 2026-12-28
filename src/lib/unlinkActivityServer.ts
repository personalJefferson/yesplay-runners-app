import type { SupabaseClient } from "@supabase/supabase-js";
import { isMismatchedLink, mergeCarriedFeedback } from "./unlinkActivity";

// Desvincula atividade sincronizada de treino de outro dia (prova/extra
// que caiu no treino de amanhã): treino volta a pendente, atividade
// volta a avulsa fora do ranking, esforço/dor/comentário acompanham.
// Feedback manual do aluno (sem a atividade) nunca é apagado nem
// movido; só sai o registro que a própria sincronização criou.

export type UnlinkSource = "strava" | "garmin" | "polar";

const TABLE: Record<UnlinkSource, "strava_activities" | "garmin_activities" | "polar_activities"> = {
  strava: "strava_activities",
  garmin: "garmin_activities",
  polar: "polar_activities",
};
const EXTERNAL_ID: Record<UnlinkSource, string> = {
  strava: "strava_activity_id",
  garmin: "garmin_activity_id",
  polar: "polar_activity_id",
};

export async function unlinkSyncedActivity(
  admin: SupabaseClient,
  source: UnlinkSource,
  studentId: string,
  activityId: string,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const table = TABLE[source];
  const externalColumn = EXTERNAL_ID[source];
  const { data: activity } = await admin
    .from(table)
    .select("*")
    .eq("id", activityId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (!activity) return { ok: false, message: "Atividade não encontrada. Recarregue o app e tente de novo." };
  if (activity.match_kind === "avulso" || !activity.workout_id) {
    return { ok: true, message: "Essa corrida já está como extra/prova, fora do ranking." };
  }
  const workoutId = activity.workout_id as string;
  const { data: workout } = await admin
    .from("workouts")
    .select("id, scheduled_on, status")
    .eq("id", workoutId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (!workout) return { ok: false, message: "Treino vinculado não encontrado. Recarregue o app e tente de novo." };
  const activityDate = String(activity.local_date).slice(0, 10);
  if (!isMismatchedLink(activityDate, workout.scheduled_on)) {
    return {
      ok: false,
      message: "Essa atividade está vinculada ao treino do mesmo dia, então não precisa desvincular. Para completar esforço e dor, use Como foi o treino?",
    };
  }

  const { data: feedback } = await admin
    .from("workout_feedback")
    .select("*")
    .eq("workout_id", workoutId)
    .maybeSingle();
  // Registro criado pela sincronização desta atividade: pode sair do
  // treino (o feedback dele acompanha a avulsa). Registro manual do
  // aluno fica onde está.
  const feedbackIsSynced = Boolean(feedback) && (
    String((feedback as Record<string, unknown>)[externalColumn] ?? "") ===
      String((activity as Record<string, unknown>)[externalColumn] ?? "∅")
    || (feedback as { source?: string }).source === source
  );
  const carried = mergeCarriedFeedback(
    {
      effort: activity.effort ?? undefined,
      pain: activity.pain || undefined,
      comment: activity.comment || undefined,
    },
    feedbackIsSynced
      ? {
        effort: feedback!.effort ?? undefined,
        pain: feedback!.pain || undefined,
        comment: feedback!.comment || undefined,
      }
      : null,
  );

  // 1) Atividade volta a avulsa já levando o feedback. Se isto falhar,
  // nada mais muda.
  const { error: unlinkError } = await admin
    .from(table)
    .update({
      workout_id: null,
      match_kind: "avulso",
      effort: carried.effort,
      pain: carried.pain,
      comment: carried.comment,
      updated_at: new Date().toISOString(),
    })
    .eq("id", activity.id)
    .eq("student_id", studentId);
  if (unlinkError) {
    return { ok: false, message: "Não deu para desvincular agora. Nada foi alterado; tente de novo." };
  }

  // 2) Mesma corrida presa no mesmo treino pelas outras fontes também
  // volta a avulsa, senão ela continua contando como feito.
  for (const otherSource of (["strava", "garmin", "polar"] as UnlinkSource[])) {
    if (otherSource === source) continue;
    await admin
      .from(TABLE[otherSource])
      .update({ workout_id: null, match_kind: "avulso", updated_at: new Date().toISOString() })
      .eq("student_id", studentId)
      .eq("workout_id", workoutId);
  }

  // 3) Registro que a sincronização criou sai do treino e o treino
  // volta a pendente (fora do ranking). Feedback manual fica.
  if (!feedback || feedbackIsSynced) {
    if (feedback) await admin.from("workout_feedback").delete().eq("id", feedback.id);
    await admin.from("workouts")
      .update({ status: "pending", updated_at: new Date().toISOString() })
      .eq("id", workoutId)
      .eq("student_id", studentId);
  }

  const short = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return {
    ok: true,
    message:
      `Pronto: a corrida de ${short(activityDate)} virou extra/prova, fora do ranking, ` +
      `e o treino de ${short(String(workout.scheduled_on))} voltou a pendente. ` +
      `Complete esforço e dor na corrida avulsa.`,
  };
}
