import { describe, expect, it } from "vitest";
import { DEFAULT_BILLING_SETTINGS } from "./billing";
import {
  billingNoticeKindForToday,
  billingNoticeRecipients,
  billingNoticeText,
  normalizeWhatsAppPhone,
  whatsappBillingConfig,
  whatsappTemplatePayload,
  type BillingNoticeStudent,
} from "./billingNotices";
import { ensureBillingNotices } from "./billingNoticesServer";

process.env.SUPABASE_SERVICE_ROLE_KEY = "segredo-de-teste";

const student = (over: Partial<BillingNoticeStudent> = {}): BillingNoticeStudent => ({
  id: "aluna-1",
  fullName: "Ana Paula Silva",
  phone: "51 99999-0001",
  coachId: "treinador-1",
  profileId: "perfil-ana",
  active: true,
  monthlyFee: 85,
  ...over,
});

const recipients = (over: Parameters<typeof billingNoticeRecipients>[0]) =>
  billingNoticeRecipients(over);

describe("régua de avisos de mensalidade (lógica)", () => {
  it("aviso no vencimento e aos 10 dias; nada antes, nada no bloqueio", () => {
    expect(billingNoticeKindForToday("2027-01-10", "2027-01-09")).toBeNull();
    expect(billingNoticeKindForToday("2027-01-10", "2027-01-10")).toBe("vencimento");
    expect(billingNoticeKindForToday("2027-01-10", "2027-01-19")).toBe("vencimento");
    expect(billingNoticeKindForToday("2027-01-10", "2027-01-20")).toBe("atraso-10");
    expect(billingNoticeKindForToday("2027-01-10", "2027-01-24")).toBe("atraso-10");
    expect(billingNoticeKindForToday("2027-01-10", "2027-01-25")).toBeNull();
  });

  it("dezembro de 2026 não avisa ninguém", () => {
    expect(
      recipients({
        settings: DEFAULT_BILLING_SETTINGS,
        todayISO: "2026-12-23",
        dueDate: "2027-01-10",
        referenceMonth: "2027-01-01",
        students: [student()],
        payments: [],
      }),
    ).toEqual([]);
  });

  it("quem pagou antes não recebe; quem não pagou recebe no vencimento", () => {
    const base = {
      settings: DEFAULT_BILLING_SETTINGS,
      todayISO: "2027-01-10",
      dueDate: "2027-01-10",
      referenceMonth: "2027-01-01",
      students: [student(), student({ id: "aluno-2", fullName: "Bruno Reis" })],
    };
    const result = recipients({
      ...base,
      payments: [
        { studentId: "aluna-1", status: "paid", amountBrl: 85 },
        { studentId: "aluno-2", status: "pending", amountBrl: 90 },
      ],
    });
    expect(result).toHaveLength(1);
    expect(result[0].student.id).toBe("aluno-2");
    expect(result[0].kind).toBe("vencimento");
    expect(result[0].amountBrl).toBe(90);
  });

  it("aos 10 dias só avisa quem continua sem pagar; pago depois do 1º aviso fica fora", () => {
    const result = recipients({
      settings: DEFAULT_BILLING_SETTINGS,
      todayISO: "2027-01-20",
      dueDate: "2027-01-10",
      referenceMonth: "2027-01-01",
      students: [student(), student({ id: "aluno-2", fullName: "Bruno Reis" })],
      payments: [
        { studentId: "aluna-1", status: "paid", amountBrl: 85 },
        { studentId: "aluno-2", status: "overdue", amountBrl: 85 },
      ],
    });
    expect(result.map((item) => item.student.id)).toEqual(["aluno-2"]);
    expect(result[0].kind).toBe("atraso-10");
  });

  it("“Já paguei” aguardando conferência não recebe cobrança", () => {
    const byField = recipients({
      settings: DEFAULT_BILLING_SETTINGS,
      todayISO: "2027-01-20",
      dueDate: "2027-01-10",
      referenceMonth: "2027-01-01",
      students: [student()],
      payments: [
        { studentId: "aluna-1", status: "overdue", amountBrl: 85, paidReportedAt: "2027-01-12T12:00:00Z" },
      ],
    });
    expect(byField).toEqual([]);
    const byOldAlert = recipients({
      settings: DEFAULT_BILLING_SETTINGS,
      todayISO: "2027-01-20",
      dueDate: "2027-01-10",
      referenceMonth: "2027-01-01",
      students: [student()],
      payments: [{ studentId: "aluna-1", status: "overdue", amountBrl: 85 }],
      reportedStudentIds: new Set(["aluna-1"]),
    });
    expect(byOldAlert).toEqual([]);
  });

  it("pausado e mês da volta não recebem; inativo também não", () => {
    const result = recipients({
      settings: DEFAULT_BILLING_SETTINGS,
      todayISO: "2027-01-10",
      dueDate: "2027-01-10",
      referenceMonth: "2027-01-01",
      students: [
        student({ pausedAt: "2026-12-20T00:00:00Z" }),
        student({ id: "aluno-2", billingResumeMonth: "2027-02-01" }),
        student({ id: "aluno-3", active: false }),
      ],
      payments: [],
    });
    expect(result).toEqual([]);
  });

  it("textos no espírito do pedido, com nome, valor e bloqueio em 5 dias", () => {
    const due = billingNoticeText({
      kind: "vencimento",
      studentName: "Ana Paula Silva",
      amountBrl: 85,
      dueDate: "2027-01-10",
      todayISO: "2027-01-10",
    });
    expect(due).toContain("Bom dia, Ana!");
    expect(due).toContain("vence hoje");
    expect(due).toContain("aba Mensalidade");
    expect(due).toContain("Já paguei, avisar o treinador");

    const late = billingNoticeText({
      kind: "atraso-10",
      studentName: "Ana Paula Silva",
      amountBrl: 85,
      dueDate: "2027-01-10",
      todayISO: "2027-01-20",
    });
    expect(late).toContain("em atraso");
    expect(late).toContain("bloqueado em 5 dias (25/01)");
    expect(late).toContain("planilha de treinos");
  });

  it("WhatsApp sem credencial fica desligado; com credencial monta o modelo certo", () => {
    expect(whatsappBillingConfig({})).toBeNull();
    expect(whatsappBillingConfig({ WHATSAPP_ACCESS_TOKEN: "x" })).toBeNull();
    const config = whatsappBillingConfig({
      WHATSAPP_ACCESS_TOKEN: "token-de-teste",
      WHATSAPP_PHONE_NUMBER_ID: "123456",
    })!;
    expect(config.templateDue).toBe("yesplay_mensalidade_vencimento");
    expect(config.templateOverdue).toBe("yesplay_mensalidade_atraso");

    const payload = whatsappTemplatePayload(config, {
      kind: "atraso-10",
      studentName: "Ana Paula Silva",
      amountBrl: 85,
      dueDate: "2027-01-10",
      todayISO: "2027-01-20",
      phone: "5551999990001",
    }) as { to: string; template: { name: string; language: { code: string }; components: { parameters: { text: string }[] }[] } };
    expect(payload.to).toBe("5551999990001");
    expect(payload.template.name).toBe("yesplay_mensalidade_atraso");
    expect(payload.template.language.code).toBe("pt_BR");
    expect(payload.template.components[0].parameters.map((p) => p.text)).toEqual([
      "Ana",
      "R$\u00a085,00",
      "25/01",
    ]);
  });

  it("telefone do cadastro ganha DDI e número inválido fica fora do WhatsApp", () => {
    expect(normalizeWhatsAppPhone("51 99999-0001")).toBe("5551999990001");
    expect(normalizeWhatsAppPhone("+55 (51) 99999-0001")).toBe("5551999990001");
    expect(normalizeWhatsAppPhone("99999-0001")).toBeNull();
    expect(normalizeWhatsAppPhone("")).toBeNull();
    expect(normalizeWhatsAppPhone(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Servidor com banco falso
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

class FakeQuery {
  private filters: [string, unknown][] = [];
  private op: "select" | "update" = "select";
  private patch: Row = {};

  constructor(private db: FakeDb, private table: string) {}

  select() { return this; }
  eq(column: string, value: unknown) { this.filters.push([column, value]); return this; }
  in(column: string, values: unknown[]) { this.filters.push([column, values]); return this; }
  update(patch: Row) { this.op = "update"; this.patch = patch; return this; }

  private rows(): Row[] {
    return (this.db.tables[this.table] || []).filter((row) =>
      this.filters.every(([column, value]) =>
        Array.isArray(value) ? value.includes(row[column]) : row[column] === value,
      ),
    );
  }

  async maybeSingle() {
    return { data: this.rows()[0] || null, error: null };
  }

  then(resolve: (value: { data: Row[]; error: unknown }) => void) {
    if (this.db.missingNoticesSetup && this.table === "payments") {
      resolve({
        data: [],
        error: { code: "42703", message: "column payments.paid_reported_at does not exist" },
      });
      return;
    }
    if (this.op === "update") {
      for (const row of this.rows()) Object.assign(row, this.patch);
      resolve({ data: [], error: null });
      return;
    }
    resolve({ data: this.rows(), error: null });
  }
}

class FakeDb {
  tables: Record<string, Row[]> = {
    students: [],
    payments: [],
    coach_notifications: [],
    billing_notices: [],
    messages: [],
    billing_settings: [{ id: 1, billing_start_date: "2027-01-01", due_day: 10 }],
    push_config: [],
    push_subscriptions: [],
    push_dispatch_log: [],
  };
  missingNoticesSetup = false;

  from(table: string) {
    const db = this;
    const query = new FakeQuery(db, table);
    return Object.assign(query, {
      insert(row: Row) {
        const rows = (db.tables[table] ||= []);
        const duplicate =
          table === "billing_notices" &&
          rows.some(
            (item) =>
              item.student_id === row.student_id &&
              item.reference_month === row.reference_month &&
              item.kind === row.kind,
          );
        const result = duplicate
          ? { data: null, error: { code: "23505", message: "duplicate key" } }
          : { data: { id: `${table}-${rows.length + 1}`, ...row }, error: null };
        if (!duplicate) rows.push({ id: `${table}-${rows.length + 1}`, ...row });
        return {
          select: () => ({ single: async () => result }),
          then: (resolve: (value: typeof result) => void) => resolve(result),
        };
      },
    });
  }
}

function seededDb(): FakeDb {
  const db = new FakeDb();
  db.tables.students.push(
    // Pagou antes: Jefferson já marcou como pago.
    { id: "paga-antes", full_name: "Ana Paula", phone: "51 99999-0001", coach_id: "treinador-1", profile_id: "perfil-ana", active: true, monthly_fee: 85, paused_at: null, billing_resume_month: null },
    // Não pagou: recebe.
    { id: "devedor", full_name: "Bruno Reis", phone: "51 99999-0002", coach_id: "treinador-1", profile_id: "perfil-bruno", active: true, monthly_fee: 85, paused_at: null, billing_resume_month: null },
    // Tocou "Já paguei": aguardando conferência.
    { id: "avisou", full_name: "Carla Dias", phone: "51 99999-0003", coach_id: "treinador-1", profile_id: "perfil-carla", active: true, monthly_fee: 85, paused_at: null, billing_resume_month: null },
    // Pausado: sem mensalidade.
    { id: "pausado", full_name: "Dani Melo", phone: "51 99999-0004", coach_id: "treinador-1", profile_id: "perfil-dani", active: true, monthly_fee: 85, paused_at: "2026-12-20T00:00:00Z", billing_resume_month: null },
  );
  db.tables.payments.push(
    { student_id: "paga-antes", reference_month: "2027-01-01", status: "paid", amount_brl: 85, paid_reported_at: null },
    { student_id: "devedor", reference_month: "2027-01-01", status: "pending", amount_brl: 85, paid_reported_at: null },
    { student_id: "avisou", reference_month: "2027-01-01", status: "pending", amount_brl: 85, paid_reported_at: "2027-01-09T12:00:00Z" },
    { student_id: "pausado", reference_month: "2027-01-01", status: "cancelled", amount_brl: 85, paid_reported_at: null },
  );
  return db;
}

describe("avisos de mensalidade no servidor", () => {
  it("no vencimento avisa só quem não pagou, pelo app, sem duplicar ao rodar de novo", async () => {
    const db = seededDb();
    const first = await ensureBillingNotices("2027-01-10", {
      admin: db as never,
      env: {},
    });
    expect(first).toMatchObject({ kind: "vencimento", due: 1, sentApp: 1, sentWhatsApp: 0, whatsappConnected: false });
    expect(db.tables.messages).toHaveLength(1);
    expect(db.tables.messages[0].student_id).toBe("devedor");
    expect(String(db.tables.messages[0].body)).toContain("vence hoje");
    expect(db.tables.billing_notices).toHaveLength(1);
    expect(db.tables.billing_notices[0]).toMatchObject({
      student_id: "devedor",
      kind: "vencimento",
      channel: "app",
      status: "enviado",
    });

    // Cron rodando de novo (ou em dois lugares) não duplica.
    const second = await ensureBillingNotices("2027-01-10", {
      admin: db as never,
      env: {},
    });
    expect(second).toMatchObject({ due: 1, sentApp: 0, already: 1 });
    expect(db.tables.messages).toHaveLength(1);
    expect(db.tables.billing_notices).toHaveLength(1);
  });

  it("aos 10 dias avisa de novo só quem continua sem pagar", async () => {
    const db = seededDb();
    await ensureBillingNotices("2027-01-10", { admin: db as never, env: {} });
    const late = await ensureBillingNotices("2027-01-20", { admin: db as never, env: {} });
    expect(late).toMatchObject({ kind: "atraso-10", due: 1, sentApp: 1 });
    expect(db.tables.messages).toHaveLength(2);
    expect(String(db.tables.messages[1].body)).toContain("bloqueado em 5 dias (25/01)");

    // Marcou como pago depois: rodada seguinte não avisa mais nada.
    db.tables.payments[1].status = "paid";
    const after = await ensureBillingNotices("2027-01-21", { admin: db as never, env: {} });
    expect(after.due).toBe(0);
    expect(db.tables.messages).toHaveLength(2);
  });

  it("WhatsApp conectado é o canal principal e não manda também pelo app", async () => {
    const db = seededDb();
    const calls: { url: string; body: string }[] = [];
    const fetchFn = async (url: string, init?: { body?: string }) => {
      calls.push({ url: String(url), body: String(init?.body || "") });
      return {
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: "wamid.teste" }] }),
      } as Response;
    };
    const outcome = await ensureBillingNotices("2027-01-10", {
      admin: db as never,
      env: { WHATSAPP_ACCESS_TOKEN: "token-de-teste", WHATSAPP_PHONE_NUMBER_ID: "123456" },
      fetchFn: fetchFn as never,
    });
    expect(outcome).toMatchObject({ sentWhatsApp: 1, sentApp: 0, whatsappConnected: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/123456/messages");
    expect(calls[0].body).toContain("yesplay_mensalidade_vencimento");
    expect(calls[0].body).toContain("5551999990002");
    expect(db.tables.messages).toHaveLength(0);
    expect(db.tables.billing_notices[0]).toMatchObject({
      channel: "whatsapp",
      status: "enviado",
      provider_id: "wamid.teste",
    });
  });

  it("WhatsApp recusando cai para o app e guarda o erro no registro", async () => {
    const db = seededDb();
    const fetchFn = async () =>
      ({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: "Template name does not exist" } }),
      }) as Response;
    const outcome = await ensureBillingNotices("2027-01-10", {
      admin: db as never,
      env: { WHATSAPP_ACCESS_TOKEN: "token-de-teste", WHATSAPP_PHONE_NUMBER_ID: "123456" },
      fetchFn: fetchFn as never,
    });
    expect(outcome).toMatchObject({ sentWhatsApp: 0, sentApp: 1 });
    expect(db.tables.messages).toHaveLength(1);
    expect(db.tables.billing_notices[0].channel).toBe("app");
    expect(String(db.tables.billing_notices[0].error)).toContain("Template name does not exist");
  });

  it("sem o SQL dos avisos, nada sai e o aviso é em português", async () => {
    const db = seededDb();
    db.missingNoticesSetup = true;
    const outcome = await ensureBillingNotices("2027-01-10", { admin: db as never, env: {} });
    expect(outcome.setupMissing).toBe(true);
    expect(outcome.message).toContain("yesplay-avisos-mensalidade.sql");
    expect(db.tables.messages).toHaveLength(0);
    expect(db.tables.billing_notices).toHaveLength(0);
  });

  it("antes de janeiro não avisa ninguém", async () => {
    const db = seededDb();
    const outcome = await ensureBillingNotices("2026-12-23", { admin: db as never, env: {} });
    expect(outcome.kind).toBeNull();
    expect(outcome.due).toBe(0);
    expect(db.tables.messages).toHaveLength(0);
  });
});

describe("avisos com vencimento por aluno", () => {
  const base = {
    settings: DEFAULT_BILLING_SETTINGS,
    dueDate: "2027-01-10",
    referenceMonth: "2027-01-01",
    payments: [],
  };
  it("avisa no vencimento do próprio aluno, não no dia geral", () => {
    const proprio = student({ id: "proprio", billingDueDay: 20 });
    const geral = student({ id: "geral" });
    // Dia 10: só quem vence no geral recebe.
    expect(recipients({ ...base, todayISO: "2027-01-10", students: [proprio, geral] })
      .map((r) => r.student.id)).toEqual(["geral"]);
    // Dia 20: o de dia próprio recebe o vencimento dele; o geral, o atraso-10.
    const dia20 = recipients({ ...base, todayISO: "2027-01-20", students: [proprio, geral] });
    expect(dia20.map((r) => [r.student.id, r.kind, r.dueDate])).toEqual([
      ["proprio", "vencimento", "2027-01-20"],
      ["geral", "atraso-10", "2027-01-10"],
    ]);
    // Dia 30: atraso-10 do próprio (bloqueio dia 04/02); geral já bloqueado, sem aviso.
    expect(recipients({ ...base, todayISO: "2027-01-30", students: [proprio, geral] })
      .map((r) => [r.student.id, r.kind])).toEqual([["proprio", "atraso-10"]]);
  });

  it("pausado e quem pagou adiantado/Já paguei não recebem, mesmo com dia próprio", () => {
    const students = [
      student({ id: "pausado", billingDueDay: 20, pausedAt: "2027-01-05T00:00:00Z" }),
      student({ id: "adiantado", billingDueDay: 20 }),
      student({ id: "avisou", billingDueDay: 20 }),
    ];
    const result = recipients({
      ...base,
      todayISO: "2027-01-20",
      students,
      payments: [
        { studentId: "adiantado", referenceMonth: "2027-01-01", status: "paid" },
        { studentId: "avisou", referenceMonth: "2027-01-01", status: "pending", paidReportedAt: "2027-01-19T12:00:00Z" },
      ],
    });
    expect(result).toEqual([]);
  });
});
