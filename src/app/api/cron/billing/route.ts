import { NextResponse } from "next/server";
import { billingState } from "@/lib/domain";
import { getSupabaseAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

/**
 * Régua diária: dias 5, 10, 13, 17 e 24 avisam; dia 25 bloqueia quem não pagou.
 * Agende na Vercel Cron e proteja com CRON_SECRET. O envio de WhatsApp usa /api/whatsapp.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ message: "Não autorizado." }, { status: 401 });
  }

  const today = new Date();
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json({
      configured: false,
      today: today.toISOString().slice(0, 10),
      unpaidAction: billingState(today, false),
      message: "Supabase não configurado; nenhuma cobrança ou bloqueio foi executado.",
    });
  }

  const referenceMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
  const { data: payments, error } = await supabase
    .from("payments")
    .select("id, student_id, status, students(profile_id, full_name, phone, manual_block)")
    .eq("reference_month", referenceMonth)
    .neq("status", "paid");
  if (error) return NextResponse.json({ message: error.message }, { status: 500 });

  const actions = [];
  for (const payment of payments || []) {
    const state = billingState(today, false);
    const student = Array.isArray(payment.students) ? payment.students[0] : payment.students;
    // Bloqueio manual do treinador manda: cron não bloqueia nem libera por cima.
    if (student?.manual_block) {
      actions.push({ studentId: payment.student_id, name: student?.full_name, phone: student?.phone, ...state, manualBlock: true });
      continue;
    }
    if (state.blocked) {
      await supabase.from("payments").update({ status: "blocked" }).eq("id", payment.id);
      if (student?.profile_id) {
        await supabase.from("profiles").update({ access_status: "blocked" }).eq("id", student.profile_id);
      }
    } else if (today.getDate() > 10) {
      await supabase.from("payments").update({ status: "overdue" }).eq("id", payment.id);
    }
    actions.push({ studentId: payment.student_id, name: student?.full_name, phone: student?.phone, ...state });
  }

  return NextResponse.json({ configured: true, referenceMonth, actions });
}
