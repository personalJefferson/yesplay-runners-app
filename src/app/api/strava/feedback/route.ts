import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { saveAvulsaFeedback } from "@/lib/avulsaFeedbackServer";
import { STRAVA_NOT_CONFIGURED_MESSAGE, STRAVA_SETUP_MESSAGE } from "@/lib/strava";
import {
  stravaConfig,
  stravaStatusForStudent,
  studentForProfile,
} from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/**
 * Feedback (esforço, dor, comentário) da atividade avulsa do Strava:
 * prova/corrida fora da planilha. Fica na própria atividade, sem
 * virar treino planejado e sem contar no ranking. Só o próprio aluno.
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

  const body = await request.json().catch(() => ({})) as {
    activityId?: string; effort?: number; pain?: string; comment?: string;
  };
  if (!body.activityId) {
    return NextResponse.json({ message: "Atividade não encontrada. Recarregue o app e tente de novo." }, { status: 400 });
  }
  const result = await saveAvulsaFeedback(admin, student.id, "strava", body.activityId, body);
  const status = await stravaStatusForStudent(admin, student.id);
  if (!result.ok) return NextResponse.json({ ...status, message: result.message }, { status: 400 });
  return NextResponse.json({
    ...status,
    message: "🏃 Feedback da corrida avulsa salvo. Seu treinador já consegue ver.",
  });
}
