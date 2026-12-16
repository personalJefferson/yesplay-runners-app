import { describe, expect, it } from "vitest";
import { demoStudents, type Workout } from "./domain";
import { chartPoints, evolutionRecords, parsePaceLabel, summarizeEvolution } from "./evolution";

const student = { ...demoStudents[0], weeklyKm: [], paceHistory: [] };

function workout(partial: Partial<Workout>): Workout {
  return {
    id: "w1", studentId: student.id, week: 1, weekday: "Segunda", title: "Rodagem",
    type: "rodagem-leve", description: "", distanceKm: 8, status: "feito", ...partial,
  };
}

describe("evolução de pace e distância", () => {
  it("usa só feedback real de treino feito/adaptado, em ordem de data", () => {
    const records = evolutionRecords(student, [
      workout({ id: "b", scheduledOn: "2026-12-14", actualKm: 15, actualPaceSeconds: 330 }),
      workout({ id: "a", scheduledOn: "2026-12-07", actualKm: 8.2, actualPaceSeconds: 345 }),
      workout({ id: "c", scheduledOn: "2026-12-16", status: "pendente", actualKm: 10, actualPaceSeconds: 300 }),
      workout({ id: "d", scheduledOn: "2026-12-15", status: "nao-feito", actualKm: 10 }),
      workout({ id: "e", scheduledOn: "2026-12-13" }), // feito, mas sem distância nem pace
      workout({ id: "f", studentId: "outro", scheduledOn: "2026-12-07", actualKm: 20 }),
    ]);
    expect(records.map((record) => record.id)).toEqual(["a", "b"]);
    expect(records[0].label).toBe("07/12");
  });

  it("sem data prevista usa a data do feedback e aceita pace em texto", () => {
    const [record] = evolutionRecords(student, [
      workout({ feedbackAt: "2026-12-10T22:30:00.000Z", actualKm: 10, actualPace: "5'12/km" }),
    ]);
    expect(record.dateISO).toBe("2026-12-10");
    expect(record.paceSeconds).toBe(312);
    expect(parsePaceLabel("sem pace")).toBeUndefined();
  });

  it("resume total, maior distância e variação de pace", () => {
    const summary = summarizeEvolution(student, [
      workout({ id: "a", scheduledOn: "2026-12-07", actualKm: 8, actualPaceSeconds: 360 }),
      workout({ id: "b", scheduledOn: "2026-12-14", actualKm: 15, actualPaceSeconds: 330 }),
    ]);
    expect(summary.sessions).toBe(2);
    expect(summary.totalKm).toBe(23);
    expect(summary.longestKm).toBe(15);
    expect(summary.bestPaceSeconds).toBe(330);
    expect(summary.paceDeltaSeconds).toBe(-30); // 30s/km mais rápido
  });

  it("sem feedback nenhum, resumo vazio sem inventar dados", () => {
    const summary = summarizeEvolution(student, [workout({ status: "pendente" })]);
    expect(summary.records).toEqual([]);
    expect(summary.totalKm).toBe(0);
    expect(summary.paceDeltaSeconds).toBeUndefined();
  });

  it("gráfico de pace invertido: pace menor (mais rápido) fica mais alto", () => {
    const [slow, fast] = chartPoints([360, 330], true);
    expect(fast.y).toBeLessThan(slow.y);
    const [short, long] = chartPoints([8, 15]);
    expect(long.y).toBeLessThan(short.y);
    expect(chartPoints([10])).toEqual([{ x: 50, y: 50 }]);
  });
});

import { aggregateEvolution, weekStartISO } from "./evolution";

describe("evolução por semana e por mês", () => {
  const records = evolutionRecords(student, [
    workout({ id: "a", scheduledOn: "2026-12-07", actualKm: 8, actualPaceSeconds: 360 }), // segunda
    workout({ id: "b", scheduledOn: "2026-12-09", actualKm: 10, actualPaceSeconds: 330 }), // mesma semana
    workout({ id: "c", scheduledOn: "2026-12-15", actualKm: 15, actualPaceSeconds: 320 }), // semana seguinte
    workout({ id: "d", scheduledOn: "2027-01-05", actualKm: 12, actualPaceSeconds: 315 }),
  ]);

  it("semana começa na segunda-feira", () => {
    expect(weekStartISO("2026-12-09")).toBe("2026-12-07");
    expect(weekStartISO("2026-12-13")).toBe("2026-12-07"); // domingo
  });

  it("por semana soma distância e pondera o pace pela distância", () => {
    const weeks = aggregateEvolution(records, "semana");
    expect(weeks).toHaveLength(3);
    expect(weeks[0].label).toBe("sem. 07/12");
    expect(weeks[0].km).toBe(18);
    // (360*8 + 330*10) / 18 = 343,3 -> 343
    expect(weeks[0].paceSeconds).toBe(343);
    expect(weeks[1].km).toBe(15);
  });

  it("por mês soma dezembro inteiro e separa janeiro", () => {
    const months = aggregateEvolution(records, "mes");
    expect(months.map((month) => month.label)).toEqual(["dez/26", "jan/27"]);
    expect(months[0].km).toBe(33);
    // (360*8 + 330*10 + 320*15) / 33 = 332,7 -> 333
    expect(months[0].paceSeconds).toBe(333);
  });

  it("registro sem data não entra na agregação", () => {
    const semData = [{ id: "x", label: "Sem. 1", title: "Semana 1", km: 30, paceSeconds: 340 }];
    expect(aggregateEvolution(semData, "semana")).toEqual([]);
    expect(aggregateEvolution(semData, "mes")).toEqual([]);
  });
});
