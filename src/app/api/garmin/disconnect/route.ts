import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { GARMIN_NOT_CONFIGURED_MESSAGE } from "@/lib/garmin";
import { disconnectGarmin, garminConfig, studentForProfile } from "@/lib/garminServer";

export const dynamic = "force-dynamic";

/** Desconectar: revoga no Garmin e apaga tokens e resumos guardados. */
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
    return NextResponse.json({ message: GARMIN_NOT_CONFIGURED_MESSAGE }, { status: 503 });
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  await disconnectGarmin(admin, config, student.id);
  return NextResponse.json({
    connected: false,
    message: "Garmin desconectado. Os resumos vindos do Garmin foram apagados; os treinos já registrados no app continuam no seu histórico.",
  });
}
