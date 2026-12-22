import { describe, expect, it } from "vitest";
import {
  isImportableDate,
  isStravaSetupMissing,
  isSyncableSport,
  manualLinkCandidateIds,
  matchStravaActivity,
  saoPauloDateOf,
  stravaMatchLabel,
  stravaScopeGranted,
  summarizeStravaActivity,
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

  it("ciclo antigo sem data: casa pelo dia da semana só se houver um candidato", () => {
    expect(matchStravaActivity({ localDate: "2026-12-22" }, [
      planned({ id: "terca-sem-data", scheduledOn: null, weekday: "Terça" }),
    ])).toEqual({ kind: "feito", workoutId: "terca-sem-data" });
    expect(matchStravaActivity({ localDate: "2026-12-22" }, [
      planned({ id: "terca-semana-1", scheduledOn: null, weekday: "Terça" }),
      planned({ id: "terca-semana-2", scheduledOn: null, weekday: "Terça" }),
    ])).toEqual({ kind: "avulso" });
  });

  it("avulso tem aviso claro e vínculo manual só oferece pendente sem registro, perto primeiro", () => {
    expect(stravaMatchLabel("avulso"))
      .toBe("Sem treino na planilha nesse dia — entrou como avulso na evolução");
    expect(stravaMatchLabel("feito")).toContain("marcado como feito");
    const ids = manualLinkCandidateIds("2026-12-22", [
      planned({ id: "sabado", scheduledOn: "2026-12-26" }),
      planned({ id: "quarta", scheduledOn: "2026-12-23" }),
      planned({ id: "segunda-feita", scheduledOn: "2026-12-21", hasFeedback: true, status: "done" }),
      planned({ id: "quinta", scheduledOn: "2026-12-24" }),
    ]);
    expect(ids).toEqual(["quarta", "quinta", "sabado"]);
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
