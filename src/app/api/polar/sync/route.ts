import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { POLAR_NOT_CONFIGURED_MESSAGE } from "@/lib/polar";
import { appOrigin } from "@/lib/stravaServer";
import {
  polarConfig,
  polarStatusForStudent,
  studentForProfile,
  syncPolarRecent,
} from "@/lib/polarServer";

export const dynamic = "force-dynamic";

/**
 * Conferência ao abrir o app e botão Buscar últimos 7 dias: lista os
 * exercícios recentes do AccessLink e importa os que faltam (reserva
 * do webhook), recasa avulsas e corrige treino preso em pendente.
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
  const config = polarConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json({ configured: false, connected: false, activities: [], message: POLAR_NOT_CONFIGURED_MESSAGE });
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  let matched = 0;
  try {
    ({ matched } = await syncPolarRecent(admin, config, student, appOrigin(request)));
  } catch {
    // Sem o SQL executado ainda: o estado abaixo avisa em português.
  }
  const status = await polarStatusForStudent(admin, student.id);
  return NextResponse.json({ ...status, matched });
}
