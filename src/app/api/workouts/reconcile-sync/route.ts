import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { studentForProfile } from "@/lib/stravaServer";
import { reconcileSyncedWorkouts } from "@/lib/syncReconcileServer";

export const dynamic = "force-dynamic";

/**
 * Conferência ao abrir/recarregar o app: treino com corrida do
 * Strava/Garmin já vinculada ao treino do dia, mas preso em
 * "pendente", é marcado como feito (regra de Jefferson: casou,
 * marca feito sempre). Treinador confere os alunos dele; aluno, só
 * ele mesmo; professor visitante nunca. Avulsa/prova e treino de
 * outro dia ficam como estão, fora do ranking.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student" && auth.actor.role !== "coach") {
    return NextResponse.json(
      { message: "Este acesso é somente visualização e não pode usar este recurso." },
      { status: 403 },
    );
  }
  const admin = getSupabaseAdminClient();
  if (!admin) return NextResponse.json({ fixed: 0 });

  let studentIds: string[] = [];
  if (auth.actor.role === "student") {
    const { student } = await studentForProfile(admin, auth.actor.userId);
    if (student) studentIds = [student.id];
  } else {
    const { data } = await admin
      .from("students").select("id")
      .eq("coach_id", auth.actor.userId)
      .eq("active", true)
      .limit(500);
    studentIds = (data || []).map((row) => row.id);
  }
  try {
    const fixed = await reconcileSyncedWorkouts(admin, studentIds);
    return NextResponse.json({ fixed });
  } catch {
    // Conferência é reserva: falhar aqui não trava abrir o app, e a
    // próxima abertura tenta de novo.
    return NextResponse.json({ fixed: 0 });
  }
}
