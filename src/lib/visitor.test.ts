import { describe, expect, it } from "vitest";
import {
  isVisitorAccessMissing,
  validateVisitorInviteForm,
  visitorDemoData,
  visitorInviteLink,
  visitorInviteStatus,
  visitorLoginDecision,
} from "./visitor";

describe("professor visitante: isolamento", () => {
  it("a área do visitante só tem dados fictícios marcados como demo", () => {
    const data = visitorDemoData();
    expect(data.students.length).toBeGreaterThan(0);
    for (const student of data.students) {
      expect(student.name).toContain("(demo)");
      // Sem contato nem ficha: nada que pareça aluno de verdade.
      expect(student.email).toBe("");
      expect(student.phone).toBe("");
      expect(student.cpf).toBeUndefined();
      expect(student.profileId).toBeUndefined();
      expect(student.injuryHistory).toBeUndefined();
      expect(student.weightKg).toBeUndefined();
    }
    const demoIds = new Set(data.students.map((student) => student.id));
    for (const workout of data.workouts) {
      expect(demoIds.has(workout.studentId)).toBe(true);
    }
    for (const alert of data.alerts) {
      expect(alert.studentName).toContain("(demo)");
    }
    for (const row of data.ranking) {
      expect(row.name).toContain("(demo)");
    }
  });

  it("visitante ativo entra na visualização; bloqueado/revogado não entra", () => {
    expect(visitorLoginDecision("visitor", "active")).toBe("visitor");
    expect(visitorLoginDecision("visitor", "blocked")).toBe("revoked");
    // Outros papéis não são decididos aqui (treinador/aluno seguem o fluxo normal).
    expect(visitorLoginDecision("coach", "active")).toBeNull();
    expect(visitorLoginDecision("student", "blocked")).toBeNull();
    expect(visitorLoginDecision(null, null)).toBeNull();
  });
});

describe("professor visitante: convite", () => {
  const base = {
    acceptedAt: null,
    expiresAt: "2027-01-15T00:00:00.000Z",
    revokedAt: null,
  };

  it("status do convite: pendente, aceito, expirado e revogado", () => {
    expect(visitorInviteStatus(base, "2027-01-01T00:00:00.000Z")).toBe("pendente");
    expect(
      visitorInviteStatus({ ...base, acceptedAt: "2027-01-02T00:00:00.000Z" }, "2027-01-03T00:00:00.000Z"),
    ).toBe("aceito");
    expect(visitorInviteStatus(base, "2027-02-01T00:00:00.000Z")).toBe("expirado");
    // Revogado manda mesmo se já tinha aceitado (bloqueio definitivo do convite).
    expect(
      visitorInviteStatus(
        { ...base, acceptedAt: "2027-01-02T00:00:00.000Z", revokedAt: "2027-01-05T00:00:00.000Z" },
        "2027-01-06T00:00:00.000Z",
      ),
    ).toBe("revogado");
  });

  it("valida nome e e-mail do convite", () => {
    expect(validateVisitorInviteForm("", "prof@exemplo.com")).toContain("nome");
    expect(validateVisitorInviteForm("Prof. Convidado", "sem-arroba")).toContain("e-mail válido");
    expect(validateVisitorInviteForm("Prof. Convidado", "prof@exemplo.com")).toBeNull();
  });

  it("link do convite usa parâmetro próprio, diferente do convite de aluno", () => {
    expect(visitorInviteLink("https://app.exemplo.com", "abc123")).toBe(
      "https://app.exemplo.com/?convite-professor=abc123",
    );
  });

  it("detecta SQL do visitante ainda não executado", () => {
    expect(
      isVisitorAccessMissing({ message: "Could not find the table 'public.coach_visitor_invites' in the schema cache" }),
    ).toBe(true);
    expect(isVisitorAccessMissing({ message: "permission denied for table students" })).toBe(false);
    expect(isVisitorAccessMissing(null)).toBe(false);
  });
});
