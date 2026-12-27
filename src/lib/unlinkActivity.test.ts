import { describe, expect, it } from "vitest";
import { isMismatchedLink, mergeCarriedFeedback, unlinkConfirmationText } from "./unlinkActivity";
import { unlinkSyncedActivity } from "./unlinkActivityServer";
import { buildRankingRows } from "./ranking";

// Banco falso mínimo: tabelas em memória com select/eq/update/delete.
type Row = Record<string, any>;
function fakeAdmin(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    let patch: Row | null = null;
    let deleting = false;
    const match = (row: Row) => filters.every(([col, val]) => row[col] === val);
    const run = () => {
      const rows = tables[table] || (tables[table] = []);
      if (deleting) {
        tables[table] = rows.filter((row) => !match(row));
        return { data: null, error: null };
      }
      if (patch) {
        rows.filter(match).forEach((row) => Object.assign(row, patch));
        return { data: null, error: null };
      }
      return { data: rows.filter(match), error: null };
    };
    const query: any = {
      select: () => query,
      eq: (col: string, val: unknown) => { filters.push([col, val]); return query; },
      update: (values: Row) => { patch = values; return query; },
      delete: () => { deleting = true; return query; },
      maybeSingle: async () => {
        const { data } = run();
        return { data: Array.isArray(data) ? data[0] ?? null : data, error: null };
      },
      then: (resolve: (value: unknown) => void) => resolve(run()),
    };
    return query;
  };
  return { from } as any;
}

function jeffersonTables() {
  return {
    garmin_activities: [{
      id: "act-1", student_id: "aluno-1", local_date: "2026-12-27",
      match_kind: "feito", workout_id: "treino-28", garmin_activity_id: "g-1",
      effort: null, pain: null, comment: null, distance_km: 4.57,
    }],
    strava_activities: [] as Row[],
    workouts: [{
      id: "treino-28", student_id: "aluno-1", scheduled_on: "2026-12-28", status: "done",
    }],
    workout_feedback: [{
      id: "fb-1", workout_id: "treino-28", student_id: "aluno-1", status: "done",
      source: "garmin", garmin_activity_id: "g-1", effort: 9, pain: "panturrilha",
      comment: "prova forte", created_at: "2026-12-27T13:00:00Z",
    }],
  };
}

describe("desvincular extra/prova do treino de outro dia", () => {
  it("detecta vínculo de outro dia e não mexe no mesmo dia", () => {
    expect(isMismatchedLink("2026-12-27", "2026-12-28")).toBe(true);
    expect(isMismatchedLink("2026-12-27", "2026-12-27")).toBe(false);
    expect(isMismatchedLink("2026-12-27", null)).toBe(false);
    expect(unlinkConfirmationText("2026-12-27", "2026-12-28")).toContain("27/12");
    expect(unlinkConfirmationText("2026-12-27", "2026-12-28")).toContain("28/12");
  });

  it("feedback da atividade manda e o do treino só completa", () => {
    expect(mergeCarriedFeedback({ effort: 8 }, { effort: 9, pain: "joelho" }))
      .toEqual({ effort: 8, pain: "joelho", comment: null });
  });

  it("cenário da foto: 27/12 vira avulsa, 28/12 volta a pendente, feedback acompanha e ranking não conta", async () => {
    const tables = jeffersonTables();
    const result = await unlinkSyncedActivity(fakeAdmin(tables), "garmin", "aluno-1", "act-1");
    expect(result.ok).toBe(true);
    const activity = tables.garmin_activities[0];
    expect(activity.match_kind).toBe("avulso");
    expect(activity.workout_id).toBeNull();
    expect(activity.effort).toBe(9);
    expect(activity.pain).toBe("panturrilha");
    expect(activity.comment).toBe("prova forte");
    expect(tables.workouts[0].status).toBe("pending");
    expect(tables.workout_feedback).toHaveLength(0);
    const ranking = buildRankingRows(
      [{ id: "aluno-1", full_name: "Jefferson Lopes" }],
      tables.workouts.map((w) => ({ id: w.id, student_id: w.student_id, status: w.status })),
      [],
    );
    expect(ranking[0].completedWorkouts).toBe(0);
  });

  it("vínculo do mesmo dia não desvincula", async () => {
    const tables = jeffersonTables();
    tables.workouts[0].scheduled_on = "2026-12-27";
    const result = await unlinkSyncedActivity(fakeAdmin(tables), "garmin", "aluno-1", "act-1");
    expect(result.ok).toBe(false);
    expect(tables.garmin_activities[0].match_kind).toBe("feito");
    expect(tables.workouts[0].status).toBe("done");
  });

  it("feedback manual do aluno nunca é apagado", async () => {
    const tables = jeffersonTables();
    tables.workout_feedback[0].source = "manual";
    tables.workout_feedback[0].garmin_activity_id = null as unknown as string;
    const result = await unlinkSyncedActivity(fakeAdmin(tables), "garmin", "aluno-1", "act-1");
    expect(result.ok).toBe(true);
    expect(tables.workout_feedback).toHaveLength(1);
    expect(tables.garmin_activities[0].effort).toBeNull();
  });

  it("atividade de outro aluno não desvincula", async () => {
    const tables = jeffersonTables();
    const result = await unlinkSyncedActivity(fakeAdmin(tables), "garmin", "outro", "act-1");
    expect(result.ok).toBe(false);
    expect(tables.workouts[0].status).toBe("done");
  });
});
