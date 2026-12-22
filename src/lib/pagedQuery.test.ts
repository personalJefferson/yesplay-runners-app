import { describe, expect, it } from "vitest";
import { fetchAllPages } from "./pagedQuery";
import { studentPlanOptions } from "./trainingPlan";
import type { Workout } from "./domain";

// Simula o corte do PostgREST: sem range, só as primeiras 1.000 linhas;
// com range, devolve a fatia pedida (também limitada a 1.000).
function fakeTable<T>(rows: T[]) {
  return async (from: number, to: number) => ({
    data: rows.slice(from, Math.min(to + 1, from + 1000)),
    error: null,
  });
}

describe("fetchAllPages (corte de 1.000 linhas do Supabase)", () => {
  it("traz tudo além das primeiras 1.000 linhas, inclusive a planilha futura do fim", async () => {
    // 40 alunos com planilha de dezembro (30 treinos cada = 1.200) e a
    // planilha nova de janeiro da aluna de origem no fim da tabela.
    const rows: { id: string; studentId: string; cycleId: string }[] = [];
    for (let student = 0; student < 40; student += 1) {
      for (let i = 0; i < 30; i += 1) {
        rows.push({ id: `d-${student}-${i}`, studentId: `aluno-${student}`, cycleId: `dez-${student}` });
      }
    }
    for (let i = 0; i < 12; i += 1) {
      rows.push({ id: `jan-${i}`, studentId: "origem", cycleId: "janeiro-2027" });
    }
    expect(rows.length).toBeGreaterThan(1000);

    const { data, error } = await fetchAllPages(fakeTable(rows));
    expect(error).toBeNull();
    expect(data).toHaveLength(rows.length);
    // Sem paginar, a planilha de janeiro ficava fora das 1.000 linhas.
    expect(rows.slice(0, 1000).some((row) => row.cycleId === "janeiro-2027")).toBe(false);
    expect(data?.filter((row) => row.cycleId === "janeiro-2027")).toHaveLength(12);
  });

  it("página exata de 1.000 busca a seguinte e para na incompleta", async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => i);
    const calls: [number, number][] = [];
    const { data } = await fetchAllPages(async (from, to) => {
      calls.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    });
    expect(data).toHaveLength(2000);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("erro de uma página volta como erro, sem dado parcial disfarçado", async () => {
    const { data, error } = await fetchAllPages(async (from) =>
      from === 0
        ? { data: Array.from({ length: 1000 }, (_, i) => i), error: null }
        : { data: null, error: { message: "falha de rede" } },
    );
    expect(data).toBeNull();
    expect(error?.message).toBe("falha de rede");
  });

  it("tabela vazia devolve lista vazia numa chamada só", async () => {
    const { data, error } = await fetchAllPages(fakeTable([] as number[]));
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

describe("planilha futura no seletor de origem da cópia", () => {
  const base: Workout = {
    id: "w1", studentId: "origem", week: 1, weekday: "Terça",
    title: "Intervalado", type: "forte", description: "8km Z3",
    distanceKm: 8, status: "pendente",
  };
  const dezembro: Workout[] = [1, 3, 6].map((day, i) => ({
    ...base, id: `dez-${i}`, cycleId: "ciclo-dezembro",
    cycleTitle: "Treinos de dezembro de 2026 (PDF)",
    cycleStartsOn: "2026-11-30", scheduledOn: `2026-12-${String(day).padStart(2, "0")}`,
  }));
  const janeiro: Workout[] = [5, 7, 9, 12].map((day, i) => ({
    ...base, id: `jan-${i}`, cycleId: "ciclo-janeiro",
    cycleTitle: "Ciclo de janeiro", cycleStartsOn: "2027-01-04",
    scheduledOn: `2027-01-${String(day).padStart(2, "0")}`,
  }));

  it("dezembro e janeiro (futura) aparecem, a mais recente primeiro", () => {
    const options = studentPlanOptions([...dezembro, ...janeiro], "origem");
    expect(options.map((plan) => plan.id)).toEqual(["ciclo-janeiro", "ciclo-dezembro"]);
    expect(options[0].startsOn).toBe("2027-01-04");
    expect(options[0].workoutsCount).toBe(4);
    expect(options[1].workoutsCount).toBe(3);
  });
});
