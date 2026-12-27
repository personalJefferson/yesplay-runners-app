import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { appOrigin } from "@/lib/stravaServer";
import { completeGarminConnection, garminConfig, verifyOAuthState } from "@/lib/garminServer";

export const dynamic = "force-dynamic";

/**
 * Volta do Garmin Connect depois que o aluno autoriza. Confere o
 * estado assinado + cookies (nonce e PKCE), troca o código pelos
 * tokens só no servidor e volta para o app com o resultado.
 */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const url = new URL(request.url);
  const back = (result: string, message?: string) => {
    const target = new URL("/", origin);
    target.searchParams.set("garmin", result);
    if (message) target.searchParams.set("garminMensagem", message);
    const response = NextResponse.redirect(target);
    response.cookies.set("yesplay-garmin-nonce", "", { path: "/api/garmin", maxAge: 0 });
    response.cookies.set("yesplay-garmin-verifier", "", { path: "/api/garmin", maxAge: 0 });
    return response;
  };

  if (url.searchParams.get("error")) {
    return back("erro", "Conexão com o Garmin cancelada. Quando quiser, toque em Conectar Garmin de novo.");
  }
  const config = garminConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) return back("erro", "Sincronização com o Garmin ainda em preparação no servidor.");

  const cookie = request.headers.get("cookie") || "";
  const nonce = cookie.match(/yesplay-garmin-nonce=([^;]+)/)?.[1] || null;
  const verifier = cookie.match(/yesplay-garmin-verifier=([^;]+)/)?.[1] || null;
  const state = verifyOAuthState(
    url.searchParams.get("state"),
    nonce ? decodeURIComponent(nonce) : null,
    config.clientSecret,
  );
  const code = url.searchParams.get("code");
  if (!state || !code || !verifier) {
    return back("erro", "A conexão com o Garmin expirou ou foi aberta de outro jeito. Entre no app e toque em Conectar Garmin de novo.");
  }
  const outcome = await completeGarminConnection(
    admin, config, origin, state.profileId, code, decodeURIComponent(verifier),
  );
  return outcome.ok ? back("conectado") : back("erro", outcome.message);
}
