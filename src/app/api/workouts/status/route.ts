import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { studentForProfile } from "@/lib/stravaServer";
import { isCorrectableStatus } from "@/lib/workoutStatus";
import { correctWorkoutStatus } from "@/lib/workoutStatusServer";

export const dynamic = "force-dynamic";

/**
 * Corrigir o status de um treino direto no cartão: Pendente, Feito,
 * Adaptado ou Não feito — mesmo se o aluno colocou errado.
 * Só o próprio aluno ou o treinador dele; professor visitante nunca.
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
  if (!admin) {
    return NextResponse.json({ message: "Recurso ainda não configurado no servidor." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({})) as {
    workoutId?: string;
    studentId?: string;
    status?: string;
  };
  if (!body.workoutId || !isCorrectableStatus(body.status)) {
    return NextResponse.json(
      { message: "Treino não encontrado. Recarregue o app e tente de novo." },
      { status: 400 },
    );
  }
  let studentId: string | undefined;
  if (auth.actor.role === "student") {
    const { student } = await studentForProfile(admin, auth.actor.userId);
    studentId = student?.id;
  } else if (body.studentId) {
    const { data } = await admin
      .from("students").select("id")
      .eq("id", body.studentId)
      .eq("coach_id", auth.actor.userId)
      .maybeSingle();
    studentId = data?.id;
  }
  if (!studentId) {
    return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
  }
  const result = await correctWorkoutStatus(admin, studentId, body.workoutId, body.status);
  if (!result.ok) return NextResponse.json({ message: result.message }, { status: 400 });
  return NextResponse.json({ message: result.message });
}
