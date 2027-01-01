/**
 * Configuração da cobrança da mensalidade.
 *
 * Jefferson definiu em 2026-12-16: as mensalidades ficam ativas a partir de
 * janeiro de 2027, sem ele precisar gerar cobrança antes disso, e ele quer
 * um campo para trocar a data da cobrança. Por isso existem dois ajustes
 * salvos no banco (tabela billing_settings), editáveis em Pagamentos:
 *
 * - billingStartDate: data a partir da qual a cobrança fica ativa
 *   (padrão 01/01/2027). Antes dela ninguém é cobrado, não há atraso e
 *   ninguém é bloqueado por mensalidade (bloqueio manual continua valendo).
 * - dueDay: dia do vencimento de cada mês (padrão 10, aceita 1–28).
 *
 * Avisos ao aluno (pedido de Jefferson em 2026-12-23): no dia do
 * vencimento e aos 10 dias de atraso; bloqueio 15 dias depois do
 * vencimento. Com o padrão (dia 10): avisos dias 10 e 20, bloqueio
 * dia 25. Quem já pagou ou informou que pagou não recebe aviso.
 *
 * Sem a tabela no banco (SQL ainda não executado), vale o padrão
 * janeiro/2027 + dia 10, para o app já se comportar certo.
 *
 * Vencimento por aluno (pedido de Jefferson em 2027-01-01): o campo
 * de Pagamentos troca o dia de todos; quem tem dia próprio salvo no
 * cadastro (students.billing_due_day, 1–28) vence nesse dia, com
 * avisos e bloqueio acompanhando. Sem dia próprio (null), vale o dia
 * geral. Trocar o dia geral não muda quem tem dia próprio.
 */

import { isBillingExemptForMonth } from "./pause";

export interface BillingSettings {
  /** Data ISO (AAAA-MM-DD) a partir da qual a cobrança fica ativa. */
  billingStartDate: string;
  /** Dia do vencimento de cada mês, de 1 a 28. */
  dueDay: number;
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  billingStartDate: "2027-01-01",
  dueDay: 10,
};

export type BillingAction =
  | "nenhuma"
  | "lembrete-antecipado"
  | "vencimento"
  | "atraso-3"
  | "atraso-7"
  | "ultimo-aviso"
  | "bloquear";

export interface BillingCycleState {
  /** A cobrança já está ativa (hoje chegou na data de início)? */
  active: boolean;
  /** Vencimento do ciclo atual (ou do primeiro ciclo, se ainda não começou). */
  dueDate: string;
  /** Data do bloqueio por falta de pagamento deste ciclo (vencimento + 15 dias). */
  blockDate: string;
  /** Mês de referência do ciclo, AAAA-MM-01 (chave da tabela payments). */
  referenceMonth: string;
  status: "pago" | "pendente" | "atrasado" | "bloqueado";
  blocked: boolean;
  action: BillingAction;
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseISODate(iso: string): { year: number; month: number; day: number } | null {
  if (!ISO_DATE.test(iso || "")) return null;
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function toISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const parsed = parseISODate(iso)!;
  return toISODate(new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days)));
}

function diffDays(fromISO: string, toISO: string): number {
  const from = parseISODate(fromISO)!;
  const to = parseISODate(toISO)!;
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86_400_000,
  );
}

/** Aceita o que vier do banco/formulário e cai para o padrão no que não servir. */
export function normalizeBillingSettings(input?: {
  billingStartDate?: unknown;
  dueDay?: unknown;
  billing_start_date?: unknown;
  due_day?: unknown;
} | null): BillingSettings {
  const startRaw = input?.billingStartDate ?? input?.billing_start_date;
  const start = typeof startRaw === "string" ? startRaw.slice(0, 10) : "";
  const dueRaw = Number(input?.dueDay ?? input?.due_day);
  return {
    billingStartDate: parseISODate(start) ? start : DEFAULT_BILLING_SETTINGS.billingStartDate,
    dueDay:
      Number.isInteger(dueRaw) && dueRaw >= 1 && dueRaw <= 28
        ? dueRaw
        : DEFAULT_BILLING_SETTINGS.dueDay,
  };
}

/** Valida o formulário do treinador; devolve erro em português ou as configurações. */
export function validateBillingSettings(input: {
  billingStartDate: string;
  dueDay: string;
}): { settings?: BillingSettings; error?: string } {
  const start = (input.billingStartDate || "").trim();
  if (!parseISODate(start)) {
    return { error: "Informe a data a partir da qual a cobrança fica ativa." };
  }
  const dueDay = Number(input.dueDay);
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) {
    return { error: "O dia do vencimento precisa ser um número de 1 a 28." };
  }
  return { settings: { billingStartDate: start, dueDay } };
}

/** Dia próprio do aluno vindo do banco/formulário: 1–28 ou null (usa o geral). */
export function normalizeStudentDueDay(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const day = Number(value);
  return Number.isInteger(day) && day >= 1 && day <= 28 ? day : null;
}

/** Valida o campo "Vencimento deste aluno (dia)"; vazio volta ao dia geral. */
export function validateStudentDueDay(text: string): { dueDay?: number | null; error?: string } {
  const clean = (text || "").trim();
  if (!clean) return { dueDay: null };
  const day = Number(clean);
  if (!Number.isInteger(day) || day < 1 || day > 28) {
    return { error: "O vencimento deste aluno precisa ser um dia de 1 a 28, ou deixe vazio para usar o dia geral." };
  }
  return { dueDay: day };
}

/** Configurações que valem para um aluno: dia próprio manda, senão o geral. */
export function studentBillingSettings(
  settings: BillingSettings,
  studentDueDay: unknown,
): BillingSettings {
  const own = normalizeStudentDueDay(studentDueDay);
  return own ? { ...settings, dueDay: own } : settings;
}

export function isBillingActive(settings: BillingSettings, todayISO: string): boolean {
  return todayISO >= settings.billingStartDate;
}

/**
 * Primeiro vencimento da cobrança: o primeiro dia de vencimento que cai na
 * data de início ou depois dela. Começando em 01/01/2027 com vencimento
 * dia 10, o primeiro vencimento é 10/01/2027. Se ele começar depois do dia
 * do vencimento (ex.: 15/01), o primeiro vencimento é o do mês seguinte,
 * para ninguém nascer atrasado.
 */
export function firstDueDate(settings: BillingSettings): string {
  const start = parseISODate(settings.billingStartDate)!;
  const sameMonth = `${start.year}-${String(start.month).padStart(2, "0")}-${String(settings.dueDay).padStart(2, "0")}`;
  if (sameMonth >= settings.billingStartDate) return sameMonth;
  const next = new Date(Date.UTC(start.year, start.month, settings.dueDay));
  return toISODate(next);
}

function dueDateMonthsAfter(firstDue: string, months: number, dueDay: number): string {
  const parsed = parseISODate(firstDue)!;
  return toISODate(new Date(Date.UTC(parsed.year, parsed.month - 1 + months, dueDay)));
}

/**
 * Vencimento do ciclo que vale hoje. Cada ciclo vai de 5 dias antes do
 * vencimento (lembrete) até 5 dias antes do vencimento seguinte. Antes do
 * primeiro ciclo, vale o primeiro vencimento.
 */
export function currentDueDate(settings: BillingSettings, todayISO: string): string {
  const first = firstDueDate(settings);
  if (todayISO < addDays(first, -5)) return first;
  let months = 0;
  // Avança mês a mês até o ciclo que contém hoje (poucas voltas no uso real).
  while (todayISO >= addDays(dueDateMonthsAfter(first, months + 1, settings.dueDay), -5)) {
    months += 1;
    if (months > 600) break;
  }
  return dueDateMonthsAfter(first, months, settings.dueDay);
}

/** Datas da régua de um ciclo: lembrete, vencimento, avisos e bloqueio. */
export function billingScheduleDates(dueDate: string): {
  reminder: string;
  due: string;
  overdue3: string;
  overdue7: string;
  overdue10: string;
  lastWarning: string;
  block: string;
} {
  return {
    reminder: addDays(dueDate, -5),
    due: dueDate,
    overdue3: addDays(dueDate, 3),
    overdue7: addDays(dueDate, 7),
    overdue10: addDays(dueDate, 10),
    lastWarning: addDays(dueDate, 14),
    block: addDays(dueDate, 15),
  };
}

const MONTH_NAMES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** "janeiro de 2027" a partir da data de início configurada. */
export function billingStartLabel(settings: BillingSettings): string {
  const start = parseISODate(settings.billingStartDate)!;
  return `${MONTH_NAMES[start.month - 1]} de ${start.year}`;
}

/** "01/01/2027" para mostrar a data configurada. */
export function formatBillingDate(iso: string): string {
  const parsed = parseISODate(iso);
  if (!parsed) return iso;
  return `${String(parsed.day).padStart(2, "0")}/${String(parsed.month).padStart(2, "0")}/${parsed.year}`;
}

/** "05/01" para a lista da régua. */
export function formatBillingDayMonth(iso: string): string {
  const parsed = parseISODate(iso);
  if (!parsed) return iso;
  return `${String(parsed.day).padStart(2, "0")}/${String(parsed.month).padStart(2, "0")}`;
}

/** "janeiro de 2027" a partir de um vencimento (mês de referência do Pix). */
export function billingReferenceLabel(dueDate: string): string {
  const parsed = parseISODate(dueDate)!;
  return `${MONTH_NAMES[parsed.month - 1]} de ${parsed.year}`;
}

/**
 * Estado da mensalidade hoje. Antes da data de início: nada a cobrar, sem
 * atraso e sem bloqueio. Depois: pendente até o vencimento, atrasado até
 * 15 dias depois e bloqueado a partir daí, se não pagou.
 */
export function billingCycleState(
  settings: BillingSettings,
  todayISO: string,
  paid: boolean,
): BillingCycleState {
  const dueDate = currentDueDate(settings, todayISO);
  const schedule = billingScheduleDates(dueDate);
  const referenceMonth = `${dueDate.slice(0, 7)}-01`;
  const base = { dueDate, blockDate: schedule.block, referenceMonth };

  if (!isBillingActive(settings, todayISO)) {
    return {
      ...base,
      active: false,
      status: "pendente",
      blocked: false,
      action: "nenhuma",
      label: `Mensalidade começa em ${billingStartLabel(settings)}`,
    };
  }
  if (paid) {
    return { ...base, active: true, status: "pago", blocked: false, action: "nenhuma", label: "Mensalidade paga" };
  }

  const offset = diffDays(dueDate, todayISO);
  const action: BillingAction =
    offset >= 15 ? "bloquear"
    : offset === 14 ? "ultimo-aviso"
    : offset === 7 ? "atraso-7"
    : offset === 3 ? "atraso-3"
    : offset === 0 ? "vencimento"
    : offset === -5 ? "lembrete-antecipado"
    : "nenhuma";

  if (offset >= 15) {
    return {
      ...base, active: true, status: "bloqueado", blocked: true, action,
      label: "Acesso bloqueado — pague para liberar",
    };
  }
  if (offset > 0) {
    return {
      ...base, active: true, status: "atrasado", blocked: false, action,
      label: `Em atraso — bloqueio em ${formatBillingDayMonth(schedule.block)}`,
    };
  }
  return {
    ...base, active: true, status: "pendente", blocked: false, action,
    label: `Vence dia ${settings.dueDay}`,
  };
}

/** Estado da mensalidade de um aluno, já com o dia próprio dele (se tiver). */
export function studentBillingCycleState(
  settings: BillingSettings,
  studentDueDay: unknown,
  todayISO: string,
  paid: boolean,
): BillingCycleState {
  return billingCycleState(studentBillingSettings(settings, studentDueDay), todayISO, paid);
}

export const STUDENT_DUE_DAY_SETUP_MESSAGE =
  "Para salvar o vencimento deste aluno de verdade, execute uma vez o SQL " +
  "yesplay-vencimento-por-aluno.sql no editor SQL do Supabase e confirme o Success. " +
  "Até lá, todos seguem vencendo no dia geral de Pagamentos.";

export function isStudentDueDaySetupMissing(
  error: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!error) return false;
  const message = String(error.message || "").toLowerCase();
  return message.includes("billing_due_day");
}

/**
 * Lê as configurações salvas no Supabase. Tabela ainda não criada (SQL não
 * executado) ou qualquer erro: devolve o padrão e available=false, sem
 * quebrar o app — a cobrança já nasce ativa só em janeiro de 2027.
 */
export async function loadBillingSettings(
  supabase: { from: (table: string) => any } | null | undefined,
): Promise<{ settings: BillingSettings; available: boolean }> {
  if (!supabase) return { settings: DEFAULT_BILLING_SETTINGS, available: false };
  try {
    const { data, error } = await supabase
      .from("billing_settings")
      .select("billing_start_date, due_day")
      .eq("id", 1)
      .maybeSingle();
    if (error) return { settings: DEFAULT_BILLING_SETTINGS, available: false };
    return { settings: normalizeBillingSettings(data), available: true };
  } catch {
    return { settings: DEFAULT_BILLING_SETTINGS, available: false };
  }
}

/**
 * Linhas de mensalidade do ciclo para criar no banco (tabela payments).
 * Sem a linha do mês, o cron não tinha o que marcar como atrasado/bloqueado
 * e quem não pagou ficava "pendente" para sempre, sem bloqueio no dia 25.
 * O cron cria uma linha por aluno ativo a cada ciclo com upsert ignorando
 * duplicadas (unique student_id + reference_month): linha já paga nunca é
 * sobrescrita e rodar o cron duas vezes não duplica cobrança.
 */
export function monthlyPaymentRows(
  students: {
    id: string;
    monthly_fee?: number | string | null;
    paused_at?: string | null;
    billing_resume_month?: string | null;
  }[],
  cycle: Pick<BillingCycleState, "referenceMonth" | "dueDate">,
): { student_id: string; reference_month: string; amount_brl: number; due_date: string; status: "pending" }[] {
  // Aluno pausado não recebe mensalidade nova, e quem reativou só volta
  // a ser cobrado no mês seguinte ao da volta.
  return students
    .filter(
      (student) =>
        !isBillingExemptForMonth(
          { pausedAt: student.paused_at, billingResumeMonth: student.billing_resume_month },
          cycle.referenceMonth,
        ),
    )
    .map((student) => {
      const fee = Number(student.monthly_fee);
      return {
        student_id: student.id,
        reference_month: cycle.referenceMonth,
        amount_brl: fee > 0 ? fee : 85,
        due_date: cycle.dueDate,
        status: "pending" as const,
      };
    });
}

/**
 * Linhas do ciclo com o vencimento de cada aluno: quem tem dia próprio
 * nasce com esse vencimento (e o mês de referência dele, que pode
 * diferir do geral perto da virada do mês); quem não tem, segue o dia
 * geral. Pausado/mês da volta fora, pela referência do próprio aluno.
 */
export function monthlyPaymentRowsForCycle(
  students: {
    id: string;
    monthly_fee?: number | string | null;
    paused_at?: string | null;
    billing_resume_month?: string | null;
    billing_due_day?: number | string | null;
  }[],
  settings: BillingSettings,
  todayISO: string,
): { student_id: string; reference_month: string; amount_brl: number; due_date: string; status: "pending" }[] {
  if (!isBillingActive(settings, todayISO)) return [];
  const rows: ReturnType<typeof monthlyPaymentRowsForCycle> = [];
  for (const student of students) {
    const cycle = studentBillingCycleState(settings, student.billing_due_day, todayISO, false);
    if (
      isBillingExemptForMonth(
        { pausedAt: student.paused_at, billingResumeMonth: student.billing_resume_month },
        cycle.referenceMonth,
      )
    ) {
      continue;
    }
    const fee = Number(student.monthly_fee);
    rows.push({
      student_id: student.id,
      reference_month: cycle.referenceMonth,
      amount_brl: fee > 0 ? fee : 85,
      due_date: cycle.dueDate,
      status: "pending" as const,
    });
  }
  return rows;
}
