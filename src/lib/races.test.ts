import { describe, expect, it } from "vitest";
import { demoStudents, generateCycle } from "./domain";
import {
  daysUntilRace,
  goalPaceLabel,
  isRacesTableMissing,
  nextTargetRace,
  raceCountdownLabel,
  raceTargetLabel,
  validateRaceInput,
  weeksUntilRace,
  type StudentRace,
} from "./races";

// Terça-feira, 15/12/2026 (semana do lançamento do app).
const today = new Date(2026, 11, 15, 12);

function race(partial: Partial<StudentRace>): StudentRace {
  return {
    id: "prova-1",
    studentId: demoStudents[1].id,
    name: "Meia de Taquara",
    raceDate: "2027-02-14",
    distanceKm: 21.1,
    priority: "principal",
    ...partial,
  };
}

describe("prova alvo e contagem regressiva", () => {
  it("conta dias e semanas até a prova", () => {
    expect(daysUntilRace("2026-12-15", today)).toBe(0);
    expect(daysUntilRace("2026-12-25", today)).toBe(10);
    expect(weeksUntilRace("2026-12-25", today)).toBe(2);
    expect(weeksUntilRace("2026-12-15", today)).toBe(0);
    expect(raceCountdownLabel("2026-12-15", today)).toBe("é hoje!");
    expect(raceCountdownLabel("2026-12-16", today)).toBe("é amanhã!");
    expect(raceCountdownLabel("2026-12-25", today)).toBe("faltam 1 semana e 3 dias");
    expect(raceCountdownLabel("2027-01-12", today)).toBe("faltam 4 semanas");
  });

  it("mira a próxima prova principal futura, ignorando prova passada", () => {
    const races = [
      race({ id: "passada", raceDate: "2026-12-01" }),
      race({ id: "secundaria-perto", name: "Corrida de Natal", raceDate: "2026-12-20", distanceKm: 5, priority: "secundaria" }),
      race({ id: "principal", raceDate: "2027-02-14" }),
      race({ id: "principal-depois", name: "Maratona", raceDate: "2027-06-06", distanceKm: 42.2 }),
    ];
    expect(nextTargetRace(races, today)?.id).toBe("principal");
    // Sem principal futura, mira a secundária mais próxima.
    expect(nextTargetRace(races.filter((item) => item.priority === "secundaria"), today)?.id).toBe("secundaria-perto");
    expect(nextTargetRace([race({ raceDate: "2026-12-01" })], today)).toBeNull();
    expect(nextTargetRace([], today)).toBeNull();
  });

  it("rótulo do rascunho mostra prova, distância, data e semanas", () => {
    // 15/12/2026 -> 09/02/2027 = 56 dias = 8 semanas.
    expect(raceTargetLabel(race({ raceDate: "2027-02-09" }), today))
      .toBe("Mirando: Meia de Taquara, 21,1 km em 09/02/2027 (faltam 8 semanas)");
  });

  it("valida o formulário aceitando distância com vírgula", () => {
    const ok = validateRaceInput({
      name: " Meia de Taquara ", raceDate: "2027-02-14", distanceKm: "21,1",
      goalTime: "1h45", location: "Taquara/RS", priority: "principal", notes: "",
    });
    expect(ok.error).toBeUndefined();
    expect(ok.race).toMatchObject({ name: "Meia de Taquara", distanceKm: 21.1, goalTime: "1h45" });
    expect(validateRaceInput({
      name: "", raceDate: "2027-02-14", distanceKm: "10",
      goalTime: "", location: "", priority: "principal", notes: "",
    }).error).toContain("nome da prova");
    expect(validateRaceInput({
      name: "Prova", raceDate: "2027-02-14", distanceKm: "abc",
      goalTime: "", location: "", priority: "principal", notes: "",
    }).error).toContain("Distância");
  });

  it("pace alvo a partir do tempo alvo", () => {
    expect(goalPaceLabel({ distanceKm: 10, goalTime: "45:00" })).toBe("4'30/km · 13,3 km/h");
    expect(goalPaceLabel({ distanceKm: 21.1, goalTime: "1h45" })).toContain("/km");
    expect(goalPaceLabel({ distanceKm: 10, goalTime: "" })).toBe("");
    expect(goalPaceLabel({ distanceKm: 10, goalTime: "quero voar" })).toBe("");
  });

  it("detecta tabela student_races ainda não criada", () => {
    expect(isRacesTableMissing({ code: "PGRST205", message: "Could not find the table 'public.student_races' in the schema cache" })).toBe(true);
    expect(isRacesTableMissing({ code: "42P01", message: "relation \"public.student_races\" does not exist" })).toBe(true);
    expect(isRacesTableMissing({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isRacesTableMissing(null)).toBe(false);
  });
});

describe("gerador mirando a prova alvo", () => {
  it("prova no domingo da semana 4 vira taper com a prova no dia, sem longo no sábado", () => {
    // Ciclo de 4 semanas começando na semana de 14/12/2026 (segunda);
    // prova no domingo 10/01/2027 = semana 4.
    const cycle = generateCycle({
      student: demoStudents[1], // 3 dias: segunda forte, quarta leve, sábado longo
      weeks: 4,
      startsOn: "2026-12-15",
      race: race({ raceDate: "2027-01-10", goalTime: "1h50", location: "Taquara/RS" }),
    });
    expect(cycle.status).toBe("rascunho");
    expect(cycle.summary).toContain("Mirando: Meia de Taquara, 21,1 km em 10/01/2027 (faltam 4 semanas)");
    expect(cycle.summary).toContain("semana 4 é a semana da prova");
    const week4 = cycle.workouts.filter((item) => item.week === 4);
    expect(week4.map((item) => item.weekday)).toEqual(["Segunda", "Quarta", "Sábado", "Domingo"]);
    const prova = week4.find((item) => item.type === "prova");
    expect(prova?.title).toBe("Prova alvo: Meia de Taquara");
    // Total soma educativos + aquecimento + prova (21,1) + desaquecimento por tempo.
    expect(prova?.distanceKm).toBe(22.2);
    expect(prova?.description).toContain("Bloco 3 · Treino alvo: PROVA Meia de Taquara — 21,1km em Taquara/RS, tempo alvo 1h50");
    expect(prova?.description).toContain("Bloco 1 · Educativos");
    expect(prova?.description).toContain("Bloco 4 · Desaquecimento");
    // Sábado, véspera: nada de longo pesado.
    const sabado = week4.find((item) => item.weekday === "Sábado");
    expect(sabado?.type).not.toBe("longo");
    expect(sabado?.distanceKm).toBeLessThanOrEqual(3);
    // Segunda da semana da prova não é treino forte.
    const segunda = week4.find((item) => item.weekday === "Segunda");
    expect(segunda?.title).toContain("pré-prova");
    expect(segunda?.description).not.toContain("Bloco 3");
    // Semanas anteriores seguem o método (segunda forte em blocos).
    const semana1Segunda = cycle.workouts.find((item) => item.week === 1 && item.weekday === "Segunda");
    expect(semana1Segunda?.description).toContain("Bloco 3 · Treino alvo");
  });

  it("prova logo depois do ciclo alivia a última semana", () => {
    // Ciclo 4 semanas a partir de 14/12/2026 termina em 10/01/2027;
    // prova no sábado 16/01/2027 cai na semana 5 (logo depois).
    const cycle = generateCycle({
      student: demoStudents[1],
      weeks: 4,
      startsOn: "2026-12-15",
      race: race({ raceDate: "2027-01-16", distanceKm: 10 }),
    });
    expect(cycle.workouts.some((item) => item.type === "prova")).toBe(false);
    expect(cycle.summary).toContain("logo depois deste ciclo");
    const ultimoLongo = cycle.workouts.find((item) => item.week === 4 && item.weekday === "Sábado");
    expect(ultimoLongo?.title).toBe("Longo leve pré-prova");
    expect(ultimoLongo?.distanceKm).toBeLessThanOrEqual(12);
  });

  it("prova distante é etapa de construção e o longo sobe gradual, sem salto", () => {
    const semProva = generateCycle({ student: demoStudents[0], weeks: 5, startsOn: "2026-12-15" });
    const comProva = generateCycle({
      student: demoStudents[0], // 4 dias, longo base 16 km, teto 20
      weeks: 5,
      startsOn: "2026-12-15",
      race: race({ studentId: demoStudents[0].id, name: "Maratona", raceDate: "2027-06-06", distanceKm: 42.2 }),
    });
    expect(comProva.summary).toContain("etapa de construção");
    const longos = (cycle: typeof semProva) => cycle.workouts.filter((item) => item.type === "longo").map((item) => item.distanceKm);
    expect(Math.max(...longos(semProva))).toBe(20);
    // Maratona puxa o longo para cima (+2 km na base, teto maior), mas a
    // progressão continua de 1 km/semana fora da semana de recuperação.
    expect(longos(comProva)).toEqual([18, 19, 20, 17, 22]);
    expect(Math.max(...longos(comProva))).toBe(22);
    // Treino leve de quarta do modelo de 5 dias continua leve mesmo com prova.
    const cincoDias = generateCycle({
      student: demoStudents[2], weeks: 5, startsOn: "2026-12-15",
      race: race({ studentId: demoStudents[2].id, raceDate: "2027-01-17" }),
    });
    const quarta = cincoDias.workouts.find((item) => item.week === 1 && item.weekday === "Quarta");
    expect(quarta?.type).toBe("rodagem-leve");
  });

  it("sem prova cadastrada, gerador funciona como antes", () => {
    const cycle = generateCycle({ student: demoStudents[1], weeks: 4, startsOn: "2026-12-15" });
    expect(cycle.summary).not.toContain("Mirando:");
    expect(cycle.workouts.some((item) => item.type === "prova")).toBe(false);
    expect(cycle.workouts.filter((item) => item.week === 4).map((item) => item.weekday))
      .toEqual(["Segunda", "Quarta", "Sábado"]);
  });
});
