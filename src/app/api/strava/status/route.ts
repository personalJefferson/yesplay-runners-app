import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { stravaStatusForStudent, studentForProfile } from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/**
 * Estado da conexão para a tela: aluno vê a própria; treinador vê a
 * do aluno dele (studentId). Professor visitante nunca.
 */
export async function GET(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  const admin = getSupabaseAdminClient();
  if (auth.actor.role === "student") {
    if (!admin) return NextResponse.json(await stravaStatusForStudent(null, ""));
    const { student } = await studentForProfile(admin, auth.actor.userId);
    if (!student) return NextResponse.json({ message: "Cadastro de aluno não encontrado." }, { status: 403 });
    return NextResponse.json(await stravaStatusForStudent(admin, student.id));
  }
  if (auth.actor.role === "coach" && admin) {
    const studentId = new URL(request.url).searchParams.get("studentId") || "";
    const { data } = await admin
      .from("students").select("id")
      .eq("id", studentId).eq("coach_id", auth.actor.userId).maybeSingle();
    if (!data) return NextResponse.json({ message: "Aluno não encontrado." }, { status: 404 });
    return NextResponse.json(await stravaStatusForStudent(admin, data.id));
  }
  return NextResponse.json(
    { message: "Este acesso é somente visualização e não pode usar este recurso." },
    { status: 403 },
  );
}
