import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { STRAVA_NOT_CONFIGURED_MESSAGE, STRAVA_SETUP_MESSAGE } from "@/lib/strava";
import {
  appOrigin,
  createOAuthState,
  stravaAuthorizeUrl,
  stravaConfig,
  studentForProfile,
} from "@/lib/stravaServer";

export const dynamic = "force-dynamic";

/**
 * Começa a conexão com o Strava: só aluno logado (Jefferson testa como
 * aluno de teste). Devolve o endereço de autorização e guarda o nonce
 * anti-CSRF em cookie; o callback confere os dois.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (auth.actor.role !== "student") {
    return NextResponse.json(
      { message: "Conectar o Strava é do aluno, na conta dele. Para testar, entre como aluno de teste." },
      { status: 403 },
    );
  }
  const config = stravaConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) {
    return NextResponse.json({ message: STRAVA_NOT_CONFIGURED_MESSAGE }, { status: 503 });
  }
  const { student, setupMissing } = await studentForProfile(admin, auth.actor.userId);
  if (setupMissing) return NextResponse.json({ message: STRAVA_SETUP_MESSAGE, setupMissing: true });
  if (!student) {
    return NextResponse.json({ message: "Cadastro de aluno não encontrado para este login." }, { status: 403 });
  }
  const { state, nonce } = createOAuthState(auth.actor.userId, config.clientSecret);
  const response = NextResponse.json({
    url: stravaAuthorizeUrl(appOrigin(request), config, state),
  });
  response.cookies.set("yesplay-strava-nonce", nonce, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/api/strava", maxAge: 15 * 60,
  });
  return response;
}
