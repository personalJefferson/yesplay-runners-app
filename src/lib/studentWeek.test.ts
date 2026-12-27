import { describe, expect, it } from "vitest";
import type { Workout } from "./domain";
import { feedbackStudentWorkouts, studentWeekWindow, visibleStudentWorkouts } from "./studentWeek";

function workout(partial: Partial<Workout>): Workout {
  return {
    id: partial.id || Math.random().toString(36),
    studentId: "aluno-1",
    week: 1,
    weekday: "Segunda",
    title: "Treino",
    type: "rodagem",
    description: "",
    distanceKm: 8,
    status: "pendente",
    ...partial,
  };
}

// 2026-12-16 é quarta; semana visível: seg 14/12 a dom 20/12.
const wednesday = new Date("2026-12-16T15:00:00-03:00");
// 2026-12-20 é domingo; já mostra seg 21/12 a dom 27/12.
const sunday = new Date("2026-12-20T10:00:00-03:00");
// 2026-12-21 é segunda; semana seg 21/12 a dom 27/12.
const monday = new Date("2026-12-21T08:00:00-03:00");

describe("janela da semana do aluno", () => {
  it("quarta mostra segunda a domingo da semana atual", () => {
    expect(studentWeekWindow(wednesday)).toEqual({
      mondayISO: "2026-12-14",
      sundayISO: "2026-12-20",
      isNextWeek: false,
    });
  });

  it("domingo já mostra a semana seguinte", () => {
    expect(studentWeekWindow(sunday)).toEqual({
      mondayISO: "2026-12-21",
      sundayISO: "2026-12-27",
      isNextWeek: true,
    });
  });

  it("segunda mostra a própria semana", () => {
    expect(studentWeekWindow(monday).mondayISO).toBe("2026-12-21");
  });

  it("usa America/Sao_Paulo: sábado 23h30 em SP ainda é sábado, não domingo UTC", () => {
    // 2026-12-20T02:30Z = sábado 19/12 23h30 em São Paulo.
    const lateSaturday = new Date("2026-12-20T02:30:00Z");
    expect(studentWeekWindow(lateSaturday).mondayISO).toBe("2026-12-14");
  });
});

describe("treinos visíveis para o aluno", () => {
  const month = [
    workout({ id: "seg-sem1", week: 1, weekday: "Segunda", scheduledOn: "2026-12-14" }),
    workout({ id: "sab-sem1", week: 1, weekday: "Sábado", scheduledOn: "2026-12-19" }),
    workout({ id: "seg-sem2", week: 2, weekday: "Segunda", scheduledOn: "2026-12-21" }),
    workout({ id: "sab-sem2", week: 2, weekday: "Sábado", scheduledOn: "2026-12-26" }),
    workout({ id: "seg-sem3", week: 3, weekday: "Segunda", scheduledOn: "2026-12-28" }),
    workout({ id: "outro-aluno", studentId: "aluno-2", scheduledOn: "2026-12-16" }),
  ];

  it("no meio da semana só vê a semana atual, mesmo com o mês publicado", () => {
    expect(visibleStudentWorkouts(month, "aluno-1", wednesday).map((w) => w.id)).toEqual([
      "seg-sem1",
      "sab-sem1",
    ]);
  });

  it("no domingo já vê a semana seguinte", () => {
    expect(visibleStudentWorkouts(month, "aluno-1", sunday).map((w) => w.id)).toEqual([
      "seg-sem2",
      "sab-sem2",
    ]);
  });

  it("no domingo, treino/prova do próprio domingo continua visível no topo", () => {
    const withSundayRace = [
      ...month,
      workout({ id: "prova-domingo", week: 1, weekday: "Domingo", scheduledOn: "2026-12-20" }),
    ];
    expect(visibleStudentWorkouts(withSundayRace, "aluno-1", sunday).map((w) => w.id)).toEqual([
      "prova-domingo",
      "seg-sem2",
      "sab-sem2",
    ]);
    // Na segunda, a prova de domingo já saiu da visão semanal.
    expect(visibleStudentWorkouts(withSundayRace, "aluno-1", monday).map((w) => w.id)).toEqual([
      "seg-sem2",
      "sab-sem2",
    ]);
  });

  it("treino sem data fica fora quando já há treinos com data", () => {
    const withUndated = [...month, workout({ id: "sem-data", week: 4 })];
    expect(visibleStudentWorkouts(withUndated, "aluno-1", wednesday).map((w) => w.id)).not.toContain(
      "sem-data",
    );
  });

  it("ciclo antigo todo sem data mostra a menor semana, sem sumir", () => {
    const old = [
      workout({ id: "s2", week: 2, weekday: "Quarta" }),
      workout({ id: "s1", week: 1, weekday: "Segunda" }),
    ];
    expect(visibleStudentWorkouts(old, "aluno-1", wednesday).map((w) => w.id)).toEqual(["s1"]);
  });

  it("sem treino na janela retorna vazio", () => {
    expect(visibleStudentWorkouts(month, "aluno-1", new Date("2027-02-01T12:00:00-03:00"))).toEqual([]);
  });
});

describe("treinos registráveis no formulário de feedback", () => {
  const cycle = [
    workout({ id: "longao-sab", week: 1, weekday: "Sábado", scheduledOn: "2026-12-19" }),
    workout({ id: "prova-dom", week: 1, weekday: "Domingo", scheduledOn: "2026-12-20" }),
    workout({ id: "seg-sem2", week: 2, weekday: "Segunda", scheduledOn: "2026-12-21" }),
    workout({ id: "sab-sem2", week: 2, weekday: "Sábado", scheduledOn: "2026-12-26" }),
  ];

  it("na segunda, prova de domingo e longão de sábado pendentes ainda dá para registrar", () => {
    expect(feedbackStudentWorkouts(cycle, "aluno-1", monday).map((w) => w.id)).toEqual([
      "longao-sab",
      "prova-dom",
      "seg-sem2",
    ]);
    // Mas "Minha semana" continua só com a semana atual.
    expect(visibleStudentWorkouts(cycle, "aluno-1", monday).map((w) => w.id)).toEqual([
      "seg-sem2",
      "sab-sem2",
    ]);
  });

  it("treino passado já registrado não volta para o formulário", () => {
    const done = cycle.map((w) => (w.id === "prova-dom" ? { ...w, status: "feito" as const } : w));
    expect(feedbackStudentWorkouts(done, "aluno-1", monday).map((w) => w.id)).not.toContain("prova-dom");
  });

  it("pendente de mais de 7 dias sai do formulário", () => {
    const nextMonday = new Date("2026-12-28T08:00:00-03:00");
    expect(feedbackStudentWorkouts(cycle, "aluno-1", nextMonday).map((w) => w.id)).not.toContain("prova-dom");
  });
});

describe("feedback nunca cai em treino futuro", () => {
  it("domingo: formulário não oferece o treino de segunda (semana seguinte visível)", () => {
    const sunday27 = new Date("2026-12-27T12:00:00-03:00");
    const plan = [
      workout({ id: "seg-amanha", weekday: "Segunda", scheduledOn: "2026-12-28" }),
      workout({ id: "sab-ontem", weekday: "Sábado", scheduledOn: "2026-12-26" }),
    ];
    // Minha semana já mostra a semana seguinte no domingo...
    expect(visibleStudentWorkouts(plan, "aluno-1", sunday27).map((w) => w.id)).toContain("seg-amanha");
    // ...mas o formulário de feedback só tem hoje/passado recente.
    expect(feedbackStudentWorkouts(plan, "aluno-1", sunday27).map((w) => w.id)).toEqual(["sab-ontem"]);
  });

  it("treino de amanhã já marcado feito continua editável no formulário", () => {
    const sunday27 = new Date("2026-12-27T12:00:00-03:00");
    const plan = [
      workout({ id: "seg-amanha", weekday: "Segunda", scheduledOn: "2026-12-28", status: "feito" }),
      workout({ id: "ter-amanha", weekday: "Terça", scheduledOn: "2026-12-29" }),
    ];
    const ids = feedbackStudentWorkouts(plan, "aluno-1", sunday27).map((w) => w.id);
    expect(ids).toContain("seg-amanha");
    expect(ids).not.toContain("ter-amanha");
  });
});
