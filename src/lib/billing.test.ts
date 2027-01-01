import { describe, expect, it } from "vitest";
import {
  billingCycleState,
  billingScheduleDates,
  billingStartLabel,
  currentDueDate,
  DEFAULT_BILLING_SETTINGS,
  firstDueDate,
  isBillingActive,
  loadBillingSettings,
  monthlyPaymentRowsForCycle,
  normalizeBillingSettings,
  normalizeStudentDueDay,
  studentBillingCycleState,
  studentBillingSettings,
  validateBillingSettings,
  validateStudentDueDay,
} from "./billing";

describe("cobrança ativa a partir de janeiro de 2027", () => {
  it("padrão é 01/01/2027 com vencimento dia 10", () => {
    expect(DEFAULT_BILLING_SETTINGS).toEqual({ billingStartDate: "2027-01-01", dueDay: 10 });
    expect(billingStartLabel(DEFAULT_BILLING_SETTINGS)).toBe("janeiro de 2027");
    expect(firstDueDate(DEFAULT_BILLING_SETTINGS)).toBe("2027-01-10");
  });

  it("antes do início não cobra, não atrasa e não bloqueia", () => {
    for (const today of ["2026-12-16", "2026-12-25", "2026-12-31"]) {
      const state = billingCycleState(DEFAULT_BILLING_SETTINGS, today, false);
      expect(state.active).toBe(false);
      expect(state.blocked).toBe(false);
      expect(state.status).toBe("pendente");
      expect(state.action).toBe("nenhuma");
      expect(state.label).toBe("Mensalidade começa em janeiro de 2027");
      expect(state.dueDate).toBe("2027-01-10");
      expect(state.referenceMonth).toBe("2027-01-01");
    }
    expect(isBillingActive(DEFAULT_BILLING_SETTINGS, "2026-12-31")).toBe(false);
    expect(isBillingActive(DEFAULT_BILLING_SETTINGS, "2027-01-01")).toBe(true);
  });

  it("a partir do início volta a régua: dias 5, 10, 13, 17, 24 e bloqueio dia 25", () => {
    const at = (today: string, paid = false) => billingCycleState(DEFAULT_BILLING_SETTINGS, today, paid);
    expect(at("2027-01-05").action).toBe("lembrete-antecipado");
    expect(at("2027-01-10").action).toBe("vencimento");
    expect(at("2027-01-13").action).toBe("atraso-3");
    expect(at("2027-01-17").action).toBe("atraso-7");
    expect(at("2027-01-24").action).toBe("ultimo-aviso");
    expect(at("2027-01-24").blocked).toBe(false);
    expect(at("2027-01-25").action).toBe("bloquear");
    expect(at("2027-01-25").blocked).toBe(true);
    expect(at("2027-01-25", true).blocked).toBe(false);
    expect(at("2027-01-11").status).toBe("atrasado");
    expect(at("2027-01-09").status).toBe("pendente");
  });

  it("trocar o dia do vencimento muda a régua e o bloqueio é 15 dias depois", () => {
    const settings = { billingStartDate: "2027-01-01", dueDay: 20 };
    expect(firstDueDate(settings)).toBe("2027-01-20");
    expect(billingScheduleDates("2027-01-20")).toEqual({
      reminder: "2027-01-15",
      due: "2027-01-20",
      overdue3: "2027-01-23",
      overdue7: "2027-01-27",
      overdue10: "2027-01-30",
      lastWarning: "2027-02-03",
      block: "2027-02-04",
    });
    expect(billingCycleState(settings, "2027-02-03", false).blocked).toBe(false);
    expect(billingCycleState(settings, "2027-02-04", false).blocked).toBe(true);
    // Em fevereiro o ciclo vira para o vencimento de fevereiro.
    expect(currentDueDate(settings, "2027-02-15")).toBe("2027-02-20");
  });

  it("começar depois do dia do vencimento joga o primeiro vencimento para o mês seguinte", () => {
    const settings = { billingStartDate: "2027-01-15", dueDay: 10 };
    expect(firstDueDate(settings)).toBe("2027-02-10");
    const state = billingCycleState(settings, "2027-01-20", false);
    expect(state.active).toBe(true);
    expect(state.status).toBe("pendente");
    expect(state.dueDate).toBe("2027-02-10");
    expect(state.referenceMonth).toBe("2027-02-01");
  });

  it("valida o formulário: data válida e dia de 1 a 28", () => {
    expect(validateBillingSettings({ billingStartDate: "2027-02-01", dueDay: "15" }).settings)
      .toEqual({ billingStartDate: "2027-02-01", dueDay: 15 });
    expect(validateBillingSettings({ billingStartDate: "", dueDay: "10" }).error).toBeTruthy();
    expect(validateBillingSettings({ billingStartDate: "2027-02-30", dueDay: "10" }).error).toBeTruthy();
    expect(validateBillingSettings({ billingStartDate: "2027-01-01", dueDay: "0" }).error).toBeTruthy();
    expect(validateBillingSettings({ billingStartDate: "2027-01-01", dueDay: "29" }).error).toBeTruthy();
    expect(validateBillingSettings({ billingStartDate: "2027-01-01", dueDay: "abc" }).error).toBeTruthy();
  });

  it("sem tabela no banco, usa o padrão sem quebrar", async () => {
    expect(normalizeBillingSettings(null)).toEqual(DEFAULT_BILLING_SETTINGS);
    expect(normalizeBillingSettings({ billing_start_date: "2027-03-01", due_day: 5 }))
      .toEqual({ billingStartDate: "2027-03-01", dueDay: 5 });
    expect(normalizeBillingSettings({ billing_start_date: "lixo", due_day: 99 }))
      .toEqual(DEFAULT_BILLING_SETTINGS);

    const missingTable = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: { message: "relation does not exist" } }),
          }),
        }),
      }),
    };
    await expect(loadBillingSettings(missingTable)).resolves.toEqual({
      settings: DEFAULT_BILLING_SETTINGS,
      available: false,
    });
    await expect(loadBillingSettings(null)).resolves.toEqual({
      settings: DEFAULT_BILLING_SETTINGS,
      available: false,
    });
  });
});

describe("linha da mensalidade do mês", () => {
  it("cria uma linha por aluno com o valor dele, vencimento e mês de referência", async () => {
    const { monthlyPaymentRows } = await import("./billing");
    const cycle = billingCycleState(DEFAULT_BILLING_SETTINGS, "2027-01-01", false);
    expect(monthlyPaymentRows([
      { id: "a", monthly_fee: 85 },
      { id: "b", monthly_fee: "120.50" },
      { id: "c", monthly_fee: null },
    ], cycle)).toEqual([
      { student_id: "a", reference_month: "2027-01-01", amount_brl: 85, due_date: "2027-01-10", status: "pending" },
      { student_id: "b", reference_month: "2027-01-01", amount_brl: 120.5, due_date: "2027-01-10", status: "pending" },
      { student_id: "c", reference_month: "2027-01-01", amount_brl: 85, due_date: "2027-01-10", status: "pending" },
    ]);
  });
});

describe("vencimento por aluno específico", () => {
  it("dia próprio manda no vencimento, no atraso e no bloqueio", () => {
    // Geral dia 10; aluno vence dia 20: dia 15 ainda está pendente.
    expect(studentBillingCycleState(DEFAULT_BILLING_SETTINGS, 20, "2027-01-15", false))
      .toMatchObject({ dueDate: "2027-01-20", status: "pendente", blocked: false });
    expect(studentBillingCycleState(DEFAULT_BILLING_SETTINGS, 20, "2027-01-21", false).status)
      .toBe("atrasado");
    const blocked = studentBillingCycleState(DEFAULT_BILLING_SETTINGS, 20, "2027-02-04", false);
    expect(blocked).toMatchObject({ dueDate: "2027-01-20", blockDate: "2027-02-04", status: "bloqueado", blocked: true });
    // Dia próprio cedo: dia 5 vence e bloqueia dia 20, antes do geral.
    expect(studentBillingCycleState(DEFAULT_BILLING_SETTINGS, 5, "2027-01-20", false))
      .toMatchObject({ dueDate: "2027-01-05", blockDate: "2027-01-20", status: "bloqueado" });
  });

  it("sem dia próprio usa o geral; trocar o geral não muda quem tem próprio", () => {
    expect(normalizeStudentDueDay(null)).toBeNull();
    expect(normalizeStudentDueDay(0)).toBeNull();
    expect(normalizeStudentDueDay(29)).toBeNull();
    expect(normalizeStudentDueDay("15")).toBe(15);
    expect(studentBillingSettings(DEFAULT_BILLING_SETTINGS, null).dueDay).toBe(10);
    const geralNovo = { ...DEFAULT_BILLING_SETTINGS, dueDay: 15 };
    expect(studentBillingSettings(geralNovo, null).dueDay).toBe(15);
    expect(studentBillingSettings(geralNovo, 20).dueDay).toBe(20);
    expect(studentBillingCycleState(geralNovo, 20, "2027-01-16", false).dueDate).toBe("2027-01-20");
  });

  it("valida o campo: vazio volta ao geral, 1–28 salva, fora disso erro", () => {
    expect(validateStudentDueDay("")).toEqual({ dueDay: null });
    expect(validateStudentDueDay(" 20 ")).toEqual({ dueDay: 20 });
    expect(validateStudentDueDay("0").error).toContain("1 a 28");
    expect(validateStudentDueDay("29").error).toContain("1 a 28");
    expect(validateStudentDueDay("abc").error).toContain("1 a 28");
  });

  it("fevereiro com dia 28 vence dia 28 e bloqueia 15 dias depois", () => {
    const state = studentBillingCycleState(DEFAULT_BILLING_SETTINGS, 28, "2027-02-28", false);
    expect(state).toMatchObject({ dueDate: "2027-02-28", referenceMonth: "2027-02-01", status: "pendente" });
    expect(studentBillingCycleState(DEFAULT_BILLING_SETTINGS, 28, "2027-03-15", false))
      .toMatchObject({ dueDate: "2027-02-28", blockDate: "2027-03-15", status: "bloqueado" });
  });

  it("cobrança do mês nasce com o vencimento de cada aluno; pausado fora", () => {
    const rows = monthlyPaymentRowsForCycle([
      { id: "geral", monthly_fee: 85 },
      { id: "proprio", monthly_fee: 100, billing_due_day: 20 },
      { id: "pausado", monthly_fee: 85, billing_due_day: 20, paused_at: "2027-01-02T00:00:00Z" },
    ], DEFAULT_BILLING_SETTINGS, "2027-01-01");
    expect(rows).toEqual([
      { student_id: "geral", reference_month: "2027-01-01", amount_brl: 85, due_date: "2027-01-10", status: "pending" },
      { student_id: "proprio", reference_month: "2027-01-01", amount_brl: 100, due_date: "2027-01-20", status: "pending" },
    ]);
    // Antes do início da cobrança, nenhuma linha nasce.
    expect(monthlyPaymentRowsForCycle([{ id: "a", billing_due_day: 20 }], DEFAULT_BILLING_SETTINGS, "2026-12-31"))
      .toEqual([]);
  });
});
