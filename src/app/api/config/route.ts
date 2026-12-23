import { NextResponse } from "next/server";
import { whatsappConfigured } from "@/lib/billingNotices";

// Só valores públicos (URL e chave publishable/anon do Supabase) e o
// estado ligado/desligado do WhatsApp automático, para a tela de
// Pagamentos mostrar se os avisos saem pelo WhatsApp ou pelo app.
// Nenhum segredo do WhatsApp passa por aqui, só o sim/não.
// Permite cadastrar as variáveis no painel da hospedagem como variáveis de
// execução, sem depender de elas existirem no momento da construção.
// A chave secreta (service_role) nunca passa por aqui.
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null,
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? null,
    whatsappConfigured: whatsappConfigured(),
  });
}
