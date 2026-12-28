import { describe, expect, it } from "vitest";
import type { Workout } from "./domain";
import {
  applyPublishedWorkoutEdit,
  filterPublishedWorkouts,
  formatWorkoutDate,
  groupPublishedWorkouts,
  publishedWorkoutEditNoticeMessage,
  publishedWorkoutsForStudent,
  validatePublishedWorkoutEdit,
  weekdayNameForISODate,
  workoutDayLabel,
} from "./publishedWorkouts";

function workout(partial: Partial<Workout>): Workout {
  return {
    id: "w1",
    studentId: "aluno-1",
    week: 1,
    weekday: "Segunda",
    title: "Intervalado",
    type: "intervalado",
    description: "Bloco 1 · Aquecimento: 1 km em Z1",
    distanceKm: 8,
    status: "pendente",
    scheduledOn: "2026-12-14",
    ...partial,
  };
}

describe("treinos publicados do aluno", () => {
  it("lista só os do aluno, em ordem de data", () => {
    const list = publishedWorkoutsForStudent(
      [
        workout({ id: "b", scheduledOn: "2026-12-19", weekday: "Sábado", title: "Longo" }),
        workout({ id: "a", scheduledOn: "2026-12-14" }),
        workout({ id: "outro", studentId: "aluno-2", scheduledOn: "2026-12-14" }),
      ],
      "aluno-1",
    );
    expect(list.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("agrupa por ciclo e semana, ciclo mais recente primeiro", () => {
    const groups = groupPublishedWorkouts(
      [
        workout({ id: "dez-1", cycleId: "ciclo-dez", cycleTitle: "Treinos de dezembro de 2026 (PDF)", cycleStartsOn: "2026-12-07", week: 2, scheduledOn: "2026-12-14" }),
        workout({ id: "dez-2", cycleId: "ciclo-dez", cycleTitle: "Treinos de dezembro de 2026 (PDF)", cycleStartsOn: "2026-12-07", week: 3, scheduledOn: "2026-12-21" }),
        workout({ id: "jan-1", cycleId: "ciclo-jan", cycleTitle: "Ciclo de 4 semanas", cycleStartsOn: "2027-01-04", week: 1, scheduledOn: "2027-01-04" }),
        workout({ id: "antigo", scheduledOn: undefined, week: 1 }),
      ],
      "aluno-1",
      "todos",
      "2026-12-28",
    );
    // Semana atual em cima, próximas depois, passadas por último:
    // janeiro (próxima) antes de dezembro (passada); sem data no meio.
    expect(groups.map((group) => group.title)).toEqual([
      "Ciclo de 4 semanas",
      "Treinos publicados",
      "Treinos de dezembro de 2026 (PDF)",
    ]);
    expect(groups[2].weeks.map((week) => week.week)).toEqual([3, 2]); // passadas: mais recente primeiro
    expect(groups[1].workouts.map((item) => item.id)).toEqual(["antigo"]);
  });

  it("nome do dia acompanha a data", () => {
    expect(weekdayNameForISODate("2026-12-14")).toBe("Segunda");
    expect(weekdayNameForISODate("2026-12-20")).toBe("Domingo");
    expect(weekdayNameForISODate("2026-02-31")).toBeNull();
    expect(formatWorkoutDate("2026-12-19")).toBe("sábado, 19/12/2026");
    expect(formatWorkoutDate(undefined)).toBe("sem data marcada");
  });
});

describe("cabeçalho do cartão: dia da semana com a data ao lado", () => {
  it("mostra dia e data no ano corrente, sem ano", () => {
    expect(workoutDayLabel({ weekday: "Quarta", scheduledOn: "2026-12-23" }, "2026-12-22")).toBe("Quarta · 23/12");
    expect(workoutDayLabel({ weekday: "Sábado", scheduledOn: "2026-12-19" }, "2026-12-22")).toBe("Sábado · 19/12");
  });

  it("sem data gravada mostra só o dia, sem inventar data", () => {
    expect(workoutDayLabel({ weekday: "Quarta", scheduledOn: undefined }, "2026-12-22")).toBe("Quarta");
    expect(workoutDayLabel({ weekday: "Quarta", scheduledOn: "2026-02-31" }, "2026-12-22")).toBe("Quarta");
  });

  it("na virada do ano o ano aparece dos dois lados", () => {
    // Semana de 28/12/2026 a 03/01/2027 vista ainda em dezembro.
    expect(workoutDayLabel({ weekday: "Segunda", scheduledOn: "2026-12-28" }, "2026-12-28")).toBe("Segunda · 28/12");
    expect(workoutDayLabel({ weekday: "Sexta", scheduledOn: "2027-01-01" }, "2026-12-28")).toBe("Sexta · 01/01/2027");
    // E a mesma semana vista já em janeiro: dezembro ganha o ano.
    expect(workoutDayLabel({ weekday: "Quinta", scheduledOn: "2026-12-31" }, "2027-01-02")).toBe("Quinta · 31/12/2026");
    expect(workoutDayLabel({ weekday: "Sábado", scheduledOn: "2027-01-02" }, "2027-01-02")).toBe("Sábado · 02/01");
  });

  it("o dia do cabeçalho sai da data, mesmo se o dia gravado divergir", () => {
    expect(workoutDayLabel({ weekday: "Segunda", scheduledOn: "2026-12-23" }, "2026-12-22")).toBe("Quarta · 23/12");
  });
});

describe("editar treino publicado", () => {
  it("valida título, data, distância com vírgula e descrição", () => {
    const result = validatePublishedWorkoutEdit(
      { title: " Longo progressivo ", scheduledOn: "2026-12-20", distanceKm: "15,5", description: "15,5 km progressivo" },
      "Sábado",
    );
    expect(result).toEqual({
      edit: {
        title: "Longo progressivo",
        scheduledOn: "2026-12-20",
        weekday: "Domingo",
        distanceKm: 15.5,
        description: "15,5 km progressivo",
      },
    });
  });

  it("sem data, mantém o dia da semana atual", () => {
    const result = validatePublishedWorkoutEdit(
      { title: "Rodagem leve", scheduledOn: "", distanceKm: "6", description: "6 km em Z2" },
      "Quarta",
    );
    expect("edit" in result && result.edit.weekday).toBe("Quarta");
    expect("edit" in result && result.edit.scheduledOn).toBeUndefined();
  });

  it("recusa título/descrição vazios, data inexistente e distância inválida", () => {
    const base = { title: "Treino", scheduledOn: "2026-12-14", distanceKm: "8", description: "8 km" };
    expect(validatePublishedWorkoutEdit({ ...base, title: " " }, "Segunda")).toHaveProperty("error");
    expect(validatePublishedWorkoutEdit({ ...base, description: "" }, "Segunda")).toHaveProperty("error");
    expect(validatePublishedWorkoutEdit({ ...base, scheduledOn: "2026-02-31" }, "Segunda")).toHaveProperty("error");
    expect(validatePublishedWorkoutEdit({ ...base, distanceKm: "abc" }, "Segunda")).toHaveProperty("error");
    expect(validatePublishedWorkoutEdit({ ...base, distanceKm: "-1" }, "Segunda")).toHaveProperty("error");
  });

  it("aplicar a edição preserva feedback, status e dados reais", () => {
    const original = workout({
      status: "feito",
      feedback: "Foi bem",
      effort: 7,
      actualKm: 8.2,
      actualPaceSeconds: 312,
      feedbackAt: "2026-12-14T22:00:00.000Z",
    });
    const result = validatePublishedWorkoutEdit(
      { title: "Intervalado ajustado", scheduledOn: "2026-12-15", distanceKm: "9", description: "Novo texto" },
      original.weekday,
    );
    if (!("edit" in result)) throw new Error("edição deveria ser válida");
    const edited = applyPublishedWorkoutEdit(original, result.edit);
    expect(edited.title).toBe("Intervalado ajustado");
    expect(edited.weekday).toBe("Terça");
    expect(edited.distanceKm).toBe(9);
    expect(edited.status).toBe("feito");
    expect(edited.feedback).toBe("Foi bem");
    expect(edited.actualKm).toBe(8.2);
    expect(edited.actualPaceSeconds).toBe(312);
    expect(edited.feedbackAt).toBe(original.feedbackAt);
  });
});

describe("aviso ao aluno ao editar treino publicado", () => {
  const today = "2026-12-16";

  it("treino futuro gera aviso com título, data e distância", () => {
    expect(publishedWorkoutEditNoticeMessage(
      { title: "Rodagem leve", scheduledOn: "2026-12-17", distanceKm: 6.5 },
      today,
    )).toBe("Atualizei seu treino de 17/12: Rodagem leve · 6,5 km. Confere em Minha semana antes de sair para correr.");
  });

  it("treino de hoje também gera aviso", () => {
    expect(publishedWorkoutEditNoticeMessage(
      { title: "Intervalado", scheduledOn: "2026-12-16", distanceKm: 8 },
      today,
    )).toContain("de 16/12: Intervalado · 8 km");
  });

  it("treino passado não gera aviso (correção retroativa sem ruído)", () => {
    expect(publishedWorkoutEditNoticeMessage(
      { title: "Longo", scheduledOn: "2026-12-13", distanceKm: 18 },
      today,
    )).toBeNull();
  });

  it("sem data gera aviso, sem inventar dia", () => {
    expect(publishedWorkoutEditNoticeMessage(
      { title: "Rodagem leve", scheduledOn: undefined, distanceKm: 6 },
      today,
    )).toBe("Atualizei seu treino: Rodagem leve · 6 km. Confere em Minha semana antes de sair para correr.");
  });

  it("treino sem distância não mostra 0 km no aviso", () => {
    expect(publishedWorkoutEditNoticeMessage(
      { title: "Fortalecimento", scheduledOn: "2026-12-18", distanceKm: 0 },
      today,
    )).toBe("Atualizei seu treino de 18/12: Fortalecimento. Confere em Minha semana antes de sair para correr.");
  });
});

describe("filtro Só treinos feitos (Treinos do aluno)", () => {
  const list = [
    workout({ id: "feito-1", status: "feito", scheduledOn: "2026-12-14", feedback: "Foi bem" }),
    workout({ id: "pendente-1", status: "pendente", scheduledOn: "2026-12-16" }),
    workout({ id: "adaptado-1", status: "adaptado", scheduledOn: "2026-12-17" }),
    workout({ id: "nao-feito-1", status: "nao-feito", scheduledOn: "2026-12-19" }),
    workout({ id: "feito-2", status: "feito", scheduledOn: "2026-12-21", week: 2 }),
  ];

  it("todos mantém a lista inteira", () => {
    expect(filterPublishedWorkouts(list, "todos").map((item) => item.id)).toEqual([
      "feito-1", "pendente-1", "adaptado-1", "nao-feito-1", "feito-2",
    ]);
  });

  it("só feitos mostra apenas os realizados, com feedback", () => {
    const feitos = filterPublishedWorkouts(list, "feitos");
    expect(feitos.map((item) => item.id)).toEqual(["feito-1", "feito-2"]);
    expect(feitos[0].feedback).toBe("Foi bem");
  });

  it("adaptados e não feitos têm filtro próprio", () => {
    expect(filterPublishedWorkouts(list, "adaptados").map((item) => item.id)).toEqual(["adaptado-1"]);
    expect(filterPublishedWorkouts(list, "nao-feitos").map((item) => item.id)).toEqual(["nao-feito-1"]);
  });


  it("agrupamento com filtro some com semana/ciclo sem treino feito", () => {
    const groups = groupPublishedWorkouts(
      [
        ...list,
        workout({ id: "outro-aluno", studentId: "aluno-2", status: "feito" }),
        workout({ id: "ciclo-velho", cycleId: "ciclo-nov", cycleStartsOn: "2026-11-02", status: "pendente", scheduledOn: "2026-11-02" }),
      ],
      "aluno-1",
      "feitos",
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].workouts.map((item) => item.id)).toEqual(["feito-1", "feito-2"]);
    expect(groups[0].weeks.map((week) => week.week)).toEqual([2, 1]); // semanas passadas: mais recente primeiro
  });

  it("aluno sem nenhum feito fica com lista vazia (estado vazio da tela)", () => {
    expect(groupPublishedWorkouts(list, "aluno-1", "feitos").length).toBeGreaterThan(0);
    const semFeitos = list.map((item) => ({ ...item, status: "pendente" as const }));
    expect(groupPublishedWorkouts(semFeitos, "aluno-1", "feitos")).toEqual([]);
  });
});

describe("treinos do Strava no celular do treinador", () => {
  const stravaData = {
    distanceKm: 8.5,
    movingTimeSeconds: 3060,
    avgPaceSeconds: 360,
    avgHeartRate: 150,
    splits: Array.from({ length: 42 }, (_, index) => ({
      km: index + 1,
      distanceKm: 1,
      paceSeconds: 360 - index,
      movingTimeSeconds: 360 - index,
      avgHeartRate: 140 + index,
    })),
  };
  const list = [
    workout({ id: "jan-pendente", cycleId: "ciclo-jan", cycleStartsOn: "2027-01-04", scheduledOn: "2027-01-05" }),
    workout({ id: "dez-strava", cycleId: "ciclo-dez", cycleStartsOn: "2026-12-07", status: "feito", scheduledOn: "2026-12-22", strava: stravaData }),
    workout({ id: "dez-manual", cycleId: "ciclo-dez", cycleStartsOn: "2026-12-07", status: "feito", scheduledOn: "2026-12-23" }),
  ];

  it("filtro Strava mostra só o sincronizado, sem rolar a planilha de janeiro", () => {
    expect(filterPublishedWorkouts(list, "strava").map((item) => item.id)).toEqual(["dez-strava"]);
    const groups = groupPublishedWorkouts(list, "aluno-1", "strava");
    expect(groups).toHaveLength(1);
    expect(groups[0].workouts[0].strava?.splits).toHaveLength(42);
  });

  it("bloco Dados do Strava não estoura a largura do celular", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
    // Barrinha em coluna que pode encolher: pace nunca sai da tela.
    expect(css).toContain("grid-template-columns: 30px minmax(0, 1fr) auto");
    expect(css).toContain(".grid > *, .list > * { min-width: 0; }");
    expect(css).toContain(".row > * { min-width: 0; }");
    // Descrição importada sem espaços quebra em vez de empurrar o cartão.
    expect(css).toContain(".row p { margin: 0; overflow-wrap: anywhere; }");
    // No celular a linha estica na largura toda, sem rolagem lateral.
    expect(css).toContain(".row { flex-direction: column; align-items: stretch; }");
    expect(page).toContain('className="strava-data"');
    expect(page).toContain('className="strava-split"');
    expect(page).not.toContain('gridTemplateColumns: "30px 1fr auto"');
  });
});

describe("ordem em Treinos do aluno: semana atual em cima", () => {
  // Segunda 28/12/2026: semana atual 28/12 a 03/01.
  const cycle = [
    workout({ id: "passada-1", cycleId: "c1", week: 1, scheduledOn: "2026-12-14", weekday: "Segunda" }),
    workout({ id: "passada-2", cycleId: "c1", week: 2, scheduledOn: "2026-12-21", weekday: "Segunda" }),
    workout({ id: "atual-sab", cycleId: "c1", week: 3, scheduledOn: "2027-01-02", weekday: "Sábado" }),
    workout({ id: "atual-seg", cycleId: "c1", week: 3, scheduledOn: "2026-12-28", weekday: "Segunda" }),
    workout({ id: "proxima-1", cycleId: "c1", week: 4, scheduledOn: "2027-01-04", weekday: "Segunda" }),
    workout({ id: "proxima-2", cycleId: "c1", week: 5, scheduledOn: "2027-01-11", weekday: "Segunda" }),
  ];

  it("atual primeiro, próximas em ordem, passadas depois (recente antes)", () => {
    const [group] = groupPublishedWorkouts(cycle, "aluno-1", "todos", "2026-12-28");
    expect(group.weeks.map((week) => [week.week, week.period])).toEqual([
      [3, "atual"],
      [4, "proxima"],
      [5, "proxima"],
      [2, "passada"],
      [1, "passada"],
    ]);
    // Dentro da semana atual, segunda antes de sábado.
    expect(group.weeks[0].workouts.map((item) => item.id)).toEqual(["atual-seg", "atual-sab"]);
  });

  it("filtro continua funcionando com a nova ordem", () => {
    const list = cycle.map((item) =>
      item.id.startsWith("passada") || item.id === "atual-seg"
        ? { ...item, status: "feito" as const }
        : item,
    );
    const [group] = groupPublishedWorkouts(list, "aluno-1", "feitos", "2026-12-28");
    expect(group.weeks.map((week) => week.week)).toEqual([3, 2, 1]);
  });

  it("domingo: semana seguinte é a atual e a que termina hoje não some recolhida", () => {
    // Domingo 27/12/2026: aluno já vê 28/12 a 03/01.
    const [group] = groupPublishedWorkouts(
      [
        workout({ id: "hoje-dom", cycleId: "c1", week: 2, scheduledOn: "2026-12-27", weekday: "Domingo" }),
        workout({ id: "seg-seguinte", cycleId: "c1", week: 3, scheduledOn: "2026-12-28", weekday: "Segunda" }),
        workout({ id: "antiga", cycleId: "c1", week: 1, scheduledOn: "2026-12-14", weekday: "Segunda" }),
      ],
      "aluno-1",
      "todos",
      "2026-12-27",
    );
    expect(group.weeks.map((week) => [week.week, week.period])).toEqual([
      [2, "atual"],
      [3, "atual"],
      [1, "passada"],
    ]);
  });

  it("ciclo com a semana atual vem antes de ciclo só futuro ou só passado", () => {
    const groups = groupPublishedWorkouts(
      [
        workout({ id: "futuro", cycleId: "jan", cycleTitle: "Janeiro", week: 1, scheduledOn: "2027-01-11" }),
        workout({ id: "atual", cycleId: "dez", cycleTitle: "Dezembro", week: 4, scheduledOn: "2026-12-28" }),
        workout({ id: "passado", cycleId: "nov", cycleTitle: "Novembro", week: 1, scheduledOn: "2026-11-02" }),
      ],
      "aluno-1",
      "todos",
      "2026-12-28",
    );
    expect(groups.map((group) => group.title)).toEqual(["Dezembro", "Janeiro", "Novembro"]);
  });
});
