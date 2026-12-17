import { describe, expect, it } from "vitest";
import {
  alertDeletionTarget,
  deleteConfirmationMatches,
  isDeleteStudentFunctionMissing,
  isDeleteStudentWorkoutsFunctionMissing,
  normalizePersonName,
  withoutStudent,
  withoutStudentAlerts,
  withoutStudentWorkoutAlerts,
} from "./deletion";

describe("confirmação de exclusão pelo nome", () => {
  it("aceita o nome inteiro, ignorando acento, caixa e espaços", () => {
    expect(deleteConfirmationMatches("Ana Paula Becker", "Ana Paula Becker")).toBe(true);
    expect(deleteConfirmationMatches("  ana   paula becker ", "Ana Paula Becker")).toBe(true);
    expect(deleteConfirmationMatches("joao duarte", "João Duarte")).toBe(true);
  });

  it("recusa nome parcial, diferente ou vazio", () => {
    expect(deleteConfirmationMatches("Ana Paula", "Ana Paula Becker")).toBe(false);
    expect(deleteConfirmationMatches("Ana Paula Beckerr", "Ana Paula Becker")).toBe(false);
    expect(deleteConfirmationMatches("", "Ana Paula Becker")).toBe(false);
    expect(deleteConfirmationMatches("Ana Paula Becker", "")).toBe(false);
  });

  it("normaliza nome para comparação", () => {
    expect(normalizePersonName("  João   D'Ávila ")).toBe("joao d'avila");
  });
});

describe("remoção do estado local", () => {
  it("remove treinos, mensagens e provas do aluno excluído", () => {
    const items = [
      { id: "1", studentId: "aluno-a" },
      { id: "2", studentId: "aluno-b" },
      { id: "3", studentId: "aluno-a" },
    ];
    expect(withoutStudent(items, "aluno-a").map((item) => item.id)).toEqual(["2"]);
    expect(withoutStudent(items, "ninguem")).toHaveLength(3);
  });

  it("remove alertas pelo studentId e, nos antigos, pelo nome", () => {
    const alerts = [
      { id: "n1", studentId: "aluno-a", studentName: "Ana Paula Becker" },
      { id: "n2", studentId: "aluno-b", studentName: "Ana Paula Becker" },
      { id: "feedback-w1", studentName: "Ana Paula Becker" },
      { id: "feedback-w2", studentName: "Outro Aluno" },
    ];
    expect(withoutStudentAlerts(alerts, "aluno-a", "Ana Paula Becker").map((alert) => alert.id))
      .toEqual(["n2", "feedback-w2"]);
  });
});

describe("exclusão de alerta individual", () => {
  it("alerta de notificação apaga só o aviso", () => {
    expect(alertDeletionTarget("3f9c1b2e-0000-4000-8000-000000000001"))
      .toEqual({ type: "notification", notificationId: "3f9c1b2e-0000-4000-8000-000000000001" });
  });

  it("alerta montado do feedback apaga o feedback do treino", () => {
    expect(alertDeletionTarget("feedback-abc-123"))
      .toEqual({ type: "feedback", workoutId: "abc-123" });
  });
});

describe("função delete_student ainda não criada", () => {
  it("reconhece erro de função ausente do PostgREST/Postgres", () => {
    expect(isDeleteStudentFunctionMissing({ code: "PGRST202", message: "Could not find the function public.delete_student in the schema cache" })).toBe(true);
    expect(isDeleteStudentFunctionMissing({ code: "42883", message: "function public.delete_student(uuid) does not exist" })).toBe(true);
  });

  it("não confunde com outros erros", () => {
    expect(isDeleteStudentFunctionMissing({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isDeleteStudentFunctionMissing({ message: "Somente o treinador pode excluir aluno." })).toBe(false);
    expect(isDeleteStudentFunctionMissing(null)).toBe(false);
  });
});

describe("excluir todos os treinos mantendo o cadastro", () => {
  it("some alertas de feedback do aluno e mantém mensagem, pagamento e novo aluno", () => {
    const alerts = [
      { id: "n1", studentId: "aluno-a", studentName: "Ana", kind: "feedback" },
      { id: "n2", studentId: "aluno-a", studentName: "Ana", kind: "dor" },
      { id: "n3", studentId: "aluno-a", studentName: "Ana", kind: "mensagem" },
      { id: "n4", studentId: "aluno-a", studentName: "Ana", kind: "pagamento" },
      { id: "n5", studentId: "aluno-a", studentName: "Ana", kind: "novo-aluno" },
      { id: "feedback-w1", studentId: "aluno-a", studentName: "Ana", kind: "feedback" },
      { id: "n6", studentId: "aluno-b", studentName: "Beto", kind: "feedback" },
    ];
    expect(withoutStudentWorkoutAlerts(alerts, "aluno-a", "Ana", ["w1"]).map((a) => a.id))
      .toEqual(["n3", "n4", "n5", "n6"]);
  });

  it("reconhece a função delete_student_workouts ainda não criada", () => {
    expect(isDeleteStudentWorkoutsFunctionMissing({ code: "PGRST202", message: "Could not find the function public.delete_student_workouts in the schema cache" })).toBe(true);
    expect(isDeleteStudentWorkoutsFunctionMissing({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isDeleteStudentWorkoutsFunctionMissing(null)).toBe(false);
  });
});
