import { describe, expect, it } from "vitest";
import {
  cyclePublishFailureMessage,
  cycleWeeksForDatabase,
  isCycleWeeksConstraintError,
  legacyCycleWeeks,
} from "./cyclePublish";

describe("semanas do ciclo no banco", () => {
  it("preparação longa (meses × 4) cabe na faixa nova", () => {
    expect(cycleWeeksForDatabase(16)).toBe(16); // 4 meses
    expect(cycleWeeksForDatabase(24)).toBe(24); // 6 meses, ex. meta em junho
    expect(cycleWeeksForDatabase(48)).toBe(48); // 12 meses
    expect(cycleWeeksForDatabase(200)).toBe(104);
    expect(cycleWeeksForDatabase(0)).toBe(1);
  });

  it("reconhece o erro da constraint antiga e limita a nova tentativa", () => {
    const message =
      'new row for relation "training_cycles" violates check constraint "training_cycles_weeks_check"';
    expect(isCycleWeeksConstraintError(message)).toBe(true);
    expect(isCycleWeeksConstraintError("outro erro")).toBe(false);
    expect(isCycleWeeksConstraintError(null)).toBe(false);
    expect(legacyCycleWeeks(24)).toBe(12);
    expect(legacyCycleWeeks(8)).toBe(8);
  });

  it("falha de salvamento não soa como sucesso", () => {
    const message = cyclePublishFailureMessage("Carlos");
    expect(message).toContain("NÃO foi publicado");
    expect(message).toContain("rascunho continua na tela");
    expect(message).not.toContain("Ciclo publicado");
  });
});
