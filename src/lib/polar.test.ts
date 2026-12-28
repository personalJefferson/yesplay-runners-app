import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  isSyncablePolarType,
  matchPolarActivity,
  parsePolarDuration,
  polarAlertSummary,
  polarDataLines,
  polarMatchLabel,
  polarSplitsFromSamples,
  summarizePolarExercise,
} from "./polar";
import { polarWebhookSignatureValid } from "./polarServer";
import type { PlannedWorkoutRef } from "./strava";

const planned = (patch: Partial<PlannedWorkoutRef>): PlannedWorkoutRef => ({
  id: "w1", scheduledOn: "2026-12-28", weekday: "Segunda",
  plannedKm: 7, status: "pending", hasFeedback: false, ...patch,
});

describe("Polar: duração ISO 8601", () => {
  it("converte PT2H44M e PT40M39S", () => {
    expect(parsePolarDuration("PT2H44M")).toBe(2 * 3600 + 44 * 60);
    expect(parsePolarDuration("PT40M39S")).toBe(40 * 60 + 39);
    expect(parsePolarDuration("PT1H5M10S")).toBe(3600 + 300 + 10);
  });
  it("inválida vira 0", () => {
    expect(parsePolarDuration(undefined)).toBe(0);
    expect(parsePolarDuration("40min")).toBe(0);
  });
});

describe("Polar: tipos sincronizáveis", () => {
  it("corrida sempre entra", () => {
    expect(isSyncablePolarType("RUNNING")).toBe(true);
    expect(isSyncablePolarType("TRAIL_RUNNING")).toBe(true);
    expect(isSyncablePolarType("OTHER", "RUNNING_TREADMILL")).toBe(true);
  });
  it("caminhada só para iniciante", () => {
    expect(isSyncablePolarType("WALKING", null, "iniciante")).toBe(true);
    expect(isSyncablePolarType("WALKING", null, "intermediário")).toBe(false);
  });
  it("outro esporte não entra", () => {
    expect(isSyncablePolarType("CYCLING")).toBe(false);
    expect(isSyncablePolarType("SWIMMING")).toBe(false);
  });
});

describe("Polar: resumo do exercício", () => {
  it("converte horário local com offset para data de São Paulo", () => {
    // 28/12 19:04 em Taquara (UTC-3): offset -180 minutos.
    const summary = summarizePolarExercise({
      id: "abc123",
      start_time: "2026-12-28T19:04:00",
      start_time_utc_offset: -180,
      duration: "PT40M39S",
      distance: 7010,
      sport: "RUNNING",
      heart_rate: { average: 152 },
    });
    expect(summary).not.toBeNull();
    expect(summary?.localDate).toBe("2026-12-28");
    expect(summary?.startedAt).toBe("2026-12-28T22:04:00.000Z");
    expect(summary?.distanceKm).toBe(7.01);
    expect(summary?.durationSeconds).toBe(2439);
    expect(summary?.avgHeartRate).toBe(152);
    expect(summary?.avgPaceSeconds).toBe(Math.round(2439 / 7.01));
  });
  it("corrida da noite não cai no dia seguinte", () => {
    const summary = summarizePolarExercise({
      id: "x1", start_time: "2026-12-27T21:30:00",
      start_time_utc_offset: -180, duration: "PT30M", distance: 5000,
      sport: "RUNNING",
    });
    expect(summary?.localDate).toBe("2026-12-27");
  });
  it("sem id ou sem início não resume", () => {
    expect(summarizePolarExercise({ start_time: "2026-12-28T07:00:00" })).toBeNull();
    expect(summarizePolarExercise({ id: "x" })).toBeNull();
  });
});

describe("Polar: parciais das amostras", () => {
  // 2 km em 10 min: amostra de distância a cada 60s, FC a cada 60s.
  const samples = [
    { "recording-rate": 60, "sample-type": 10, data: "0,200,400,600,800,1000,1200,1400,1600,1800,2000" },
    { "recording-rate": 60, "sample-type": 0, data: "120,130,135,140,145,150,152,155,158,160,162" },
  ];
  it("deriva parciais por km com FC", () => {
    const splits = polarSplitsFromSamples(samples, 2);
    expect(splits).toHaveLength(2);
    expect(splits[0].paceSeconds).toBe(300);
    expect(splits[1].paceSeconds).toBe(300);
    expect(splits[0].avgHeartRate).toBeGreaterThan(120);
  });
  it("amostra que não fecha com a distância total não vira parcial", () => {
    expect(polarSplitsFromSamples(samples, 10)).toEqual([]);
  });
  it("sem amostra de distância, sem parciais", () => {
    expect(polarSplitsFromSamples(undefined, 5)).toEqual([]);
    expect(polarSplitsFromSamples([samples[1]], 2)).toEqual([]);
  });
  it("distância andando para trás invalida", () => {
    const bad = [{ "recording-rate": 60, "sample-type": 10, data: "0,500,300,1000,2000" }];
    expect(polarSplitsFromSamples(bad, 2)).toEqual([]);
  });
});

describe("Polar: casamento com a planilha", () => {
  it("casa só com treino do mesmo dia e marca feito", () => {
    const outcome = matchPolarActivity({ localDate: "2026-12-28" }, [planned({})]);
    expect(outcome.kind).toBe("feito");
  });
  it("treino de outro dia não casa: vira avulso", () => {
    const outcome = matchPolarActivity(
      { localDate: "2026-12-27" },
      [planned({ scheduledOn: "2026-12-28" })],
    );
    expect(outcome.kind).toBe("avulso");
  });
  it("rótulos em português", () => {
    expect(polarMatchLabel("feito")).toContain("feito");
    expect(polarMatchLabel("avulso")).toContain("avulso");
  });
});

describe("Polar: linhas de dados e alerta", () => {
  it("feito × planejado", () => {
    const lines = polarDataLines(7, {
      distanceKm: 7.01, movingTimeSeconds: 2439, avgPaceSeconds: 348,
      avgHeartRate: 152, localDate: "2026-12-28",
    });
    expect(lines[0]).toContain("7,01 km");
    expect(lines[0]).toContain("FC média 152 bpm");
    expect(lines[1]).toContain("100% do planejado");
  });
  it("resumo de alerta", () => {
    expect(polarAlertSummary({ distanceKm: 5, avgPaceSeconds: 360 }))
      .toContain("5 km");
  });
});

describe("Polar: assinatura do webhook", () => {
  const secret = "chave-de-teste";
  const body = JSON.stringify({ event: "EXERCISE", user_id: 123, entity_id: "abc" });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  it("aceita assinatura certa", () => {
    expect(polarWebhookSignatureValid(body, signature, secret)).toBe(true);
  });
  it("recusa assinatura errada, ausente ou sem chave", () => {
    expect(polarWebhookSignatureValid(body, "0".repeat(64), secret)).toBe(false);
    expect(polarWebhookSignatureValid(body, null, secret)).toBe(false);
    expect(polarWebhookSignatureValid(body, signature, null)).toBe(false);
    expect(polarWebhookSignatureValid(`${body} `, signature, secret)).toBe(false);
  });
});
