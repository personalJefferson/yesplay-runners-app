import { describe, expect, it } from "vitest";
import {
  adherence,
  billingActionForDay,
  calculateBmi,
  calculateZonesFromZ5,
  completedInMonth,
  completedWorkoutsLabel,
  healthSummary,
  validateHealthProfile,
  billingState,
  demoStudents,
  generateCycle,
  rankStudents,
  speedLabelForPace,
  studentFee,
} from "./domain";

describe("mensalidade por aluno", () => {
  it("usa o valor do aluno e cai para 85 sem valor válido", () => {
    expect(studentFee({ monthlyFee: 120 })).toBe(120);
    expect(studentFee({})).toBe(85);
    expect(studentFee({ monthlyFee: 0 })).toBe(85);
  });
});

describe("régua de cobrança", () => {
  it("dispara avisos nos dias 5, 10, 13, 17 e 24", () => {
    expect(billingActionForDay(5, false)).toBe("lembrete-antecipado");
    expect(billingActionForDay(10, false)).toBe("vencimento");
    expect(billingActionForDay(13, false)).toBe("atraso-3");
    expect(billingActionForDay(17, false)).toBe("atraso-7");
    expect(billingActionForDay(24, false)).toBe("ultimo-aviso");
  });

  it("bloqueia no dia 25 somente se não pagou", () => {
    expect(billingState(new Date(2026, 11, 25), false).blocked).toBe(true);
    expect(billingState(new Date(2026, 11, 25), true).blocked).toBe(false);
    expect(billingState(new Date(2026, 11, 24), false).blocked).toBe(false);
  });
});

describe("ranking por treinos realizados", () => {
  it("feito e adaptado contam igual, sem percentual; sequência e nome desempatam", () => {
    // A adesão % fora do ranking continua como estava.
    expect(adherence({ planned: 10, completed: 8, adapted: 2 })).toBe(90);
    const ranking = rankStudents([
      { name: "Muitos adaptados", completed: 2, adapted: 20, planned: 22, streak: 9 },
      { name: "Mais feitos", completed: 3, adapted: 0, planned: 10, streak: 1 },
      { name: "Empate sequência maior", completed: 1, adapted: 2, planned: 10, streak: 4 },
      { name: "Ana empate", completed: 3, adapted: 0, planned: 10, streak: 4 },
    ]);
    // Adaptado soma igual ao feito: 2+20 lidera; no empate de 3,
    // sequência maior vem antes e, persistindo, o nome decide.
    expect(ranking.map((student) => student.name)).toEqual([
      "Muitos adaptados",
      "Ana empate",
      "Empate sequência maior",
      "Mais feitos",
    ]);
    expect(ranking.map((student) => student.completedWorkouts)).toEqual([22, 3, 3, 3]);
    expect(ranking[0].position).toBe(1);
    const demo = rankStudents(demoStudents);
    expect(demo[0].completedWorkouts).toBeGreaterThanOrEqual(demo[1].completedWorkouts);
  });

  it("ranking conta feitos e adaptados do mês e zera na virada", () => {
    const workouts = [
      { status: "feito" as const, scheduledOn: "2026-12-14" },
      { status: "feito" as const, scheduledOn: "2026-12-16" },
      { status: "feito" as const, scheduledOn: "2026-12-19" },
      { status: "adaptado" as const, scheduledOn: "2026-12-21" },
      { status: "feito" as const, scheduledOn: "2027-01-04" },
      { status: "feito" as const },
    ];
    expect(completedInMonth(workouts, "2026-12")).toBe(4);
    expect(completedInMonth(workouts, "2027-01")).toBe(1);
    // Aluno antigo com muitos feitos acumulados não fica na frente do
    // aluno novo que fez mais no mês corrente: em janeiro os dois
    // começam do zero e só conta o mês.
    const ranking = rankStudents([
      { name: "Antigo", completed: 40, completedThisMonth: 2, streak: 9 },
      { name: "Novo", completed: 5, completedThisMonth: 5, streak: 1 },
    ]);
    expect(ranking.map((student) => student.name)).toEqual(["Novo", "Antigo"]);
    expect(ranking.map((student) => student.completedWorkouts)).toEqual([5, 2]);
  });

  it("rótulo de treinos realizados no singular e no plural", () => {
    expect(completedWorkoutsLabel(0)).toBe("0 treinos realizados");
    expect(completedWorkoutsLabel(1)).toBe("1 treino realizado");
    expect(completedWorkoutsLabel(12)).toBe("12 treinos realizados");
  });

});

describe("modelos de treino", () => {
  it("modelo de 3 dias: segunda forte, quarta leve e sábado longo", () => {
    const cycle = generateCycle({ student: demoStudents[1], weeks: 4 });
    const week1 = cycle.workouts.filter((item) => item.week === 1);
    expect(week1.map((item) => item.weekday)).toEqual(["Segunda", "Quarta", "Sábado"]);
    expect(week1[2].type).toBe("longo");
    expect(cycle.workouts.some((item) => item.title.toLowerCase().includes("recuperação"))).toBe(true);
  });

  it("modelo de 4 dias: segunda leve, terça forte, quinta ritmo e sábado longo", () => {
    const cycle = generateCycle({ student: demoStudents[0], weeks: 5 });
    const week1 = cycle.workouts.filter((item) => item.week === 1);
    expect(week1.map((item) => item.weekday)).toEqual(["Segunda", "Terça", "Quinta", "Sábado"]);
    expect(week1[0].description).toContain("Z1");
    expect(cycle.workouts.some((item) => item.type === "simulado")).toBe(true);
  });

  it("modelo de 5 dias acrescenta quarta leve Z1/Z2", () => {
    const cycle = generateCycle({ student: demoStudents[2], weeks: 5 });
    const week1 = cycle.workouts.filter((item) => item.week === 1);
    expect(week1.map((item) => item.weekday)).toEqual(["Segunda", "Terça", "Quarta", "Quinta", "Sábado"]);
    expect(week1[2].title).toContain("Z1/Z2");
  });

  it("treino leve mostra pace e velocidade da zona", () => {
    // 3 dias: quarta leve em Z2 (5'30–5'05 -> 10,9–11,8 km/h)
    const cycle3 = generateCycle({ student: demoStudents[1], weeks: 4 });
    const quarta = cycle3.workouts.find((w) => w.week === 1 && w.weekday === "Quarta")!;
    expect(quarta.description).toContain("Z2 (5'30–5'05/km · 10,9–11,8 km/h)");
    // regenerativo da semana de recuperação: Z1/Z2 com pace e velocidade
    const regenerativo = cycle3.workouts.find((w) => w.title === "Rodagem regenerativa")!;
    expect(regenerativo.description).toContain("Z1/Z2 (6'15–5'35 a 5'30–5'05/km · 9,6–11,8 km/h)");
    // longo leve: início em Z1 também com pace/velocidade
    const longoLeve = cycle3.workouts.find((w) => w.title === "Longo leve")!;
    expect(longoLeve.description).toContain("1km Z1 (6'15–5'35/km · 9,6–10,7 km/h)");
    // 4 dias: segunda leve em Z1; 5 dias: quarta leve extra em Z1/Z2
    const segundaLeve = generateCycle({ student: demoStudents[0], weeks: 5 }).workouts[0];
    expect(segundaLeve.description).toContain("Z1 (6'15–5'35/km · 9,6–10,7 km/h)");
    const quartaExtra = generateCycle({ student: demoStudents[2], weeks: 5 }).workouts.find(
      (w) => w.week === 1 && w.weekday === "Quarta",
    )!;
    expect(quartaExtra.description).toContain("km/h");
    // aquecimento e trote de recuperação também levam o pace leve
    const forte = cycle3.workouts.find((w) => w.week === 2 && w.weekday === "Segunda")!;
    expect(forte.description).toContain("2' trote Z2 (5'30–5'05/km · 10,9–11,8 km/h)");
    expect(forte.description).toContain("Bloco 2 · Aquecimento: 1km Z1 (6'15–5'35/km");
  });

  it("converte pace para velocidade invertendo a faixa", () => {
    expect(speedLabelForPace("6:00–6:30")).toBe("9,2–10,0 km/h");
    expect(speedLabelForPace("6'00–6'30")).toBe("9,2–10,0 km/h");
    expect(speedLabelForPace("5'30")).toBe("10,9 km/h");
    expect(speedLabelForPace("≤4'20")).toBe("≥13,8 km/h");
    expect(speedLabelForPace("—")).toBe("");
    expect(speedLabelForPace("")).toBe("");
  });

  it("aluno sem zonas não ganha pace inventado nem traço vazio", () => {
    const semZonas = {
      ...demoStudents[1],
      zones: {
        Z1: { pace: "—", use: "" }, Z2: { pace: "—", use: "" }, Z3: { pace: "—", use: "" },
        Z4: { pace: "—", use: "" }, Z5: { pace: "—", use: "" },
      },
    };
    const cycle = generateCycle({ student: semZonas, weeks: 4 });
    for (const workout of cycle.workouts) {
      expect(workout.description).not.toContain("—");
      expect(workout.description).not.toContain("km/h");
    }
    expect(cycle.workouts.find((w) => w.weekday === "Quarta")!.description).toContain("7km Z2");
  });

  it("treino forte vem em 4 blocos nos modelos de 3, 4 e 5 dias", () => {
    const blocos = [
      "Bloco 1 · Educativos:",
      "Bloco 2 · Aquecimento:",
      "Bloco 3 · Treino alvo:",
      "Bloco 4 · Desaquecimento:",
    ];
    const casos = [
      // 3 dias: segunda forte; 4 dias: terça forte e quinta de ritmo; 5 dias: idem
      { cycle: generateCycle({ student: demoStudents[1], weeks: 4 }), dias: ["Segunda"] },
      { cycle: generateCycle({ student: demoStudents[0], weeks: 5 }), dias: ["Terça", "Quinta"] },
      { cycle: generateCycle({ student: demoStudents[2], weeks: 5 }), dias: ["Terça", "Quinta"] },
    ];
    for (const { cycle, dias } of casos) {
      for (const dia of dias) {
        const forte = cycle.workouts.find((w) => w.week === 1 && w.weekday === dia)!;
        const linhas = forte.description.split("\n");
        expect(linhas).toHaveLength(4);
        blocos.forEach((bloco, i) => expect(linhas[i].startsWith(bloco)).toBe(true));
        // aquecimento e desaquecimento em Z1 com pace e velocidade
        expect(linhas[0]).toContain("educativos");
        expect(linhas[0]).toContain("acelerações");
        expect(linhas[1]).toContain("Z1 (6'15–5'35/km · 9,6–10,7 km/h)");
        expect(linhas[3]).toContain("1km Z1 (6'15–5'35/km · 9,6–10,7 km/h)");
      }
      // leve e longo não viram treino em blocos nem treino forte
      for (const w of cycle.workouts.filter((item) => item.type === "rodagem-leve" || item.type === "longo")) {
        expect(w.description).not.toContain("Bloco 3 · Treino alvo");
      }
    }
    // parte principal continua com séries, zona, pace e velocidade
    const intervalado = casos[0].cycle.workouts.find((w) => w.week === 1 && w.weekday === "Segunda")!;
    expect(intervalado.description).toContain("Bloco 3 · Treino alvo: 5x1.000m Z4 (4'34–4'21/km · 13,1–13,8 km/h) com [2' trote Z1");
    // semana de recuperação mantém os blocos, sem forçar
    const recuperacao = casos[0].cycle.workouts.find((w) => w.title === "Progressivo de recuperação")!;
    expect(recuperacao.description).toContain("Bloco 3 · Treino alvo:");
    expect(recuperacao.description).toContain("sem forçar");
  });

  it("rascunho nunca nasce publicado", () => {
    expect(generateCycle({ student: demoStudents[0] }).status).toBe("rascunho");
  });
});

describe("zonas calculadas pela Z5", () => {
  it("Z5 4'30 gera Z1-Z4 no espaçamento médio das planilhas do Jefferson", () => {
    // Média proporcional das larguras das duas planilhas dele, limites
    // arredondados para múltiplos de 5s a partir da entrada da Z5 (4'30).
    expect(calculateZonesFromZ5("4'30").zones).toEqual({
      z1: "7'10–6'10",
      z2: "6'10–5'25",
      z3: "5'25–4'55",
      z4: "4'55–4'30",
      z5: "4'30–4'10",
    });
    expect(calculateZonesFromZ5("4:30").zones).toEqual(calculateZonesFromZ5("4'30").zones);
    expect(calculateZonesFromZ5("≤4'20").zones?.z5).toBe("4'20–4'00");
  });

  it("faixa digitada é mantida como Z5 e calcula as outras pelo limite lento", () => {
    expect(calculateZonesFromZ5("4'20–4'10").zones).toEqual({
      z1: "6'55–5'55",
      z2: "5'55–5'15",
      z3: "5'15–4'45",
      z4: "4'45–4'20",
      z5: "4'20–4'10",
    });
  });

  it("pace inválido não calcula e avisa em português", () => {
    for (const input of ["", "abc", "4'75", "—", "4'30–4'30"]) {
      const result = calculateZonesFromZ5(input);
      expect(result.zones).toBeUndefined();
      expect(result.error).toContain("Z5");
    }
    expect(calculateZonesFromZ5("1'30").error).toContain("fora da faixa");
  });
});

describe("ficha de saúde", () => {
  it("calcula o IMC de peso e altura", () => {
    expect(calculateBmi(70, 175)).toBe(22.9);
    expect(calculateBmi(70, undefined)).toBeNull();
    expect(calculateBmi(undefined, 175)).toBeNull();
  });

  it("aceita vírgula decimal, altura em metros e campos vazios", () => {
    const { profile, error } = validateHealthProfile({
      injuryHistory: "  joelho direito em 2024 ",
      healthConditions: "",
      weightKg: "72,5",
      heightCm: "1,75",
      bodyFatPercent: "15,2",
    });
    expect(error).toBeUndefined();
    expect(profile).toEqual({
      injuryHistory: "joelho direito em 2024",
      healthConditions: undefined,
      weightKg: 72.5,
      heightCm: 175,
      bodyFatPercent: 15.2,
    });
    expect(validateHealthProfile({ injuryHistory: "", healthConditions: "", weightKg: "", heightCm: "", bodyFatPercent: "" }).error).toBeUndefined();
  });

  it("recusa valores fora da faixa com erro claro", () => {
    const base = { injuryHistory: "", healthConditions: "", weightKg: "", heightCm: "", bodyFatPercent: "" };
    expect(validateHealthProfile({ ...base, weightKg: "500" }).error).toContain("Peso");
    expect(validateHealthProfile({ ...base, heightCm: "90" }).error).toContain("Altura");
    expect(validateHealthProfile({ ...base, bodyFatPercent: "80" }).error).toContain("gordura");
    expect(validateHealthProfile({ ...base, weightKg: "abc" }).error).toContain("Peso");
  });

  it("resumo mostra peso, altura, IMC e gordura só quando preenchidos", () => {
    expect(healthSummary({ weightKg: 72.5, heightCm: 175, bodyFatPercent: 15 })).toContain("IMC 23,7");
    expect(healthSummary({})).toBe("");
  });
});

describe("tetos por nível e meta (regressão: iniciante de 5 km com longo de 15 km)", () => {
  const iniciante5km = {
    ...demoStudents[3], frequency: 3 as const, level: "iniciante" as const,
    goal: "fazer até 5 km",
  };

  it("iniciante sem meta preenchida não recebe longo de 15 km", () => {
    for (const frequency of [3, 4, 5] as const) {
      const cycle = generateCycle({ student: { ...iniciante5km, frequency }, weeks: 4 });
      const longs = cycle.workouts.filter((w) => w.type === "longo");
      expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(8);
      // Sem distância atual informada, começa conservador em 3 km.
      expect(longs[0].distanceKm).toBeLessThanOrEqual(3.5);
      expect(cycle.workouts.every((w) => w.distanceKm <= 8)).toBe(true);
      expect(cycle.summary).toContain("nível iniciante com meta de 5 km");
    }
  });

  it("iniciante que hoje corre só 3 km começa com longo de 3 km", () => {
    const cycle = generateCycle({ student: iniciante5km, weeks: 4, currentKm: 3 });
    const longs = cycle.workouts.filter((w) => w.type === "longo");
    expect(longs[0].distanceKm).toBeLessThanOrEqual(3.5);
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(8);
    expect(cycle.summary).toContain("hoje corre até 3 km → longo inicial de 3 km");
    // Forte e leve também proporcionais, com caminhada/trote permitido.
    expect(cycle.workouts.every((w) => w.distanceKm <= 8)).toBe(true);
    expect(cycle.workouts.some((w) => w.description.includes("caminhada"))).toBe(true);
  });

  it("iniciante sem objetivo em km também não recebe longo de 15 km", () => {
    const cycle = generateCycle({
      student: { ...iniciante5km, goal: "evoluir na corrida" }, weeks: 4,
    });
    const longs = cycle.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBeLessThanOrEqual(10);
  });

  it("avançado mantém o método: longo de 15–20 km sem meta curta", () => {
    const cycle = generateCycle({ student: demoStudents[0], weeks: 5 });
    const longs = cycle.workouts.filter((w) => w.type === "longo");
    expect(Math.max(...longs.map((w) => w.distanceKm))).toBe(20);
  });
});

describe("formato distância, zona, pace e velocidade (Jefferson, 2026-12-18)", () => {
  const proibidos = ["km em Z", "m em Z", "leve em Z", "leves em Z", " km Z", " m Z", "contínuos em", "começo em Z", "fechamento em Z"];

  it("leve, longo e forte em blocos: distância primeiro, zona depois, parênteses só no pace/velocidade", () => {
    const cycle = generateCycle({ student: demoStudents[1], weeks: 4 });
    const quarta = cycle.workouts.find((w) => w.week === 1 && w.weekday === "Quarta")!;
    expect(quarta.description).toMatch(/^\d+(,\d+)?km Z2 \(5'30–5'05\/km · 10,9–11,8 km\/h\)/);
    const longo = cycle.workouts.find((w) => w.week === 1 && w.weekday === "Sábado")!;
    expect(longo.description).toContain("1km Z1 (6'15–5'35/km · 9,6–10,7 km/h) + ");
    expect(longo.description).toMatch(/\d+(,\d+)?km Z2\/Z3 \(/);
    const forte = cycle.workouts.find((w) => w.week === 1 && w.weekday === "Segunda")!;
    expect(forte.description.split("\n")).toEqual([
      "Bloco 1 · Educativos: educativos técnicos + mobilidade + 3x200m acelerações.",
      "Bloco 2 · Aquecimento: 1km Z1 (6'15–5'35/km · 9,6–10,7 km/h) + 400m Z1 (6'15–5'35/km · 9,6–10,7 km/h).",
      expect.stringContaining("Bloco 3 · Treino alvo: 5x1.000m Z4 (4'34–4'21/km · 13,1–13,8 km/h) com [2' trote Z1 (6'15–5'35/km · 9,6–10,7 km/h)]"),
      "Bloco 4 · Desaquecimento: 1km Z1 (6'15–5'35/km · 9,6–10,7 km/h).",
    ]);
  });

  it("nenhuma descrição gerada sobra no formato antigo, nos modelos de 3, 4 e 5 dias", () => {
    for (const student of demoStudents) {
      for (const workout of generateCycle({ student, weeks: 5 }).workouts) {
        for (const padrao of proibidos) expect(workout.description).not.toContain(padrao);
      }
    }
  });

  it("sem zonas: só distância e zona, sem parênteses nem pace inventado", () => {
    const semZonas = {
      ...demoStudents[1],
      zones: {
        Z1: { pace: "—", use: "" }, Z2: { pace: "—", use: "" }, Z3: { pace: "—", use: "" },
        Z4: { pace: "—", use: "" }, Z5: { pace: "—", use: "" },
      },
    };
    const cycle = generateCycle({ student: semZonas, weeks: 4 });
    expect(cycle.workouts.find((w) => w.weekday === "Quarta")!.description).toBe("7km Z2 + educativos técnicos.");
    const forte = cycle.workouts.find((w) => w.week === 1 && w.weekday === "Segunda")!;
    expect(forte.description).toContain("Bloco 2 · Aquecimento: 1km Z1 + 400m Z1.");
    expect(forte.description).toContain("5x1.000m Z4 com [2' trote Z1].");
    expect(forte.description).not.toContain("(");
  });

  it("zona combinada Z1/Z2 segue o mesmo formato", () => {
    const cycle = generateCycle({ student: demoStudents[2], weeks: 5 });
    const quarta = cycle.workouts.find((w) => w.week === 1 && w.weekday === "Quarta")!;
    expect(quarta.description).toMatch(/^\d+(,\d+)?km Z1\/Z2 \(6'15–5'35 a 5'30–5'05\/km · 9,6–11,8 km\/h\) \+ mobilidade\.$/);
  });
});
