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
