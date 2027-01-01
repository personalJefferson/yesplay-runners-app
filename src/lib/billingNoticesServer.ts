import type { SupabaseClient } from "@supabase/supabase-js";
import {
  billingCycleState,
  isBillingActive,
  loadBillingSettings,
  studentBillingCycleState,
  type BillingSettings,
} from "./billing";
import {
  BILLING_NOTICE_SETUP_MESSAGE,
  billingNoticeDedupeKey,
  billingNoticeKindForToday,
  billingNoticeRecipients,
  billingNoticeText,
  isBillingNoticeSetupMissing,
  normalizeWhatsAppPhone,
  paymentReportedAlertMatches,
  whatsappBillingConfig,
  whatsappTemplatePayload,
  type BillingNoticeChannel,
  type BillingNoticeKind,
  type BillingNoticePayment,
  type BillingNoticeStudent,
  type WhatsAppBillingConfig,
} from "./billingNotices";
import { dispatchBillingNoticePush } from "./pushServer";
import { getSupabaseAdminClient } from "./supabase";

/**
 * Envio dos avisos de mensalidade no servidor, chamado pela régua
 * diária (/api/cron/billing, 9h de Brasília) depois que as linhas de
 * pagamento do ciclo foram criadas.
 *
 * Ordem por aluno elegível:
 * 1. Reivindica o aviso em billing_notices (unique aluno + mês +
 *    tipo). Se outro cron já reivindicou, pula sem enviar de novo.
 * 2. WhatsApp conectado e telefone válido: tenta o modelo aprovado.
 *    Sucesso = aviso só pelo WhatsApp naquele dia.
 * 3. Sem WhatsApp ou envio recusado: mensagem em Mensagens + push.
 *    O registro é atualizado para o canal que realmente saiu, com o
 *    erro do WhatsApp guardado para Jefferson conferir.
 *
 * Sem o SQL dos avisos executado, nada sai e o resultado avisa em
 * português — melhor não avisar do que avisar duplicado sem registro.
 * Professor visitante nunca entra: a régua lê só alunos reais ativos.
 */

export interface BillingNoticesOutcome {
  configured: boolean;
  setupMissing?: boolean;
  message?: string;
  today: string;
  kind: BillingNoticeKind | null;
  due: number;
  sentApp: number;
  sentWhatsApp: number;
  already: number;
  failed: number;
  pushSent: number;
  whatsappConnected: boolean;
}

interface StudentRow {
  id: string;
  full_name: string;
  phone: string | null;
  coach_id: string;
  profile_id: string | null;
  active: boolean;
  monthly_fee: number | string | null;
  paused_at?: string | null;
  billing_resume_month?: string | null;
  billing_due_day?: number | null;
}

async function sendWhatsAppTemplate(
  config: WhatsAppBillingConfig,
  payload: Record<string, unknown>,
  fetchFn: typeof fetch,
): Promise<{ ok: boolean; providerId?: string; error?: string }> {
  try {
    const response = await fetchFn(
      `https://graph.facebook.com/v21.0/${config.phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string };
    };
    if (!response.ok) {
      return { ok: false, error: data?.error?.message || `WhatsApp respondeu ${response.status}.` };
    }
    return { ok: true, providerId: data?.messages?.[0]?.id };
  } catch {
    return { ok: false, error: "Não consegui chamar o WhatsApp agora." };
  }
}

export async function ensureBillingNotices(
  todayISO: string,
  options: {
    admin?: SupabaseClient | null;
    settings?: BillingSettings;
    fetchFn?: typeof fetch;
    env?: Record<string, string | undefined>;
  } = {},
): Promise<BillingNoticesOutcome> {
  const admin = options.admin === undefined ? getSupabaseAdminClient() : options.admin;
  const whatsapp = whatsappBillingConfig(options.env ?? process.env);
  const base: BillingNoticesOutcome = {
    configured: Boolean(admin),
    today: todayISO,
    kind: null,
    due: 0,
    sentApp: 0,
    sentWhatsApp: 0,
    already: 0,
    failed: 0,
    pushSent: 0,
    whatsappConnected: Boolean(whatsapp),
  };
  if (!admin) return base;

  const settings = options.settings ?? (await loadBillingSettings(admin)).settings;
  if (!isBillingActive(settings, todayISO)) return base;
  const cycle = billingCycleState(settings, todayISO, false);
  // Sem trava pelo dia geral: quem tem dia próprio pode estar no
  // vencimento/+10 num dia em que o geral não está (e vice-versa).
  base.kind = billingNoticeKindForToday(cycle.dueDate, todayISO);

  // Alunos ativos com os campos da pausa. Sem o SQL da pausa, cai para
  // a consulta antiga para a régua não quebrar (pausado não existe
  // nesse banco, então ninguém é excluído por pausa).
  let studentsResult = await admin
    .from("students")
    .select("id, full_name, phone, coach_id, profile_id, active, monthly_fee, paused_at, billing_resume_month, billing_due_day")
    .eq("active", true);
  if (studentsResult.error) {
    // Sem o SQL do vencimento por aluno, todos seguem no dia geral.
    studentsResult = (await admin
      .from("students")
      .select("id, full_name, phone, coach_id, profile_id, active, monthly_fee, paused_at, billing_resume_month")
      .eq("active", true)) as typeof studentsResult;
  }
  if (studentsResult.error) {
    studentsResult = (await admin
      .from("students")
      .select("id, full_name, phone, coach_id, profile_id, active, monthly_fee")
      .eq("active", true)) as typeof studentsResult;
  }
  if (studentsResult.error) {
    return { ...base, message: studentsResult.error.message };
  }
  const students: BillingNoticeStudent[] = ((studentsResult.data || []) as StudentRow[]).map(
    (row) => ({
      id: row.id,
      fullName: row.full_name,
      phone: row.phone,
      coachId: row.coach_id,
      profileId: row.profile_id,
      active: row.active,
      monthlyFee: row.monthly_fee == null ? null : Number(row.monthly_fee),
      pausedAt: row.paused_at ?? null,
      billingResumeMonth: row.billing_resume_month ?? null,
      billingDueDay: row.billing_due_day ?? null,
    }),
  );
  if (!students.length) return base;

  // Pagamentos do ciclo. paid_reported_at vem do SQL dos avisos; sem
  // ele, o aviso não sai (setupMissing) em vez de cobrar quem já
  // avisou que pagou.
  const referenceMonths = [
    ...new Set(
      students.map(
        (student) =>
          studentBillingCycleState(settings, student.billingDueDay, todayISO, false).referenceMonth,
      ),
    ),
  ];
  const paymentsResult = await admin
    .from("payments")
    .select("student_id, reference_month, status, amount_brl, paid_reported_at")
    .in("reference_month", referenceMonths)
    .in("student_id", students.map((student) => student.id));
  if (paymentsResult.error) {
    if (isBillingNoticeSetupMissing(paymentsResult.error)) {
      return {
        ...base,
        configured: false,
        setupMissing: true,
        message: BILLING_NOTICE_SETUP_MESSAGE,
      };
    }
    return { ...base, message: paymentsResult.error.message };
  }
  const payments: BillingNoticePayment[] = (paymentsResult.data || []).map((row) => ({
    studentId: row.student_id,
    referenceMonth: row.reference_month,
    status: row.status,
    amountBrl: row.amount_brl == null ? null : Number(row.amount_brl),
    paidReportedAt: row.paid_reported_at ?? null,
  }));

  // Reserva para "Já paguei" de antes do SQL: o alerta antigo em
  // Alertas cita o mês de referência. Se Jefferson apagou o alerta e
  // o paid_reported_at não existe, o aviso pode sair — por isso o
  // gatilho do SQL grava o paid_reported_at daqui para frente.
  const reportedStudentIds = new Set<string>();
  const alertsResult = await admin
    .from("coach_notifications")
    .select("student_id, message, created_at")
    .eq("kind", "pagamento")
    .in("student_id", students.map((student) => student.id));
  if (!alertsResult.error) {
    const cycleByStudent = new Map(
      students.map((student) => [
        student.id,
        studentBillingCycleState(settings, student.billingDueDay, todayISO, false),
      ]),
    );
    for (const alert of alertsResult.data || []) {
      const studentCycle = alert.student_id ? cycleByStudent.get(alert.student_id) : undefined;
      if (
        alert.student_id &&
        studentCycle &&
        paymentReportedAlertMatches(String(alert.message || ""), studentCycle.dueDate)
      ) {
        reportedStudentIds.add(alert.student_id);
      }
    }
  }

  const recipients = billingNoticeRecipients({
    settings,
    todayISO,
    dueDate: cycle.dueDate,
    referenceMonth: cycle.referenceMonth,
    students,
    payments,
    reportedStudentIds,
  });
  base.due = recipients.length;
  const fetchFn = options.fetchFn ?? fetch;

  for (const recipient of recipients) {
    const { student, amountBrl, kind } = recipient;
    const textInput = {
      kind,
      studentName: student.fullName,
      amountBrl,
      dueDate: recipient.dueDate,
      todayISO,
    };
    // Reivindica antes de enviar: unique (aluno, mês, tipo) é a trava
    // contra cron duplicado ou em dois lugares.
    const { data: claim, error: claimError } = await admin
      .from("billing_notices")
      .insert({
        student_id: student.id,
        coach_id: student.coachId,
        reference_month: recipient.referenceMonth,
        kind,
        channel: "app" as BillingNoticeChannel,
        status: "enviando",
      })
      .select("id")
      .single();
    let claimId = claim?.id as string | undefined;
    if (claimError) {
      if (claimError.code === "23505") {
        // Já reivindicado. Se a tentativa anterior falhou de verdade,
        // esta rodada tenta de novo reaproveitando o registro; se já
        // saiu (ou está saindo), não duplica.
        const { data: existing } = await admin
          .from("billing_notices")
          .select("id, status")
          .eq("student_id", student.id)
          .eq("reference_month", recipient.referenceMonth)
          .eq("kind", kind)
          .maybeSingle();
        if (!existing || existing.status !== "falhou") {
          base.already += 1;
          continue;
        }
        const { data: retried } = await admin
          .from("billing_notices")
          .update({ status: "enviando", error: null })
          .eq("id", existing.id)
          .eq("status", "falhou")
          .select("id");
        if (!retried?.length) {
          base.already += 1;
          continue;
        }
        claimId = existing.id;
      } else {
        if (isBillingNoticeSetupMissing(claimError)) {
          return {
            ...base,
            configured: false,
            setupMissing: true,
            message: BILLING_NOTICE_SETUP_MESSAGE,
          };
        }
        base.failed += 1;
        base.message = claimError.message;
        continue;
      }
    }

    const finish = async (patch: Record<string, unknown>) => {
      await admin.from("billing_notices").update(patch).eq("id", claimId);
    };

    // WhatsApp principal quando conectado; app como reserva.
    const phone = whatsapp ? normalizeWhatsAppPhone(student.phone) : null;
    let whatsappError: string | undefined;
    if (whatsapp && phone) {
      const sent = await sendWhatsAppTemplate(
        whatsapp,
        whatsappTemplatePayload(whatsapp, { ...textInput, phone }),
        fetchFn,
      );
      if (sent.ok) {
        await finish({
          channel: "whatsapp",
          status: "enviado",
          provider_id: sent.providerId || null,
          sent_at: new Date().toISOString(),
        });
        base.sentWhatsApp += 1;
        continue;
      }
      whatsappError = sent.error;
    } else if (whatsapp && !phone) {
      whatsappError = "Telefone do cadastro sem DDD válido para o WhatsApp.";
    }

    const { data: message, error: messageError } = await admin
      .from("messages")
      .insert({
        student_id: student.id,
        coach_id: student.coachId,
        sender_role: "coach",
        sender_profile_id: student.coachId,
        body: billingNoticeText(textInput),
      })
      .select("id")
      .single();
    if (messageError) {
      await finish({
        channel: "app",
        status: "falhou",
        error: [whatsappError, messageError.message].filter(Boolean).join(" · "),
      });
      base.failed += 1;
      continue;
    }
    await finish({
      channel: "app",
      status: "enviado",
      message_id: message.id,
      error: whatsappError || null,
      sent_at: new Date().toISOString(),
    });
    base.sentApp += 1;

    if (student.profileId) {
      const push = await dispatchBillingNoticePush(
        {
          studentProfileId: student.profileId,
          kind,
          dedupeKey: billingNoticeDedupeKey(student.id, recipient.referenceMonth, kind),
        },
        admin,
        fetchFn,
      );
      base.pushSent += push.sent;
    }
  }

  return base;
}
