import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { appOrigin } from "@/lib/stravaServer";
import { completePolarConnection, polarConfig, verifyOAuthState } from "@/lib/polarServer";

export const dynamic = "force-dynamic";

/**
 * Volta do Polar Flow depois que o aluno autoriza. Confere o
 * estado assinado + cookie nonce, troca o código pelos
 * tokens só no servidor e volta para o app com o resultado.
 */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const url = new URL(request.url);
  const back = (result: string, message?: string) => {
    const target = new URL("/", origin);
    target.searchParams.set("polar", result);
    if (message) target.searchParams.set("polarMensagem", message);
    const response = NextResponse.redirect(target);
    response.cookies.set("yesplay-polar-nonce", "", { path: "/api/polar", maxAge: 0 });
    return response;
  };

  if (url.searchParams.get("error")) {
    return back("erro", "Conexão com o Polar cancelada. Quando quiser, toque em Conectar Polar de novo.");
  }
  const config = polarConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) return back("erro", "Sincronização com o Polar ainda em preparação no servidor.");

  const cookie = request.headers.get("cookie") || "";
  const nonce = cookie.match(/yesplay-polar-nonce=([^;]+)/)?.[1] || null;
  const state = verifyOAuthState(
    url.searchParams.get("state"),
    nonce ? decodeURIComponent(nonce) : null,
    config.clientSecret,
  );
  const code = url.searchParams.get("code");
  if (!state || !code) {
    return back("erro", "A conexão com o Polar expirou ou foi aberta de outro jeito. Entre no app e toque em Conectar Polar de novo.");
  }
  const outcome = await completePolarConnection(
    admin, config, origin, state.profileId, code,
  );
  return outcome.ok ? back("conectado") : back("erro", outcome.message);
}
