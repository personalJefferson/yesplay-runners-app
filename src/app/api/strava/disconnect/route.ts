import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { STRAVA_NOT_CONFIGURED_MESSAGE } from "@/lib/strava";
import { disconnectStrava, stravaConfig, studentForProfile } from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/** Desconectar: revoga no Strava e apaga os tokens guardados. */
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
    return NextResponse.json({ message: STRAVA_NOT_CONFIGURED_MESSAGE }, { status: 503 });
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  await disconnectStrava(admin, config, student.id);
  return NextResponse.json({
    connected: false,
    message: "Strava desconectado. Os treinos já registrados no app continuam; os próximos você registra como antes.",
  });
}
