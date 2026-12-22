import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase";
import {
  appOrigin,
  completeStravaConnection,
  stravaConfig,
  verifyOAuthState,
} from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/**
 * Volta do Strava depois que o aluno autoriza. Confere o estado
 * assinado + cookie, troca o código pelos tokens (só no servidor) e
 * volta para o app com o resultado em português na tela.
 */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const url = new URL(request.url);
  const back = (result: string, message?: string) => {
    const target = new URL("/", origin);
    target.searchParams.set("strava", result);
    if (message) target.searchParams.set("stravaMensagem", message);
    const response = NextResponse.redirect(target);
    response.cookies.set("yesplay-strava-nonce", "", { path: "/api/strava", maxAge: 0 });
    return response;
  };

  if (url.searchParams.get("error")) {
    return back("erro", "Conexão com o Strava cancelada. Quando quiser, toque em Conectar Strava de novo.");
  }
  const config = stravaConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) return back("erro", "Sincronização com o Strava ainda não configurada no servidor.");

  const cookie = request.headers.get("cookie") || "";
  const nonce = cookie.match(/yesplay-strava-nonce=([^;]+)/)?.[1] || null;
  const state = verifyOAuthState(
    url.searchParams.get("state"),
    nonce ? decodeURIComponent(nonce) : null,
    config.clientSecret,
  );
  const code = url.searchParams.get("code");
  if (!state || !code) {
    return back("erro", "A conexão com o Strava expirou ou foi aberta de outro jeito. Entre no app e toque em Conectar Strava de novo.");
  }
  const outcome = await completeStravaConnection(
    admin, config, origin, state.profileId, code, url.searchParams.get("scope"),
  );
  return outcome.ok ? back("conectado") : back("erro", outcome.message);
}
