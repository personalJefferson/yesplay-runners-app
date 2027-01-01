import { NextResponse } from "next/server";
import { billingCycleState, isBillingActive, loadBillingSettings, monthlyPaymentRowsForCycle, studentBillingCycleState } from "@/lib/billing";
import { todayInSaoPaulo } from "@/lib/studentWeek";
import { isBillingExemptForMonth } from "@/lib/pause";
import { ensureBirthdayReminders } from "@/lib/birthdayServer";
import { ensureBillingNotices } from "@/lib/billingNoticesServer";
import { getSupabaseAdminClient } from "@/lib/supabase";

export const runtime = "nodejs";

/**
 * Régua diária da mensalidade, conforme a configuração salva pelo treinador
 * em Pagamentos (tabela billing_settings): cobrança ativa a partir da data
 * configurada (padrão 01/01/2027) e vencimento no dia configurado (padrão
 * 10). Antes da data de início, não cobra, não marca atraso e não bloqueia
 * ninguém por mensalidade. Depois: aviso ao aluno no dia do vencimento e
 * outro aos 10 dias de atraso (pedido de Jefferson em 2026-12-23), e
 * bloqueio 15 dias depois do vencimento (com o padrão, avisos dias 10 e
 * 20 e bloqueio dia 25). Quem já pagou, quem tocou "Já paguei" e aguarda
 * conferência e aluno pausado não recebem aviso. Aluno com dia próprio
 * de vencimento (students.billing_due_day) segue o dia dele em tudo:
 * cobrança do mês, atraso, avisos e bloqueio.
 * Agende na Vercel Cron e proteja com CRON_SECRET.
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
    .select("id, monthly_fee, paused_at, billing_resume_month, billing_due_day")
    .eq("active", true);
  if (activeStudentsResult.error) {
    // Sem o SQL do vencimento por aluno, todos seguem no dia geral.
    activeStudentsResult = (await supabase
      .from("students")
      .select("id, monthly_fee, paused_at, billing_resume_month")
      .eq("active", true)) as typeof activeStudentsResult;
  }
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
      .upsert(monthlyPaymentRowsForCycle(activeStudents, settings, todayISO), {
        onConflict: "student_id,reference_month",
        ignoreDuplicates: true,
      });
    if (upsertError) return NextResponse.json({ message: upsertError.message }, { status: 500 });
  }
  // Avisos ao aluno (vencimento e 10 dias de atraso), depois de garantir
  // as linhas do ciclo para a elegibilidade ler quem já pagou/informou.
  // WhatsApp oficial é o canal principal quando conectado; sem ele, o
  // aviso sai pelo app (Mensagens + push). Registro em billing_notices
  // impede duplicar se a régua rodar duas vezes ou em dois lugares.
  const notices = await ensureBillingNotices(todayISO, { admin: supabase, settings });
  // Meses em jogo: o ciclo de cada aluno pode cair num mês de
  // referência diferente do geral perto da virada (dia próprio).
  const referenceMonths = [
    ...new Set(
      (activeStudents || []).map(
        (student: { billing_due_day?: number | null }) =>
          studentBillingCycleState(settings, student.billing_due_day, todayISO, false).referenceMonth,
      ),
    ),
  ];
  if (!referenceMonths.length) referenceMonths.push(referenceMonth);
  let paymentsResult = await supabase
    .from("payments")
    .select("id, student_id, reference_month, status, students(profile_id, full_name, phone, manual_block, paused_at, billing_resume_month, billing_due_day)")
    .in("reference_month", referenceMonths)
    .neq("status", "paid")
    .neq("status", "cancelled");
  if (paymentsResult.error) {
    paymentsResult = (await supabase
      .from("payments")
      .select("id, student_id, reference_month, status, students(profile_id, full_name, phone, manual_block, paused_at, billing_resume_month)")
      .in("reference_month", referenceMonths)
      .neq("status", "paid")
      .neq("status", "cancelled")) as typeof paymentsResult;
  }
  if (paymentsResult.error) {
    paymentsResult = (await supabase
      .from("payments")
      .select("id, student_id, reference_month, status, students(profile_id, full_name, phone, manual_block)")
      .in("reference_month", referenceMonths)
      .neq("status", "paid")
      .neq("status", "cancelled")) as typeof paymentsResult;
  }
  const { data: payments, error } = paymentsResult;
  if (error) return NextResponse.json({ message: error.message }, { status: 500 });

  const actions = [];
  for (const payment of payments || []) {
    const student = Array.isArray(payment.students) ? payment.students[0] : payment.students;
    // Estado do ciclo deste aluno (dia próprio manda). Linha de outro
    // mês que não o ciclo atual dele não atrasa nem bloqueia agora.
    const studentState = studentBillingCycleState(settings, student?.billing_due_day, todayISO, false);
    if (payment.reference_month !== studentState.referenceMonth) continue;
    // Pausado (ou mês da volta): sem atraso e sem bloqueio por cobrança.
    if (
      isBillingExemptForMonth(
        { pausedAt: student?.paused_at, billingResumeMonth: student?.billing_resume_month },
        studentState.referenceMonth,
      )
    ) {
      actions.push({ studentId: payment.student_id, name: student?.full_name, phone: student?.phone, ...studentState, paused: Boolean(student?.paused_at), action: "nenhuma" as const, blocked: false });
      continue;
    }
    // Bloqueio manual do treinador manda: cron não bloqueia nem libera por cima.
    if (student?.manual_block) {
      actions.push({ studentId: payment.student_id, name: student?.full_name, phone: student?.phone, ...studentState, manualBlock: true });
      continue;
    }
    if (studentState.blocked) {
      await supabase.from("payments").update({ status: "blocked" }).eq("id", payment.id);
      if (student?.profile_id) {
        await supabase.from("profiles").update({ access_status: "blocked" }).eq("id", student.profile_id);
      }
    } else if (studentState.status === "atrasado") {
      await supabase.from("payments").update({ status: "overdue" }).eq("id", payment.id);
    }
    actions.push({ studentId: payment.student_id, name: student?.full_name, phone: student?.phone, ...studentState });
  }

  return NextResponse.json({ configured: true, active: true, today: todayISO, billing: settings, referenceMonth, actions, birthdays, notices });
}
