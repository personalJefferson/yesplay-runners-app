import { describe, expect, it } from "vitest";
import {
  buildGarminExportPayload,
  garminExportResultLabel,
  paceTargetForZones,
  type GarminExportRepeat,
  type GarminExportStep,
} from "./garminExport";

const zones = {
  Z1: { pace: "6'15–5'35" },
  Z2: { pace: "5'30–5'05" },
  Z3: { pace: "5'00–4'40" },
  Z4: { pace: "4'34–4'21" },
  Z5: { pace: "≤4'20" },
};

function stepsOf(payload: ReturnType<typeof buildGarminExportPayload>) {
  return payload.segments[0].steps;
}

describe("exportação Garmin — conversão do método", () => {
  it("treino forte em blocos vira educativos livre, aquecimento, repetições e desaquecimento", () => {
    const payload = buildGarminExportPayload({
      title: "Treino forte — intervalado",
      type: "forte",
      description: [
        "Bloco 1 · Educativos: educativos técnicos + mobilidade + 3x200m acelerações.",
        "Bloco 2 · Aquecimento: 1km Z1 (6'15–5'35/km · 9,6–10,7 km/h) + 400m Z1 (6'15–5'35/km · 9,6–10,7 km/h).",
        "Bloco 3 · Treino alvo: 7x1.000m Z4 (4'34–4'21/km · 13,1–13,8 km/h) com [2' trote Z1 (6'15–5'35/km · 9,6–10,7 km/h)].",
        "Bloco 4 · Desaquecimento: 1km Z1 (6'15–5'35/km · 9,6–10,7 km/h).",
      ].join("\n"),
      distanceKm: 10.4,
      scheduledOn: "2026-12-29",
      weekday: "Terça",
    }, zones);

    expect(payload.workoutName).toBe("YesPlay · Terça 29/12 · Treino forte — intervalado");
    const steps = stepsOf(payload);
    expect(steps).toHaveLength(5);
    const educativos = steps[0] as GarminExportStep;
    expect(educativos.durationType).toBe("OPEN");
    expect(educativos.description).toContain("Educativos");
    const warmup = steps[1] as GarminExportStep;
    expect(warmup.intensity).toBe("WARMUP");
    expect(warmup.durationValue).toBe(1000);
    expect(warmup.targetType).toBe("PACE");
    // Z1 6'15–5'35: low é o pace mais lento em m/s.
    expect(warmup.targetValueLow).toBeCloseTo(1000 / 375, 2);
    expect(warmup.targetValueHigh).toBeCloseTo(1000 / 335, 2);
    const repeat = steps[3] as GarminExportRepeat;
    expect(repeat.type).toBe("WorkoutRepeatStep");
    expect(repeat.repeatValue).toBe(7);
    expect(repeat.skipLastRestStep).toBe(true);
    expect(repeat.steps[0].durationValue).toBe(1000);
    expect(repeat.steps[0].targetValueLow).toBeCloseTo(1000 / 274, 2);
    expect(repeat.steps[1].intensity).toBe("RECOVERY");
    expect(repeat.steps[1].durationType).toBe("TIME");
    expect(repeat.steps[1].durationValue).toBe(120);
    const cooldown = steps[4] as GarminExportStep;
    expect(cooldown.intensity).toBe("COOLDOWN");
    // stepOrder contínuo, incluindo o nó de repetição.
    expect(steps.map((step) => step.stepOrder)).toEqual([1, 2, 3, 4, 7]);
    expect(repeat.steps.map((step) => step.stepOrder)).toEqual([5, 6]);
  });

  it("fartlek por tempo com faixa de zonas vira repetição com pace da faixa", () => {
    const payload = buildGarminExportPayload({
      title: "Fartlek",
      description: [
        "Bloco 1 · Educativos: educativos técnicos + mobilidade + 3x200m acelerações.",
        "Bloco 2 · Aquecimento: 1km Z1 + 400m Z1.",
        "Bloco 3 · Treino alvo: 8x (3' Z4/Z5 (4'34–4'10/km) / 2' trote Z2 (5'30–5'05/km)).",
        "Bloco 4 · Desaquecimento: 1km Z1.",
      ].join("\n"),
      distanceKm: 9,
      scheduledOn: "2026-12-29",
    }, zones);
    const repeat = stepsOf(payload).find(
      (step): step is GarminExportRepeat => step.type === "WorkoutRepeatStep",
    );
    expect(repeat?.repeatValue).toBe(8);
    expect(repeat?.steps[0].durationValue).toBe(180);
    // Faixa Z4/Z5: lento da Z4 (4'34) até o teto da Z5 (4'20).
    expect(repeat?.steps[0].targetValueLow).toBeCloseTo(1000 / 274, 2);
    expect(repeat?.steps[0].targetValueHigh).toBeCloseTo(1000 / 260, 2);
  });

  it("leve e longo viram passo contínuo com pace da zona citada", () => {
    const leve = buildGarminExportPayload({
      title: "Rodagem leve",
      description: "5km Z1 (6'15–5'35/km · 9,6–10,7 km/h), confortável, ritmo de conversa.",
      distanceKm: 5,
      scheduledOn: "2026-12-30",
      weekday: "Quarta",
    }, zones);
    const leveSteps = stepsOf(leve) as GarminExportStep[];
    expect(leveSteps).toHaveLength(1);
    expect(leveSteps[0].durationValue).toBe(5000);
    expect(leveSteps[0].targetValueLow).toBeCloseTo(1000 / 375, 2);

    const longo = buildGarminExportPayload({
      title: "Longo progressivo",
      description: "1km Z1 (6'15–5'35/km) + 14km Z2 (5'30–5'05/km) → Z3 (5'00–4'40/km) se estiver bem = 15km.",
      distanceKm: 15,
      scheduledOn: "2027-01-02",
      weekday: "Sábado",
    }, zones);
    const longoSteps = stepsOf(longo) as GarminExportStep[];
    expect(longoSteps.map((step) => step.durationValue)).toEqual([1000, 14000]);
  });

  it("corre-caminha vira repetições trote/caminhada sem pace alvo", () => {
    const payload = buildGarminExportPayload({
      title: "Corre e caminha",
      type: "corre-caminha",
      description: "27min alternando 1 min trotando + 2 min caminhando, ritmo de conversa, total de aproximadamente 3.000m. Sem forçar: terminar querendo voltar.",
      distanceKm: 3,
      scheduledOn: "2026-12-28",
      weekday: "Segunda",
    }, zones);
    const steps = stepsOf(payload);
    const repeat = steps[0] as GarminExportRepeat;
    expect(repeat.type).toBe("WorkoutRepeatStep");
    expect(repeat.repeatValue).toBe(9);
    expect(repeat.steps[0].durationValue).toBe(60);
    expect(repeat.steps[0].targetType).toBe("OPEN");
    expect(repeat.steps[1].intensity).toBe("RECOVERY");
    expect(repeat.steps[1].durationValue).toBe(120);
  });

  it("sem zonas cadastradas não inventa pace; descrição ilegível vira passo livre", () => {
    const semZonas = buildGarminExportPayload({
      title: "Rodagem leve",
      description: "5km Z1, confortável.",
      distanceKm: 5,
      scheduledOn: "2026-12-30",
    }, {});
    const step = stepsOf(semZonas)[0] as GarminExportStep;
    expect(step.targetType).toBe("OPEN");
    expect(step.targetValueLow).toBeNull();

    const livre = buildGarminExportPayload({
      title: "Treino especial",
      description: "Bloco 3 · Treino alvo: circuito na praça com o professor, conforme o dia.",
      distanceKm: 0,
      scheduledOn: "2026-12-30",
    }, zones);
    const livreStep = stepsOf(livre)[0] as GarminExportStep;
    expect(livreStep.durationType).toBe("OPEN");
    expect(livreStep.description).toContain("circuito na praça");
  });

  it("pace alvo: faixa, pace único e teto da Z5", () => {
    expect(paceTargetForZones(zones, ["Z2"])).toEqual({
      low: Math.round((1000 / 330) * 1000) / 1000,
      high: Math.round((1000 / 305) * 1000) / 1000,
    });
    const unico = paceTargetForZones({ Z3: { pace: "5'00" } }, ["Z3"]);
    expect(unico?.low).toBeCloseTo(1000 / 310, 2);
    expect(unico?.high).toBeCloseTo(1000 / 290, 2);
    const teto = paceTargetForZones(zones, ["Z5"]);
    expect(teto?.low).toBeCloseTo(1000 / 260, 2);
    expect(teto?.high).toBeCloseTo(1000 / 240, 2);
    expect(paceTargetForZones(null, ["Z1"])).toBeNull();
  });

  it("rótulo do resultado por treino em português", () => {
    expect(garminExportResultLabel({
      workoutId: "w1", date: "2026-12-29", title: "Treino forte",
      status: "enviado", message: "enviado para o Garmin ✓",
    })).toBe("⌚ 29/12 · Treino forte — enviado para o Garmin ✓");
    expect(garminExportResultLabel({
      workoutId: "w2", date: "2027-01-02", title: "Longo",
      status: "erro", message: "a Garmin recusou (erro 403)",
    })).toContain("⚠️ 02/01");
  });
});
