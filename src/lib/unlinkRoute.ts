import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAppActor } from "./apiAuth";
import { getSupabaseAdminClient } from "./supabase";
import { unlinkSyncedActivity, type UnlinkSource } from "./unlinkActivityServer";
import { studentForProfile } from "./stravaServer";

// Rota de desvincular extra/prova do treino de outro dia. Só o próprio
// aluno ou o treinador dele; professor visitante (visualização) nunca.
export async function handleUnlink(
  request: Request,
  source: UnlinkSource,
  statusForStudent: (admin: SupabaseClient, studentId: string) => Promise<object>,
) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student" && auth.actor.role !== "coach") {
    return NextResponse.json(
      { message: "Este acesso é somente visualização e não pode usar este recurso." },
      { status: 403 },
    );
  }
  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ message: "Recurso ainda não configurado no servidor." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({})) as { activityId?: string; studentId?: string };
  if (!body.activityId) {
    return NextResponse.json({ message: "Atividade não encontrada. Recarregue o app e tente de novo." }, { status: 400 });
  }
  let studentId: string | undefined;
  if (auth.actor.role === "student") {
    const { student } = await studentForProfile(admin, auth.actor.userId);
    studentId = student?.id;
  } else if (body.studentId) {
    const { data } = await admin
      .from("students").select("id")
      .eq("id", body.studentId)
      .eq("coach_id", auth.actor.userId)
      .maybeSingle();
    studentId = data?.id;
  }
  if (!studentId) {
    return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  }
  const result = await unlinkSyncedActivity(admin, source, studentId, body.activityId);
  const status = await statusForStudent(admin, studentId);
  if (!result.ok) return NextResponse.json({ ...status, message: result.message }, { status: 400 });
  return NextResponse.json({ ...status, message: result.message });
}
