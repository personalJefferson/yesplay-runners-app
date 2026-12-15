import { describe, expect, it } from "vitest";
import {
  adherence,
  billingActionForDay,
  calculateBmi,
  healthSummary,
  validateHealthProfile,
  billingState,
  demoStudents,
  generateCycle,
  rankStudents,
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

describe("ranking por adesão", () => {
  it("valoriza percentual da planilha, com adaptado valendo metade", () => {
    expect(adherence({ planned: 10, completed: 8, adapted: 2 })).toBe(90);
    const ranking = rankStudents(demoStudents);
    expect(ranking[0].position).toBe(1);
    expect(ranking[0].adherence).toBeGreaterThanOrEqual(ranking[1].adherence);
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

  it("rascunho nunca nasce publicado", () => {
    expect(generateCycle({ student: demoStudents[0] }).status).toBe("rascunho");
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
