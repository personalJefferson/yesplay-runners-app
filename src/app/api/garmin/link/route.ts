import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { GARMIN_NOT_CONFIGURED_MESSAGE, GARMIN_SETUP_MESSAGE } from "@/lib/garmin";
import {
  garminConfig,
  garminStatusForStudent,
  linkGarminActivityToWorkout,
  studentForProfile,
} from "@/lib/garminServer";

export const dynamic = "force-dynamic";

/** Vínculo manual de atividade avulsa do Garmin a treino pendente. */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Este acesso é somente visualização e não pode usar este recurso." },
      { status: 403 },
    );
  }
  const config = garminConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json({ configured: false, connected: false, message: GARMIN_NOT_CONFIGURED_MESSAGE });
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  const body = await request.json().catch(() => ({})) as { activityId?: string; workoutId?: string };
  if (!body.activityId || !body.workoutId) {
    return NextResponse.json({ message: "Escolha o treino da planilha para vincular." }, { status: 400 });
  }
  const result = await linkGarminActivityToWorkout(admin, student, body.activityId, body.workoutId);
  const status = await garminStatusForStudent(admin, student.id);
  if (!result.ok) return NextResponse.json({ ...status, message: result.message }, { status: 400 });
  void GARMIN_SETUP_MESSAGE;
  return NextResponse.json({
    ...status,
    message: "⌚ Atividade vinculada: o treino da planilha foi marcado como feito. Complete esforço e dor em Como foi o treino?",
  });
}
