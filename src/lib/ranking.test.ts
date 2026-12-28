import { describe, expect, it } from "vitest";
import { buildRankingRows } from "./ranking";

const students = [
  { id: "jefferson", full_name: "Jefferson Lopes", profile_id: "perfil-jefferson" },
  { id: "ana", full_name: "Ana Paula", profile_id: "perfil-ana" },
  { id: "bruno", full_name: "Bruno Costa", profile_id: null },
  { id: "carla", full_name: "Carla Dias", paused_at: "2026-12-20T00:00:00Z" },
];

describe("lista completa do ranking para o aluno", () => {
  it("aluno vê os colegas, inclusive quem ainda está com 0", () => {
    const rows = buildRankingRows(
      students,
      [
        { id: "w1", student_id: "jefferson", status: "done" },
        { id: "w2", student_id: "jefferson", status: "adapted" },
        { id: "w3", student_id: "ana", status: "pending" },
      ],
      [
        { workout_id: "w1", student_id: "jefferson", status: "done", created_at: "2026-12-26T10:00:00Z" },
        { workout_id: "w2", student_id: "jefferson", status: "adapted", created_at: "2026-12-27T10:00:00Z" },
        { workout_id: "w3", student_id: "ana", status: "done", created_at: "2026-12-27T11:00:00Z" },
      ],
      "perfil-jefferson",
    );
    expect(rows.map((row) => [row.position, row.name, row.completedWorkouts])).toEqual([
      [1, "Jefferson Lopes", 2],
      [2, "Ana Paula", 1],
      [3, "Bruno Costa", 0],
    ]);
    expect(rows[0].isSelf).toBe(true);
    expect(rows[1].isSelf).toBe(false);
  });

  it("feito e adaptado contam igual e a sequência desempata", () => {
    const rows = buildRankingRows(
      students.slice(0, 3),
      [
        { id: "w1", student_id: "ana", status: "adapted" },
        { id: "w2", student_id: "ana", status: "adapted" },
        { id: "w3", student_id: "bruno", status: "done" },
        { id: "w4", student_id: "bruno", status: "done" },
      ],
      [
        { workout_id: "w1", student_id: "ana", status: "adapted", created_at: "2026-12-25T10:00:00Z" },
        { workout_id: "w2", student_id: "ana", status: "adapted", created_at: "2026-12-27T10:00:00Z" },
        { workout_id: "w3", student_id: "bruno", status: "done", created_at: "2026-12-25T10:00:00Z" },
        { workout_id: "w4", student_id: "bruno", status: "missed", created_at: "2026-12-27T10:00:00Z" },
      ],
    );
    // Bruno tem 1 realizado (o segundo virou não feito) e sequência 0.
    expect(rows.map((row) => row.name)).toEqual(["Ana Paula", "Bruno Costa", "Jefferson Lopes"]);
    expect(rows[0].completedWorkouts).toBe(2);
    expect(rows[0].streak).toBe(2);
    expect(rows[1].streak).toBe(0);
  });

  it("empate total desempata pelo nome e pausado fica fora", () => {
    const rows = buildRankingRows(students, [], []);
    expect(rows.map((row) => row.name)).toEqual([
      "Ana Paula",
      "Bruno Costa",
      "Jefferson Lopes",
    ]);
    expect(rows.every((row) => row.completedWorkouts === 0)).toBe(true);
  });

  it("ranking mensal conta feito e adaptado só do mês corrente", () => {
    const rows = buildRankingRows(
      students.slice(0, 3),
      [
        { id: "w1", student_id: "ana", status: "done", scheduled_on: "2026-12-10" },
        { id: "w2", student_id: "ana", status: "adapted", scheduled_on: "2026-12-12" },
        { id: "w3", student_id: "ana", status: "done", scheduled_on: "2027-01-05" },
        { id: "w4", student_id: "bruno", status: "done", scheduled_on: "2027-01-05" },
        { id: "w5", student_id: "bruno", status: "adapted", scheduled_on: null },
      ],
      [],
      undefined,
      "2027-01",
    );
    expect(rows.map((row) => [row.name, row.completedWorkouts])).toEqual([
      ["Ana Paula", 1],
      ["Bruno Costa", 1],
      ["Jefferson Lopes", 0],
    ]);
  });

  it("não devolve nenhum dado além de nome, contagem, sequência e posição", () => {
    const rows = buildRankingRows(students, [], [], "perfil-ana");
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        "completedWorkouts",
        "isSelf",
        "name",
        "position",
        "streak",
      ]);
    }
  });
});
