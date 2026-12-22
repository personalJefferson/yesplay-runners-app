import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { STRAVA_NOT_CONFIGURED_MESSAGE, STRAVA_SETUP_MESSAGE } from "@/lib/strava";
import {
  linkStravaActivityToWorkout,
  stravaConfig,
  stravaStatusForStudent,
  studentForProfile,
} from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/**
 * Vínculo manual de atividade avulsa do Strava a um treino da
 * planilha (aluno correu em dia trocado): marca o treino como feito
 * com o resumo do Strava. Só o próprio aluno, só treino publicado
 * dele e ainda sem registro.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Este acesso é somente visualização e não pode usar este recurso." },
      { status: 403 },
    );
  }
  const config = stravaConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json({ configured: false, connected: false, message: STRAVA_NOT_CONFIGURED_MESSAGE });
  }
  const { student, setupMissing } = await studentForProfile(admin, auth.actor.userId);
  if (setupMissing) {
    return NextResponse.json({ configured: false, setupMissing: true, connected: false, message: STRAVA_SETUP_MESSAGE });
  }
  if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });

  const body = await request.json().catch(() => ({})) as { activityId?: string; workoutId?: string };
  if (!body.activityId || !body.workoutId) {
    return NextResponse.json({ message: "Escolha o treino da planilha para vincular." }, { status: 400 });
  }
  const result = await linkStravaActivityToWorkout(admin, student, body.activityId, body.workoutId);
  const status = await stravaStatusForStudent(admin, student.id);
  if (!result.ok) return NextResponse.json({ ...status, message: result.message }, { status: 400 });
  return NextResponse.json({
    ...status,
    message: "🏃 Atividade vinculada: o treino da planilha foi marcado como feito. Complete esforço e dor em Como foi o treino?",
  });
}
