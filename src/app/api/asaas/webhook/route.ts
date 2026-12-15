import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

/**
 * Webhook do Asaas. Configure a URL pública /api/asaas/webhook no painel do Asaas
 * e o mesmo token em ASAAS_WEBHOOK_TOKEN. Pagamento confirmado libera o aluno.
 */
export async function POST(request: Request) {
  const expectedToken = process.env.ASAAS_WEBHOOK_TOKEN;
  if (expectedToken && request.headers.get("asaas-access-token") !== expectedToken) {
    return NextResponse.json({ message: "Token do webhook inválido." }, { status: 401 });
  }

  const payload = await request.json().catch(() => null);
  const event = payload?.event as string | undefined;
  const payment = payload?.payment;
  if (!event || !payment?.id) {
    return NextResponse.json({ message: "Evento inválido." }, { status: 400 });
  }

  const paid = ["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"].includes(event);
  const overdue = event === "PAYMENT_OVERDUE";
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    return NextResponse.json({
      received: true,
      configured: false,
      message: "Evento recebido, mas Supabase ainda não está configurado para liberar o acesso.",
      event,
      paymentId: payment.id,
    });
  }

  const { data: savedPayment, error } = await supabase
    .from("payments")
    .update({
      status: paid ? "paid" : overdue ? "overdue" : "pending",
      paid_at: paid ? new Date().toISOString() : null,
    })
    .eq("asaas_payment_id", payment.id)
    .select("student_id")
    .maybeSingle();

  if (error) return NextResponse.json({ message: error.message }, { status: 500 });

  const studentId = savedPayment?.student_id || payment.externalReference;
  if (paid && studentId) {
    const { data: student } = await supabase
      .from("students")
      .select("profile_id, coach_id, full_name, manual_block")
      .eq("id", studentId)
      .maybeSingle();
    // Pagamento libera o bloqueio por atraso, mas não o bloqueio manual.
    if (student?.profile_id && !student.manual_block) {
      await supabase.from("profiles").update({ access_status: "active" }).eq("id", student.profile_id);
    }
    if (student?.coach_id) {
      await supabase.from("coach_notifications").insert({
        coach_id: student.coach_id,
        student_id: studentId,
        kind: "pagamento",
        message: student.manual_block
          ? `${student.full_name} pagou a mensalidade, mas continua bloqueado manualmente. Desbloqueie no painel se quiser liberar.`
          : `${student.full_name} pagou a mensalidade e o acesso foi liberado.`,
      });
    }
  }

  return NextResponse.json({ received: true, configured: true, event, paid });
}
