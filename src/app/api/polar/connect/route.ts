import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { POLAR_NOT_CONFIGURED_MESSAGE, POLAR_SETUP_MESSAGE } from "@/lib/polar";
import { appOrigin } from "@/lib/stravaServer";
import {
  createOAuthState,
  polarAuthorizeUrl,
  polarConfig,
  studentForProfile,
} from "@/lib/polarServer";

export const dynamic = "force-dynamic";

/**
 * Começa a conexão com o Polar (OAuth2 AccessLink): só aluno logado.
 * Sem as chaves no servidor, responde "em preparação" sem quebrar.
 * Nonce anti-CSRF fica em cookie httpOnly; o callback confere.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Conectar o Polar é do aluno, na conta dele. Para testar, entre como aluno de teste." },
      { status: 403 },
    );
  }
  const config = polarConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json({ message: POLAR_NOT_CONFIGURED_MESSAGE, configured: false }, { status: 503 });
  }
  const { student } = await studentForProfile(admin, auth.actor.userId);
  if (!student) {
    return NextResponse.json({ message: "Cadastro de aluno não encontrado para este login." }, { status: 403 });
  }
  const { state, nonce } = createOAuthState(auth.actor.userId, config.clientSecret);
  const response = NextResponse.json({
    url: polarAuthorizeUrl(appOrigin(request), config, state),
  });
  const cookie = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/polar", maxAge: 15 * 60 };
  response.cookies.set("yesplay-polar-nonce", nonce, cookie);
  void POLAR_SETUP_MESSAGE;
  return response;
}
