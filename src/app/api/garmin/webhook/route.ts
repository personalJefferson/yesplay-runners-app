import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { garminConfig, handleGarminPush, type GarminPushBody } from "@/lib/garminServer";

export const dynamic = "force-dynamic";

/**
 * Push da Garmin (Activity API Starter): atividades novas, detalhes
 * com parciais, atualizações manuais, deregistrations e mudança de
 * permissão — tudo neste endereço, configurado nas API Tools da
 * Garmin (apis.garmin.com/tools/endpoints) com entrega Push.
 * Responde 200 rápido; push repetido não duplica (dedupe por
 * activityId). Sem as chaves configuradas, só confirma recebimento.
 */
export async function POST(request: Request) {
  const config = garminConfig();
  const admin = getSupabaseAdminClient();
  if (!config || !admin) return NextResponse.json({ ok: true });
  const body = await request.json().catch(() => ({})) as GarminPushBody;
  try {
    await handleGarminPush(admin, body);
  } catch {
    // Nunca devolver erro em enxurrada: a Garmin repete o push e o
    // dedupe por activityId segura a duplicação.
  }
  return NextResponse.json({ ok: true });
}
