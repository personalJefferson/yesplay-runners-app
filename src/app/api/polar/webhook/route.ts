import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase";
import {
  handlePolarWebhook,
  polarConfig,
  polarWebhookSignatureValid,
  type PolarWebhookPayload,
} from "@/lib/polarServer";

export const dynamic = "force-dynamic";

/**
 * Webhook do Polar (AccessLink): evento EXERCISE quando há exercício
 * novo do aluno conectado. Criado pelo próprio servidor na primeira
 * conexão, apontando para este endereço. Assinatura HMAC-SHA256
 * conferida com a chave guardada no banco; PING da criação só
 * confirma recebimento (200). Sem chaves, só confirma.
 */
export async function POST(request: Request) {
  const config = polarConfig();
  const admin = getSupabaseAdminClient();
  const rawBody = await request.text().catch(() => "");
  if (!config || !admin) return NextResponse.json({ ok: true });
  let payload: PolarWebhookPayload = {};
  try {
    payload = JSON.parse(rawBody) as PolarWebhookPayload;
  } catch {
    return NextResponse.json({ ok: true });
  }
  if (payload.event === "PING") return NextResponse.json({ ok: true });
  try {
    const { data: stored } = await admin
      .from("polar_webhook").select("signature_secret").eq("id", 1).maybeSingle();
    if (stored?.signature_secret) {
      const signature = request.headers.get("polar-webhook-signature");
      if (!polarWebhookSignatureValid(rawBody, signature, stored.signature_secret)) {
        return NextResponse.json({ ok: false }, { status: 401 });
      }
    }
    await handlePolarWebhook(admin, config, payload);
  } catch {
    // Nunca devolver erro em enxurrada: a conferência ao abrir o app
    // importa o que o webhook perder, sem duplicar.
  }
  return NextResponse.json({ ok: true });
}
