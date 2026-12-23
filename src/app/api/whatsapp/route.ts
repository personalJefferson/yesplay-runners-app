import { NextResponse } from "next/server";
import { requireAppRole } from "@/lib/apiAuth";
import { normalizeWhatsAppPhone, whatsappBillingConfig } from "@/lib/billingNotices";

export const runtime = "nodejs";

interface WhatsAppBody {
  phone?: string;
  template?: string;
  parameters?: string[];
  fallbackText?: string;
}

/**
 * Envio manual do treinador: template pela API oficial do WhatsApp
 * quando configurada. Sem credenciais, devolve um link wa.me pronto
 * para ele tocar e enviar. Os avisos automáticos de mensalidade não
 * passam por aqui: saem pela régua diária (billingNoticesServer).
 */
export async function POST(request: Request) {
  const auth = await requireAppRole(request, ["coach"]);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as WhatsAppBody;
  const phone = normalizeWhatsAppPhone(body.phone || process.env.WHATSAPP_FALLBACK_NUMBER || "");
  if (!phone) return NextResponse.json({ message: "Confira o telefone do aluno: precisa ter DDD e número válido." }, { status: 400 });

  const fallbackUrl = `https://wa.me/${phone}?text=${encodeURIComponent(body.fallbackText || "Olá! Mensagem da YesPlay Runners.")}`;
  const config = whatsappBillingConfig();
  if (!config) {
    return NextResponse.json({ configured: false, sent: false, fallbackUrl });
  }

  const response = await fetch(`https://graph.facebook.com/v21.0/${config.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: body.template || process.env.WHATSAPP_TEMPLATE_BILLING || "lembrete_mensalidade",
        language: { code: config.language },
        components: body.parameters?.length
          ? [{ type: "body", parameters: body.parameters.map((text) => ({ type: "text", text })) }]
          : undefined,
      },
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return NextResponse.json(
      { configured: true, sent: false, fallbackUrl, message: data?.error?.message || "Falha no WhatsApp." },
      { status: 502 },
    );
  }
  return NextResponse.json({ configured: true, sent: true, messageId: data?.messages?.[0]?.id });
}
