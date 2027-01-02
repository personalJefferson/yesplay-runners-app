import { describe, expect, it } from "vitest";
import { demoStudents, generateCycle } from "./domain";
import { copyPlanToStudent, generateGoalPlan, analyzeLastMonth } from "./trainingPlan";
import {
  formatWorkoutKmBR,
  parseWorkoutDistanceKm,
  workoutTotalKm,
} from "./workoutDistance";

describe("distância total do treino (todos os blocos)", () => {
  it("exemplo do Jefferson: 1 km aquecimento + 3x200m + 6 km progressivo + 1 km desaquecimento = 8,6 km", () => {
    const description = [
      "Bloco 1 · Educativos: 3x200 metros acelerações.",
      "Bloco 2 · Aquecimento: 1 km Z1.",
      "Bloco 3 · Treino alvo: 6 km progressivo Z2 → Z4.",
      "Bloco 4 · Desaquecimento: 1 km Z1.",
    ].join("\n");
    expect(parseWorkoutDistanceKm(description)).toBe(8.6);
    // Já publicado com o campo só da parte principal (6) mostra 8,6.
    expect(workoutTotalKm({ description, distanceKm: 6 })).toBe(8.6);
    expect(formatWorkoutKmBR(8.6)).toBe("8,6 km");
  });

  it("treino forte em 4 blocos soma educativos, aquecimento, alvo e desaquecimento", () => {
    const description = [
      "Bloco 1 · Educativos: educativos técnicos + mobilidade + 3x200m acelerações.",
      "Bloco 2 · Aquecimento: 1km Z1 (6'15–5'35/km · 9,6–10,7 km/h) + 400m Z1 (6'15–5'35/km · 9,6–10,7 km/h).",
      "Bloco 3 · Treino alvo: 7x1.000m Z4 (5'30–4'53/km · 10,9–12,2 km/h) com [2' trote Z1].",
      "Bloco 4 · Desaquecimento: 1km Z1 (6'15–5'35/km · 9,6–10,7 km/h).",
    ].join("\n");
    // 0,6 + 1 + 0,4 + 7 + 1 = 10 km; pace/velocidade não contam.
    expect(parseWorkoutDistanceKm(description)).toBe(10);
  });

  it("intervalado com repetições em km e em metros", () => {
    expect(parseWorkoutDistanceKm("Aquec. 1 km + 6x1km Z4 + 1 km desaquecimento")).toBe(8);
    expect(parseWorkoutDistanceKm("Aquec. 1 km + 10x400 m Z5 c/ [1' trote]")).toBe(5);
    expect(parseWorkoutDistanceKm("2x4x800m Z4/Z5")).toBe(6.4);
  });

  it("leve e longo simples, sem dobrar total explícito nem cabeçalho de quebra", () => {
    expect(parseWorkoutDistanceKm("8km Z2 (7'20–6'17/km · 8,2–9,5 km/h) + educativos técnicos.")).toBe(8);
    expect(parseWorkoutDistanceKm("1km Z1 + 14km Z2 = 15km.")).toBe(15);
    expect(parseWorkoutDistanceKm("6km: 2km Z2 + 2km Z3 + 2km Z4.")).toBe(6);
    expect(parseWorkoutDistanceKm("1 km Z1 + 6 km Z2 + 7 km Z3 + 1 km Z4 = 15 km")).toBe(15);
  });

  it("corre e caminha em minutos/metros não inventa km do tempo", () => {
    expect(
      parseWorkoutDistanceKm(
        "27min alternando 2 min trotando + 1 min caminhando, ritmo de conversa, total de aproximadamente 3000m. Sem forçar.",
      ),
    ).toBe(3);
    expect(parseWorkoutDistanceKm("10x(100m corre + 100m caminha)")).toBe(2);
    expect(parseWorkoutDistanceKm("30min alternando trote e caminhada")).toBe(0);
  });

  it("descrição editada manualmente manda na soma; campo guardado é piso", () => {
    expect(
      workoutTotalKm({ description: "Aquecimento 2 km + 5 km ritmado + 1 km desaquecimento", distanceKm: 5 }),
    ).toBe(8);
    // Fartlek por tempo: descrição só tem blocos mensuráveis (3 km),
    // a estimativa guardada (8 km) continua valendo.
    expect(
      workoutTotalKm({
        description:
          "Bloco 1 · Educativos: 3x200m acelerações.\nBloco 2 · Aquecimento: 1km Z1 + 400m Z1.\nBloco 3 · Treino alvo: 6x (2' Z4 / 2' trote Z2).\nBloco 4 · Desaquecimento: 1km Z1.",
        distanceKm: 8,
      }),
    ).toBe(8);
    expect(workoutTotalKm({ description: "", distanceKm: 12 })).toBe(12);
  });

  it("formato brasileiro sem casa desnecessária", () => {
    expect(formatWorkoutKmBR(15)).toBe("15 km");
    expect(formatWorkoutKmBR(8.6)).toBe("8,6 km");
    expect(formatWorkoutKmBR(8.65)).toBe("8,65 km");
  });
});

describe("gerador, volume semanal e cópia com total de todos os blocos", () => {
  it("rascunho novo nasce com total certo e volume da semana soma os totais", () => {
    const draft = generateGoalPlan({
      student: demoStudents[0], goalKm: 21, months: 3, startsOn: "2026-12-21",
      analysis: { ...analyzeLastMonth([], "x", "2026-12-16"), baseWeeklyKm: 36, baseSource: "feedback" },
    });
    for (const workout of draft.workouts) {
      expect(workout.distanceKm).toBe(workoutTotalKm(workout));
    }
    for (const plan of draft.weekPlans!) {
      const sum = draft.workouts.filter((w) => w.week === plan.week)
        .reduce((total, w) => total + w.distanceKm, 0);
      expect(plan.volumeKm).toBe(Math.round(sum * 10) / 10);
    }
    const strong = draft.workouts.find((w) => w.description.includes("Bloco 4 · Desaquecimento"))!;
    expect(strong.distanceKm).toBeGreaterThan(parseWorkoutDistanceKm(strong.description.split("Bloco 3")[1]) - 3);
  });

  it("ciclo simples também soma os blocos e cópia mantém total idêntico ao da origem", () => {
    const cycle = generateCycle({ student: demoStudents[1], weeks: 4, startsOn: "2026-12-14" });
    expect(cycle.workouts.every((w) => w.distanceKm === workoutTotalKm(w))).toBe(true);
    const source = cycle.workouts.filter((w) => w.week === 1);
    const copy = copyPlanToStudent({
      sourceStudent: demoStudents[1],
      targetStudent: { ...demoStudents[2], id: "destino" },
      sourceWorkouts: source, startsOn: "2027-01-04", currentKm: 15,
    });
    expect(copy.workouts.map((w) => w.distanceKm)).toEqual(source.map((w) => workoutTotalKm(w)));
    expect(copy.weekPlans![0].volumeKm).toBe(
      Math.round(copy.workouts.reduce((sum, w) => sum + w.distanceKm, 0) * 10) / 10,
    );
  });
});
