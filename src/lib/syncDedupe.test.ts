import { describe, expect, it } from "vitest";
import { isSameRun } from "./syncDedupe";
import { importStravaActivity } from "./stravaServer";
import { importGarminActivity } from "./garminServer";

/**
 * Mesma corrida chegando pelas duas fontes (Strava × Garmin) conta
 * uma vez só, nas duas ordens; corridas diferentes no mesmo dia
 * entram as duas. Supabase simulado em memória.
 */

interface Row { [key: string]: unknown }

function fakeAdmin(state: Record<string, Row[]>) {
  const chain = (table: string) => {
    const filters: [string, unknown][] = [];
    const ranges: [string, string, string][] = [];
    const api: Record<string, unknown> = {};
    const rows = () => (state[table] || []).filter((row) =>
      filters.every(([key, value]) => key.includes(".") || row[key] === value)
      && ranges.every(([op, key, value]) => op === "gte"
        ? String(row[key]) >= value : String(row[key]) <= value));
    api.select = () => api;
    api.eq = (key: string, value: unknown) => { filters.push([key, value]); return api; };
    api.in = (key: string, values: unknown[]) => {
      filters.push([key, values[0]]);
      // Simulação simples: workout_feedback consultado por lista.
      (api as { __in?: [string, unknown[]] }).__in = [key, values];
      return api;
    };
    api.or = () => api;
    api.gte = (key: string, value: string) => { ranges.push(["gte", key, value]); return api; };
    api.lte = (key: string, value: string) => { ranges.push(["lte", key, value]); return api; };
    api.order = () => api;
    api.limit = () => Promise.resolve({ data: rows(), error: null });
    api.maybeSingle = () => Promise.resolve({ data: rows()[0] || null, error: null });
    api.insert = (row: Row) => {
      (state[table] ||= []).push({ id: `${table}-${state[table].length + 1}`, ...row });
      return Promise.resolve({ error: null });
    };
    api.upsert = (row: Row, options?: { ignoreDuplicates?: boolean }) => {
      const existing = (state[table] || []).find((item) => item.workout_id === row.workout_id);
      if (existing && options?.ignoreDuplicates) return Promise.resolve({ error: null });
      if (existing) Object.assign(existing, row);
      else (state[table] ||= []).push({ id: `${table}-${state[table].length + 1}`, ...row });
      return Promise.resolve({ error: null });
    };
    api.update = (row: Row) => {
      const updateApi: Record<string, unknown> = {};
      const apply = () => {
        for (const item of rows()) Object.assign(item, row);
        return Promise.resolve({ error: null });
      };
      updateApi.eq = (key: string, value: unknown) => { filters.push([key, value]); return apply(); };
      updateApi.in = () => apply();
      return updateApi;
    };
    // Consulta direta (await na cadeia) devolve as linhas filtradas.
    api.then = (resolve: (value: unknown) => void) => {
      const inFilter = (api as { __in?: [string, unknown[]] }).__in;
      const data = inFilter
        ? (state[table] || []).filter((row) => inFilter[1].includes(row[inFilter[0]]))
        : rows();
      resolve({ data, error: null });
    };
    return api;
  };
  return { from: (table: string) => chain(table) } as never;
}

const student = {
  id: "aluno-1", profileId: "p1", coachId: "c1",
  name: "Aluno Teste", level: "intermediario", pausedAt: null,
};

const workout: Row = {
  id: "treino-1", student_id: "aluno-1", scheduled_on: "2026-12-26",
  weekday: "sábado", planned_km: 10, status: "pending",
};

const stravaRun = {
  stravaActivityId: 111, sportType: "Run",
  startedAt: "2026-12-26T10:00:00.000Z", localDate: "2026-12-26",
  distanceKm: 10.02, movingTimeSeconds: 3000, elapsedTimeSeconds: 3050,
  avgPaceSeconds: 299, avgHeartRate: 150,
  splits: [{ km: 1, distanceKm: 1, paceSeconds: 300, movingTimeSeconds: 300 }],
};

const garminRun = {
  garminActivityId: "g-222", activityType: "running",
  startedAt: "2026-12-26T10:00:20.000Z", localDate: "2026-12-26",
  distanceKm: 10.0, durationSeconds: 3010, avgPaceSeconds: 301,
  avgHeartRate: undefined, splits: undefined,
};

describe("isSameRun", () => {
  it("mesma corrida com pequenas diferenças entre fontes", () => {
    expect(isSameRun(
      { startedAt: stravaRun.startedAt, distanceKm: 10.02, durationSeconds: 3000 },
      { startedAt: garminRun.startedAt, distanceKm: 10.0, durationSeconds: 3010 },
    )).toBe(true);
  });

  it("corrida diferente no mesmo dia não é a mesma", () => {
    expect(isSameRun(
      { startedAt: "2026-12-26T10:00:00.000Z", distanceKm: 10, durationSeconds: 3000 },
      { startedAt: "2026-12-26T17:00:00.000Z", distanceKm: 5, durationSeconds: 1500 },
    )).toBe(false);
    expect(isSameRun(
      { startedAt: "2026-12-26T10:00:00.000Z", distanceKm: 10, durationSeconds: 3000 },
      { startedAt: "2026-12-26T10:05:00.000Z", distanceKm: 5, durationSeconds: 1500 },
    )).toBe(false);
  });
});

describe("deduplicação Strava × Garmin", () => {
  it("Strava primeiro, Garmin depois: uma vez só, completa o que falta", async () => {
    const state: Record<string, Row[]> = {
      workouts: [{ ...workout }], workout_feedback: [],
      strava_activities: [], garmin_activities: [], coach_notifications: [],
    };
    const admin = fakeAdmin(state);
    expect(await importStravaActivity(admin, student, "2026-12-20", stravaRun, 0)).toBe("feito");
    // Aluno completa esforço/dor no registro que já viu como feito.
    Object.assign(state.workout_feedback[0], { effort: 7, pain: "nenhuma", comment: "boa" });
    expect(await importGarminActivity(admin, student, "2026-12-20", garminRun)).toBe("ja-registrado");
    expect(state.strava_activities).toHaveLength(1);
    expect(state.garmin_activities).toHaveLength(0);
    expect(state.workout_feedback).toHaveLength(1);
    expect(state.workout_feedback[0].effort).toBe(7);
    expect(state.workout_feedback[0].comment).toBe("boa");
    expect(state.coach_notifications).toHaveLength(1);
  });

  it("Garmin primeiro, Strava depois: parciais do Strava completam o Garmin", async () => {
    const state: Record<string, Row[]> = {
      workouts: [{ ...workout }], workout_feedback: [],
      strava_activities: [], garmin_activities: [], coach_notifications: [],
    };
    const admin = fakeAdmin(state);
    expect(await importGarminActivity(admin, student, "2026-12-20", garminRun)).toBe("feito");
    expect(await importStravaActivity(admin, student, "2026-12-20", stravaRun, 0)).toBe("ja-registrado");
    expect(state.garmin_activities).toHaveLength(1);
    expect(state.strava_activities).toHaveLength(0);
    expect(state.garmin_activities[0].splits).toEqual(stravaRun.splits);
    expect(state.garmin_activities[0].avg_heart_rate).toBe(150);
    expect(state.workout_feedback).toHaveLength(1);
    expect(state.workout_feedback[0].avg_heart_rate).toBe(150);
    expect(state.coach_notifications).toHaveLength(1);
  });

  it("sem treino na planilha: avulsa uma vez só, sem duplicar", async () => {
    const state: Record<string, Row[]> = {
      workouts: [], workout_feedback: [],
      strava_activities: [], garmin_activities: [], coach_notifications: [],
    };
    const admin = fakeAdmin(state);
    expect(await importGarminActivity(admin, student, "2026-12-20", garminRun)).toBe("avulso");
    expect(await importStravaActivity(admin, student, "2026-12-20", stravaRun, 0)).toBe("ja-registrado");
    expect(state.garmin_activities).toHaveLength(1);
    expect(state.strava_activities).toHaveLength(0);
    expect(state.workout_feedback).toHaveLength(0);
  });

  it("corridas diferentes no mesmo dia entram as duas", async () => {
    const state: Record<string, Row[]> = {
      workouts: [{ ...workout }], workout_feedback: [],
      strava_activities: [], garmin_activities: [], coach_notifications: [],
    };
    const admin = fakeAdmin(state);
    expect(await importStravaActivity(admin, student, "2026-12-20", stravaRun, 0)).toBe("feito");
    const evening = {
      ...garminRun, garminActivityId: "g-333",
      startedAt: "2026-12-26T20:00:00.000Z", distanceKm: 5, durationSeconds: 1500,
    };
    expect(await importGarminActivity(admin, student, "2026-12-20", evening)).toBe("ja-registrado");
    expect(state.strava_activities).toHaveLength(1);
    expect(state.garmin_activities).toHaveLength(1);
    expect(state.workout_feedback).toHaveLength(1);
  });
});
