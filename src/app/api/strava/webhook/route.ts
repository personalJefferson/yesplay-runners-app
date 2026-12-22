import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase";
import {
  appOrigin,
  handleStravaWebhookEvent,
  stravaConfig,
  verifyStravaWebhook,
  type StravaWebhookEvent,
} from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/** Validação da subscription: o Strava chama com hub.challenge. */
export async function GET(request: Request) {
  const config = stravaConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) return NextResponse.json({ message: "não configurado" }, { status: 503 });
  const url = new URL(request.url);
  const challenge = await verifyStravaWebhook(
    admin, config,
    url.searchParams.get("hub.mode"),
    url.searchParams.get("hub.verify_token"),
    url.searchParams.get("hub.challenge"),
  );
  if (!challenge) return NextResponse.json({ message: "token inválido" }, { status: 403 });
  return NextResponse.json({ "hub.challenge": challenge });
}

/**
 * Aviso do Strava: atividade nova/editada/apagada ou aluno que
 * desconectou lá. Responde rápido; a conferência ao abrir o app é a
 * reserva se algum aviso se perder.
 */
export async function POST(request: Request) {
  const config = stravaConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) return NextResponse.json({ ok: true });
  const event = await request.json().catch(() => ({})) as StravaWebhookEvent;
  try {
    await handleStravaWebhookEvent(admin, config, appOrigin(request), event);
  } catch {
    // Nunca devolver erro para o Strava repetir em enxurrada: a
    // abertura do app confere e importa o que faltar.
  }
  return NextResponse.json({ ok: true });
}
