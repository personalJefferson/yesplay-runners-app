import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { GARMIN_NOT_CONFIGURED_MESSAGE, GARMIN_SETUP_MESSAGE } from "@/lib/garmin";
import { appOrigin } from "@/lib/stravaServer";
import {
  createOAuthState,
  createPkcePair,
  garminAuthorizeUrl,
  garminConfig,
  studentForProfile,
} from "@/lib/garminServer";

export const dynamic = "force-dynamic";

/**
 * Começa a conexão com o Garmin (OAuth 2.0 + PKCE): só aluno logado.
 * Sem as chaves no servidor, responde "em preparação" sem quebrar.
 * Nonce anti-CSRF e code_verifier ficam em cookies httpOnly; o
 * callback confere os dois.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Conectar o Garmin é do aluno, na conta dele. Para testar, entre como aluno de teste." },
      { status: 403 },
    );
  }
  const config = garminConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json({ message: GARMIN_NOT_CONFIGURED_MESSAGE, configured: false }, { status: 503 });
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) {
    return NextResponse.json({ message: "Cadastro de aluno não encontrado para este login." }, { status: 403 });
  }
  const { state, nonce } = createOAuthState(auth.actor.userId, config.clientSecret);
  const { verifier, challenge } = createPkcePair();
  const response = NextResponse.json({
    url: garminAuthorizeUrl(appOrigin(request), config, state, challenge),
  });
  const cookie = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/garmin", maxAge: 15 * 60 };
  response.cookies.set("yesplay-garmin-nonce", nonce, cookie);
  response.cookies.set("yesplay-garmin-verifier", verifier, cookie);
  void GARMIN_SETUP_MESSAGE;
  return response;
}
