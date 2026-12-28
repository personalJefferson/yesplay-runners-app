import { describe, expect, it } from "vitest";
import { reconcileSyncedWorkouts } from "./syncReconcileServer";
import { importStravaActivity } from "./stravaServer";

/**
 * Treino sincronizado preso em pendente (relato de Jefferson em
 * 2026-12-28: Rodagem · 7 km, Dados do Strava feito 7,01 km em
 * 28/12 às 19:04 com parciais, planejado 7 km — mas não alterou
 * para feito). A atividade já estava vinculada ao treino do dia;
 * reimportar devolvia "ignorado" e nada reaplicava o feito.
 * Supabase simulado em memória.
 */

interface Row { [key: string]: unknown }

function fakeAdmin(state: Record<string, Row[]>) {
  const chain = (table: string) => {
    const filters: ((row: Row) => boolean)[] = [];
    const api: Record<string, unknown> = {};
    const rows = () => (state[table] || []).filter((row) => filters.every((fn) => fn(row)));
    api.select = () => api;
    api.eq = (key: string, value: unknown) => {
      filters.push((row) => key.includes(".") || row[key] === value);
      return api;
    };
    api.in = (key: string, values: unknown[]) => {
      filters.push((row) => values.includes(row[key]));
      return api;
    };
    api.not = (key: string, _op: string, _value: unknown) => {
      filters.push((row) => row[key] != null);
      return api;
    };
    api.gte = (key: string, value: string) => {
      filters.push((row) => String(row[key]) >= value);
      return api;
    };
    api.lte = (key: string, value: string) => {
      filters.push((row) => String(row[key]) <= value);
      return api;
    };
    api.order = () => api;
    api.limit = () => Promise.resolve({ data: rows(), error: null });
    api.maybeSingle = () => Promise.resolve({ data: rows()[0] || null, error: null });
    api.insert = (row: Row) => {
      const dedupe = row.dedupe_key;
      if (dedupe && (state[table] || []).some((item) => item.dedupe_key === dedupe)) {
        return Promise.resolve({ error: { message: "duplicate key" } });
      }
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
      updateApi.eq = (key: string, value: unknown) => {
        filters.push((item) => item[key] === value);
        return apply();
      };
      updateApi.in = (key: string, values: unknown[]) => {
        filters.push((item) => values.includes(item[key]));
        return apply();
      };
      return updateApi;
    };
    api.then = (resolve: (value: unknown) => void) => {
      resolve({ data: rows(), error: null });
    };
    return api;
  };
  return { from: (table: string) => chain(table) } as never;
}

const studentRow: Row = { id: "aluno-1", coach_id: "c1", full_name: "Aluno Teste" };

function photoState(): Record<string, Row[]> {
  return {
    students: [{ ...studentRow }],
    workouts: [{
      id: "rodagem-28", student_id: "aluno-1", scheduled_on: "2026-12-28",
      weekday: "segunda", planned_km: 7, status: "pending",
    }],
    workout_feedback: [],
    strava_activities: [{
      id: "act-1", student_id: "aluno-1", workout_id: "rodagem-28",
      match_kind: "feito", strava_activity_id: 999, sport_type: "Run",
      started_at: "2026-12-28T22:04:00.000Z", local_date: "2026-12-28",
      distance_km: 7.01, moving_time_seconds: 2439,
      avg_pace_seconds: 348, avg_heart_rate: 165,
      splits: [{ km: 1, distanceKm: 1, paceSeconds: 391, movingTimeSeconds: 391 }],
      effort: null, pain: null, comment: null,
    }],
    garmin_activities: [],
    coach_notifications: [],
  };
}

describe("reconcileSyncedWorkouts", () => {
  it("foto de 28/12: Strava vinculado ao treino do dia preso em pendente vira feito", async () => {
    const state = photoState();
    const admin = fakeAdmin(state);
    expect(await reconcileSyncedWorkouts(admin, ["aluno-1"])).toBe(1);
    expect(state.workouts[0].status).toBe("done");
    expect(state.workout_feedback).toHaveLength(1);
    expect(state.workout_feedback[0].status).toBe("done");
    expect(state.workout_feedback[0].actual_km).toBe(7.01);
    expect(state.workout_feedback[0].source).toBe("strava");
    expect(state.coach_notifications).toHaveLength(1);
    // Idempotente: recarregar de novo não duplica nada.
    expect(await reconcileSyncedWorkouts(admin, ["aluno-1"])).toBe(0);
    expect(state.workout_feedback).toHaveLength(1);
    expect(state.coach_notifications).toHaveLength(1);
  });

  it("registro pendente com esforço/dor/comentário vira feito sem apagar", async () => {
    const state = photoState();
    state.workout_feedback.push({
      id: "fb-1", workout_id: "rodagem-28", student_id: "aluno-1",
      status: "pending", actual_km: null, effort: 6, pain: "nenhuma",
      comment: "rodagem boa",
    });
    const admin = fakeAdmin(state);
    expect(await reconcileSyncedWorkouts(admin, ["aluno-1"])).toBe(1);
    expect(state.workouts[0].status).toBe("done");
    expect(state.workout_feedback[0].status).toBe("done");
    expect(state.workout_feedback[0].effort).toBe(6);
    expect(state.workout_feedback[0].comment).toBe("rodagem boa");
    expect(state.workout_feedback[0].actual_km).toBe(7.01);
  });

  it("registro manual adaptado/não feito manda: não sobrescreve", async () => {
    for (const status of ["adapted", "missed"]) {
      const state = photoState();
      state.workout_feedback.push({
        id: "fb-1", workout_id: "rodagem-28", student_id: "aluno-1",
        status, actual_km: 5, effort: 8, pain: "joelho", comment: "parei antes",
      });
      const admin = fakeAdmin(state);
      expect(await reconcileSyncedWorkouts(admin, ["aluno-1"])).toBe(0);
      expect(state.workout_feedback[0].status).toBe(status);
      expect(state.workout_feedback[0].comment).toBe("parei antes");
    }
  });

  it("avulsa/prova sem vínculo continua fora: não marca treino nenhum", async () => {
    const state = photoState();
    state.strava_activities[0].workout_id = null;
    state.strava_activities[0].match_kind = "avulso";
    const admin = fakeAdmin(state);
    expect(await reconcileSyncedWorkouts(admin, ["aluno-1"])).toBe(0);
    expect(state.workouts[0].status).toBe("pending");
    expect(state.workout_feedback).toHaveLength(0);
  });

  it("atividade de outro dia vinculada não marca o treino de amanhã", async () => {
    const state = photoState();
    state.strava_activities[0].local_date = "2026-12-27";
    const admin = fakeAdmin(state);
    expect(await reconcileSyncedWorkouts(admin, ["aluno-1"])).toBe(0);
    expect(state.workouts[0].status).toBe("pending");
  });

  it("Garmin vinculado preso em pendente também vira feito", async () => {
    const state = photoState();
    state.strava_activities = [];
    state.garmin_activities = [{
      id: "gact-1", student_id: "aluno-1", workout_id: "rodagem-28",
      match_kind: "ja-registrado", garmin_activity_id: "g-1",
      started_at: "2026-12-28T22:04:00.000Z", local_date: "2026-12-28",
      distance_km: 7.0, duration_seconds: 2430,
      avg_pace_seconds: 347, avg_heart_rate: 164,
      effort: null, pain: null, comment: null,
    }];
    const admin = fakeAdmin(state);
    expect(await reconcileSyncedWorkouts(admin, ["aluno-1"])).toBe(1);
    expect(state.workouts[0].status).toBe("done");
    expect(state.workout_feedback[0].source).toBe("garmin");
  });

  it("reimportar a mesma atividade do Strava reaplica o feito (não ignora)", async () => {
    const state = photoState();
    const admin = fakeAdmin(state);
    const student = {
      id: "aluno-1", profileId: "p1", coachId: "c1",
      name: "Aluno Teste", level: "intermediario", pausedAt: null,
    };
    const result = await importStravaActivity(admin, student, "2026-12-20", {
      stravaActivityId: 999, sportType: "Run",
      startedAt: "2026-12-28T22:04:00.000Z", localDate: "2026-12-28",
      distanceKm: 7.01, movingTimeSeconds: 2439, elapsedTimeSeconds: 2439,
      avgPaceSeconds: 348, avgHeartRate: 165,
    }, 0);
    expect(result).toBe("feito");
    expect(state.workouts[0].status).toBe("done");
    expect(state.strava_activities).toHaveLength(1);
    expect(state.workout_feedback).toHaveLength(1);
  });
});
