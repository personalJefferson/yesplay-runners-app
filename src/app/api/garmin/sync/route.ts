import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { GARMIN_NOT_CONFIGURED_MESSAGE } from "@/lib/garmin";
import {
  garminConfig,
  garminStatusForStudent,
  rematchGarminStandalone,
  studentForProfile,
} from "@/lib/garminServer";

export const dynamic = "force-dynamic";

/**
 * Conferência ao abrir o app: o Starter da Garmin é push (sem busca
 * de histórico), então aqui só recasamos atividades avulsas guardadas
 * caso a planilha do dia tenha sido publicada depois do treino, e
 * devolvemos o estado da conexão para a tela.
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
  const config = garminConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json({ configured: false, connected: false, activities: [], message: GARMIN_NOT_CONFIGURED_MESSAGE });
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  let matched = 0;
  try {
    ({ matched } = await rematchGarminStandalone(admin, student));
  } catch {
    // Sem o SQL executado ainda: o estado abaixo avisa em português.
  }
  const status = await garminStatusForStudent(admin, student.id);
  return NextResponse.json({ ...status, matched });
}
