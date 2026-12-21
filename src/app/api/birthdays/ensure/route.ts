import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { ensureBirthdayReminders } from "@/lib/birthdayServer";
import { todayInSaoPaulo } from "@/lib/studentWeek";

export const dynamic = "force-dynamic";

/**
 * Garante o lembrete de aniversário de hoje ao abrir o painel (e ao
 * salvar a data de nascimento). A régua diária das 9h é quem avisa
 * com o app fechado; esta rota cobre quem cadastrou a data depois.
 * Treinador só gera os dos alunos dele; aluno, só o próprio.
 * Professor visitante nunca. Alerta e push não duplicam no ano.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "coach" && auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Este acesso é somente visualização e não pode usar este recurso." },
      { status: 403 },
    );
  }
  const outcome = await ensureBirthdayReminders(todayInSaoPaulo(), {
    coachId: auth.actor.role === "coach" ? auth.actor.userId : undefined,
    studentProfileId: auth.actor.role === "student" ? auth.actor.userId : undefined,
  });
  return NextResponse.json(outcome);
}
