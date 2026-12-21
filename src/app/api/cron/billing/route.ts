import { NextResponse } from "next/server";
import { billingCycleState, isBillingActive, loadBillingSettings, monthlyPaymentRows } from "@/lib/billing";
import { todayInSaoPaulo } from "@/lib/studentWeek";
import { isBillingExemptForMonth } from "@/lib/pause";
import { ensureBirthdayReminders } from "@/lib/birthdayServer";
import { getSupabaseAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

/**
 * Régua diária da mensalidade, conforme a configuração salva pelo treinador
 * em Pagamentos (tabela billing_settings): cobrança ativa a partir da data
 * configurada (padrão 01/01/2027) e vencimento no dia configurado (padrão
 * 10). Antes da data de início, não cobra, não marca atraso e não bloqueia
 * ninguém por mensalidade. Depois: lembrete 5 dias antes do vencimento,
 * avisos 3, 7 e 14 dias depois e bloqueio 15 dias depois (com o padrão,
 * dias 5, 10, 13, 17, 24 e bloqueio dia 25).
 * Agende na Vercel Cron e proteja com CRON_SECRET. O envio de WhatsApp usa /api/whatsapp.
 *
 * Antes da cobrança, a mesma régua diária gera o lembrete de
 * aniversário do dia (alerta + push só para o treinador), inclusive
 * antes de a mensalidade começar. Alerta e push têm chave
 * anti-duplicação por aluno/ano, então cron na Cloudflare e na
 * Vercel no mesmo dia não duplicam nada.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ message: "Não autorizado." }, { status: 401 });
  }

  const todayISO = todayInSaoPaulo();
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    const { settings } = await loadBillingSettings(null);
    return NextResponse.json({
      configured: false,
      today: todayISO,
      billing: settings,
      unpaidAction: billingCycleState(settings, todayISO, false),
      message: "Supabase não configurado; nenhuma cobrança ou bloqueio foi executado.",
    });
  }

  const birthdays = await ensureBirthdayReminders(todayISO, { admin: supabase });

  const { settings } = await loadBillingSettings(supabase);
  const state = billingCycleState(settings, todayISO, false);

  // Antes da data de início (padrão: janeiro de 2027), a régua fica parada:
  // nenhum aviso, nenhum atraso e nenhum bloqueio por mensalidade.
  if (!isBillingActive(settings, todayISO)) {
    return NextResponse.json({
      configured: true,
      active: false,
      today: todayISO,
      billing: settings,
      referenceMonth: state.referenceMonth,
      actions: [],
      birthdays,
      message: `Cobrança ainda não ativa: começa em ${settings.billingStartDate}. Nenhuma cobrança ou bloqueio foi executado.`,
    });
  }

  const referenceMonth = state.referenceMonth;
  // Garante a linha da mensalidade do ciclo para cada aluno ativo. Sem ela,
  // quem não pagou nunca virava atrasado/bloqueado. Upsert ignorando
  // duplicadas: quem já pagou não é sobrescrito e rodar duas vezes (cron
  // na Cloudflare e na Vercel) não duplica cobrança.
  // Aluno pausado não recebe mensalidade nova e quem reativou só volta
  // a ser cobrado no mês seguinte (monthlyPaymentRows filtra). Sem o SQL
  // da pausa executado, as colunas não existem: cai para a consulta antiga
  // para a régua não quebrar.
  let activeStudentsResult = await supabase
    .from("students")
    .select("id, monthly_fee, paused_at, billing_resume_month")
    .eq("active", true);
  if (activeStudentsResult.error) {
    activeStudentsResult = (await supabase
      .from("students")
      .select("id, monthly_fee")
      .eq("active", true)) as typeof activeStudentsResult;
  }
  const { data: activeStudents, error: studentsError } = activeStudentsResult;
  if (studentsError) return NextResponse.json({ message: studentsError.message }, { status: 500 });
  if (activeStudents?.length) {
    const { error: upsertError } = await supabase
      .from("payments")
      .upsert(monthlyPaymentRows(activeStudents, state), {
        onConflict: "student_id,reference_month",
        ignoreDuplicates: true,
      });
    if (upsertError) return NextResponse.json({ message: upsertError.message }, { status: 500 });
  }
  let paymentsResult = await supabase
    .from("payments")
    .select("id, student_id, status, students(profile_id, full_name, phone, manual_block, paused_at, billing_resume_month)")
    .eq("reference_month", referenceMonth)
    .neq("status", "paid")
    .neq("status", "cancelled");
  if (paymentsResult.error) {
    paymentsResult = (await supabase
      .from("payments")
      .select("id, student_id, status, students(profile_id, full_name, phone, manual_block)")
      .eq("reference_month", referenceMonth)
      .neq("status", "paid")
      .neq("status", "cancelled")) as typeof paymentsResult;
  }
  const { data: payments, error } = paymentsResult;
  if (error) return NextResponse.json({ message: error.message }, { status: 500 });

  const actions = [];
  for (const payment of payments || []) {
    const student = Array.isArray(payment.students) ? payment.students[0] : payment.students;
    // Pausado (ou mês da volta): sem atraso e sem bloqueio por cobrança.
    if (
      isBillingExemptForMonth(
        { pausedAt: student?.paused_at, billingResumeMonth: student?.billing_resume_month },
        referenceMonth,
      )
    ) {
      actions.push({ studentId: payment.student_id, name: student?.full_name, phone: student?.phone, ...state, paused: Boolean(student?.paused_at), action: "nenhuma" as const, blocked: false });
      continue;
    }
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
    } else if (state.status === "atrasado") {
      await supabase.from("payments").update({ status: "overdue" }).eq("id", payment.id);
    }
    actions.push({ studentId: payment.student_id, name: student?.full_name, phone: student?.phone, ...state });
  }

  return NextResponse.json({ configured: true, active: true, today: todayISO, billing: settings, referenceMonth, actions, birthdays });
}
