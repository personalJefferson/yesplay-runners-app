import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AVULSA_FEEDBACK_SETUP_MESSAGE,
  validateAvulsaFeedback,
} from "./avulsaFeedback";

// Salva esforço/dor/comentário na própria atividade avulsa
// (strava_activities/garmin_activities/polar_activities), no mesmo registro, sem
// duplicar e sem virar treino planejado. Editar atualiza o mesmo
// registro. Só o dono da atividade, e só enquanto ela é avulsa:
// depois do vínculo manual o feedback mora no treino da planilha.

export type AvulsaSource = "strava" | "garmin" | "polar";

const TABLE: Record<AvulsaSource, "strava_activities" | "garmin_activities" | "polar_activities"> = {
  strava: "strava_activities",
  garmin: "garmin_activities",
  polar: "polar_activities",
};

export function isAvulsaFeedbackSetupMissing(error: { message?: string } | null | undefined): boolean {
  const message = error?.message || "";
  return (
    (message.includes("effort") || message.includes("feedback_at")) &&
    (message.includes("column") || message.includes("schema cache"))
  );
}

export async function saveAvulsaFeedback(
  admin: SupabaseClient,
  studentId: string,
  source: AvulsaSource,
  activityId: string,
  input: { effort?: unknown; pain?: unknown; comment?: unknown },
): Promise<{ ok: true } | { ok: false; message: string; setupMissing?: boolean }> {
  const validation = validateAvulsaFeedback(input);
  if (!validation.ok) return { ok: false, message: validation.message };
  const table = TABLE[source];
  const { data: activity, error: readError } = await admin
    .from(table)
    .select("id, match_kind")
    .eq("id", activityId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (readError || !activity) {
    return { ok: false, message: "Atividade não encontrada. Recarregue o app e tente de novo." };
  }
  if (activity.match_kind !== "avulso") {
    return {
      ok: false,
      message: "Essa atividade já está vinculada a um treino da planilha: complete esforço e dor em Como foi o treino?",
    };
  }
  const { error } = await admin
    .from(table)
    .update({
      effort: validation.feedback.effort,
      pain: validation.feedback.pain,
      comment: validation.feedback.comment,
      feedback_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", activity.id)
    .eq("student_id", studentId)
    .eq("match_kind", "avulso");
  if (error) {
    if (isAvulsaFeedbackSetupMissing(error)) {
      return { ok: false, message: AVULSA_FEEDBACK_SETUP_MESSAGE, setupMissing: true };
    }
    return { ok: false, message: "Não deu para salvar o feedback agora. Tente de novo." };
  }
  return { ok: true };
}

// Feedback já postado na avulsa, para acompanhar quando ela casa ou
// é vinculada a um treino pendente. Sem as colunas (SQL não
// executado), devolve vazio e o fluxo segue como antes.
export async function carriedAvulsaFeedback(
  admin: SupabaseClient,
  source: AvulsaSource,
  activityRowId: string,
): Promise<{ effort?: number; pain?: string; comment?: string }> {
  const { data, error } = await admin
    .from(TABLE[source])
    .select("effort, pain, comment")
    .eq("id", activityRowId)
    .maybeSingle();
  if (error || !data) return {};
  return {
    effort: data.effort ?? undefined,
    pain: data.pain || undefined,
    comment: data.comment || undefined,
  };
}
