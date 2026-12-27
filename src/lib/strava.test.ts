import { describe, expect, it } from "vitest";
import {
  isImportableDate,
  isStravaSetupMissing,
  isStravaSplitsSetupMissing,
  isSyncableSport,
  manualLinkCandidateIds,
  matchStravaActivity,
  formatStravaDuration,
  formatStravaPace,
  formatStravaStartedAt,
  parseStoredStravaSplits,
  saoPauloDateOf,
  shouldNotifyStravaConnection,
  stravaAlertSummary,
  stravaConnectedAlertMessage,
  stravaConnectedCountLabel,
  stravaConnectedDedupeKey,
  stravaDataLines,
  stravaMatchLabel,
  stravaScopeGranted,
  stravaSplitRows,
  summarizeStravaActivity,
  summarizeStravaSplits,
  weekdayNameOfDate,
  type PlannedWorkoutRef,
} from "./strava";

const planned = (over: Partial<PlannedWorkoutRef> = {}): PlannedWorkoutRef => ({
  id: "w1",
  scheduledOn: "2026-12-22",
  plannedKm: 10,
  status: "pending",
  hasFeedback: false,
  ...over,
});

describe("casamento Strava x treino planejado (decisão de Jefferson: feito sempre)", () => {
  it("marca feito casando com o treino do dia, mesmo bem abaixo do planejado", () => {
    const activity = summarizeStravaActivity({
      id: 1, sport_type: "Run", start_date: "2026-12-22T12:00:00Z",
      distance: 2000, moving_time: 900, average_speed: 2.22,
    })!;
    expect(activity.distanceKm).toBe(2);
    expect(matchStravaActivity(activity, [planned({ plannedKm: 15 })]))
      .toEqual({ kind: "feito", workoutId: "w1" });
  });

  it("não duplica quando já há feedback manual/arquivo no treino do dia", () => {
    expect(matchStravaActivity({ localDate: "2026-12-22" }, [planned({ hasFeedback: true, status: "done" })]))
      .toEqual({ kind: "ja-registrado", workoutId: "w1" });
  });

  it("prefere o pendente sem feedback quando há dois treinos no dia", () => {
    const outcome = matchStravaActivity({ localDate: "2026-12-22" }, [
      planned({ id: "feito-manual", hasFeedback: true, status: "done" }),
      planned({ id: "pendente" }),
    ]);
    expect(outcome).toEqual({ kind: "feito", workoutId: "pendente" });
  });

  it("sem treino planejado no dia entra avulso, sem inventar feito", () => {
    expect(matchStravaActivity({ localDate: "2026-12-23" }, [planned()])).toEqual({ kind: "avulso" });
    expect(matchStravaActivity({ localDate: "2026-12-22" }, [])).toEqual({ kind: "avulso" });
  });

  it("reprocessa avulsa quando a planilha ganha o treino do dia (terça de Jefferson)", () => {
    // 22/12/2026 é terça; sem treino de terça publicado, entra avulso.
    expect(weekdayNameOfDate("2026-12-22")).toBe("Terça");
    expect(matchStravaActivity({ localDate: "2026-12-22" }, [
      planned({ id: "segunda", scheduledOn: "2026-12-21", hasFeedback: true, status: "done" }),
      planned({ id: "quarta", scheduledOn: "2026-12-23" }),
    ])).toEqual({ kind: "avulso" });
    // Jefferson publica a planilha de 5 dias com terça: o recasamento
    // (mesma função, planilha nova) marca feito sem duplicar.
    expect(matchStravaActivity({ localDate: "2026-12-22" }, [
      planned({ id: "segunda", scheduledOn: "2026-12-21", hasFeedback: true, status: "done" }),
      planned({ id: "terca-forte", scheduledOn: "2026-12-22" }),
      planned({ id: "quarta", scheduledOn: "2026-12-23" }),
    ])).toEqual({ kind: "feito", workoutId: "terca-forte" });
  });

  it("treino sem data não casa sozinho: sem data não dá para provar o dia", () => {
    expect(matchStravaActivity({ localDate: "2026-12-22" }, [
      planned({ id: "terca-sem-data", scheduledOn: null, weekday: "Terça" }),
    ])).toEqual({ kind: "avulso" });
  });

  it("prova de domingo sem treino hoje fica avulsa, mesmo com treino amanhã", () => {
    // 27/12/2026 é domingo; planilha visível já é a semana seguinte.
    expect(matchStravaActivity({ localDate: "2026-12-27" }, [
      planned({ id: "segunda-amanha", scheduledOn: "2026-12-28", weekday: "Segunda" }),
      planned({ id: "domingo-sem-data", scheduledOn: null, weekday: "Domingo" }),
    ])).toEqual({ kind: "avulso" });
    // E o vínculo manual também não oferece o treino de amanhã.
    expect(manualLinkCandidateIds("2026-12-27", [
      planned({ id: "segunda-amanha", scheduledOn: "2026-12-28", weekday: "Segunda" }),
      planned({ id: "sabado-passado", scheduledOn: "2026-12-26", weekday: "Sábado" }),
      planned({ id: "domingo-sem-data", scheduledOn: null, weekday: "Domingo" }),
    ])).toEqual(["sabado-passado"]);
  });

  it("avulso tem aviso claro e vínculo manual só oferece pendente sem registro, perto primeiro", () => {
    expect(stravaMatchLabel("avulso"))
      .toBe("Sem treino na planilha nesse dia — entrou como avulso na evolução");
    expect(stravaMatchLabel("feito")).toContain("marcado como feito");
    expect(stravaMatchLabel("excluido")).toContain("Treino excluído pelo treinador");
    const ids = manualLinkCandidateIds("2026-12-22", [
      planned({ id: "sabado-futuro", scheduledOn: "2026-12-26" }),
      planned({ id: "quarta-futura", scheduledOn: "2026-12-23" }),
      planned({ id: "segunda-feita", scheduledOn: "2026-12-21", hasFeedback: true, status: "done" }),
      planned({ id: "segunda-pendente", scheduledOn: "2026-12-21" }),
      planned({ id: "terca-hoje", scheduledOn: "2026-12-22" }),
      planned({ id: "muito-antigo", scheduledOn: "2026-12-10" }),
    ]);
    // Mesmo dia e passado recente, perto primeiro; futuro nunca.
    expect(ids).toEqual(["terca-hoje", "segunda-pendente"]);
  });

  it("usa a data de São Paulo: treino da noite não cai no dia seguinte", () => {
    // 23h30 de 22/12 em São Paulo = 02h30 UTC de 23/12.
    expect(saoPauloDateOf("2026-12-23T02:30:00Z")).toBe("2026-12-22");
    expect(saoPauloDateOf("2026-12-22T09:00:00Z")).toBe("2026-12-22");
  });
});

describe("resumo e filtros da atividade", () => {
  it("resume distância, pace e FC sem mapa", () => {
    const summary = summarizeStravaActivity({
      id: 42, sport_type: "TrailRun", start_date: "2026-12-22T11:00:00Z",
      distance: 10000, moving_time: 3000, elapsed_time: 3200,
      average_speed: 3.3333, average_heartrate: 152.4,
    })!;
    expect(summary).toMatchObject({
      stravaActivityId: 42, distanceKm: 10, movingTimeSeconds: 3000,
      avgPaceSeconds: 300, avgHeartRate: 152, localDate: "2026-12-22",
    });
    expect(JSON.stringify(summary)).not.toContain("map");
  });

  it("corrida/trail/esteira entram; caminhada só iniciante; bike fora", () => {
    expect(isSyncableSport("Run")).toBe(true);
    expect(isSyncableSport("VirtualRun")).toBe(true);
    expect(isSyncableSport("Walk", "iniciante")).toBe(true);
    expect(isSyncableSport("Walk", "avançado")).toBe(false);
    expect(isSyncableSport("Ride", "iniciante")).toBe(false);
  });

  it("só importa de hoje em diante da conexão, com busca de 7 dias opcional", () => {
    expect(isImportableDate("2026-12-22", "2026-12-22")).toBe(true);
    expect(isImportableDate("2026-12-21", "2026-12-22")).toBe(false);
    expect(isImportableDate("2026-12-16", "2026-12-22", 7)).toBe(true);
    expect(isImportableDate("2026-12-14", "2026-12-22", 7)).toBe(false);
  });

  it("reconhece SQL não executado e escopo concedido", () => {
    expect(isStravaSetupMissing({ message: 'relation "public.strava_connections" does not exist' })).toBe(true);
    expect(isStravaSetupMissing({ message: "outro erro" })).toBe(false);
    expect(stravaScopeGranted("read,activity:read_all")).toBe(true);
    expect(stravaScopeGranted("read")).toBe(false);
  });
});

describe("dados do Strava para o treinador verificar (planejado x feito)", () => {
  const data = {
    distanceKm: 8.5, movingTimeSeconds: 2530, avgPaceSeconds: 298,
    avgHeartRate: 149, startedAt: "2026-12-22T09:40:00Z", localDate: "2026-12-22",
  };

  it("formata tempo, pace e data/hora em São Paulo", () => {
    expect(formatStravaDuration(2530)).toBe("42min10s");
    expect(formatStravaDuration(3900)).toBe("1h05min");
    expect(formatStravaDuration(0)).toBe("");
    expect(formatStravaPace(298)).toBe("4'58\"/km");
    expect(formatStravaStartedAt(data.startedAt, data.localDate)).toBe("22/12 às 06:40");
    expect(formatStravaStartedAt(undefined, "2026-12-22")).toBe("22/12");
  });

  it("mostra feito completo e comparação com o planejado", () => {
    expect(stravaDataLines(10, data)).toEqual([
      "Feito: 8,5 km · em 42min10s · pace médio 4'58\"/km · FC média 149 bpm",
      "Planejado: 10 km — fez 85% do planejado",
      "Atividade em 22/12 às 06:40",
    ]);
  });

  it("feito bem abaixo do planejado aparece na comparação, sem virar adaptado", () => {
    const lines = stravaDataLines(15, { distanceKm: 3, movingTimeSeconds: 1080 });
    expect(lines[0]).toBe("Feito: 3 km · em 18min");
    expect(lines[1]).toBe("Planejado: 15 km — fez 20% do planejado");
    expect(lines.join(" ")).not.toContain("adaptado");
  });

  it("resumo do alerta não leva FC (dado de saúde)", () => {
    const summary = stravaAlertSummary(data);
    expect(summary).toBe("8,5 km · pace médio 4'58\"/km · em 42min10s");
    expect(summary).not.toContain("bpm");
  });
});

describe("parciais por km do Strava (foto de Jefferson: progressivo 8,4 km)", () => {
  // Paces da foto: 6:45, 6:45, 6:37, 6:32, 6:29, 6:15, 6:08, 6:01 e 0,4 a 5:47.
  const paces = [405, 405, 397, 392, 389, 375, 368, 361, 347];
  const rawSplits = paces.map((pace, index) => ({
    split: index + 1,
    distance: index === 8 ? 400 : 1000,
    moving_time: Math.round(pace * (index === 8 ? 0.4 : 1)),
    average_speed: 1000 / pace,
    average_heartrate: 140 + index,
  }));

  it("guarda só o resumo de cada parcial, com a fração final", () => {
    const splits = summarizeStravaSplits(rawSplits);
    expect(splits).toHaveLength(9);
    expect(splits[0]).toEqual({
      km: 1, distanceKm: 1, paceSeconds: 405, movingTimeSeconds: 405, avgHeartRate: 140,
    });
    expect(splits[8].distanceKm).toBe(0.4);
    expect(splits[8].paceSeconds).toBe(347);
    // Detalhe da atividade (webhook) já traz as parciais no resumo.
    const activity = summarizeStravaActivity({
      id: 9, sport_type: "Run", start_date: "2026-12-22T09:40:00Z",
      distance: 8400, moving_time: 3260, splits_metric: rawSplits,
    } as never)!;
    expect(activity.splits).toHaveLength(9);
    // Lista de atividades não traz: fica indefinido para buscar o detalhe.
    const listed = summarizeStravaActivity({
      id: 9, sport_type: "Run", start_date: "2026-12-22T09:40:00Z",
      distance: 8400, moving_time: 3260,
    })!;
    expect(listed.splits).toBeUndefined();
  });

  it("barrinhas: km à esquerda, fração no último, mais rápida = barra maior", () => {
    const rows = stravaSplitRows(summarizeStravaSplits(rawSplits));
    expect(rows.map((row) => row.label)).toEqual(
      ["1", "2", "3", "4", "5", "6", "7", "8", "0,4"],
    );
    expect(rows[0].paceLabel).toBe("6'45\"/km");
    expect(rows[8].paceLabel).toBe("5'47\"/km");
    expect(rows[0].widthPercent).toBe(25); // mais lenta
    expect(rows[8].widthPercent).toBe(100); // mais rápida
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i].widthPercent).toBeGreaterThanOrEqual(rows[i - 1].widthPercent);
    }
    expect(rows[0].avgHeartRate).toBe(140);
  });

  it("sem parciais (esteira/manual) não mostra bloco nem quebra", () => {
    expect(summarizeStravaSplits(undefined)).toEqual([]);
    expect(stravaSplitRows([])).toEqual([]);
    expect(stravaSplitRows(undefined)).toEqual([]);
    expect(parseStoredStravaSplits(null)).toEqual([]);
    expect(parseStoredStravaSplits([{ km: 1, distanceKm: 1, paceSeconds: 10 }])).toEqual([]);
  });

  it("parciais guardadas no banco voltam validadas e ordenadas", () => {
    const stored = summarizeStravaSplits(rawSplits).reverse();
    const parsed = parseStoredStravaSplits(JSON.parse(JSON.stringify(stored)));
    expect(parsed.map((split) => split.km)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(parsed[8].distanceKm).toBe(0.4);
  });

  it("reconhece a coluna das parciais ainda não criada", () => {
    expect(isStravaSplitsSetupMissing({
      message: "Could not find the 'splits' column of 'strava_activities' in the schema cache",
    })).toBe(true);
    expect(isStravaSplitsSetupMissing({ message: "permission denied" })).toBe(false);
  });
});

describe("aviso ao treinador quando o aluno conecta o Strava (piloto de 10)", () => {
  it("conta os atletas conectados dentro da capacidade do piloto", () => {
    expect(stravaConnectedCountLabel(1)).toBe("1 de 10 atletas conectados");
    expect(stravaConnectedCountLabel(4)).toBe("4 de 10 atletas conectados");
    expect(stravaConnectedCountLabel(10)).toBe("10 de 10 atletas conectados");
  });

  it("passando de 10 (revisão aprovada), mostra só o total, sem /10 enganoso", () => {
    expect(stravaConnectedCountLabel(11)).toBe("11 atletas conectados");
    expect(stravaConnectedCountLabel(50)).toBe("50 atletas conectados");
  });

  it("mensagem do alerta leva nome e contagem", () => {
    expect(stravaConnectedAlertMessage("Ana Paula", 4))
      .toBe("🏃 Ana Paula conectou o Strava. Agora são 4 de 10 atletas conectados.");
  });

  it("só conexão nova avisa: já conectado autorizando de novo, não", () => {
    expect(shouldNotifyStravaConnection(null)).toBe(true);
    expect(shouldNotifyStravaConnection(undefined)).toBe(true);
    expect(shouldNotifyStravaConnection({ student_id: "s1" })).toBe(false);
  });

  it("chave anti-duplicação é uma por conexão; reconectar gera outra", () => {
    const first = stravaConnectedDedupeKey("s1", "2026-12-22T16:00:00.000Z");
    expect(first).toBe(stravaConnectedDedupeKey("s1", "2026-12-22T16:00:00.000Z"));
    expect(first).not.toBe(stravaConnectedDedupeKey("s1", "2026-12-23T16:00:00.000Z"));
    expect(first).not.toBe(stravaConnectedDedupeKey("s2", "2026-12-22T16:00:00.000Z"));
  });
});
