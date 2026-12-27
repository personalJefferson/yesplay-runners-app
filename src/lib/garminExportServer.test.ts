import { describe, expect, it } from "vitest";
import { exportGarminWorkouts } from "./garminServer";

/**
 * Fluxo de exportação com Supabase e Garmin simulados: enviar cria e
 * agenda, reenviar sem mudança não duplica nem chama a Garmin, e
 * treino que sai da planilha é removido do Garmin.
 */

interface Row { [key: string]: unknown }

function fakeAdmin(state: {
  workouts: Row[];
  links: Row[];
}) {
  const chain = (table: string) => {
    const filters: [string, unknown][] = [];
    const api: Record<string, unknown> = {};
    const rows = () => (table === "workouts" ? state.workouts : state.links)
      .filter((row) => filters.every(([key, value]) => key.includes(".") || row[key] === value));
    // Colunas reais do schema: pedir coluna inexistente (ex.: "type" em
    // workouts, onde o nome é workout_type) erra como no PostgREST.
    const SCHEMA: Record<string, string[]> = {
      workouts: ["id", "cycle_id", "student_id", "week_number", "scheduled_on",
        "weekday", "title", "workout_type", "description", "planned_km", "status"],
    };
    let selectError: { code: string; message: string } | null = null;
    api.select = (columns?: string) => {
      const known = SCHEMA[table];
      if (known && columns) {
        for (const part of columns.split(",")) {
          const column = part.trim().split(/[\s(!]/)[0];
          if (column && column !== "*" && !known.includes(column)
            && !column.includes("training_cycles")) {
            selectError = { code: "42703", message: `column ${table}.${column} does not exist` };
          }
        }
      }
      return api;
    };
    api.eq = (key: string, value: unknown) => { filters.push([key, value]); return api; };
    api.gte = () => api;
    api.lte = () => api;
    api.order = () => api;
    api.limit = () => Promise.resolve(
      selectError ? { data: null, error: selectError } : { data: rows(), error: null });
    api.maybeSingle = () => {
      if (table === "garmin_connections") {
        return Promise.resolve({
          data: {
            id: "conn-1", student_id: "aluno-1", profile_id: "p1", coach_id: "c1",
            garmin_user_id: "g1", access_token: "token", refresh_token: "refresh",
            expires_at: new Date(Date.now() + 86400000).toISOString(),
            permissions: "ACTIVITY_EXPORT,WORKOUT_IMPORT",
            connected_at: new Date().toISOString(), last_sync_at: null,
          },
          error: null,
        });
      }
      if (table === "students") {
        return Promise.resolve({ data: { zones: { Z1: { pace: "6'15–5'35" } } }, error: null });
      }
      return Promise.resolve({ data: rows()[0] || null, error: null });
    };
    api.upsert = (row: Row) => {
      const index = state.links.findIndex((link) => link.workout_id === row.workout_id);
      if (index >= 0) state.links[index] = { ...state.links[index], ...row };
      else state.links.push({ id: `link-${state.links.length + 1}`, ...row });
      return Promise.resolve({ error: null });
    };
    api.update = (row: Row) => ({
      eq: (key: string, value: unknown) => {
        for (const link of state.links) if (link[key] === value) Object.assign(link, row);
        return Promise.resolve({ error: null });
      },
    });
    api.delete = () => ({
      eq: (key: string, value: unknown) => {
        state.links = state.links.filter((link) => link[key] !== value);
        return Promise.resolve({ error: null });
      },
    });
    // select(...).eq(...) aguardado direto (lista de vínculos)
    api.then = (resolve: (value: unknown) => void) =>
      resolve({ data: rows(), error: null });
    return api;
  };
  return { from: (table: string) => chain(table) } as never;
}

const student = {
  id: "aluno-1", profileId: "p1", coachId: "c1",
  name: "Aluno Teste", level: "intermediário", pausedAt: null,
};
const config = { clientId: "id", clientSecret: "segredo" };

function futureDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

describe("exportação Garmin — fluxo no servidor", () => {
  it("envia, agenda e reenviar sem mudança não duplica", async () => {
    const state = {
      workouts: [{
        id: "w1", student_id: "aluno-1", scheduled_on: futureDate(1), weekday: "Terça",
        title: "Rodagem leve", workout_type: "leve",
        description: "5km Z1, confortável.", planned_km: 5, status: "pending",
        training_cycles: { status: "published" },
      }],
      links: [] as Row[],
    };
    const calls: string[] = [];
    const fetchFn = (async (url: string, init?: { method?: string }) => {
      calls.push(`${init?.method || "GET"} ${url}`);
      if (url.endsWith("/workoutportal/workout/v2")) {
        return new Response(JSON.stringify({ workoutId: 123, ownerId: 456 }), { status: 200 });
      }
      if (url.endsWith("/training-api/schedule/")) {
        return new Response(JSON.stringify({ scheduleId: 789 }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    }) as never;

    const first = await exportGarminWorkouts(fakeAdmin(state), config, student, fetchFn);
    expect(first.ok).toBe(true);
    expect(first.results[0].status).toBe("enviado");
    expect(state.links).toHaveLength(1);
    expect(state.links[0].garmin_workout_id).toBe("123");
    expect(state.links[0].garmin_schedule_id).toBe("789");

    const callsAfterFirst = calls.length;
    const second = await exportGarminWorkouts(fakeAdmin(state), config, student, fetchFn);
    expect(second.results[0].status).toBe("ja-estava");
    expect(calls.length).toBe(callsAfterFirst); // nenhuma chamada nova à Garmin
    expect(state.links).toHaveLength(1);
  });

  it("treino que sai da planilha é removido do Garmin na sincronização", async () => {
    const state = {
      workouts: [] as Row[],
      links: [{
        id: "link-1", student_id: "aluno-1", workout_id: "w-excluido", garmin_workout_id: "123",
        garmin_schedule_id: "789", garmin_owner_id: "456",
        scheduled_on: futureDate(2), title: "Treino forte", content_hash: "x",
      }],
    };
    const calls: string[] = [];
    const fetchFn = (async (url: string, init?: { method?: string }) => {
      calls.push(`${init?.method || "GET"} ${url}`);
      return new Response(null, { status: 204 });
    }) as never;
    const outcome = await exportGarminWorkouts(fakeAdmin(state), config, student, fetchFn);
    expect(outcome.results[0].status).toBe("removido");
    expect(calls).toContain("DELETE https://apis.garmin.com/training-api/schedule/789");
    expect(calls).toContain("DELETE https://apis.garmin.com/training-api/workout/v2/123");
    expect(state.links).toHaveLength(0);
  });

  it("sem permissão de treinos pede reconexão sem chamar a Garmin", async () => {
    const state = { workouts: [] as Row[], links: [] as Row[] };
    const admin = fakeAdmin(state) as { from: (table: string) => Record<string, unknown> };
    const original = admin.from;
    admin.from = (table: string) => {
      const api = original(table);
      if (table === "garmin_connections") {
        api.maybeSingle = () => Promise.resolve({
          data: {
            id: "conn-1", student_id: "aluno-1", permissions: "ACTIVITY_EXPORT",
            access_token: "t", refresh_token: "r",
            expires_at: new Date(Date.now() + 86400000).toISOString(),
          },
          error: null,
        });
      }
      return api;
    };
    let called = false;
    const fetchFn = (async () => { called = true; return new Response("{}"); }) as never;
    const outcome = await exportGarminWorkouts(admin as never, config, student, fetchFn);
    expect(outcome.needsReconnect).toBe(true);
    expect(called).toBe(false);
  });
});
