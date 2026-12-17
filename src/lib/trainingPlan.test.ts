import { describe, expect, it } from "vitest";
import { demoStudents, type Workout } from "./domain";
import { visibleStudentWorkouts } from "./studentWeek";
import {
  analyzeLastMonth,
  generateGoalPlan,
  longRunCapKm,
  planGoalWeeks,
  validateGoalInput,
} from "./trainingPlan";

const TODAY = "2026-12-16";

function workout(partial: Partial<Workout>): Workout {
  return {
    id: Math.random().toString(36).slice(2),
    studentId: "aluno-1",
    week: 1,
    weekday: "Segunda",
    title: "Treino",
    type: "rodagem-leve",
    description: "x",
    distanceKm: 8,
    status: "pendente",
    ...partial,
  };
}

describe("análise do último mês", () => {
  it("calcula médias, adesão e evolução vs 30 dias anteriores", () => {
    const workouts: Workout[] = [];
    // Mês anterior: 4 treinos de 10 km a 6'00/km.
    for (const date of ["2026-10-20", "2026-10-27", "2026-11-03", "2026-11-10"]) {
      workouts.push(workout({ scheduledOn: date, status: "feito", actualKm: 10, actualPaceSeconds: 360 }));
    }
    // Últimos 30 dias: 6 feitos de 10 km a 5'40/km + 2 vencidos sem fazer.
    for (const date of ["2026-11-18", "2026-11-21", "2026-11-25", "2026-11-28", "2026-12-02", "2026-12-05"]) {
      workouts.push(workout({ scheduledOn: date, status: "feito", actualKm: 10, actualPaceSeconds: 340 }));
    }
    workouts.push(workout({ scheduledOn: "2026-12-09", status: "nao-feito" }));
    workouts.push(workout({ scheduledOn: "2026-12-12", status: "pendente" }));
    // Treino futuro publicado não entra na análise.
    workouts.push(workout({ scheduledOn: "2026-12-19", status: "pendente" }));

    const analysis = analyzeLastMonth(workouts, "aluno-1", TODAY);
    expect(analysis.sufficient).toBe(true);
    expect(analysis.current.done).toBe(6);
    expect(analysis.current.dueTotal).toBe(8);
    expect(analysis.current.adherencePercent).toBe(75);
    expect(analysis.current.totalKm).toBe(60);
    expect(analysis.current.weeklyKm).toBe(14);
    expect(analysis.current.avgPaceSeconds).toBe(340);
    expect(analysis.current.biggestKm).toBe(10);
    expect(analysis.paceDeltaSeconds).toBe(20);
    expect(analysis.paceTrend).toBe("melhorou");
    expect(analysis.volumeTrend).toBe("melhorou");
    expect(analysis.baseWeeklyKm).toBe(14);
    expect(analysis.baseSource).toBe("feedback");
    expect(analysis.summaryLine).toContain("Montado em cima do último mês");
    expect(analysis.summaryLine).toContain("adesão de 75%");
  });

  it("sem feedback suficiente usa o volume planejado e não inventa evolução", () => {
    const workouts = [
      workout({ scheduledOn: "2026-12-07", status: "pendente", distanceKm: 9 }),
      workout({ scheduledOn: "2026-12-09", status: "pendente", distanceKm: 8 }),
      workout({ scheduledOn: "2026-12-12", status: "pendente", distanceKm: 15 }),
      workout({ scheduledOn: "2026-12-14", status: "feito", actualKm: 9, actualPaceSeconds: 330 }),
    ];
    const analysis = analyzeLastMonth(workouts, "aluno-1", TODAY);
    expect(analysis.sufficient).toBe(false);
    expect(analysis.paceTrend).toBeNull();
    expect(analysis.baseSource).toBe("planejado");
    expect(analysis.baseWeeklyKm).toBeCloseTo(((9 + 8 + 15 + 8) * 7) / 30, 1);
    expect(analysis.summaryLine).toContain("não há feedback suficiente");
  });

  it("sem nenhum dado, base cai para o modelo", () => {
    const analysis = analyzeLastMonth([], "aluno-1", TODAY);
    expect(analysis.sufficient).toBe(false);
    expect(analysis.baseWeeklyKm).toBeNull();
    expect(analysis.baseSource).toBe("modelo");
    expect(analysis.summaryLine).toContain("sem evolução inventada");
  });
});

describe("meta e prazo", () => {
  it("valida atalhos 5, 10, 21, 42 e campo livre com vírgula", () => {
    for (const goal of ["5", "10", "21", "42"]) {
      expect(validateGoalInput(goal, "3").goalKm).toBe(Number(goal));
    }
    expect(validateGoalInput("21,1", "4")).toEqual({ goalKm: 21.1, months: 4 });
    expect(validateGoalInput("", "3").error).toBeTruthy();
    expect(validateGoalInput("21", "0").error).toBeTruthy();
    expect(validateGoalInput("21", "13").error).toBeTruthy();
  });

  it("teto do longão proporcional para 5, 10, 21 e 42 km", () => {
    expect(longRunCapKm(5)).toBe(8);
    expect(longRunCapKm(10)).toBe(14);
    expect(longRunCapKm(21)).toBe(18.5);
    expect(longRunCapKm(42)).toBe(31);
  });
});

function emptyAnalysis() {
  return analyzeLastMonth([], "x", TODAY);
}

describe("geração do período por meta", () => {
  it("21 km em 3 meses: 12 semanas, progressão, recuperação, taper e teto do longo", () => {
    const student = demoStudents[0]; // 4 dias
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 3, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 36, baseSource: "feedback" },
    });
    expect(draft.weeks).toBe(12);
    expect(draft.goalKm).toBe(21);
    expect(draft.workouts.every((w) => w.scheduledOn)).toBe(true);
    expect(draft.workouts.filter((w) => w.week === 1).map((w) => w.weekday))
      .toEqual(["Segunda", "Terça", "Quinta", "Sábado"]);
    const volumes = draft.weekPlans!.map((w) => w.volumeKm);
    expect(volumes[1]).toBeGreaterThan(volumes[0]); // sobe na carga
    expect(draft.weekPlans![3].phase).toBe("Recuperação");
    expect(volumes[3]).toBeLessThan(volumes[2]); // semana 4 recua
    expect(draft.weekPlans![11].phase).toBe("Polimento");
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(18.5);
    const final = draft.workouts.filter((w) => w.week === 12);
    const goalWorkout = final.find((w) => w.distanceKm === 21);
    expect(goalWorkout?.weekday).toBe("Sábado");
    expect(goalWorkout?.description).toContain("Bloco 3 · Treino alvo");
    expect(final.filter((w) => w !== goalWorkout).every((w) => w.distanceKm <= 5)).toBe(true);
    expect(draft.summary).toContain("Meta de 21 km em 3 meses");
    expect(draft.summary).toContain("só os treinos da semana atual");
  });

  it("42 km em 6 meses: 24 semanas e longão com teto de 31 km", () => {
    const student = demoStudents[0];
    const draft = generateGoalPlan({
      student, goalKm: 42, months: 6, startsOn: "2027-01-04",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 40, baseSource: "feedback" },
    });
    expect(draft.weeks).toBe(24);
    expect(draft.workouts).toHaveLength(24 * 4);
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(31);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeGreaterThan(25);
    expect(draft.workouts.some((w) => w.distanceKm === 42 && w.week === 24)).toBe(true);
    const phases = new Set(draft.weekPlans!.map((w) => w.phase));
    expect(phases).toEqual(new Set(["Base", "Construção", "Recuperação", "Pico", "Polimento"]));
  });

  it("5 km e 10 km: progressão proporcional e teto menor do longo", () => {
    const student = demoStudents[1]; // 3 dias
    for (const [goalKm, cap] of [[5, 8], [10, 14]] as const) {
      const draft = generateGoalPlan({
        student, goalKm, months: 2, startsOn: "2026-12-21",
        analysis: { ...emptyAnalysis(), baseWeeklyKm: 24, baseSource: "feedback" },
      });
      expect(draft.weeks).toBe(8);
      expect(draft.workouts.filter((w) => w.week === 1).map((w) => w.weekday))
        .toEqual(["Segunda", "Quarta", "Sábado"]);
      const longs = draft.workouts.filter((w) => w.type === "longo");
      expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(cap);
      expect(draft.workouts.some((w) => w.distanceKm === goalKm && w.week === 8)).toBe(true);
      // Treino forte de segunda em 4 blocos, com pace e velocidade.
      const strong = draft.workouts.find((w) => w.week === 1 && w.weekday === "Segunda")!;
      expect(strong.description).toContain("Bloco 1 · Aquecimento");
      expect(strong.description).toContain("km/h");
    }
  });

  it("modelo de 5 dias: quarta sempre leve em Z1/Z2, nunca forte", () => {
    const student = demoStudents[2]; // 5 dias
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 3, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 44, baseSource: "feedback" },
    });
    const wednesdays = draft.workouts.filter((w) => w.weekday === "Quarta");
    expect(wednesdays).toHaveLength(12);
    expect(wednesdays.every((w) => w.type === "rodagem-leve" && w.description.includes("Z1/Z2"))).toBe(true);
    expect(wednesdays.every((w) => !w.description.includes("Bloco 3"))).toBe(true);
  });

  it("prazo curto para a meta gera aviso no resumo, sem bloquear", () => {
    const student = demoStudents[1];
    const draft = generateGoalPlan({
      student, goalKm: 42, months: 1, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 20, baseSource: "feedback" },
    });
    expect(draft.summary).toContain("Prazo curto para a meta");
    expect(draft.status).toBe("rascunho");
  });

  it("período longo publicado não vaza para a visão do aluno", () => {
    const student = demoStudents[0];
    const draft = generateGoalPlan({
      student, goalKm: 42, months: 6, startsOn: "2026-12-14",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 40, baseSource: "feedback" },
    });
    // Quarta 16/12/2026: aluno vê só seg 14/12 a dom 20/12.
    const visible = visibleStudentWorkouts(draft.workouts, student.id, new Date("2026-12-16T15:00:00Z"));
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.every((w) => w.scheduledOn! >= "2026-12-14" && w.scheduledOn! <= "2026-12-20")).toBe(true);
  });

  it("planGoalWeeks ancora na média e respeita piso/teto do modelo", () => {
    const plan = planGoalWeeks({
      goalKm: 10, months: 2, frequency: 3, baseWeeklyKm: 200, startsOn: "2026-12-21",
    });
    expect(plan.baseWeeklyKm).toBe(48);
    expect(plan.weeks).toHaveLength(8);
    expect(plan.weeks[0].startsOn).toBe("2026-12-21");
    expect(plan.weeks[7].endsOn).toBe("2027-02-14");
  });
});
