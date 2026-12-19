import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { pushConfigState } from "@/lib/pushServer";

export const dynamic = "force-dynamic";

/**
 * Chave pública VAPID para o aparelho assinar as notificações.
 * Só treinador/aluno logado; visitante e chamada sem login são
 * recusados. Se o servidor ainda não estiver configurado, devolve o
 * motivo em português para a tela explicar sem erro técnico cru.
 */
export async function GET(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "coach" && auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Este acesso é somente visualização e não recebe notificações." },
      { status: 403 },
    );
  }
  const state = await pushConfigState();
  if (!state.configured) {
    return NextResponse.json(
      { configured: false, reason: state.reason, message: state.message },
      { status: 503 },
    );
  }
  return NextResponse.json({ configured: true, publicKey: state.publicKey });
}
