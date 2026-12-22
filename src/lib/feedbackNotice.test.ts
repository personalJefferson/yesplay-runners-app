import { describe, expect, it } from "vitest";
import { feedbackSuccessMessage, hasPostedFeedback } from "./feedbackNotice";

describe("confirmação de feedback para o aluno", () => {
  it("avisa treino concluído e feedback postado quando feito", () => {
    expect(feedbackSuccessMessage("feito", false)).toBe("✅ Treino concluído e feedback postado");
  });

  it("adapta o aviso para adaptado e não feito", () => {
    expect(feedbackSuccessMessage("adaptado", false)).toContain("Treino adaptado registrado e feedback postado");
    expect(feedbackSuccessMessage("nao-feito", false)).toContain("Registro enviado: treino não feito");
  });

  it("reenvio vira feedback atualizado", () => {
    expect(feedbackSuccessMessage("feito", true)).toBe("✅ Feedback atualizado e postado");
  });

  it("selo de registrado vem do feedback salvo, inclusive ao recarregar", () => {
    expect(hasPostedFeedback({ status: "pendente" })).toBe(false);
    expect(hasPostedFeedback({ status: "feito", feedbackAt: "2026-12-17T10:00:00.000Z" })).toBe(true);
    expect(hasPostedFeedback({ status: "adaptado" })).toBe(true);
    expect(hasPostedFeedback({ status: "nao-feito", feedbackAt: "2026-12-17T10:00:00.000Z" })).toBe(true);
  });
});

import { feedbackFormFromWorkout, preservedFeedbackNumbers } from "./feedbackNotice";

describe("editar esforço de treino sincronizado do Strava", () => {
  const stravaWorkout = {
    id: "w1", status: "feito" as const, actualKm: 8.24, actualPace: "5'12/km",
    actualPaceSeconds: 312, effort: undefined, pain: undefined, feedback: undefined,
  };

  it("abre o formulário preenchido com o resumo do Strava e esforço para completar", () => {
    expect(feedbackFormFromWorkout(stravaWorkout)).toEqual({
      workoutId: "w1", status: "feito", actualKm: "8,24", pace: "5'12",
      effort: 7, pain: "", comment: "",
    });
  });

  it("reabre feedback manual já postado com esforço, dor e comentário salvos", () => {
    const form = feedbackFormFromWorkout({
      ...stravaWorkout, effort: 9, pain: "joelho leve", feedback: "foi forte",
    });
    expect(form.effort).toBe(9);
    expect(form.pain).toBe("joelho leve");
    expect(form.comment).toBe("foi forte");
  });

  it("salvar só o esforço não apaga distância nem pace do Strava", () => {
    const parse = (pace: string) => (pace ? 300 : null);
    expect(preservedFeedbackNumbers(stravaWorkout, { actualKm: "", pace: "" }, parse))
      .toEqual({ actualKm: 8.24, avgPaceSeconds: 312 });
    expect(preservedFeedbackNumbers(stravaWorkout, { actualKm: "8,5", pace: "5'00" }, parse))
      .toEqual({ actualKm: 8.5, avgPaceSeconds: 300 });
  });
});
