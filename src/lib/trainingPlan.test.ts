import { describe, expect, it } from "vitest";
import { demoStudents, generateCycle, type Workout } from "./domain";
import { visibleStudentWorkouts } from "./studentWeek";
import {
  adjustZonesFromMonth,
  analyzeLastMonth,
  copiedZoneForLevel,
  copyPlanToStudent,
  generateGoalPlan,
  lastPlanStats,
  longRunCapKm,
  parseCreationRequest,
  planEndFromDuration,
  progressionFromEvolution,
  planGoalWeeks,
  studentPlanOptions,
  validateGoalInput,
  validatePlanPeriod,
  zonesToSaveOnPublish,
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
    // Modelo avançado de 21 km (2026-12-17): longão até 20 km.
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(20);
    const final = draft.workouts.filter((w) => w.week === 12);
    const goalWorkout = final.find((w) => w.type === "simulado" && w.distanceKm >= 21);
    expect(goalWorkout?.weekday).toBe("Sábado");
    expect(goalWorkout?.description).toContain("Bloco 3 · Treino alvo");
    expect(final.filter((w) => w !== goalWorkout).every((w) => w.distanceKm <= 5)).toBe(true);
    expect(draft.summary).toContain("Meta de 21 km em 3 meses");
    expect(draft.summary).toContain("só os treinos da semana atual");
  });

  it("42 km em 6 meses: 24 semanas e longão com teto de 32 km (modelo avançado derivado)", () => {
    const student = demoStudents[0];
    const draft = generateGoalPlan({
      student, goalKm: 42, months: 6, startsOn: "2027-01-04",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 40, baseSource: "feedback" },
    });
    expect(draft.weeks).toBe(24);
    expect(draft.workouts).toHaveLength(24 * 4);
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(32);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeGreaterThan(25);
    expect(draft.workouts.some((w) => w.distanceKm >= 42 && w.week === 24)).toBe(true); // total com blocos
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
      expect(draft.workouts.some((w) => w.distanceKm >= goalKm && w.week === 8)).toBe(true); // total com blocos
      // Treino forte de segunda em 4 blocos, com pace e velocidade.
      const strong = draft.workouts.find((w) => w.week === 1 && w.weekday === "Segunda")!;
      expect(strong.description).toContain("Bloco 1 · Educativos");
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
      expect(Math.max(...weeklyTotals(draft))).toBeLessThanOrEqual(24); // volume soma todos os blocos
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

  it("avançado + meta 21 km sem regressão: longo até 20 km e volume alto", () => {
    const draft = generateGoalPlan({
      student: demoStudents[0], // avançado, 4 dias
      goalKm: 21, months: 3, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 36, baseSource: "feedback" },
    });
    expect(Math.max(...longsOf(draft))).toBeLessThanOrEqual(20);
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
    expect(strong.description).toContain("600m Z5");
    expect(strong.description).toContain("3'25–3'10");
    expect(strong.description).toContain("km/h");
    // Volume/longo de avançado, não de iniciante.
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeGreaterThan(8);
    expect(draft.weekPlans![0].volumeKm).toBeGreaterThan(30);
    expect(draft.summary).toContain("nível avançado com meta de 3 km");
  });
});

describe("foco distância e data da meta (15 km hoje -> 21 km em junho)", () => {
  const zonesForPace = (base: string) =>
    base === "6"
      ? {
          Z1: { pace: "7'00–6'30", use: "Aquecimento" },
          Z2: { pace: "6'30–6'00", use: "Base" },
          Z3: { pace: "6'00–5'40", use: "Moderado" },
          Z4: { pace: "5'40–5'20", use: "Limiar" },
          Z5: { pace: "5'20–5'00", use: "Velocidade" },
        }
      : {
          Z1: { pace: "8'00–7'30", use: "Aquecimento" },
          Z2: { pace: "7'30–7'00", use: "Base" },
          Z3: { pace: "7'00–6'40", use: "Moderado" },
          Z4: { pace: "6'40–6'20", use: "Limiar" },
          Z5: { pace: "6'20–6'00", use: "Velocidade" },
        };

  const draftFor = (pace: string) =>
    generateGoalPlan({
      student: {
        ...demoStudents[1], frequency: 4, level: "intermediário",
        goal: "fazer os 21 km pela primeira vez", zones: zonesForPace(pace),
      },
      goalKm: 21, months: 6, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 32, baseSource: "feedback" },
      currentKm: 15, focus: "distancia", goalDate: "2027-06",
    });

  it("data da meta manda no prazo: dezembro -> junho são ~6 meses", () => {
    expect(validateGoalInput("21", "", "2027-06", "2026-12-21"))
      .toEqual({ goalKm: 21, months: 6, goalDate: "2027-06", monthsFromDate: true });
    // Mesmo com meses preenchido diferente, a data manda.
    expect(validateGoalInput("21", "3", "2027-06", "2026-12-21").months).toBe(6);
    expect(validateGoalInput("21", "", "2026-01", "2026-12-21").error).toBeTruthy();
    expect(validateGoalInput("21", "6").months).toBe(6);
  });

  it("intermediária, hoje 15 km a 6'00, meta 21 km em junho: longo 15 -> pico 18–19 km", () => {
    const draft = draftFor("6");
    expect(draft.weeks).toBe(24);
    expect(draft.goalFocus).toBe("distancia");
    expect(draft.goalDate).toBe("2027-06");
    const longs = draft.workouts.filter((w) => w.type === "longo");
    // Longo inicial ancorado nos 15 km que ela já corre.
    expect(longs[0].distanceKm).toBeGreaterThanOrEqual(14.5);
    expect(longs[0].distanceKm).toBeLessThanOrEqual(15.5);
    // Pico do longo entre 18 e 19 km, sem passar do teto.
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeGreaterThanOrEqual(18);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(19);
    // Subida gradual: nenhum salto grande de uma semana de carga para outra.
    const loadLongs = longs.filter((w) => draft.weekPlans![w.week - 1].phase !== "Recuperação");
    for (let i = 1; i < loadLongs.length; i += 1) {
      expect(loadLongs[i].distanceKm - loadLongs[i - 1].distanceKm).toBeLessThanOrEqual(1);
    }
    // Recuperação a cada 4ª semana e polimento no fim.
    expect(draft.weekPlans![3].phase).toBe("Recuperação");
    expect(draft.weekPlans![23].phase).toBe("Polimento");
    const volumes = draft.weekPlans!.map((w) => w.volumeKm);
    expect(Math.max(...volumes)).toBeGreaterThan(volumes[0]);
    // Última semana leve com os 21 km como treino alvo.
    const final = draft.workouts.filter((w) => w.week === 24);
    const goal = final.find((w) => w.type === "simulado" && w.distanceKm >= 21);
    expect(goal?.weekday).toBe("Sábado");
    expect(final.filter((w) => w !== goal).every((w) => w.distanceKm <= 7)).toBe(true);
    expect(draft.summary).toContain("Foco: evoluir na distância, não no pace");
    expect(draft.summary).toContain("junho de 2027");
    expect(draft.summary).toContain("hoje corre até 15 km → longo inicial de 15 km");
  });

  it("mesma aluna no pace 7'00: mesma lógica de distância, só o pace muda", () => {
    const six = draftFor("6");
    const seven = draftFor("7");
    const longs = (d: ReturnType<typeof draftFor>) =>
      d.workouts.filter((w) => w.type === "longo").map((w) => w.distanceKm);
    expect(longs(seven)).toEqual(longs(six));
    expect(seven.workouts.map((w) => w.distanceKm)).toEqual(six.workouts.map((w) => w.distanceKm));
    // Zonas mais lentas aparecem, sem exigir velocidade dela.
    expect(seven.workouts.some((w) => w.description.includes("7'30–7'00"))).toBe(true);
    expect(seven.summary).toContain("Foco: evoluir na distância");
  });

  it("foco distância não gera intervalado pesado em Z5", () => {
    const draft = draftFor("6");
    expect(draft.workouts.every((w) => !w.description.includes("Z5"))).toBe(true);
    expect(draft.workouts.every((w) => !/intervalado (forte|rápido)/i.test(w.title))).toBe(true);
    // Qualidade controlada em Z2/Z3 continua existindo.
    expect(draft.workouts.some((w) => w.description.includes("Z3"))).toBe(true);
  });
});

describe("zonas ajustadas pela análise do mês", () => {
  const zones = {
    Z1: { pace: "7'00–6'30", use: "Aquecimento" },
    Z2: { pace: "6'30–6'00", use: "Base" },
    Z3: { pace: "6'00–5'40", use: "Moderado" },
    Z4: { pace: "5'40–5'20", use: "Limiar" },
    Z5: { pace: "5'20–5'00", use: "Velocidade" },
  };
  const monthWorkouts = (prevPace: number, currPace: number): Workout[] => [
    ...["2026-10-20", "2026-10-27", "2026-11-03", "2026-11-10"].map((date) =>
      workout({ scheduledOn: date, status: "feito", actualKm: 10, actualPaceSeconds: prevPace })),
    ...["2026-11-18", "2026-11-25", "2026-12-02", "2026-12-09"].map((date) =>
      workout({ scheduledOn: date, status: "feito", actualKm: 10, actualPaceSeconds: currPace })),
  ];

  it("pace melhorou no mês: zonas deslocam para mais rápido dentro do teto", () => {
    // Pace médio e melhor treino: 6'00 -> 5'40 (melhora de 20 s/km).
    const analysis = analyzeLastMonth(monthWorkouts(360, 340), "aluno-1", TODAY);
    const adjustment = adjustZonesFromMonth(zones, analysis);
    expect(adjustment.changed).toBe(true);
    // Metade da melhora, teto de 15 s/km: desloca 10 s/km.
    expect(adjustment.shiftSeconds).toBe(10);
    expect(adjustment.previousZ5).toBe("5'20–5'00");
    expect(adjustment.newZ5).toBe("5'10–4'50");
    expect(adjustment.zones.Z2.pace).toBe("6'20–5'50");
    expect(adjustment.label).toContain("Zonas ajustadas pela análise do mês: Z5 de 5'20–5'00 para 5'10–4'50");
    // Cadastro original não é mutado pelo ajuste.
    expect(zones.Z5.pace).toBe("5'20–5'00");
  });

  it("melhora enorme respeita o teto mensal de 15 s/km", () => {
    const analysis = analyzeLastMonth(monthWorkouts(400, 320), "aluno-1", TODAY);
    const adjustment = adjustZonesFromMonth(zones, analysis);
    expect(adjustment.shiftSeconds).toBe(15);
    expect(adjustment.newZ5).toBe("5'05–4'45");
  });

  it("sem evolução ou sem dados: zonas iguais", () => {
    const stable = analyzeLastMonth(monthWorkouts(360, 358), "aluno-1", TODAY);
    expect(adjustZonesFromMonth(zones, stable).changed).toBe(false);
    expect(adjustZonesFromMonth(zones, stable).zones).toBe(zones);
    const empty = analyzeLastMonth([], "aluno-1", TODAY);
    const noData = adjustZonesFromMonth(zones, empty);
    expect(noData.changed).toBe(false);
    expect(noData.label).toContain("não há feedback suficiente");
    const noZones = { ...zones, Z5: { pace: "—", use: "Velocidade" } };
    expect(adjustZonesFromMonth(noZones, stable).changed).toBe(false);
  });

  it("piorou muito: alivia só 5 s/km, sem punir", () => {
    const analysis = analyzeLastMonth(monthWorkouts(340, 380), "aluno-1", TODAY);
    const adjustment = adjustZonesFromMonth(zones, analysis);
    expect(adjustment.shiftSeconds).toBe(-5);
    expect(adjustment.newZ5).toBe("5'25–5'05");
  });

  it("rascunho usa zonas novas; só publicar grava no cadastro", () => {
    const analysis = analyzeLastMonth(monthWorkouts(360, 340), "aluno-1", TODAY);
    const student = { ...demoStudents[1], frequency: 4 as const, level: "intermediário" as const, zones };
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 6, startsOn: "2026-12-21",
      analysis: { ...analysis, baseWeeklyKm: 32, baseSource: "feedback" },
      currentKm: 15, focus: "distancia", goalDate: "2027-06",
    });
    expect(draft.adjustedZones?.Z5.pace).toBe("5'10–4'50");
    expect(draft.summary).toContain("Zonas ajustadas pela análise do mês");
    // Treino sai com o pace da zona nova (Z2 6'20–5'50), não da antiga.
    expect(draft.workouts.some((w) => w.description.includes("6'20–5'50"))).toBe(true);
    // Gerar não grava: cadastro do aluno continua com as zonas antigas.
    expect(student.zones.Z5.pace).toBe("5'20–5'00");
    expect(zonesToSaveOnPublish(draft)).toBeNull();
    // Publicar grava as zonas novas.
    expect(zonesToSaveOnPublish({ ...draft, status: "publicado" })?.Z5.pace).toBe("5'10–4'50");
  });
});

describe("base das planilhas de Jefferson (2026-12-17)", () => {
  const beginner = { ...demoStudents[3], frequency: 3 as const, level: "iniciante" as const };

  it("iniciante 5 km em 4 meses: base sem Z5, regenerativa com queda forte, pico com tiro curto", () => {
    const draft = generateGoalPlan({
      student: beginner, goalKm: 5, months: 4, startsOn: "2027-01-04",
      analysis: emptyAnalysis(), currentKm: 3,
    });
    expect(draft.weeks).toBe(16);
    // Primeiras semanas (base): nenhum treino em Z5.
    const early = draft.workouts.filter((w) => w.week <= 4);
    expect(early.every((w) => !w.description.includes("Z5"))).toBe(true);
    // Semana regenerativa cai forte vs semana de carga anterior.
    const volumes = draft.weekPlans!.map((w) => w.volumeKm);
    expect(draft.weekPlans![3].phase).toBe("Recuperação");
    expect(volumes[3]).toBeLessThan(volumes[2]); // recua (blocos fixos pesam na semana leve)
    // Pico de meta curta ganha tiro curto de 500 m em Z5.
    expect(draft.workouts.some((w) => w.description.includes("500m Z5"))).toBe(true);
    // Longo continua baixo e sem aviso de prazo (4 meses é o da planilha).
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(8);
    expect(draft.summary).not.toContain("Prazo curto");
    expect(draft.summary).toContain("musculação/resistência de força");
  });

  it("iniciante meia em 6 meses já correndo 10 km: sem aviso, longo com teto próprio", () => {
    const draft = generateGoalPlan({
      student: { ...beginner, frequency: 4 as const }, goalKm: 21, months: 6,
      startsOn: "2027-01-04", analysis: emptyAnalysis(), currentKm: 10,
    });
    expect(draft.weeks).toBe(24);
    expect(draft.summary).not.toContain("Prazo curto");
    expect(draft.summary).not.toContain("pressupõe já correr");
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(14);
    // Meta longa não ganha tiro em Z5.
    expect(draft.workouts.every((w) => !w.description.includes("500m Z5"))).toBe(true);
  });

  it("iniciante maratona em 3 meses correndo 10 km: avisa prazo de 6 meses e base de 21 km", () => {
    const draft = generateGoalPlan({
      student: { ...beginner, frequency: 4 as const }, goalKm: 42, months: 3,
      startsOn: "2027-01-04", analysis: emptyAnalysis(), currentKm: 10,
    });
    expect(draft.summary).toContain("Prazo curto para a meta");
    expect(draft.summary).toContain("leva 6 meses");
    expect(draft.summary).toContain("pressupõe já correr 21 km");
    expect(draft.status).toBe("rascunho");
  });

  it("iniciante 10 km em 2 meses: avisa que a planilha de base leva 6 meses", () => {
    const draft = generateGoalPlan({
      student: beginner, goalKm: 10, months: 2, startsOn: "2027-01-04",
      analysis: emptyAnalysis(), currentKm: 5,
    });
    expect(draft.summary).toContain("Prazo curto para a meta");
    expect(draft.summary).toContain("leva 6 meses");
  });
});

describe("modelo avançado 21 km e 42 km derivado (planilha de Jefferson, 2026-12-17)", () => {
  const advanced5 = { ...demoStudents[2], frequency: 5 as const, level: "avançado" as const };
  const weeklyTotals = (draft: ReturnType<typeof generateGoalPlan>) => {
    const totals = new Map<number, number>();
    for (const w of draft.workouts) totals.set(w.week, (totals.get(w.week) ?? 0) + w.distanceKm);
    return [...totals.values()];
  };

  it("avançado 21 km em 3 meses, 5 dias: volume 52→72, longo 14→20 com final em ritmo, repetições em 2 blocos", () => {
    const draft = generateGoalPlan({
      student: advanced5, goalKm: 21, months: 3, startsOn: "2026-12-21",
      analysis: emptyAnalysis(), currentKm: 14,
    });
    expect(draft.weeks).toBe(12);
    // Modelo sem feedback: 52 km/semana de parte principal; o volume
    // mostrado soma todos os blocos, então fica acima disso.
    expect(draft.weekPlans![0].volumeKm).toBeGreaterThanOrEqual(52);
    expect(Math.max(...draft.weekPlans!.map((w) => w.volumeKm))).toBeGreaterThanOrEqual(72);
    expect(Math.max(...weeklyTotals(draft))).toBeGreaterThan(60);
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(longs[0].distanceKm).toBe(14);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBe(20);
    expect(longs.some((w) => w.description.includes("Longo específico") && w.description.includes("Z3") && w.description.includes("fechamento em ritmo"))).toBe(true);
    // Terça de repetições em 2 blocos, quinta de contínuo de ritmo.
    const tuesday = draft.workouts.find((w) => w.week === 1 && w.weekday === "Terça")!;
    expect(tuesday.title).toContain("Repetições em 2 blocos");
    expect(tuesday.description).toContain("2x4x800m Z4/Z5");
    expect(tuesday.description).toContain("Bloco 1 · Educativos");
    expect(tuesday.description).toContain("km/h");
    const thursday = draft.workouts.find((w) => w.week === 1 && w.weekday === "Quinta")!;
    expect(thursday.title).toContain("ritmo");
    // Quarta do modelo de 5 dias continua leve, nunca forte.
    const wednesdays = draft.workouts.filter((w) => w.weekday === "Quarta");
    expect(wednesdays.every((w) => w.type === "rodagem-leve")).toBe(true);
    // Recuperação na 4ª semana cai forte; sem aviso de base/prazo.
    expect(draft.weekPlans![3].phase).toBe("Recuperação");
    expect(draft.summary).toContain("Modelo avançado de 21 km");
    expect(draft.summary).not.toContain("pressupõe já correr");
    expect(draft.summary).not.toContain("Prazo curto");
  });

  it("avançado 21 km foco distância: mesmo volume/longo, qualidade controlada sem repetições", () => {
    const draft = generateGoalPlan({
      student: advanced5, goalKm: 21, months: 3, startsOn: "2026-12-21",
      analysis: emptyAnalysis(), currentKm: 14, focus: "distancia",
    });
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBe(20);
    expect(draft.workouts.every((w) => !w.title.includes("Repetições"))).toBe(true);
    expect(draft.summary).toContain("evoluir na distância");
  });

  it("avançado 42 km em 4 meses derivado do modelo: volume até 92, longo até 32, polimento de 3 semanas", () => {
    const draft = generateGoalPlan({
      student: advanced5, goalKm: 42, months: 4, startsOn: "2026-12-21",
      analysis: emptyAnalysis(), currentKm: 21,
    });
    expect(draft.weeks).toBe(16);
    expect(draft.weekPlans![0].volumeKm).toBeGreaterThanOrEqual(62); // total com blocos
    expect(Math.max(...draft.weekPlans!.map((w) => w.volumeKm))).toBeGreaterThanOrEqual(85);
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(longs[0].distanceKm).toBe(21);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBe(32);
    expect(longs.some((w) => w.description.includes("Longo específico"))).toBe(true);
    expect(draft.workouts.some((w) => w.title.includes("Repetições em 2 blocos"))).toBe(true);
    const taper = draft.weekPlans!.filter((w) => w.phase === "Polimento");
    expect(taper).toHaveLength(3);
    expect(draft.workouts.some((w) => w.week === 16 && w.distanceKm >= 42)).toBe(true); // total com blocos
    expect(draft.summary).toContain("Modelo avançado de 42 km");
    expect(draft.summary).not.toContain("pressupõe já correr");
  });

  it("avançado 42 km sem base de 21 km e prazo curto: avisa base pressuposta e prazo", () => {
    const draft = generateGoalPlan({
      student: advanced5, goalKm: 42, months: 2, startsOn: "2026-12-21",
      analysis: { ...emptyAnalysis(), baseWeeklyKm: 40, baseSource: "feedback" }, currentKm: 15,
    });
    expect(draft.summary).toContain("pressupõe já correr 21 km");
    expect(draft.summary).toContain("Prazo curto para a meta");
    expect(draft.status).toBe("rascunho");
  });
});

describe("planilha com data de início e de fim", () => {
  it("resto de dezembro, 3 dias sem meta: só os treinos de 18/12 a 31/12/2026", () => {
    const draft = generateCycle({
      student: demoStudents[1], // 3 dias: seg forte, qua leve, sáb longo
      startsOn: "2026-12-18", endsOn: "2026-12-31",
    });
    expect(draft.workouts.map((w) => w.scheduledOn)).toEqual([
      "2026-12-19", "2026-12-21", "2026-12-23",
      "2026-12-26", "2026-12-28", "2026-12-30",
    ]);
    expect(draft.workouts.map((w) => w.weekday)).toEqual([
      "Sábado", "Segunda", "Quarta", "Sábado", "Segunda", "Quarta",
    ]);
    expect(draft.summary).toContain("Planilha de 18/12/2026 a 31/12/2026: 6 treinos");
    expect(draft.startsOn).toBe("2026-12-18");
    expect(draft.endsOn).toBe("2026-12-31");
    expect(draft.status).toBe("rascunho");
  });

  it("semana parcial no modelo de 5 dias: quarta continua leve e nada fora do intervalo", () => {
    const draft = generateCycle({
      student: demoStudents[2], // 5 dias
      startsOn: "2026-12-23", endsOn: "2026-12-27",
    });
    expect(draft.workouts.map((w) => [w.scheduledOn, w.weekday])).toEqual([
      ["2026-12-23", "Quarta"], ["2026-12-24", "Quinta"], ["2026-12-26", "Sábado"],
    ]);
    expect(draft.workouts[0].type).toBe("rodagem-leve");
    expect(draft.workouts[0].description).toContain("Z1/Z2");
  });

  it("fim antes do início: erro claro em português e não gera", () => {
    expect(validatePlanPeriod("2026-12-18", "2026-12-31")).toEqual({ days: 14, calendarWeeks: 3 });
    expect(validatePlanPeriod("2026-12-31", "2026-12-18").error)
      .toContain("data de fim da planilha está antes da data de início");
    expect(() => generateCycle({
      student: demoStudents[1], startsOn: "2026-12-31", endsOn: "2026-12-18",
    })).toThrow("antes da data de início");
    expect(() => generateGoalPlan({
      student: demoStudents[1], goalKm: 10, months: 1, startsOn: "2026-12-31",
      endsOn: "2026-12-18", analysis: emptyAnalysis(),
    })).toThrow("antes da data de início");
  });

  it("meta depois do fim: gera só até o fim, avisa e não força treino alvo", () => {
    const draft = generateGoalPlan({
      student: { ...demoStudents[1], frequency: 3, level: "intermediário" },
      goalKm: 21, months: 1, startsOn: "2026-12-18", endsOn: "2026-12-31",
      goalDate: "2027-06", focus: "distancia", currentKm: 15,
      analysis: emptyAnalysis(),
    });
    expect(draft.workouts.map((w) => w.scheduledOn)).toEqual([
      "2026-12-19", "2026-12-21", "2026-12-23",
      "2026-12-26", "2026-12-28", "2026-12-30",
    ]);
    expect(draft.workouts.every((w) => w.type !== "simulado" && w.type !== "prova")).toBe(true);
    expect(draft.summary).toContain("Planilha de 18/12/2026 a 31/12/2026: 6 treinos");
    expect(draft.summary).toContain("planilha termina antes da meta");
    expect(draft.summary).toContain("junho de 2027");
    expect(draft.summary).not.toContain("Prazo curto");
  });

  it("iniciante de meta 5 km em período curto: longo baixo, sem Z5 e sem 15 km", () => {
    const draft = generateGoalPlan({
      student: { ...demoStudents[3], frequency: 3, level: "iniciante", goal: "fazer até 5 km" },
      goalKm: 5, months: 1, startsOn: "2026-12-18", endsOn: "2026-12-31",
      currentKm: 3, analysis: emptyAnalysis(),
    });
    const longs = draft.workouts.filter((w) => w.type === "longo");
    expect(longs.map((w) => w.scheduledOn)).toEqual(["2026-12-19", "2026-12-26"]);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(4);
    expect(Math.max(...draft.workouts.map((w) => w.distanceKm))).toBeLessThanOrEqual(8); // total com blocos; longo segue ≤ 4
    expect(draft.workouts.every((w) => !w.description.includes("Z5"))).toBe(true);
    expect(draft.workouts.some((w) => w.description.includes("Bloco 1 · Educativos"))).toBe(true);
    expect(draft.workouts.some((w) => w.description.includes("km/h"))).toBe(true);
  });

  it("foco distância no recorte sem meta: qualidade controlada, sem Z4/Z5", () => {
    const draft = generateCycle({
      student: demoStudents[0], startsOn: "2026-12-18", endsOn: "2026-12-31",
      focus: "distancia",
    });
    expect(draft.workouts.length).toBeGreaterThan(0);
    expect(draft.workouts.every((w) => (w.scheduledOn || "") >= "2026-12-18" && (w.scheduledOn || "") <= "2026-12-31")).toBe(true);
    expect(draft.workouts.every((w) => !w.description.includes("Z4") && !w.description.includes("Z5"))).toBe(true);
  });

  it("sem data de fim, comportamento atual fica igual", () => {
    const cycle = generateCycle({ student: demoStudents[1], weeks: 4, startsOn: "2026-12-14" });
    expect(cycle.workouts).toHaveLength(12);
    expect(cycle.endsOn).toBeUndefined();
    const goal = generateGoalPlan({
      student: demoStudents[1], goalKm: 10, months: 1, startsOn: "2026-12-14",
      analysis: emptyAnalysis(),
    });
    expect(goal.weeks).toBe(4);
    expect(goal.workouts.some((w) => w.type === "simulado" && w.distanceKm >= 10)).toBe(true); // total com blocos
    expect(goal.summary).not.toContain("Planilha de");
  });
});

describe("formato distância, zona, pace e velocidade no período (2026-12-18)", () => {
  const proibidos = ["km em Z", "m em Z", "leve em Z", "leves em Z", " km Z", " m Z", "contínuos em", "começo em Z", "fechamento em Z", "ritmo Z3", "metade em Z"];

  it("resto de dezembro, avançado 21 km e nunca correu sem formato antigo", () => {
    const dezembro = generateGoalPlan({
      student: { ...demoStudents[1], frequency: 3, level: "intermediário" },
      goalKm: 21, months: 1, startsOn: "2026-12-18", endsOn: "2026-12-31",
      focus: "distancia", currentKm: 15, analysis: emptyAnalysis(),
    });
    const avancado = generateGoalPlan({
      student: { ...demoStudents[0], frequency: 5, level: "avançado" },
      goalKm: 21, months: 3, startsOn: "2026-12-14", currentKm: 14,
      analysis: emptyAnalysis(),
    });
    const nunca = generateGoalPlan({
      student: { ...demoStudents[3], frequency: 3, level: "iniciante" },
      goalKm: 5, months: 4, startsOn: "2026-12-14", currentKm: 0,
      analysis: emptyAnalysis(),
    });
    for (const draft of [dezembro, avancado, nunca]) {
      for (const workout of draft.workouts) {
        for (const padrao of proibidos) expect(workout.description).not.toContain(padrao);
      }
    }
    // Repetições em 2 blocos: distância, zona e recuperação no formato novo.
    const reps = avancado.workouts.find((w) => w.title === "Repetições em 2 blocos")!;
    expect(reps.description).toMatch(/2x4x800m Z4\/Z5 \(/);
    expect(reps.description).toContain("[200m trote Z1 (");
    expect(reps.description).toContain("regenerativo curto Z1 (");
    // Longo específico: fechamento em ritmo depois da zona.
    const longo = avancado.workouts.find((w) => w.description.includes("Longo específico"))!;
    expect(longo.description).toMatch(/km Z2 \(.*\) \+ \d+(,\d+)?km Z3 \(.*\), fechamento em ritmo = /);
    // Nunca correu: minutos/metros, sem zona forçada.
    for (const workout of nunca.workouts.filter((w) => w.type === "corre-caminha")) {
      expect(workout.description).toMatch(/^\d+min alternando /);
      expect(workout.description).not.toContain("Z1/Z2");
    }
  });
});

describe("pedido escrito na descrição da Criação de treinos (2026-12-18)", () => {
  const PEDIDO = "crie novo treino para 30 dias tirando base na última planilha só melhorando conforme a evolução que ele teve";

  function lastPlanWorkouts(studentId: string, weekly: [number, number, number], cycleId = "ciclo-dezembro") {
    // 4 semanas publicadas: seg forte, qua leve, sáb longo.
    const list: Workout[] = [];
    const mondays = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"];
    mondays.forEach((monday, index) => {
      const add = (days: number) => {
        const date = new Date(`${monday}T12:00:00`);
        date.setDate(date.getDate() + days);
        return date.toISOString().slice(0, 10);
      };
      list.push(workout({ studentId, cycleId, cycleTitle: "Treinos de dezembro", cycleStartsOn: "2026-11-16", week: index + 1, weekday: "Segunda", title: "Intervalado forte", type: "intervalado", distanceKm: weekly[0], scheduledOn: add(0) }));
      list.push(workout({ studentId, cycleId, cycleTitle: "Treinos de dezembro", cycleStartsOn: "2026-11-16", week: index + 1, weekday: "Quarta", title: "Rodagem leve", type: "rodagem-leve", distanceKm: weekly[1], scheduledOn: add(2) }));
      list.push(workout({ studentId, cycleId, cycleTitle: "Treinos de dezembro", cycleStartsOn: "2026-11-16", week: index + 1, weekday: "Sábado", title: "Longo progressivo", type: "longo", distanceKm: weekly[2], scheduledOn: add(5) }));
    });
    return list;
  }

  function goodAnalysis() {
    const list: Workout[] = [];
    for (const date of ["2026-10-20", "2026-10-27", "2026-11-03", "2026-11-10"]) {
      list.push(workout({ scheduledOn: date, status: "feito", actualKm: 10, distanceKm: 10, actualPaceSeconds: 360 }));
    }
    for (const date of ["2026-11-18", "2026-11-21", "2026-11-25", "2026-11-28", "2026-12-02", "2026-12-05", "2026-12-09", "2026-12-12"]) {
      list.push(workout({ scheduledOn: date, status: "feito", actualKm: 10, distanceKm: 10, actualPaceSeconds: 340 }));
    }
    return analyzeLastMonth(list, "aluno-1", TODAY);
  }

  it("parser reconhece o exemplo literal dele, com e sem acento", () => {
    const parsed = parseCreationRequest(PEDIDO);
    expect(parsed.durationDays).toBe(30);
    expect(parsed.useLastPlan).toBe(true);
    expect(parsed.useEvolution).toBe(true);
    expect(parsed.hasUnrecognizedPart).toBe(false);
    expect(parsed.understoodLabel).toBe(
      "Entendi: 30 dias de planilha · base na última planilha do aluno · progressão conforme a evolução do último mês.",
    );
    expect(parseCreationRequest("CRIE TREINO PARA 4 SEMANAS, BASE NA ULTIMA PLANILHA, PROGREDIR").durationDays).toBe(28);
    expect(parseCreationRequest("novo treino para 2 meses pelo último ciclo").durationDays).toBe(60);
    expect(parseCreationRequest("novo treino para 1 mês").durationDays).toBe(30);
  });

  it("texto não reconhecido avisa sem fingir que entendeu", () => {
    const parsed = parseCreationRequest("quero treino sem sábado e com tiro na areia");
    expect(parsed.recognized).toBe(false);
    expect(parsed.hasUnrecognizedPart).toBe(true);
    const partial = parseCreationRequest("30 dias sem treino no sábado");
    expect(partial.durationDays).toBe(30);
    expect(partial.hasUnrecognizedPart).toBe(true);
  });

  it("30 dias a partir de 18/12/2026 termina em 16/01/2027, só treinos no intervalo", () => {
    expect(planEndFromDuration("2026-12-18", 30)).toBe("2027-01-16");
    const student = { ...demoStudents[1], id: "aluno-1", frequency: 3 as const, level: "intermediário" as const };
    const lastPlan = lastPlanStats(lastPlanWorkouts("aluno-1", [8, 7, 15]), "aluno-1");
    expect(lastPlan?.weeklyKm).toBe(30);
    expect(lastPlan?.longKm).toBe(15);
    const analysis = goodAnalysis();
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 2, startsOn: "2026-12-18",
      endsOn: planEndFromDuration("2026-12-18", 30),
      currentKm: 15, focus: "distancia", analysis,
      creationRequest: {
        request: parseCreationRequest(PEDIDO),
        lastPlan,
        progression: progressionFromEvolution(analysis, student.level),
      },
    });
    expect(draft.endsOn).toBe("2027-01-16");
    expect(draft.workouts.every((w) => (w.scheduledOn || "") >= "2026-12-18" && (w.scheduledOn || "") <= "2027-01-16")).toBe(true);
    expect(draft.workouts.at(-1)?.scheduledOn).toBe("2027-01-16"); // sábado, longo
    expect(draft.summary).toContain(`Seu pedido: "${PEDIDO}"`);
    expect(draft.summary).toContain("30 dias de 18/12/2026 a 16/01/2027");
    expect(draft.summary).toContain("base na última planilha");
    expect(draft.summary).toContain("30 km/semana planejados");
    expect(draft.summary).toContain("progressão conforme a evolução");
    expect(draft.status).toBe("rascunho");
  });

  it("base na última planilha ancora volume e longo, sem reiniciar baixo", () => {
    const student = { ...demoStudents[1], id: "aluno-1", frequency: 3 as const, level: "intermediário" as const };
    const lastPlan = lastPlanStats(lastPlanWorkouts("aluno-1", [8, 7, 15]), "aluno-1");
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 2, startsOn: "2026-12-18", endsOn: "2027-01-16",
      currentKm: 15, focus: "distancia", analysis: emptyAnalysis(),
      creationRequest: { request: parseCreationRequest(PEDIDO), lastPlan, progression: null },
    });
    // Primeira semana completa (seg 21/12) perto dos 30 km/semana da base.
    const week2 = draft.workouts.filter((w) => w.week === 2).reduce((sum, w) => sum + w.distanceKm, 0);
    expect(week2).toBeGreaterThanOrEqual(27);
    const firstLong = draft.workouts.find((w) => w.type === "longo");
    expect(firstLong?.distanceKm).toBeGreaterThanOrEqual(14);
  });

  it("evolução boa progride mais que evolução fraca ou sem feedback", () => {
    const student = { ...demoStudents[1], id: "aluno-1", frequency: 3 as const, level: "intermediário" as const };
    const lastPlan = lastPlanStats(lastPlanWorkouts("aluno-1", [8, 7, 15]), "aluno-1");
    const build = (analysis: ReturnType<typeof analyzeLastMonth>) => generateGoalPlan({
      student, goalKm: 21, months: 2, startsOn: "2026-12-18", endsOn: "2027-01-16",
      currentKm: 15, focus: "pace", analysis,
      creationRequest: {
        request: parseCreationRequest(PEDIDO), lastPlan,
        progression: progressionFromEvolution(analysis, student.level),
      },
    });
    const good = build(goodAnalysis());
    const none = build(emptyAnalysis());
    const peakOf = (draft: ReturnType<typeof generateGoalPlan>) =>
      Math.max(...(draft.weekPlans || []).map((week) => week.volumeKm));
    expect(progressionFromEvolution(goodAnalysis(), student.level).level).toBe("boa");
    expect(progressionFromEvolution(emptyAnalysis(), student.level).level).toBe("sem-feedback");
    expect(peakOf(good)).toBeGreaterThan(peakOf(none));
    expect(none.summary).toContain("sem feedback suficiente");
    expect(none.summary).toContain("sem evolução inventada");
  });

  it("iniciante de meta 5 km com última planilha alta continua com longo baixo", () => {
    const student = { ...demoStudents[3], id: "aluno-1", frequency: 3 as const, level: "iniciante" as const, goal: "fazer até 5 km" };
    const lastPlan = lastPlanStats(lastPlanWorkouts("aluno-1", [9, 8, 15]), "aluno-1");
    expect(lastPlan?.longKm).toBe(15);
    const draft = generateGoalPlan({
      student, goalKm: 5, months: 2, startsOn: "2026-12-18", endsOn: "2027-01-16",
      currentKm: 3, analysis: emptyAnalysis(),
      creationRequest: {
        request: parseCreationRequest(PEDIDO), lastPlan,
        progression: progressionFromEvolution(emptyAnalysis(), student.level),
      },
    });
    expect(Math.max(...draft.workouts.map((w) => w.distanceKm))).toBeLessThanOrEqual(8); // total com blocos; longo segue ≤ 4
    expect(draft.summary).toContain("teto do nível/meta segurou a base da última planilha");
  });

  it("resumo mostra planilha anterior feita, km do mês, meta do campo e zonas antiga → nova", () => {
    const zones = {
      Z1: { pace: "7'00–6'30", use: "Aquecimento" },
      Z2: { pace: "6'30–6'00", use: "Base" },
      Z3: { pace: "6'00–5'40", use: "Moderado" },
      Z4: { pace: "5'40–5'20", use: "Limiar" },
      Z5: { pace: "5'20–5'00", use: "Velocidade" },
    };
    const student = { ...demoStudents[1], id: "aluno-1", frequency: 3 as const, level: "intermediário" as const, zones };
    const previous = lastPlanWorkouts("aluno-1", [8, 7, 15]).map((w, index) =>
      index < 9 ? { ...w, status: "feito" as const, actualKm: w.distanceKm } : w);
    const lastPlan = lastPlanStats(previous, "aluno-1", "2026-12-18");
    expect(lastPlan?.doneKm).toBe(90);
    expect(lastPlan?.adherencePercent).toBe(75);
    const analysis = goodAnalysis();
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 2, startsOn: "2026-12-18", endsOn: "2027-01-16",
      currentKm: 15, focus: "distancia", analysis,
      creationRequest: {
        request: parseCreationRequest(PEDIDO), lastPlan,
        progression: progressionFromEvolution(analysis, student.level),
        goalKmSource: "campo",
      },
    });
    expect(draft.summary).toContain("base na planilha anterior");
    expect(draft.summary).toContain("90 km feitos");
    expect(draft.summary).toContain("adesão de 75% nos 12 treinos vencidos");
    expect(draft.summary).toContain("80 km feitos no último mês");
    expect(draft.summary).toContain("meta de 21 km escolhida nos campos abaixo manda no teto e na direção");
    expect(draft.summary).toContain("Z5 5'20–5'00 → 5'10–4'50");
    expect(draft.summary).toContain("só são gravadas no cadastro ao aprovar e publicar");
    expect(draft.adjustedZones?.Z5.pace).toBe("5'10–4'50");
    expect(student.zones.Z5.pace).toBe("5'20–5'00");
  });

  it("primeira planilha sem base anterior com desenho da semana (caso real 2026-12-20)", () => {
    const texto = "crie novo treino sem base anterior voltado a melhorar pace sendo treino segunda leve ,terça forte, quarta regenerativos quinta folga sabado longo e domingo folga";
    const parsed = parseCreationRequest(texto);
    expect(parsed.recognized).toBe(true);
    expect(parsed.noPreviousBase).toBe(true);
    expect(parsed.useLastPlan).toBe(false);
    expect(parsed.focus).toBe("pace");
    expect(parsed.weekDesign).toEqual({
      "Segunda": "leve", "Terça": "forte", "Quarta": "regenerativo",
      "Quinta": "folga", "Sábado": "longo", "Domingo": "folga",
    });
    expect(parsed.hasUnrecognizedPart).toBe(false);
    expect(parsed.understoodLabel).toBe(
      "Entendi: primeira planilha sem base anterior · foco melhorar o pace · " +
      "seg leve, ter forte, qua regenerativo, qui folga, sex folga, sáb longo, dom folga.",
    );
    // Variações com acento e outras palavras.
    const variacao = parseCreationRequest(
      "primeira planilha dela, foco no pace: segunda-feira leve, terça intervalado, quarta regenerativo, quinta descanso, sexta educativos, sábado longão, domingo folga",
    );
    expect(variacao.noPreviousBase).toBe(true);
    expect(variacao.focus).toBe("pace");
    expect(variacao.weekDesign?.["Terça"]).toBe("intervalado");
    expect(variacao.weekDesign?.["Sexta"]).toBe("educativos");
    expect(variacao.hasUnrecognizedPart).toBe(false);
    expect(parseCreationRequest("sem planilha anterior, evoluir na distância, segunda ritmo e sábado longo").focus)
      .toBe("distancia");
  });

  it("desenho da semana manda nos dias/tipos, com tetos de iniciante 5 km e zonas dela", () => {
    const texto = "crie novo treino sem base anterior voltado a melhorar pace sendo treino segunda leve ,terça forte, quarta regenerativos quinta folga sabado longo e domingo folga";
    const zones = {
      Z1: { pace: "7'30–7'00", use: "Aquecimento" },
      Z2: { pace: "7'00–6'30", use: "Base" },
      Z3: { pace: "6'30–6'10", use: "Moderado" },
      Z4: { pace: "6'10–5'50", use: "Limiar" },
      Z5: { pace: "5'50–5'30", use: "Velocidade" },
    };
    // Cadastro importado em 3 dias e análise com base alta: nem o
    // modelo antigo nem o mês anterior podem mandar na primeira planilha.
    const student = { ...demoStudents[3], id: "aluna-nova", frequency: 3 as const, level: "iniciante" as const, zones };
    const draft = generateGoalPlan({
      student, goalKm: 5, months: 1, startsOn: "2026-12-21",
      endsOn: planEndFromDuration("2026-12-21", 28),
      currentKm: null, focus: "distancia", analysis: goodAnalysis(),
      creationRequest: {
        request: parseCreationRequest(texto),
        lastPlan: lastPlanStats(lastPlanWorkouts("aluna-nova", [9, 8, 15]), "aluna-nova"),
        progression: progressionFromEvolution(goodAnalysis(), student.level),
        goalKmSource: "campo",
      },
    });
    expect(draft.goalFocus).toBe("pace");
    expect(draft.status).toBe("rascunho");
    const week1 = draft.workouts.filter((w) => w.week === 1);
    expect(week1.map((w) => w.weekday)).toEqual(["Segunda", "Terça", "Quarta", "Sábado"]);
    expect(week1.map((w) => w.title)).toEqual([
      "Rodagem leve", "Forte controlado", "Rodagem regenerativa", "Longo progressivo",
    ]);
    // Nenhuma semana tem treino em quinta, sexta ou domingo.
    expect(draft.workouts.every((w) => ["Segunda", "Terça", "Quarta", "Sábado"].includes(w.weekday))).toBe(true);
    // Longo inicial baixo e teto de iniciante meta 5 km em tudo.
    expect(week1.find((w) => w.weekday === "Sábado")?.distanceKm).toBeLessThanOrEqual(3.5);
    expect(Math.max(...draft.workouts.map((w) => w.distanceKm))).toBeLessThanOrEqual(8);
    expect(draft.workouts.filter((w) => w.type === "longo").every((w) => w.distanceKm <= 8)).toBe(true);
    // Forte em 4 blocos, controlado no começo, pace/velocidade das zonas dela.
    const forte = week1.find((w) => w.weekday === "Terça")!;
    expect(forte.description).toContain("Bloco 1 · Educativos");
    expect(forte.description).toContain("Bloco 2 · Aquecimento");
    expect(forte.description).toContain("Bloco 3 · Treino alvo");
    expect(forte.description).toContain("Bloco 4 · Desaquecimento");
    expect(forte.description).toContain("Z3/Z4 (");
    expect(forte.description).not.toContain("Z5");
    expect(week1.find((w) => w.weekday === "Segunda")?.description).toMatch(/km Z1\/Z2 \(/);
    expect(week1.find((w) => w.weekday === "Quarta")?.description).toMatch(/km Z1 \(7'30–7'00\/km · /);
    expect(draft.summary).toContain("primeira planilha sem base anterior");
    expect(draft.summary).toContain("seg leve, ter forte, qua regenerativo, qui folga, sex folga, sáb longo, dom folga");
    expect(draft.summary).not.toContain("base na planilha anterior");
    expect(draft.summary).not.toContain("não foi reconhecida");
    // Recorte de 28 dias sem data da meta: sem treino alvo forçado,
    // o último sábado continua sendo o longo do desenho.
    const last = draft.workouts.at(-1)!;
    expect(last.weekday).toBe("Sábado");
    expect(last.type).toBe("longo");
  });

  it("frase exata de 2026-12-22: ter/qui/sáb, tipos no plural, logo=longo, leve mínimo 8 km", () => {
    const texto = "crie um treino para 28 dias progredindo do histórico de treino anterior ajustando as zonas de treino mudando para terça quinta e sabado terças treino fortes e quinta leves ao sabado logo os leves todos acima de 8km";
    const parsed = parseCreationRequest(texto);
    expect(parsed.durationDays).toBe(28);
    expect(parsed.useLastPlan).toBe(true);
    expect(parsed.useEvolution).toBe(true);
    expect(parsed.adjustZones).toBe(true);
    expect(parsed.easyMinKm).toBe(8);
    expect(parsed.weekDesign).toEqual({
      "Terça": "forte", "Quinta": "leve", "Sábado": "longo",
    });
    expect(parsed.hasUnrecognizedPart).toBe(false);
    expect(parsed.understoodLabel).toBe(
      "Entendi: 28 dias de planilha · base no histórico anterior · " +
      "progressão conforme a evolução do último mês · zonas ajustadas · " +
      "seg folga, ter forte, qua folga, qui leve (mínimo 8 km), sex folga, sáb longo, dom folga.",
    );
    // Variações naturais do piso e da lista de dias.
    expect(parseCreationRequest("28 dias, leve no mínimo 8 km").easyMinKm).toBe(8);
    expect(parseCreationRequest("distância menor ser por exemplo 8 km").easyMinKm).toBe(8);
    expect(parseCreationRequest("leves acima de 7,5km").easyMinKm).toBe(7.5);
    expect(parseCreationRequest("nenhum leve abaixo de 6 km").easyMinKm).toBe(6);
    expect(parseCreationRequest("mudando para terça, quinta e sábado").weekDesign)
      .toEqual({ "Terça": "forte", "Quinta": "leve", "Sábado": "longo" });
    // "logo" fora de dia não vira longo nem some do aviso.
    const logoSolto = parseCreationRequest("28 dias, logo depois do feriado");
    expect(logoSolto.weekDesign).toBeUndefined();
    expect(logoSolto.hasUnrecognizedPart).toBe(true);
  });

  it("frase exata gera ter forte, qui leve ≥8 km e sáb longo, com zonas visíveis", () => {
    const texto = "crie um treino para 28 dias progredindo do histórico de treino anterior ajustando as zonas de treino mudando para terça quinta e sabado terças treino fortes e quinta leves ao sabado logo os leves todos acima de 8km";
    const zones = {
      Z1: { pace: "7'00–6'30", use: "Aquecimento" },
      Z2: { pace: "6'30–6'00", use: "Base" },
      Z3: { pace: "6'00–5'40", use: "Moderado" },
      Z4: { pace: "5'40–5'20", use: "Limiar" },
      Z5: { pace: "5'20–5'00", use: "Velocidade" },
    };
    const student = { ...demoStudents[1], id: "aluno-1", frequency: 3 as const, level: "intermediário" as const, zones };
    const analysis = goodAnalysis();
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 1, startsOn: "2027-01-05",
      endsOn: planEndFromDuration("2027-01-05", 28),
      currentKm: 15, focus: "distancia", analysis,
      creationRequest: {
        request: parseCreationRequest(texto),
        lastPlan: lastPlanStats(lastPlanWorkouts("aluno-1", [8, 7, 15]), "aluno-1"),
        progression: progressionFromEvolution(analysis, student.level),
        goalKmSource: "campo",
      },
    });
    expect(draft.endsOn).toBe("2027-02-01");
    // Só terça, quinta e sábado — nada nos dias antigos seg/qua.
    expect([...new Set(draft.workouts.map((w) => w.weekday))].sort())
      .toEqual(["Quinta", "Sábado", "Terça"]);
    const week1 = draft.workouts.filter((w) => w.week === 1);
    expect(week1.map((w) => [w.weekday, w.scheduledOn])).toEqual([
      ["Terça", "2027-01-05"], ["Quinta", "2027-01-07"], ["Sábado", "2027-01-09"],
    ]);
    // Leve nunca abaixo de 8 km (veio 4 km antes da correção).
    const leves = draft.workouts.filter((w) => w.weekday === "Quinta");
    expect(leves.length).toBeGreaterThan(0);
    expect(leves.every((w) => w.distanceKm >= 8)).toBe(true);
    expect(leves[0].description).toMatch(/^8km Z1\/Z2 \(/);
    // Forte na terça nos 4 blocos novos; longo no sábado.
    const forte = week1.find((w) => w.weekday === "Terça")!;
    expect(forte.description).toContain("Bloco 1 · Educativos");
    expect(forte.description).toContain("Bloco 2 · Aquecimento");
    expect(week1.find((w) => w.weekday === "Sábado")?.type).toBe("longo");
    expect(draft.summary).toContain("ter forte, qua folga, qui leve (mínimo 8 km)");
    expect(draft.summary).toContain("treino leve com mínimo de 8 km, como pedido");
    expect(draft.summary).not.toContain("não foi reconhecida");
    // Zonas ajustadas visíveis antes → depois no resumo.
    expect(draft.summary).toContain("zonas do mês anterior → zonas novas deste ciclo: Z1 7'00–6'30 → 6'50–6'20");
    expect(draft.summary).toContain("análise do mês anterior: 80 km feitos, adesão de 100%, média de 18,7 km/semana, pace médio 5'40/km");
    expect(draft.summary).toContain("Z5 5'20–5'00 → 5'10–4'50");
    expect(draft.adjustedZones?.Z5.pace).toBe("5'10–4'50");
  });

  it("sem evolução no mês, resumo diz zonas mantidas e por quê; piso de iniciante é segurado", () => {
    const texto = "crie um treino para 28 dias progredindo do histórico de treino anterior ajustando as zonas de treino mudando para terça quinta e sabado terças treino fortes e quinta leves ao sabado logo os leves todos acima de 8km";
    const student = { ...demoStudents[1], id: "aluno-1", frequency: 3 as const, level: "intermediário" as const };
    const draft = generateGoalPlan({
      student, goalKm: 21, months: 1, startsOn: "2027-01-05",
      endsOn: planEndFromDuration("2027-01-05", 28),
      currentKm: 15, focus: "distancia", analysis: emptyAnalysis(),
      creationRequest: {
        request: parseCreationRequest(texto),
        lastPlan: lastPlanStats(lastPlanWorkouts("aluno-1", [8, 7, 15]), "aluno-1"),
        progression: progressionFromEvolution(emptyAnalysis(), student.level),
        goalKmSource: "campo",
      },
    });
    expect(draft.summary).toContain(
      "zonas do mês anterior mantidas neste ciclo (Z5 ≤4'20): ainda não há feedback suficiente do último mês para ajustar as zonas sem inventar evolução",
    );
    expect(draft.adjustedZones).toBeUndefined();
    // Iniciante meta 5 km: piso de 8 km não passa do teto de segurança.
    const beginner = { ...demoStudents[3], id: "aluno-1", frequency: 3 as const, level: "iniciante" as const };
    const beginnerDraft = generateGoalPlan({
      student: beginner, goalKm: 5, months: 1, startsOn: "2027-01-05",
      endsOn: planEndFromDuration("2027-01-05", 28),
      currentKm: 3, focus: "distancia", analysis: emptyAnalysis(),
      creationRequest: {
        request: parseCreationRequest(texto),
        lastPlan: null,
        progression: progressionFromEvolution(emptyAnalysis(), beginner.level),
        goalKmSource: "campo",
      },
    });
    expect(beginnerDraft.workouts.filter((w) => w.weekday === "Quinta")
      .every((w) => w.distanceKm <= 5)).toBe(true);
    expect(beginnerDraft.summary).toContain("leve com mínimo de 8 km pedido, mas o teto de segurança");
  });

  it("sem descrição, o comportamento atual fica igual", () => {
    expect(parseCreationRequest("").recognized).toBe(false);
    const draft = generateGoalPlan({
      student: demoStudents[1], goalKm: 10, months: 1, startsOn: "2026-12-14",
      analysis: emptyAnalysis(),
    });
    expect(draft.summary).not.toContain("Seu pedido:");
    expect(draft.weeks).toBe(4);
  });
});

describe("copiar treino de outro aluno (2026-12-18)", () => {
  const zonesFor = (z1: string, z2: string, z3: string, z4: string, z5: string) => ({
    Z1: { pace: z1, use: "Aquecimento" },
    Z2: { pace: z2, use: "Base" },
    Z3: { pace: z3, use: "Moderado" },
    Z4: { pace: z4, use: "Limiar" },
    Z5: { pace: z5, use: "Velocidade" },
  });
  const sourceStudent = {
    ...demoStudents[0], id: "origem", name: "Aluno Origem", level: "avançado" as const,
    zones: zonesFor("6'00–5'30", "5'30–5'10", "5'10–4'50", "4'50–4'30", "4'30–4'10"),
  };
  const sourceWorkouts: Workout[] = [
    workout({
      id: "o1", studentId: "origem", cycleId: "ciclo-a", cycleTitle: "Dezembro", cycleStartsOn: "2026-12-14",
      week: 1, weekday: "Segunda", title: "Intervalado forte", type: "intervalado", distanceKm: 9,
      scheduledOn: "2026-12-14", status: "feito", actualKm: 9, feedback: "foi bem", effort: 8,
      description: [
        "Bloco 1 · Educativos: educativos técnicos + mobilidade + 3x200m acelerações.",
        "Bloco 2 · Aquecimento: 1km Z1 (6'00–5'30/km · 10,0–10,9 km/h) + 400m Z1 (6'00–5'30/km · 10,0–10,9 km/h).",
        "Bloco 3 · Treino alvo: 6x1.000m Z4 (4'50–4'30/km · 12,4–13,3 km/h) com [2' trote Z1 (6'00–5'30/km · 10,0–10,9 km/h)] + 4x400m Z5 (4'30–4'10/km · 13,3–14,4 km/h).",
        "Bloco 4 · Desaquecimento: 1km Z1 (6'00–5'30/km · 10,0–10,9 km/h).",
      ].join("\n"),
    }),
    workout({
      id: "o2", studentId: "origem", cycleId: "ciclo-a", cycleTitle: "Dezembro", cycleStartsOn: "2026-12-14",
      week: 1, weekday: "Quarta", title: "Rodagem leve", type: "rodagem-leve", distanceKm: 7,
      scheduledOn: "2026-12-16", description: "7km Z1/Z2 (6'00–5'30 a 5'30–5'10/km · 10,0–11,6 km/h) + mobilidade.",
    }),
    workout({
      id: "o3", studentId: "origem", cycleId: "ciclo-a", cycleTitle: "Dezembro", cycleStartsOn: "2026-12-14",
      week: 1, weekday: "Sábado", title: "Longo progressivo", type: "longo", distanceKm: 15,
      scheduledOn: "2026-12-19", description: "15km Z2 (5'30–5'10/km · 10,9–11,6 km/h), progressivo.",
    }),
  ];

  it("mesmo nível: estrutura idêntica, rótulos mantidos e pace/velocidade do destino", () => {
    const target = {
      ...demoStudents[2], id: "destino", name: "Aluna Destino", level: "avançado" as const,
      zones: zonesFor("6'40–6'10", "6'10–5'50", "5'50–5'35", "5'35–5'15", "5'15–4'55"),
    };
    const draft = copyPlanToStudent({
      sourceStudent, targetStudent: target, sourceWorkouts, startsOn: "2026-12-18", currentKm: 15,
    });
    expect(draft.status).toBe("rascunho");
    // Total idêntico ao total da origem somando todos os blocos
    // (intervalado: 0,6 + 1,4 + 6 + 1,6 + 1 = 10,6 km).
    expect(draft.workouts.map((w) => [w.title, w.distanceKm, w.weekday])).toEqual([
      ["Intervalado forte", 10.6, "Segunda"],
      ["Rodagem leve", 7, "Quarta"],
      ["Longo progressivo", 15, "Sábado"],
    ]);
    // Datas deslocadas em semanas inteiras a partir do início pedido.
    expect(draft.workouts.map((w) => w.scheduledOn)).toEqual(["2026-12-21", "2026-12-23", "2026-12-26"]);
    const all = draft.workouts.map((w) => w.description).join("\n");
    expect(all).toContain("6x1.000m Z4 (5'35–5'15/km");
    expect(all).toContain("4x400m Z5 (5'15–4'55/km");
    expect(all).toContain("7km Z1/Z2 (6'40–6'10 a 6'10–5'50/km");
    expect(all).toContain("km/h");
    // Nenhum pace da origem sobra.
    for (const originPace of ["6'00–5'30", "5'30–5'10", "4'50–4'30", "4'30–4'10"]) {
      expect(all).not.toContain(originPace);
    }
    // Feedback da origem não é copiado.
    expect(draft.workouts.every((w) => w.status === "pendente" && !w.feedback && !w.actualKm)).toBe(true);
    expect(draft.summary).toContain("planilha de Aluno Origem copiada para Aluna Destino");
    expect(draft.summary).toContain("Mesmo nível (avançado)");
    expect(draft.summary).toContain("estrutura idêntica");
  });

  it("destino de nível menor baixa a zona de qualidade e mantém Z1/Z2", () => {
    const target = {
      ...demoStudents[1], id: "destino", name: "Aluno Destino", level: "intermediário" as const,
      zones: zonesFor("7'10–6'40", "6'40–6'10", "6'10–5'50", "5'50–5'30", "5'30–5'10"),
    };
    const draft = copyPlanToStudent({
      sourceStudent, targetStudent: target, sourceWorkouts, startsOn: "2026-12-21", currentKm: 15,
    });
    const strong = draft.workouts[0].description;
    expect(strong).toContain("6x1.000m Z3 (6'10–5'50/km"); // Z4 da origem virou Z3
    expect(strong).toContain("4x400m Z4 (5'50–5'30/km"); // Z5 da origem virou Z4
    expect(strong).toContain("1km Z1 (7'10–6'40/km"); // aquecimento segue Z1
    expect(draft.workouts[1].description).toContain("7km Z1/Z2"); // leve não vira forte
    expect(draft.workouts.map((w) => w.distanceKm)).toEqual([10.6, 7, 15]); // estrutura e total iguais
    expect(draft.summary).toContain("Z4 da origem virou Z3 para Aluno Destino");
    expect(draft.summary).toContain("Z5 da origem virou Z4 para Aluno Destino");
    // Dois níveis abaixo: Z5 vira Z3.
    const beginner = { ...target, level: "iniciante" as const };
    const beginnerDraft = copyPlanToStudent({
      sourceStudent, targetStudent: beginner, sourceWorkouts, startsOn: "2026-12-21", currentKm: 15,
    });
    expect(beginnerDraft.workouts[0].description).toContain("4x400m Z3");
    expect(copiedZoneForLevel("Z5", -2)).toBe("Z3");
    expect(copiedZoneForLevel("Z3", 1)).toBe("Z4");
    expect(copiedZoneForLevel("Z5", 1)).toBe("Z5");
    expect(copiedZoneForLevel("Z1", -1)).toBe("Z1");
    expect(copiedZoneForLevel("Z2", 1)).toBe("Z2");
  });

  it("destino sem zonas avisa e mostra só a zona; distância alta avisa sem bloquear nem escalar", () => {
    const noZones = {
      ...demoStudents[3], id: "destino", name: "Aluno Sem Zonas", level: "iniciante" as const,
      zones: zonesFor("—", "—", "—", "—", "—"),
    };
    const draft = copyPlanToStudent({
      sourceStudent, targetStudent: noZones, sourceWorkouts, startsOn: "2026-12-21", currentKm: 3, goalKm: 5,
    });
    expect(draft.workouts).toHaveLength(3);
    expect(draft.workouts.map((w) => w.distanceKm)).toEqual([10.6, 7, 15]); // total com blocos
    expect(draft.workouts[2].description).toBe("15km Z2, progressivo.");
    expect(draft.workouts.every((w) => !/\d[':]\d{2}/.test(w.description))).toBe(true);
    expect(draft.summary).toContain("sem pace inventado");
    expect(draft.summary).toContain("⚠️ Confira antes de aprovar: o maior treino copiado tem 15 km");
    expect(draft.summary).toContain("hoje Aluno Sem Zonas corre até 3 km");
    expect(draft.summary).toContain("A cópia não foi bloqueada");
  });

  it("planilhas da origem: última primeiro, podendo escolher outro ciclo", () => {
    const older = sourceWorkouts.map((w) => ({
      ...w, id: `${w.id}-antigo`, cycleId: "ciclo-antigo", cycleTitle: "Novembro",
      cycleStartsOn: "2026-11-16", scheduledOn: w.scheduledOn?.replace("2026-12", "2026-11"),
    }));
    const options = studentPlanOptions([...older, ...sourceWorkouts], "origem");
    expect(options).toHaveLength(2);
    expect(options[0].id).toBe("ciclo-a");
    expect(options[0].title).toBe("Dezembro");
    expect(options[1].title).toBe("Novembro");
    expect(options[0].workoutsCount).toBe(3);
    expect(options[0].biggestKm).toBe(15);
  });

  it("planilha futura de janeiro aparece na origem e copia com estrutura igual (2026-12-22)", () => {
    // Dezembro acaba dia 30 e a de janeiro já foi criada para começar
    // dia 04/01: as duas têm que estar no seletor, janeiro primeiro.
    const january = sourceWorkouts.map((w, i) => ({
      ...w, id: `jan-${i}`, cycleId: "ciclo-janeiro", cycleTitle: "Ciclo de janeiro",
      cycleStartsOn: "2027-01-04", status: "pendente" as const,
      scheduledOn: ["2027-01-04", "2027-01-06", "2027-01-09"][i],
      feedback: undefined, actualKm: undefined, effort: undefined,
    }));
    const options = studentPlanOptions([...sourceWorkouts, ...january], "origem");
    expect(options.map((plan) => plan.id)).toEqual(["ciclo-janeiro", "ciclo-a"]);
    expect(options[0].startsOn).toBe("2027-01-04");

    // Copiar da futura para destino começando também em janeiro:
    // estrutura idêntica, datas do destino, só zona/pace/velocidade mudam.
    const target = {
      ...demoStudents[2], id: "destino", name: "Aluna Destino", level: "avançado" as const,
      zones: zonesFor("6'40–6'10", "6'10–5'50", "5'50–5'35", "5'35–5'15", "5'15–4'55"),
    };
    const draft = copyPlanToStudent({
      sourceStudent, targetStudent: target,
      sourceWorkouts: options[0].workouts, startsOn: "2027-01-04", currentKm: 15,
    });
    expect(draft.status).toBe("rascunho");
    expect(draft.workouts.map((w) => [w.title, w.distanceKm, w.weekday])).toEqual(
      january.map((w) => [w.title, w.title === "Intervalado forte" ? 10.6 : w.distanceKm, w.weekday]),
    );
    expect(draft.workouts.map((w) => w.scheduledOn)).toEqual(["2027-01-04", "2027-01-06", "2027-01-09"]);
    expect(draft.workouts[0].description).toContain("6x1.000m Z4 (5'35–5'15/km");
  });

  it("ordem na tela: descrição logo abaixo do Foco, campos atuais abaixo na mesma ordem", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
    const labels = [
      "<strong>Foco</strong>",
      "Descreva como você quer esse treino",
      "<strong>Meta do aluno</strong>",
      "<label>Meta (km)",
      "<label>Preparação (meses)",
      "<label>Data da meta (mês/ano)",
      "<label>Data de início da planilha",
      "<label>Data de fim da planilha (opcional)",
      "<h3>Copiar treino de outro aluno</h3>",
      "Copiar para {selectedStudent.name}",
    ];
    const positions = labels.map((label) => page.indexOf(label));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});
