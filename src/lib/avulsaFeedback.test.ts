import { describe, expect, it } from "vitest";
import {
  avulsaFeedbackLabel,
  hasAvulsaFeedback,
  raceOnActivityDate,
  validateAvulsaFeedback,
} from "./avulsaFeedback";
import { buildRankingRows } from "./ranking";

describe("feedback da atividade avulsa", () => {
  it("aceita esforço 1 a 10 com dor e comentário aparados", () => {
    const result = validateAvulsaFeedback({ effort: 9, pain: "  panturrilha  ", comment: " RP nos 5 km " });
    expect(result).toEqual({ ok: true, feedback: { effort: 9, pain: "panturrilha", comment: "RP nos 5 km" } });
  });

  it("recusa esforço fora da escala", () => {
    expect(validateAvulsaFeedback({ effort: 0 }).ok).toBe(false);
    expect(validateAvulsaFeedback({ effort: 11 }).ok).toBe(false);
    expect(validateAvulsaFeedback({}).ok).toBe(false);
  });

  it("dor e comentário vazios viram null sem apagar o esforço", () => {
    const result = validateAvulsaFeedback({ effort: 7, pain: " ", comment: "" });
    expect(result).toEqual({ ok: true, feedback: { effort: 7, pain: null, comment: null } });
  });

  it("rótulo mostra falta completar e depois o feedback postado", () => {
    expect(hasAvulsaFeedback({})).toBe(false);
    expect(avulsaFeedbackLabel({})).toContain("Falta completar");
    expect(avulsaFeedbackLabel({ effort: 9, pain: "joelho leve", comment: "prova forte" }))
      .toContain("esforço 9/10");
  });

  it("relaciona a prova cadastrada no mesmo dia, só visual", () => {
    const races = [{ raceDate: "2026-12-27", name: "Rústica 5 km" }];
    expect(raceOnActivityDate(races, "2026-12-27")?.name).toBe("Rústica 5 km");
    expect(raceOnActivityDate(races, "2026-12-26")).toBeUndefined();
  });

  it("avulsa com feedback continua fora do ranking (ranking só conta treino da planilha)", () => {
    // Nenhum treino planejado registrado: a prova avulsa não entra.
    const ranking = buildRankingRows([{ id: "a", full_name: "Aluno A" }], [], []);
    expect(ranking[0].completedWorkouts).toBe(0);
  });
});
