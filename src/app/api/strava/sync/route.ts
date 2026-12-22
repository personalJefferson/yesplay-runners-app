import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { STRAVA_NOT_CONFIGURED_MESSAGE, STRAVA_SETUP_MESSAGE } from "@/lib/strava";
import {
  stravaConfig,
  stravaStatusForStudent,
  studentForProfile,
  syncStudentActivities,
} from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/**
 * Conferência ao abrir o app (reserva do webhook): busca atividades
 * novas do aluno logado. Com { backfillDays: 7 }, busca também os
 * últimos 7 dias para quem conectou atrasado.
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

  const body = await request.json().catch(() => ({})) as { backfillDays?: number };
  const backfillDays = Math.min(7, Math.max(0, Number(body.backfillDays || 0)));
  try {
    const outcome = await syncStudentActivities(admin, config, student, { backfillDays });
    const status = await stravaStatusForStudent(admin, student.id);
    return NextResponse.json({ ...status, ...outcome });
  } catch {
    const status = await stravaStatusForStudent(admin, student.id);
    return NextResponse.json({
      ...status,
      message: status.connected
        ? "Não deu para conferir o Strava agora. O treino entra na próxima abertura do app."
        : undefined,
    });
  }
}
