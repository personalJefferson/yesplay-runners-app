import { NextResponse } from "next/server";
import { generateCycle, type Student } from "@/lib/domain";
import type { StudentRace } from "@/lib/races";
import { requireAppRole } from "@/lib/apiAuth";

export const runtime = "nodejs";

/**
 * Gera apenas um RASCUNHO. A publicação continua dependendo da aprovação do treinador.
 * Sem OPENAI_API_KEY, usa o gerador determinístico baseado no método YesPlay.
 */
export async function POST(request: Request) {
  const auth = await requireAppRole(request, ["coach"]);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  const body = await request.json().catch(() => null);
  const student = body?.student as Student | undefined;
  if (!student?.id || !student?.zones) {
    return NextResponse.json({ message: "Informe o aluno com frequência, objetivo e zonas." }, { status: 400 });
  }

  const race = body.race && typeof body.race === "object" && typeof body.race.raceDate === "string"
    ? (body.race as StudentRace)
    : undefined;
  const fallback = generateCycle({
    student,
    weeks: body.weeks === 4 || body.weeks === 5 ? body.weeks : undefined,
    longKm: typeof body.longKm === "number" ? body.longKm : undefined,
    feedbackNote: typeof body.feedbackNote === "string" ? body.feedbackNote : undefined,
    currentKm: typeof body.currentKm === "number" && body.currentKm > 0 ? body.currentKm : undefined,
    race,
  });

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({ configured: false, draft: fallback });
  }

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        temperature: 0.3,
        messages: [
          {
            role: "system",
            content:
              "Você ajuda um treinador de corrida brasileiro. Revise o rascunho sem mudar a estrutura semanal, " +
              "as zonas nem os dias. Mantenha pace e velocidade (km/h) em todos os treinos, inclusive os " +
              "leves/regenerativos (Z1/Z2); se o aluno não tiver zonas cadastradas, não invente pace. " +
              "Formato de cada trecho: distância primeiro, zona em segundo e parênteses só no pace e " +
              "velocidade, ex.: 5km Z1 (6'15–5'35/km · 9,6–10,7 km/h); sem 'em' nem palavra entre a " +
              "distância e a zona, e sem zonas cadastradas só '5km Z1'. " +
              "Treino forte/qualidade vem em blocos (Bloco 1 Educativos, Bloco 2 Aquecimento, " +
              "Bloco 3 Treino alvo, Bloco 4 Desaquecimento); mantenha essa estrutura. " +
              "Se houver prova alvo, o ciclo mira essa prova: mantenha a semana leve (taper), " +
              "a prova como treino alvo do dia dela e nada de longo pesado na véspera. " +
              "Responda somente com um resumo curto em pt-BR e alertas de segurança. " +
              "Nunca aprove nem publique o treino: o treinador decide.",
          },
          {
            role: "user",
            content: JSON.stringify({
              aluno: { frequencia: student.frequency, objetivo: student.goal, zonas: student.zones, metas: student.targets },
              provaAlvo: race
                ? { nome: race.name, data: race.raceDate, distanciaKm: race.distanceKm, tempoAlvo: race.goalTime || null }
                : null,
              feedbackRecente: body.feedbackNote || null,
              rascunho: fallback,
            }),
          },
        ],
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || "Falha na IA.");
    const review = data?.choices?.[0]?.message?.content as string | undefined;
    return NextResponse.json({
      configured: true,
      draft: { ...fallback, source: "ia", summary: `${fallback.summary}\n\nRevisão da IA: ${review || "sem observações."}` },
    });
  } catch (error) {
    return NextResponse.json({
      configured: true,
      draft: fallback,
      warning: error instanceof Error ? error.message : "IA indisponível; rascunho por regras entregue.",
    });
  }
}
