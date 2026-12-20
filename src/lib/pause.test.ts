import { describe, expect, it } from "vitest";
import {
  billingResumeMonthAfter,
  creationEligibleStudents,
  isBillingExemptForMonth,
  isPauseSetupMissing,
  isStudentPaused,
} from "./pause";
import { monthlyPaymentRows } from "./billing";
import { rankStudents } from "./domain";

describe("pausar aluno", () => {
  it("pausado é quem tem pausedAt", () => {
    expect(isStudentPaused({ pausedAt: "2026-12-20T12:00:00Z" })).toBe(true);
    expect(isStudentPaused({ pausedAt: null })).toBe(false);
    expect(isStudentPaused({})).toBe(false);
    expect(isStudentPaused(null)).toBe(false);
  });

  it("mensalidade volta só no mês seguinte à reativação", () => {
    expect(billingResumeMonthAfter("2027-01-15")).toBe("2027-02-01");
    expect(billingResumeMonthAfter("2026-12-20")).toBe("2027-01-01");
    expect(billingResumeMonthAfter("2027-12-31")).toBe("2028-01-01");
  });

  it("pausado não é cobrado em mês nenhum; reativado não paga o mês da volta", () => {
    const paused = { pausedAt: "2027-01-05T12:00:00Z" };
    expect(isBillingExemptForMonth(paused, "2027-01-01")).toBe(true);
    expect(isBillingExemptForMonth(paused, "2027-06-01")).toBe(true);
    const returned = { pausedAt: null, billingResumeMonth: "2027-02-01" };
    expect(isBillingExemptForMonth(returned, "2027-01-01")).toBe(true);
    expect(isBillingExemptForMonth(returned, "2027-02-01")).toBe(false);
    expect(isBillingExemptForMonth(returned, "2027-03-01")).toBe(false);
    expect(isBillingExemptForMonth({}, "2027-01-01")).toBe(false);
  });

  it("cron não cria mensalidade para pausado nem para quem voltou neste mês", () => {
    const rows = monthlyPaymentRows(
      [
        { id: "ativo", monthly_fee: 85 },
        { id: "pausado", monthly_fee: 85, paused_at: "2027-01-05T12:00:00Z" },
        { id: "voltou", monthly_fee: 90, billing_resume_month: "2027-02-01" },
      ],
      { referenceMonth: "2027-01-01", dueDate: "2027-01-10" },
    );
    expect(rows.map((row) => row.student_id)).toEqual(["ativo"]);
    const february = monthlyPaymentRows(
      [{ id: "voltou", monthly_fee: 90, billing_resume_month: "2027-02-01" }],
      { referenceMonth: "2027-02-01", dueDate: "2027-02-10" },
    );
    expect(february).toHaveLength(1);
    expect(february[0].amount_brl).toBe(90);
  });

  it("pausado sai da Criação de treinos e do ranking, sem apagar o histórico", () => {
    const students = [
      { id: "a", name: "Ana", completed: 5, streak: 2 },
      { id: "b", name: "Beto", completed: 9, streak: 4, pausedAt: "2026-12-20T12:00:00Z" },
    ];
    expect(creationEligibleStudents(students).map((s) => s.id)).toEqual(["a"]);
    const ranking = rankStudents(students);
    expect(ranking.map((s) => s.id)).toEqual(["a"]);
    // Histórico continua no objeto: reativar devolve ao ranking com os feitos.
    const reactivated = students.map((s) => ({ ...s, pausedAt: null }));
    expect(rankStudents(reactivated)[0].id).toBe("b");
  });

  it("reconhece SQL da pausa ainda não executado", () => {
    expect(isPauseSetupMissing({ message: "Could not find the function public.set_student_paused" })).toBe(true);
    expect(isPauseSetupMissing({ message: "column students.paused_at does not exist" })).toBe(true);
    expect(isPauseSetupMissing({ message: "outro erro" })).toBe(false);
  });
});
