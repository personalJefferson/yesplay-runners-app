import type { SupabaseClient } from "@supabase/supabase-js";
import {
  COACH_COMMENT_SETUP_MESSAGE,
  coachCommentMessageBody,
  isCoachCommentsTableMissing,
  validateCoachComment,
  type CoachCommentTarget,
} from "./coachComment";

// Feedback do treinador no cartão do treino, gravado pelo servidor.
// Só o treinador dono do aluno escreve (a rota confere o papel); aqui
// conferimos que o treino/atividade é daquele aluno. Primeiro envio
// cria o aviso em Mensagens (a tela dispara o push); editar atualiza
// comentário e mensagem sem novo push; apagar remove os dois.

export interface CoachCommentResult {
  ok: boolean;
  message: string;
  comment?: Record<string, unknown> | null;
  messageId?: string | null;
  setupMissing?: boolean;
}

async function targetLabel(
  admin: SupabaseClient,
  studentId: string,
  target: CoachCommentTarget,
): Promise<string | null> {
  if (target.kind === "workout") {
    const { data } = await admin
      .from("workouts")
      .select("id, title, scheduled_on")
      .eq("id", target.workoutId)
      .eq("student_id", studentId)
      .maybeSingle();
    if (!data) return null;
    const day = data.scheduled_on
      ? `${String(data.scheduled_on).slice(8, 10)}/${String(data.scheduled_on).slice(5, 7)}`
      : "";
    return [day, data.title].filter(Boolean).join(" · ");
  }
  const table = target.source === "strava" ? "strava_activities" : target.source === "garmin" ? "garmin_activities" : "polar_activities";
  const { data } = await admin
    .from(table)
    .select("id, local_date, distance_km")
    .eq("id", target.activityId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (!data) return null;
  const day = data.local_date
    ? `${String(data.local_date).slice(8, 10)}/${String(data.local_date).slice(5, 7)}`
    : "";
  const km = data.distance_km != null ? `${String(data.distance_km).replace(".", ",")} km` : "";
  return ["corrida avulsa", day, km].filter(Boolean).join(" · ");
}

async function findExisting(admin: SupabaseClient, studentId: string, target: CoachCommentTarget) {
  let query = admin.from("coach_workout_comments").select("*").eq("student_id", studentId);
  query = target.kind === "workout"
    ? query.eq("workout_id", target.workoutId)
    : query.eq("activity_source", target.source).eq("activity_id", target.activityId);
  const { data, error } = await query.maybeSingle();
  return { data, error };
}

export async function saveCoachComment(
  admin: SupabaseClient,
  coachId: string,
  studentId: string,
  target: CoachCommentTarget,
  body: string,
): Promise<CoachCommentResult> {
  const invalid = validateCoachComment(body);
  if (invalid) return { ok: false, message: invalid };
  const label = await targetLabel(admin, studentId, target);
  if (label === null) {
    return { ok: false, message: "Treino não encontrado. Recarregue o app e tente de novo." };
  }
  const text = body.trim();
  const now = new Date().toISOString();
  const { data: existing, error: findError } = await findExisting(admin, studentId, target);
  if (findError) {
    if (isCoachCommentsTableMissing(findError)) {
      return { ok: false, setupMissing: true, message: COACH_COMMENT_SETUP_MESSAGE };
    }
    return { ok: false, message: "Não deu para salvar o feedback agora. Nada foi alterado; tente de novo." };
  }

  if (existing) {
    const { data, error } = await admin
      .from("coach_workout_comments")
      .update({ body: text, updated_at: now })
      .eq("id", existing.id)
      .select("*")
      .maybeSingle();
    if (error || !data) {
      return { ok: false, message: "Não deu para salvar o feedback agora. Nada foi alterado; tente de novo." };
    }
    // Mensagem em Mensagens acompanha a edição, sem novo aviso/push.
    if (existing.message_id) {
      await admin.from("messages")
        .update({ body: coachCommentMessageBody(label, text) })
        .eq("id", existing.message_id);
    }
    return {
      ok: true,
      message: "Feedback atualizado no treino. O aluno vê o texto novo no cartão, sem novo aviso.",
      comment: data,
      messageId: null,
    };
  }

  // Primeiro envio: aviso em Mensagens + comentário no treino.
  const { data: message, error: messageError } = await admin
    .from("messages")
    .insert({
      student_id: studentId,
      coach_id: coachId,
      sender_role: "coach",
      sender_profile_id: coachId,
      body: coachCommentMessageBody(label, text),
    })
    .select("id")
    .maybeSingle();
  if (messageError || !message) {
    return { ok: false, message: "Não deu para salvar o feedback agora. Nada foi alterado; tente de novo." };
  }
  const { data, error } = await admin
    .from("coach_workout_comments")
    .insert({
      student_id: studentId,
      coach_id: coachId,
      workout_id: target.kind === "workout" ? target.workoutId : null,
      activity_source: target.kind === "activity" ? target.source : null,
      activity_id: target.kind === "activity" ? target.activityId : null,
      body: text,
      message_id: message.id,
      created_at: now,
      updated_at: now,
    })
    .select("*")
    .maybeSingle();
  if (error || !data) {
    await admin.from("messages").delete().eq("id", message.id);
    if (isCoachCommentsTableMissing(error)) {
      return { ok: false, setupMissing: true, message: COACH_COMMENT_SETUP_MESSAGE };
    }
    return { ok: false, message: "Não deu para salvar o feedback agora. Nada foi alterado; tente de novo." };
  }
  return {
    ok: true,
    message: "Feedback salvo no treino. O aluno vê no cartão do treino e recebe o aviso em Mensagens.",
    comment: data,
    messageId: message.id,
  };
}

export async function deleteCoachComment(
  admin: SupabaseClient,
  studentId: string,
  target: CoachCommentTarget,
): Promise<CoachCommentResult> {
  const { data: existing, error: findError } = await findExisting(admin, studentId, target);
  if (findError) {
    if (isCoachCommentsTableMissing(findError)) {
      return { ok: false, setupMissing: true, message: COACH_COMMENT_SETUP_MESSAGE };
    }
    return { ok: false, message: "Não deu para apagar o feedback agora. Tente de novo." };
  }
  if (!existing) return { ok: true, message: "Esse treino já está sem feedback do treinador.", comment: null };
  const { error } = await admin.from("coach_workout_comments").delete().eq("id", existing.id);
  if (error) return { ok: false, message: "Não deu para apagar o feedback agora. Tente de novo." };
  if (existing.message_id) {
    await admin.from("messages").delete().eq("id", existing.message_id);
  }
  return { ok: true, message: "Feedback apagado do treino e de Mensagens.", comment: null };
}
