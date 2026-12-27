import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { GARMIN_NOT_CONFIGURED_MESSAGE } from "@/lib/garmin";
import {
  exportGarminWorkouts,
  garminConfig,
  garminStatusForStudent,
  studentForProfile,
} from "@/lib/garminServer";

export const dynamic = "force-dynamic";

/**
 * Envia os treinos publicados (hoje até 14 dias) para o calendário do
 * Garmin Connect do aluno (Training API). Só aluno ativo, na conta
 * dele; visitante e treinador não enviam por ninguém. O resultado vem
 * treino a treino, sem sucesso falso.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Enviar treinos para o Garmin é do aluno, na conta dele." },
      { status: 403 },
    );
  }
  const config = garminConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json(
      { message: GARMIN_NOT_CONFIGURED_MESSAGE, configured: false, results: [] },
      { status: 503 },
    );
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  const outcome = await exportGarminWorkouts(admin, config, student);
  const status = await garminStatusForStudent(admin, student.id);
  return NextResponse.json({ ...status, ...outcome }, { status: outcome.ok ? 200 : 422 });
}
