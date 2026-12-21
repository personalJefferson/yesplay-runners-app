import { describe, expect, it } from "vitest";
import {
  ageOnDate,
  birthdayAlertMessage,
  birthdayLabel,
  birthdayOccurrence,
  dueBirthdays,
  isBirthdayOn,
  isBirthdaySetupMissing,
  validateBirthDate,
} from "./birthday";

describe("data de nascimento e aniversário", () => {
  it("idade completa vira no dia do aniversário", () => {
    expect(ageOnDate("1990-12-21", "2026-12-20")).toBe(35);
    expect(ageOnDate("1990-12-21", "2026-12-21")).toBe(36);
    expect(isBirthdayOn("1990-12-21", "2026-12-21")).toBe(true);
    expect(isBirthdayOn("1990-12-21", "2026-12-20")).toBe(false);
  });

  it("29/02 lembra em 28/02 no ano não bissexto e em 29/02 no bissexto", () => {
    expect(birthdayOccurrence("2000-02-29", 2027)).toBe("2027-02-28");
    expect(birthdayOccurrence("2000-02-29", 2028)).toBe("2028-02-29");
    expect(isBirthdayOn("2000-02-29", "2027-02-28")).toBe(true);
    expect(isBirthdayOn("2000-02-29", "2027-03-01")).toBe(false);
    expect(ageOnDate("2000-02-29", "2027-02-27")).toBe(26);
    expect(ageOnDate("2000-02-29", "2027-02-28")).toBe(27);
  });

  it("valida opcional, futuro e data impossível", () => {
    expect(validateBirthDate("", "2026-12-21")).toEqual({});
    expect(validateBirthDate("1990-05-10", "2026-12-21")).toEqual({ birthDate: "1990-05-10" });
    expect(validateBirthDate("2027-01-01", "2026-12-21").error).toContain("futuro");
    expect(validateBirthDate("1990-02-30", "2026-12-21").error).toContain("inválida");
    expect(validateBirthDate("1900-01-01", "2026-12-21").error).toContain("faixa");
  });

  it("rótulo e alerta mostram idade sem expor além do necessário", () => {
    expect(birthdayLabel("1990-12-21", "2026-12-21")).toContain("Aniversário hoje");
    expect(birthdayLabel("1990-12-21", "2026-12-21")).toContain("faz 36 anos");
    expect(birthdayLabel("1990-12-21", "2026-06-01")).toBe("🎂 21/12/1990 · 35 anos");
    expect(birthdayAlertMessage("Ana Paula", 36)).toBe(
      "🎂 Aniversário hoje: Ana Paula faz 36 anos",
    );
  });

  it("pausado/bloqueado continua lembrando; inativo/excluído e sem data, não", () => {
    const due = dueBirthdays(
      [
        { id: "a", full_name: "Ana", coach_id: "coach", birth_date: "1990-12-21", active: true },
        { id: "b", full_name: "Bia", coach_id: "coach", birth_date: "1995-12-21", active: false },
        { id: "c", full_name: "Caio", coach_id: "coach", birth_date: null, active: true },
        { id: "d", full_name: "Dani", coach_id: "coach", birth_date: "1990-12-22", active: true },
      ],
      "2026-12-21",
    );
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({
      studentId: "a",
      age: 36,
      dedupeKey: "aniversario:a:2026",
    });
  });

  it("reconhece SQL do aniversário ainda não executado", () => {
    expect(isBirthdaySetupMissing({ message: "column students.birth_date does not exist" })).toBe(true);
    expect(isBirthdaySetupMissing({ code: "PGRST202", message: "Could not find the function public.update_my_health_profile" })).toBe(true);
    expect(isBirthdaySetupMissing({ message: "permission denied" })).toBe(false);
  });
});
