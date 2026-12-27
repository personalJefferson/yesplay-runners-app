import { describe, expect, it } from "vitest";
import {
  garminPermissionGranted,
  garminSplitsFromSamples,
  isSyncableGarminType,
  matchGarminActivity,
  summarizeGarminActivity,
  summarizeGarminDetail,
} from "./garmin";
import type { PlannedWorkoutRef } from "./strava";

const planned = (patch: Partial<PlannedWorkoutRef>): PlannedWorkoutRef => ({
  id: "w1", scheduledOn: "2026-12-27", weekday: "Domingo",
  plannedKm: 10, status: "pending", hasFeedback: false, ...patch,
});

describe("Garmin: resumo do push", () => {
  it("resume atividade de corrida sem mapa", () => {
    const summary = summarizeGarminActivity({
      summaryId: "123", activityId: 987654321, activityType: "RUNNING",
      startTimeInSeconds: Math.floor(new Date("2026-12-27T09:00:00Z").getTime() / 1000),
      durationInSeconds: 3600, distanceInMeters: 10000,
      averagePaceInMinutesPerKilometer: 6, averageHeartRateInBeatsPerMinute: 150,
    });
    expect(summary?.garminActivityId).toBe("987654321");
    expect(summary?.localDate).toBe("2026-12-27");
    expect(summary?.distanceKm).toBe(10);
    expect(summary?.avgPaceSeconds).toBe(360);
    expect(summary?.avgHeartRate).toBe(150);
  });

  it("rejeita payload sem id ou sem início (dedupe exige id)", () => {
    expect(summarizeGarminActivity({ activityType: "RUNNING" })).toBeNull();
    expect(summarizeGarminActivity({ activityId: 1 })).toBeNull();
  });

  it("tipos: corrida entra, bike fora, caminhada só iniciante", () => {
    expect(isSyncableGarminType("RUNNING")).toBe(true);
    expect(isSyncableGarminType("TRAIL_RUNNING")).toBe(true);
    expect(isSyncableGarminType("TREADMILL_RUNNING")).toBe(true);
    expect(isSyncableGarminType("CYCLING")).toBe(false);
    expect(isSyncableGarminType("WALKING", "iniciante")).toBe(true);
    expect(isSyncableGarminType("WALKING", "intermediário")).toBe(false);
  });
});

describe("Garmin: parciais por km dos samples", () => {
  it("calcula pace por km e parcial final, ignorando coordenadas", () => {
    const samples = [
      { totalDistanceInMeters: 500, timerDurationInSeconds: 180, heartRate: 140, latitudeInDegree: -29.6, longitudeInDegree: -50.7 },
      { totalDistanceInMeters: 1000, timerDurationInSeconds: 360, heartRate: 150 },
      { totalDistanceInMeters: 2000, timerDurationInSeconds: 700, heartRate: 155 },
      { totalDistanceInMeters: 2400, timerDurationInSeconds: 844, heartRate: 158 },
    ] as never[];
    const splits = garminSplitsFromSamples(samples);
    expect(splits.map((s) => [s.km, s.distanceKm, s.paceSeconds])).toEqual([
      [1, 1, 360], [2, 1, 340], [3, 0.4, 360],
    ]);
    expect(JSON.stringify(splits)).not.toContain("latitude");
  });

  it("detail junta resumo e parciais", () => {
    const summary = summarizeGarminDetail({
      activityId: 42,
      summary: {
        activityType: "RUNNING",
        startTimeInSeconds: Math.floor(new Date("2026-12-27T09:00:00Z").getTime() / 1000),
        durationInSeconds: 720, distanceInMeters: 2000,
      },
      samples: [
        { totalDistanceInMeters: 1000, timerDurationInSeconds: 360 },
        { totalDistanceInMeters: 2000, timerDurationInSeconds: 720 },
      ],
    });
    expect(summary?.splits).toHaveLength(2);
  });
});

describe("Garmin: casamento com a planilha", () => {
  it("casou com o treino do dia: feito sempre, mesmo abaixo do planejado", () => {
    expect(matchGarminActivity({ localDate: "2026-12-27" }, [planned({})]))
      .toEqual({ kind: "feito", workoutId: "w1" });
  });

  it("treino do dia já registrado: não sobrescreve feedback manual", () => {
    expect(matchGarminActivity({ localDate: "2026-12-27" }, [planned({ hasFeedback: true, status: "done" })]))
      .toEqual({ kind: "ja-registrado", workoutId: "w1" });
  });

  it("sem treino no dia: avulso na evolução, sem ranking", () => {
    expect(matchGarminActivity({ localDate: "2026-12-28" }, [planned({})]))
      .toEqual({ kind: "avulso" });
  });

  it("prova de domingo não entra no treino de segunda", () => {
    expect(matchGarminActivity({ localDate: "2026-12-27" }, [
      planned({ id: "segunda", scheduledOn: "2026-12-28", weekday: "Segunda" }),
    ])).toEqual({ kind: "avulso" });
  });

  it("permissão ACTIVITY_EXPORT é exigida", () => {
    expect(garminPermissionGranted(["ACTIVITY_EXPORT"])).toBe(true);
    expect(garminPermissionGranted(["HEALTH_EXPORT"])).toBe(false);
    expect(garminPermissionGranted(null)).toBe(false);
  });

  it("aceita o formato real atual da Garmin: objeto com permissions", () => {
    // Resposta real do endpoint de permissões (Start Guide 1.2.0+):
    // { "permissions": ["ACTIVITY_EXPORT", ...] }, não lista pura.
    expect(garminPermissionGranted({
      permissions: ["ACTIVITY_EXPORT", "HEALTH_EXPORT", "WORKOUT_IMPORT", "COURSE_IMPORT"],
    })).toBe(true);
    expect(garminPermissionGranted({ permissions: ["HEALTH_EXPORT"] })).toBe(false);
    expect(garminPermissionGranted({ permissions: [] })).toBe(false);
    expect(garminPermissionGranted({})).toBe(false);
    expect(garminPermissionGranted([{ permission: "activity_export" }])).toBe(true);
  });
});
