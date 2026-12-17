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

  it("planGoalWeeks ancora na média e respeita o teto do nível/meta", () => {
    const plan = planGoalWeeks({
      goalKm: 10, months: 2, frequency: 3, baseWeeklyKm: 200, startsOn: "2026-12-21",
    });
    // Avançado (padrão) mirando 10 km: teto semanal de 44 km, não 200.
    expect(plan.baseWeeklyKm).toBe(44);
    expect(plan.weeks).toHaveLength(8);
    expect(plan.weeks[0].startsOn).toBe("2026-12-21");
    expect(plan.weeks[7].endsOn).toBe("2027-02-14");
  });
});

describe("matriz nível x meta (regressão do longo de 15 km para iniciante)", () => {
  const base = demoStudents[3]; // iniciante, 3 dias
  const longsOf = (draft: ReturnType<typeof generateGoalPlan>) =>
    draft.workouts.filter((w) => w.type === "longo").map((w) => w.distanceKm);
  const weeklyTotals = (draft: ReturnType<typeof generateGoalPlan>) => {
    const totals = new Map<number, number>();
    for (const w of draft.workouts) totals.set(w.week, (totals.get(w.week) ?? 0) + w.distanceKm);
    return [...totals.values()];
  };

  it("iniciante + meta 5 km, sem feedback: longo inicial baixo e nunca acima de 8 km", () => {
    for (const frequency of [3, 4, 5] as const) {
      const draft = generateGoalPlan({
        student: { ...base, frequency, level: "iniciante", goal: "fazer até 5 km" },
        goalKm: 5, months: 3, startsOn: "2026-12-21", analysis: emptyAnalysis(),
      });
      expect(Math.max(...longsOf(draft))).toBeLessThanOrEqual(8);
      expect(longsOf(draft)[0]).toBeLessThanOrEqual(3.5);
      expect(Math.max(...weeklyTotals(draft))).toBeLessThanOrEqual(21);
      expect(draft.summary).toContain("nível iniciante com meta de 5 km");
    }
  });

  it("iniciante + meta 5 km + hoje corre até 3 km: primeiro longo ≤ 3,5 km", () => {
    const draft = generateGoalPlan({
      student: { ...base, level: "iniciante", goal: "fazer até 5 km" },
      goalKm: 5, months: 2, startsOn: "2026-12-21",
      analysis: emptyAnalysis(), currentKm: 3,
    });
    expect(longsOf(draft)[0]).toBeLessThanOrEqual(3.5);
    expect(Math.max(...longsOf(draft))).toBeLessThanOrEqual(8);
    expect(draft.summary).toContain("hoje corre até 3 km → longo inicial de 3 km");
    // Nenhuma sessão desproporcional para quem corre 3 km hoje.
    expect(draft.workouts.every((w) => w.distanceKm <= 8)).toBe(true);
  });

  it("base planejada alta não fura o teto do iniciante de 5 km", () => {
    const planned = analyzeLastMonth([
      workout({ studentId: base.id, scheduledOn: "2026-12-07", status: "pendente", distanceKm: 9 }),
      workout({ studentId: base.id, scheduledOn: "2026-12-09", status: "pendente", distanceKm: 8 }),
      workout({ studentId: base.id, scheduledOn: "2026-12-12", status: "pendente", distanceKm: 15 }),
    ], base.id, TODAY);
    expect(planned.baseSource).toBe("planejado");
    const draft = generateGoalPlan({
      student: { ...base, level: "iniciante", goal: "fazer até 5 km" },
      goalKm: 5, months: 3, startsOn: "2026-12-21", analysis: planned,
    });
    expect(Math.max(...longsOf(draft))).toBeLessThanOrEqual(8);
    expect(longsOf(draft)[0]).toBeLessThanOrEqual(3.5);
  });

  it("intermediário + meta 10 km: meio-termo, longo até 12 km", () => {
    const draft = generateGoalPlan({
      student: { ...demoStudents[1], level: "intermediário" },
      goalKm: 10, months: 3, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 24, baseSource: "feedback" },
    });
    expect(Math.max(...longsOf(draft))).toBeLessThanOrEqual(12);
    expect(Math.max(...longsOf(draft))).toBeGreaterThan(8);
    expect(draft.summary).toContain("nível intermediário com meta de 10 km");
  });

  it("avançado + meta 21 km sem regressão: longo até 18,5 km e volume alto", () => {
    const draft = generateGoalPlan({
      student: demoStudents[0], // avançado, 4 dias
      goalKm: 21, months: 3, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 36, baseSource: "feedback" },
    });
    expect(Math.max(...longsOf(draft))).toBeLessThanOrEqual(18.5);
    expect(Math.max(...longsOf(draft))).toBeGreaterThan(15);
    expect(Math.max(...weeklyTotals(draft))).toBeGreaterThan(38);
    expect(draft.summary).toContain("nível avançado com meta de 21 km");
  });

  it("iniciante + meta 42 km continua com teto próprio, abaixo do avançado", () => {
    const draft = generateGoalPlan({
      student: { ...base, frequency: 4, level: "iniciante" },
      goalKm: 42, months: 6, startsOn: "2027-01-04", analysis: emptyAnalysis(),
    });
    expect(Math.max(...longsOf(draft))).toBeLessThanOrEqual(20);
    expect(longsOf(draft)[0]).toBeLessThanOrEqual(3.5);
  });
});

describe("extremos: nunca correu e avançado de prova curta", () => {
  it("nunca correu + meta 5 km: corre/caminha em minutos/metros, sem longo alto nem Z4/Z5", () => {
    const draft = generateGoalPlan({
      student: { ...demoStudents[3], level: "iniciante", goal: "fazer até 5 km" },
      goalKm: 5, months: 3, startsOn: "2026-12-21",
      analysis: emptyAnalysis(), currentKm: 0,
    });
    const firstWeek = draft.workouts.filter((w) => w.week === 1);
    expect(firstWeek.every((w) => w.type === "corre-caminha")).toBe(true);
    expect(firstWeek[0].description).toContain("1 min trotando + 2 min caminhando");
    expect(firstWeek[0].description).toContain("m.");
    expect(firstWeek.every((w) => !w.description.includes("Z4") && !w.description.includes("Z5"))).toBe(true);
    const longs = draft.workouts.filter((w) => w.weekday === "Sábado" && w.week < draft.weeks);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(8);
    expect(longs[0].distanceKm).toBeLessThanOrEqual(2.5);
    expect(draft.summary).toContain("nunca correu");
    // Fecha na meta de 5 km, corre/caminha.
    expect(draft.workouts.some((w) => w.week === draft.weeks && w.distanceKm === 5)).toBe(true);
  });

  it("avançado + meta 3 km com zonas rápidas: forte rápido em Z5, sem teto de iniciante", () => {
    const fastZones = {
      Z1: { pace: "5'00–4'30", use: "Aquecimento" },
      Z2: { pace: "4'30–4'00", use: "Base" },
      Z3: { pace: "4'00–3'40", use: "Moderado" },
      Z4: { pace: "3'40–3'25", use: "Limiar" },
      Z5: { pace: "3'25–3'10", use: "Velocidade" },
    };
    const draft = generateGoalPlan({
      student: { ...demoStudents[0], level: "avançado", goal: "prova de 3 km", zones: fastZones },
      goalKm: 3, months: 2, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 45, baseSource: "feedback" },
    });
    const strong = draft.workouts.find((w) => w.week === 1 && w.weekday === "Terça")!;
    expect(strong.title).toContain("rápido");
    expect(strong.description).toContain("600 m em Z5");
    expect(strong.description).toContain("3'25–3'10");
    expect(strong.description).toContain("km/h");
    // Volume/longo de avançado, não de iniciante.
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeGreaterThan(8);
    expect(draft.weekPlans![0].volumeKm).toBeGreaterThan(30);
    expect(draft.summary).toContain("nível avançado com meta de 3 km");
  });
});
