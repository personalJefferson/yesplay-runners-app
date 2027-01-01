/**
 * Régua de avisos da mensalidade, pedida por Jefferson em 2026-12-23.
 *
 * Dois avisos por ciclo, para aluno ativo que ainda não pagou:
 * - no dia do vencimento (padrão dia 10), de manhã;
 * - aos 10 dias de atraso, avisando que o acesso bloqueia 5 dias
 *   depois (bloqueio continua 15 dias após o vencimento).
 *
 * Quem já pagou — inclusive pagamento antecipado que Jefferson marcou
 * como pago em Pagamentos — não recebe nada. Quem tocou "Já paguei" e
 * aguarda ele conferir também não recebe: não se cobra quem já avisou
 * que pagou. Aluno pausado (ou no mês da volta) não recebe. Se marcar
 * como pago depois do primeiro aviso, o segundo não sai, porque a
 * elegibilidade é conferida de novo a cada rodada da régua.
 *
 * Canais: com o WhatsApp oficial conectado (credenciais na Cloudflare
 * e modelos aprovados na Meta), o WhatsApp é o canal principal e o
 * aviso sai só por ele naquele dia. Sem WhatsApp, ou se o envio por
 * ele falhar, o aviso sai pelo app: mensagem na conversa do aluno
 * (Mensagens) + push quando ativado. Nunca os dois canais no mesmo
 * dia para o mesmo aluno. Um aviso de cada tipo por aluno por mês,
 * garantido pela tabela billing_notices (unique aluno + mês + tipo),
 * mesmo se a régua rodar duas vezes ou em dois lugares.
 *
 * Se a régua diária falhar bem no dia, o aviso sai na rodada seguinte
 * dentro da janela (vencimento até 9 dias depois; atraso-10 até a
 * véspera do bloqueio), com o texto ajustado — nunca os dois tipos
 * no mesmo dia: vale o mais recente.
 */

import {
  billingReferenceLabel,
  formatBillingDayMonth,
  isBillingActive,
  studentBillingCycleState,
  type BillingSettings,
} from "./billing";
import { isBillingExemptForMonth } from "./pause";

export type BillingNoticeKind = "vencimento" | "atraso-10";
export type BillingNoticeChannel = "app" | "whatsapp";

export interface BillingNoticeStudent {
  id: string;
  fullName: string;
  phone?: string | null;
  coachId: string;
  profileId?: string | null;
  active: boolean;
  pausedAt?: string | null;
  billingResumeMonth?: string | null;
  monthlyFee?: number | null;
  /** Dia próprio de vencimento (1–28); null/ausente usa o dia geral. */
  billingDueDay?: number | null;
}

export interface BillingNoticePayment {
  studentId: string;
  /** Mês de referência da linha; casa com o ciclo do próprio aluno. */
  referenceMonth?: string;
  status: string; // pending | paid | overdue | blocked | cancelled
  amountBrl?: number | null;
  /** Aluno tocou "Já paguei" e aguarda Jefferson conferir/liberar. */
  paidReportedAt?: string | null;
}

function parseISODate(iso: string): { year: number; month: number; day: number } {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return { year, month, day };
}

function diffDays(fromISO: string, toISO: string): number {
  const from = parseISODate(fromISO);
  const to = parseISODate(toISO);
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) /
      86_400_000,
  );
}

function addDays(iso: string, days: number): string {
  const { year, month, day } = parseISODate(iso);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Qual aviso cabe hoje para um vencimento. Antes do vencimento e a
 * partir do bloqueio (15 dias) não sai aviso novo desta régua.
 */
export function billingNoticeKindForToday(
  dueDate: string,
  todayISO: string,
): BillingNoticeKind | null {
  const offset = diffDays(dueDate, todayISO);
  if (offset < 0 || offset >= 15) return null;
  return offset >= 10 ? "atraso-10" : "vencimento";
}

/** Dias entre hoje e o bloqueio (vencimento + 15), para o segundo aviso. */
export function daysUntilBlock(dueDate: string, todayISO: string): number {
  return Math.max(0, diffDays(todayISO, addDays(dueDate, 15)));
}

export function firstName(fullName: string): string {
  return (fullName || "").trim().split(/\s+/)[0] || fullName;
}

export function formatBRLValue(amount: number): string {
  return amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export interface BillingNoticeTextInput {
  kind: BillingNoticeKind;
  studentName: string;
  amountBrl: number;
  dueDate: string;
  todayISO: string;
}

/**
 * Texto do aviso no app (Mensagens). No dia exato fala "vence hoje" /
 * "10 dias de atraso"; se a régua atrasou, o texto se ajusta à data
 * real em vez de mentir o dia.
 */
export function billingNoticeText(input: BillingNoticeTextInput): string {
  const name = firstName(input.studentName);
  const amount = formatBRLValue(input.amountBrl);
  const dueLabel = formatBillingDayMonth(input.dueDate);
  const offset = diffDays(input.dueDate, input.todayISO);
  if (input.kind === "vencimento") {
    const when = offset === 0 ? "vence hoje" : `venceu em ${dueLabel}`;
    return (
      `Bom dia, ${name}! Sua mensalidade com a YesPlay Runners (${amount}) ${when}. ` +
      `Não fique sem conseguir acessar seus treinos: entre no app, na aba Mensalidade, ` +
      `efetue o pagamento pelo Pix e clique em "Já paguei, avisar o treinador". ` +
      `Se já pagou, desconsidere — assim que eu conferir, marco como pago aqui.`
    );
  }
  const blockDate = addDays(input.dueDate, 15);
  const remaining = daysUntilBlock(input.dueDate, input.todayISO);
  const remainingLabel =
    remaining === 1 ? "amanhã" : `em ${remaining} dias (${formatBillingDayMonth(blockDate)})`;
  return (
    `Olá, ${name}! Sua mensalidade com a YesPlay Runners (${amount}) está em atraso ` +
    `(venceu em ${dueLabel}). Seu acesso ao app vai ser bloqueado ${remainingLabel}. ` +
    `Pague pelo Pix na aba Mensalidade do app e clique em "Já paguei, avisar o treinador" ` +
    `para continuar acessando e olhando sua planilha de treinos. ` +
    `Se já pagou, desconsidere — assim que eu conferir, marco como pago aqui.`
  );
}

/**
 * Quem recebe o aviso de hoje. Pagamento antecipado marcado como pago,
 * "Já paguei" aguardando conferência, pausa e mês da volta ficam fora.
 * Sem linha de pagamento do mês, vale o valor do cadastro e o aluno
 * recebe (a régua cria a linha antes de avisar).
 */
export function billingNoticeRecipients(input: {
  settings: BillingSettings;
  todayISO: string;
  /** Vencimento/mês do dia geral (referência; cada aluno usa o seu ciclo). */
  dueDate: string;
  referenceMonth: string;
  students: BillingNoticeStudent[];
  payments: BillingNoticePayment[];
  /** Alunos que avisaram "Já paguei" por alerta antigo, sem paid_reported_at. */
  reportedStudentIds?: ReadonlySet<string>;
}): {
  kind: BillingNoticeKind;
  student: BillingNoticeStudent;
  amountBrl: number;
  dueDate: string;
  referenceMonth: string;
}[] {
  if (!isBillingActive(input.settings, input.todayISO)) return [];
  const recipients: ReturnType<typeof billingNoticeRecipients> = [];
  for (const student of input.students) {
    if (!student.active) continue;
    // O ciclo é do aluno: dia próprio manda no vencimento, no aviso
    // (vencimento e +10) e no mês de referência dele.
    const cycle = studentBillingCycleState(input.settings, student.billingDueDay, input.todayISO, false);
    const kind = billingNoticeKindForToday(cycle.dueDate, input.todayISO);
    if (!kind) continue;
    if (
      isBillingExemptForMonth(
        { pausedAt: student.pausedAt, billingResumeMonth: student.billingResumeMonth },
        cycle.referenceMonth,
      )
    ) {
      continue;
    }
    const payment = input.payments.find(
      (item) =>
        item.studentId === student.id &&
        (!item.referenceMonth || item.referenceMonth === cycle.referenceMonth),
    );
    if (payment?.status === "paid" || payment?.status === "cancelled") continue;
    if (payment?.paidReportedAt) continue;
    if (input.reportedStudentIds?.has(student.id)) continue;
    const amount = Number(payment?.amountBrl ?? student.monthlyFee);
    recipients.push({
      kind,
      student,
      amountBrl: amount > 0 ? amount : 85,
      dueDate: cycle.dueDate,
      referenceMonth: cycle.referenceMonth,
    });
  }
  return recipients;
}

/** Chave anti-duplicação de um aviso (aluno + mês + tipo). */
export function billingNoticeDedupeKey(
  studentId: string,
  referenceMonth: string,
  kind: BillingNoticeKind,
): string {
  return `mensalidade-aviso:${studentId}:${referenceMonth}:${kind}`;
}

export const BILLING_NOTICE_SETUP_MESSAGE =
  "Os avisos automáticos de mensalidade ainda não foram ativados no banco. " +
  "Execute uma vez o SQL yesplay-avisos-mensalidade.sql no editor SQL do Supabase " +
  "e confirme o Success. Até lá, nenhum aviso automático sai.";

export function isBillingNoticeSetupMissing(
  error: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!error) return false;
  const message = String(error.message || "").toLowerCase();
  return (
    message.includes("billing_notices") ||
    message.includes("paid_reported_at") ||
    (error.code === "42P01" && message.includes("billing"))
  );
}

// ---------------------------------------------------------------------------
// WhatsApp oficial (Cloud API da Meta)
// ---------------------------------------------------------------------------

export interface WhatsAppBillingConfig {
  accessToken: string;
  phoneNumberId: string;
  templateDue: string;
  templateOverdue: string;
  language: string;
}

export const DEFAULT_WHATSAPP_TEMPLATE_DUE = "yesplay_mensalidade_vencimento";
export const DEFAULT_WHATSAPP_TEMPLATE_OVERDUE = "yesplay_mensalidade_atraso";

/**
 * Configuração do WhatsApp a partir das variáveis de ambiente da
 * Cloudflare. Sem token ou sem ID do número, devolve null e o aviso
 * sai só pelo app, sem erro para ninguém. Os nomes dos modelos são
 * configuráveis para casar com os aprovados na Meta.
 */
export function whatsappBillingConfig(
  env: Record<string, string | undefined> = process.env,
): WhatsAppBillingConfig | null {
  const accessToken = (env.WHATSAPP_ACCESS_TOKEN || "").trim();
  const phoneNumberId = (env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  if (!accessToken || !phoneNumberId) return null;
  return {
    accessToken,
    phoneNumberId,
    templateDue: (env.WHATSAPP_TEMPLATE_BILLING_DUE || "").trim() || DEFAULT_WHATSAPP_TEMPLATE_DUE,
    templateOverdue:
      (env.WHATSAPP_TEMPLATE_BILLING_OVERDUE || "").trim() || DEFAULT_WHATSAPP_TEMPLATE_OVERDUE,
    language: (env.WHATSAPP_TEMPLATE_LANGUAGE || "").trim() || "pt_BR",
  };
}

export function whatsappConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return whatsappBillingConfig(env) !== null;
}

/**
 * Telefone do cadastro no formato que a Meta espera (DDI + DDD +
 * número, só dígitos). Cadastro brasileiro sem DDI ganha o 55.
 * Devolve null quando não dá para montar um número válido.
 */
export function normalizeWhatsAppPhone(phone: string | null | undefined): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 12 || digits.length === 13) {
    return digits.startsWith("55") ? digits : null;
  }
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return null;
}

/**
 * Parâmetros do modelo de utilidade, na ordem {{1}} {{2}} {{3}}:
 * - vencimento: primeiro nome, valor, data do vencimento (dd/mm);
 * - atraso-10: primeiro nome, valor, data do bloqueio (dd/mm).
 * Os textos dos modelos para cadastrar na Meta estão no relatório de
 * entrega e em docs/CHECKLIST_PUBLICACAO.md.
 */
export function whatsappTemplateParameters(input: BillingNoticeTextInput): string[] {
  const date =
    input.kind === "vencimento"
      ? formatBillingDayMonth(input.dueDate)
      : formatBillingDayMonth(addDays(input.dueDate, 15));
  return [firstName(input.studentName), formatBRLValue(input.amountBrl), date];
}

export function whatsappTemplatePayload(
  config: WhatsAppBillingConfig,
  input: BillingNoticeTextInput & { phone: string },
): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.phone,
    type: "template",
    template: {
      name: input.kind === "vencimento" ? config.templateDue : config.templateOverdue,
      language: { code: config.language },
      components: [
        {
          type: "body",
          parameters: whatsappTemplateParameters(input).map((text) => ({
            type: "text",
            text,
          })),
        },
      ],
    },
  };
}

/** Rótulo curto do aviso para Jefferson conferir em Pagamentos. */
export function billingNoticeLabel(kind: BillingNoticeKind, channel: BillingNoticeChannel): string {
  const what = kind === "vencimento" ? "Aviso de vencimento" : "Aviso de atraso (10 dias)";
  const where = channel === "whatsapp" ? "pelo WhatsApp" : "pelo app";
  return `${what} ${where}`;
}

/** Referência do ciclo para casar com o alerta antigo de "Já paguei". */
export function paymentReportedAlertMatches(
  message: string,
  dueDate: string,
): boolean {
  return message.includes(billingReferenceLabel(dueDate));
}
