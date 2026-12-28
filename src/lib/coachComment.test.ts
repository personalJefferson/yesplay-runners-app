import { describe, expect, it } from "vitest";
import {
  canCoachCommentOnWorkout,
  coachCommentMessageBody,
  commentForTarget,
  validateCoachComment,
  type CoachWorkoutComment,
} from "./coachComment";
import { deleteCoachComment, saveCoachComment } from "./coachCommentServer";

// Banco falso mínimo, mesmo padrão dos outros testes do servidor.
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
        const updated = rows.filter(match);
        updated.forEach((row) => Object.assign(row, patch));
        return { data: updated, error: null };
      }
      return { data: rows.filter(match), error: null };
    };
    const query: any = {
      select: () => query,
      eq: (col: string, val: unknown) => { filters.push([col, val]); return query; },
      update: (values: Row) => { patch = values; return query; },
      delete: () => { deleting = true; return query; },
      insert: (values: Row) => {
        const row = { id: `${table}-${(tables[table] || []).length + 1}`, ...values };
        (tables[table] || (tables[table] = [])).push(row);
        const insertQuery: any = {
          select: () => insertQuery,
          maybeSingle: async () => ({ data: row, error: null }),
          then: (resolve: (value: unknown) => void) => resolve({ data: null, error: null }),
        };
        return insertQuery;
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

function tables() {
  return {
    workouts: [{ id: "treino-1", student_id: "aluno-1", title: "Longo", scheduled_on: "2026-12-26", status: "done" }],
    strava_activities: [{ id: "act-1", student_id: "aluno-1", local_date: "2026-12-27", distance_km: 5 }],
    garmin_activities: [] as Row[],
    messages: [] as Row[],
    coach_workout_comments: [] as Row[],
    workout_feedback: [{ id: "fb-1", workout_id: "treino-1", student_id: "aluno-1", effort: 8, comment: "foi bem" }],
  };
}

describe("feedback do treinador no treino", () => {
  it("botão aparece igual para Strava, Garmin e manual, mesmo com status pendente na tela", () => {
    // Cenário da foto de Jefferson (2026-12-28): Rodagem 7 km com
    // Dados do Strava e parciais, mas sem Dar feedback ao lado de
    // Editar/Excluir — o status vinha pendente e escondia o botão.
    expect(canCoachCommentOnWorkout({ status: "pendente", strava: { distanceKm: 7.01 } })).toBe(true);
    expect(canCoachCommentOnWorkout({ status: "pendente", garmin: { distanceKm: 7.01 } })).toBe(true);
    expect(canCoachCommentOnWorkout({ status: "feito" })).toBe(true);
    expect(canCoachCommentOnWorkout({ status: "adaptado" })).toBe(true);
    expect(canCoachCommentOnWorkout({ status: "nao-feito" })).toBe(true);
    expect(canCoachCommentOnWorkout({ status: "pendente", effort: 7 })).toBe(true);
    expect(canCoachCommentOnWorkout({ status: "pendente", actualKm: 5 })).toBe(true);
    // Treino futuro sem registro nenhum continua sem botão.
    expect(canCoachCommentOnWorkout({ status: "pendente" })).toBe(false);
  });

  it("valida texto e monta o aviso de Mensagens apontando para o treino", () => {
    expect(validateCoachComment("  ")).toContain("Escreva");
    expect(validateCoachComment("x".repeat(2001))).toContain("2000");
    expect(validateCoachComment("Boa!")).toBeNull();
    expect(coachCommentMessageBody("26/12 · Longo", "Segurou o pace."))
      .toBe("💬 Feedback do treinador no treino 26/12 · Longo: Segurou o pace.");
  });

  it("primeiro envio salva no treino, cria aviso em Mensagens e não mexe no feedback do aluno", async () => {
    const db = tables();
    const result = await saveCoachComment(fakeAdmin(db), "treinador-1", "aluno-1",
      { kind: "workout", workoutId: "treino-1" }, "Parciais muito regulares, parabéns!");
    expect(result.ok).toBe(true);
    expect(result.messageId).toBeTruthy();
    expect(db.coach_workout_comments).toHaveLength(1);
    expect(db.messages).toHaveLength(1);
    expect(db.messages[0].body).toContain("26/12 · Longo");
    expect(db.messages[0].sender_role).toBe("coach");
    expect(db.workout_feedback[0].comment).toBe("foi bem");
  });

  it("editar atualiza comentário e mensagem, sem novo aviso", async () => {
    const db = tables();
    const admin = fakeAdmin(db);
    await saveCoachComment(admin, "treinador-1", "aluno-1",
      { kind: "workout", workoutId: "treino-1" }, "Primeiro texto");
    const edited = await saveCoachComment(admin, "treinador-1", "aluno-1",
      { kind: "workout", workoutId: "treino-1" }, "Texto corrigido");
    expect(edited.ok).toBe(true);
    expect(edited.messageId).toBeNull();
    expect(db.coach_workout_comments).toHaveLength(1);
    expect(db.coach_workout_comments[0].body).toBe("Texto corrigido");
    expect(db.messages).toHaveLength(1);
    expect(db.messages[0].body).toContain("Texto corrigido");
  });

  it("apagar remove comentário e aviso; avulsa também recebe feedback", async () => {
    const db = tables();
    const admin = fakeAdmin(db);
    await saveCoachComment(admin, "treinador-1", "aluno-1",
      { kind: "activity", source: "strava", activityId: "act-1" }, "RP merecido!");
    expect(db.messages[0].body).toContain("corrida avulsa");
    const deleted = await deleteCoachComment(admin, "aluno-1",
      { kind: "activity", source: "strava", activityId: "act-1" });
    expect(deleted.ok).toBe(true);
    expect(db.coach_workout_comments).toHaveLength(0);
    expect(db.messages).toHaveLength(0);
  });

  it("treino de outro aluno é recusado e nada é gravado", async () => {
    const db = tables();
    const result = await saveCoachComment(fakeAdmin(db), "treinador-1", "aluno-2",
      { kind: "workout", workoutId: "treino-1" }, "Não pode");
    expect(result.ok).toBe(false);
    expect(db.coach_workout_comments).toHaveLength(0);
    expect(db.messages).toHaveLength(0);
  });

  it("commentForTarget separa treino de avulsa", () => {
    const comments: CoachWorkoutComment[] = [{
      id: "c1", studentId: "aluno-1", workoutId: "treino-1",
      activitySource: null, activityId: null, body: "Boa",
      createdAt: "2026-12-27T12:00:00Z", updatedAt: "2026-12-27T12:00:00Z",
    }];
    expect(commentForTarget(comments, { kind: "workout", workoutId: "treino-1" })?.body).toBe("Boa");
    expect(commentForTarget(comments, { kind: "activity", source: "strava", activityId: "treino-1" })).toBeUndefined();
  });
});
