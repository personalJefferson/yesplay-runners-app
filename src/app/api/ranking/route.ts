import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { loadRankingForActor } from "@/lib/rankingServer";

export const dynamic = "force-dynamic";

/**
 * Lista completa do ranking para aluno e treinador.
 * Devolve só nome, contagem de treinos realizados e sequência de cada
 * aluno ativo (quem ainda não realizou aparece com 0). Professor
 * visitante continua só com a demonstração e não entra aqui.
 */
export async function GET(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  const outcome = await loadRankingForActor(auth.actor);
  if (!outcome.ok) {
    return NextResponse.json({ message: outcome.message }, { status: outcome.status });
  }
  return NextResponse.json({ rows: outcome.rows });
}
