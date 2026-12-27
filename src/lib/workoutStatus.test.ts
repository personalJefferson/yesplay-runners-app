import { describe, expect, it } from "vitest";
import {
  isCorrectableStatus,
  statusCorrectionConfirmation,
  statusCorrectionLabel,
} from "./workoutStatus";
import { correctWorkoutStatus } from "./workoutStatusServer";
import { buildRankingRows } from "./ranking";

// Banco falso mínimo: tabelas em memória com select/eq/update/delete/insert.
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
      insert: async (values: Row) => {
        (tables[table] || (tables[table] = [])).push({ id: `novo-${tables[table].length + 1}`, ...values });
        return { data: null, error: null };
      },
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

describe("corrigir status no cartão do treino", () => {
  it("rótulos e confirmação explicam o efeito em português", () => {
    expect(statusCorrectionLabel("pendente")).toBe("Voltar para pendente");
    expect(isCorrectableStatus("pendente")).toBe(true);
    expect(isCorrectableStatus("done")).toBe(false);
    const text = statusCorrectionConfirmation("pendente", "2026-12-28");
    expect(text).toContain("28/12");
    expect(text).toContain("extra/prova");
    expect(text).toContain("ranking");
  });

  it("cenário exato: 28/12 feito pelo Garmin volta a pendente, 27/12 vira avulsa com feedback, ranking não conta", async () => {
    const tables = jeffersonTables();
    const result = await correctWorkoutStatus(fakeAdmin(tables), "aluno-1", "treino-28", "pendente");
    expect(result.ok).toBe(true);
    expect(tables.workouts[0].status).toBe("pending");
    expect(tables.workout_feedback).toHaveLength(0);
    const activity = tables.garmin_activities[0];
    expect(activity.match_kind).toBe("avulso");
    expect(activity.workout_id).toBeNull();
    expect(activity.effort).toBe(9);
    expect(activity.pain).toBe("panturrilha");
    expect(activity.comment).toBe("prova forte");
    const ranking = buildRankingRows(
      [{ id: "aluno-1", full_name: "Jefferson Lopes" }],
      tables.workouts.map((w) => ({ id: w.id, student_id: w.student_id, status: w.status })),
      [],
    );
    expect(ranking[0].completedWorkouts).toBe(0);
  });

  it("feedback manual com atividade vinculada: texto acompanha a avulsa", async () => {
    const tables = jeffersonTables();
    tables.workout_feedback[0].source = "manual";
    tables.workout_feedback[0].garmin_activity_id = null as unknown as string;
    const result = await correctWorkoutStatus(fakeAdmin(tables), "aluno-1", "treino-28", "pendente");
    expect(result.ok).toBe(true);
    expect(tables.garmin_activities[0].comment).toBe("prova forte");
    expect(tables.workouts[0].status).toBe("pending");
  });

  it("sem atividade: voltar a pendente remove o registro manual", async () => {
    const tables = jeffersonTables();
    tables.garmin_activities = [];
    const result = await correctWorkoutStatus(fakeAdmin(tables), "aluno-1", "treino-28", "pendente");
    expect(result.ok).toBe(true);
    expect(tables.workout_feedback).toHaveLength(0);
    expect(tables.workouts[0].status).toBe("pending");
  });

  it("feito -> adaptado -> não feito atualiza o mesmo registro, sem duplicar", async () => {
    const tables = jeffersonTables();
    const admin = fakeAdmin(tables);
    expect((await correctWorkoutStatus(admin, "aluno-1", "treino-28", "adaptado")).ok).toBe(true);
    expect(tables.workouts[0].status).toBe("adapted");
    expect(tables.workout_feedback).toHaveLength(1);
    expect(tables.workout_feedback[0].status).toBe("adapted");
    expect(tables.workout_feedback[0].comment).toBe("prova forte");
    expect((await correctWorkoutStatus(admin, "aluno-1", "treino-28", "nao-feito")).ok).toBe(true);
    expect(tables.workouts[0].status).toBe("missed");
    expect(tables.workout_feedback).toHaveLength(1);
    // Atividade continua vinculada ao corrigir entre feito/adaptado/não feito.
    expect(tables.garmin_activities[0].workout_id).toBe("treino-28");
  });

  it("treino de outro aluno não corrige", async () => {
    const tables = jeffersonTables();
    const result = await correctWorkoutStatus(fakeAdmin(tables), "outro", "treino-28", "pendente");
    expect(result.ok).toBe(false);
    expect(tables.workouts[0].status).toBe("done");
  });
});
