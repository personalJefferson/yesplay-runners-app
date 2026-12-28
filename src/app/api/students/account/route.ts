import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { setStudentProvisionalPassword } from "@/lib/studentAccountServer";

export const dynamic = "force-dynamic";

/**
 * Treinador cria/reseta a conta do aluno com senha provisória, para
 * quem tem dificuldade com o convite. O convite continua valendo como
 * outra opção. Só o treinador, no servidor; a senha nunca volta na
 * resposta nem é enviada automaticamente ao aluno.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "coach") {
    return NextResponse.json(
      { message: "Só o treinador pode criar ou resetar a conta do aluno." },
      { status: 403 },
    );
  }
  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ message: "Recurso ainda não configurado no servidor." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({})) as { studentId?: string; password?: string };
  if (!body.studentId || !body.password) {
    return NextResponse.json({ message: "Informe o aluno e a senha provisória." }, { status: 400 });
  }
  const result = await setStudentProvisionalPassword(admin, auth.actor.userId, body.studentId, body.password);
  return NextResponse.json(
    { message: result.message, created: Boolean(result.created), email: result.email || null },
    { status: result.ok ? 200 : 400 },
  );
}
