import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { deleteCoachComment, saveCoachComment } from "@/lib/coachCommentServer";
import type { CoachCommentTarget } from "@/lib/coachComment";

export const dynamic = "force-dynamic";

/**
 * Feedback do treinador direto no cartão do treino feito (ao lado de
 * Editar/Excluir em Treinos do aluno), sem sair para Mensagens.
 * Só o treinador dono do aluno escreve; aluno só lê o próprio pela
 * leitura protegida da tabela; professor visitante nunca comenta.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "coach") {
    return NextResponse.json(
      { message: "Só o treinador pode dar feedback no treino do aluno." },
      { status: 403 },
    );
  }
  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ message: "Recurso ainda não configurado no servidor." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({})) as {
    action?: string;
    studentId?: string;
    workoutId?: string;
    source?: string;
    activityId?: string;
    text?: string;
  };
  if (!body.studentId || (body.action !== "save" && body.action !== "delete")) {
    return NextResponse.json(
      { message: "Treino não encontrado. Recarregue o app e tente de novo." },
      { status: 400 },
    );
  }
  const { data: student } = await admin
    .from("students").select("id")
    .eq("id", body.studentId)
    .eq("coach_id", auth.actor.userId)
    .maybeSingle();
  if (!student) {
    return NextResponse.json({ message: "Aluno não encontrado." }, { status: 403 });
  }
  let target: CoachCommentTarget;
  if (body.workoutId) {
    target = { kind: "workout", workoutId: body.workoutId };
  } else if ((body.source === "strava" || body.source === "garmin") && body.activityId) {
    target = { kind: "activity", source: body.source, activityId: body.activityId };
  } else {
    return NextResponse.json(
      { message: "Treino não encontrado. Recarregue o app e tente de novo." },
      { status: 400 },
    );
  }
  const result = body.action === "save"
    ? await saveCoachComment(admin, auth.actor.userId, student.id, target, body.text || "")
    : await deleteCoachComment(admin, student.id, target);
  if (!result.ok) {
    return NextResponse.json(
      { message: result.message, setupMissing: Boolean(result.setupMissing) },
      { status: 400 },
    );
  }
  return NextResponse.json({
    message: result.message,
    comment: result.comment || null,
    messageId: result.messageId || null,
  });
}
