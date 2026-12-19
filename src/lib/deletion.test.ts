import { describe, expect, it } from "vitest";
import { rankStudents, type Student, type Workout } from "./domain";
import { summarizeEvolution } from "./evolution";
import { groupPublishedWorkouts } from "./publishedWorkouts";
import {
  activePlanDeletionConfirmation,
  activePlanSummary,
  activePlanWorkouts,
  alertDeletionTarget,
  deleteConfirmationMatches,
  isDeleteStudentFunctionMissing,
  isDeleteActivePlanFunctionMissing,
  isDeleteStudentWorkoutsFunctionMissing,
  normalizePersonName,
  studentDeletePasswordMatches,
  withoutStudent,
  withoutStudentAlerts,
  withoutActivePlan,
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

describe("confirmação de excluir aluno pela senha", () => {
  it("libera só com a senha combinada, aceitando caixa e espaços nas pontas", () => {
    expect(studentDeletePasswordMatches("yesplay")).toBe(true);
    expect(studentDeletePasswordMatches("  YESPLAY ")).toBe(true);
    expect(studentDeletePasswordMatches("YesPlay")).toBe(true);
  });

  it("recusa senha errada, vazia ou o nome do aluno", () => {
    expect(studentDeletePasswordMatches("yespla")).toBe(false);
    expect(studentDeletePasswordMatches("yesplay1")).toBe(false);
    expect(studentDeletePasswordMatches("")).toBe(false);
    expect(studentDeletePasswordMatches("   ")).toBe(false);
    expect(studentDeletePasswordMatches("Ana Paula Becker")).toBe(false);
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

describe("excluir só a planilha ativa, mantendo o histórico", () => {
  const today = "2026-12-18";
  function workout(partial: Partial<Workout>): Workout {
    return {
      id: "w1",
      studentId: "aluno-1",
      week: 1,
      weekday: "Segunda",
      title: "Treino",
      type: "leve",
      description: "5km Z1",
      distanceKm: 5,
      status: "pendente",
      scheduledOn: "2026-12-19",
      cycleId: "ciclo-dez",
      cycleTitle: "Dezembro",
      ...partial,
    };
  }
  const list: Workout[] = [
    workout({ id: "passado-pendente", scheduledOn: "2026-12-16" }),
    workout({
      id: "passado-feito", scheduledOn: "2026-12-14", status: "feito",
      feedback: "foi bem", feedbackAt: "2026-12-14T22:00:00.000Z",
      actualKm: 8, actualPaceSeconds: 360,
    }),
    workout({
      id: "hoje-feito", scheduledOn: "2026-12-18", status: "feito",
      feedbackAt: "2026-12-18T10:00:00.000Z", actualKm: 6, actualPaceSeconds: 350,
    }),
    workout({
      id: "futuro-adaptado", scheduledOn: "2026-12-21", status: "adaptado",
      feedbackAt: "2026-12-18T11:00:00.000Z", actualKm: 4,
    }),
    workout({
      id: "futuro-nao-feito", scheduledOn: "2026-12-23", status: "nao-feito",
      feedbackAt: "2026-12-18T11:30:00.000Z",
    }),
    workout({ id: "hoje-pendente", scheduledOn: "2026-12-18" }),
    workout({ id: "futuro-pendente", scheduledOn: "2026-12-26", weekday: "Sábado" }),
    workout({ id: "futuro-so-feedback", scheduledOn: "2026-12-28", feedback: "registrado" }),
    workout({ id: "sem-data", scheduledOn: undefined }),
    workout({ id: "outro-aluno", studentId: "aluno-2", scheduledOn: "2026-12-19" }),
    workout({ id: "so-ativa-1", scheduledOn: "2026-12-19", cycleId: "ciclo-novo", cycleTitle: "Nova" }),
    workout({ id: "so-ativa-2", scheduledOn: "2026-12-21", cycleId: "ciclo-novo", cycleTitle: "Nova" }),
  ];

  it("apaga só hoje/futuro pendente sem feedback; passado, registrado e sem data ficam", () => {
    expect(activePlanWorkouts(list, "aluno-1", today).map((item) => item.id))
      .toEqual(["hoje-pendente", "so-ativa-1", "so-ativa-2", "futuro-pendente"]);
    const remaining = withoutActivePlan(list, "aluno-1", today).map((item) => item.id);
    expect(remaining).toContain("passado-pendente");
    expect(remaining).toContain("passado-feito");
    expect(remaining).toContain("hoje-feito");
    expect(remaining).toContain("futuro-adaptado");
    expect(remaining).toContain("futuro-nao-feito");
    expect(remaining).toContain("futuro-so-feedback");
    expect(remaining).toContain("sem-data");
    expect(remaining).toContain("outro-aluno");
  });

  it("contagem, intervalo e texto da confirmação dizem o que sai e o que fica", () => {
    const summary = activePlanSummary(list, "aluno-1", today);
    expect(summary.count).toBe(4);
    expect(summary.from).toBe("2026-12-18");
    expect(summary.to).toBe("2026-12-26");
    expect(summary.rangeLabel).toBe("de 18/12/2026 a 26/12/2026");
    const text = activePlanDeletionConfirmation("Ana", summary);
    expect(text).toContain("Excluir só a planilha ativa de Ana?");
    expect(text).toContain("Serão apagados 4 treinos de hoje em diante sem feedback (de 18/12/2026 a 26/12/2026).");
    expect(text).toContain("Treinos já feitos, feedback, evolução e ranking ficam.");
    expect(activePlanSummary([], "aluno-1", today)).toEqual({ count: 0, rangeLabel: "" });
  });

  it("ciclo que fica vazio some da lista e ciclo com histórico continua", () => {
    const remaining = withoutActivePlan(list, "aluno-1", today);
    const groups = groupPublishedWorkouts(remaining, "aluno-1");
    expect(groups.map((group) => group.key)).toEqual(["ciclo-dez"]);
    expect(groups[0].workouts.map((item) => item.id)).toContain("passado-feito");
  });

  it("evolução e ranking de treinos feitos não mudam com a exclusão da parte ativa", () => {
    const student = {
      id: "aluno-1", name: "Ana", completed: 2, streak: 2,
      weeklyKm: [], paceHistory: [],
    } as unknown as Student;
    const before = summarizeEvolution(student, list);
    const after = summarizeEvolution(student, withoutActivePlan(list, "aluno-1", today));
    expect(after).toEqual(before);
    expect(after.sessions).toBe(3);
    const completedOf = (items: Workout[]) =>
      items.filter((item) => item.studentId === "aluno-1" && item.status === "feito").length;
    const rankingBefore = rankStudents([{ ...student, completed: completedOf(list) }]);
    const rankingAfter = rankStudents([
      { ...student, completed: completedOf(withoutActivePlan(list, "aluno-1", today)) },
    ]);
    expect(rankingAfter[0].completedWorkouts).toBe(rankingBefore[0].completedWorkouts);
    expect(rankingAfter[0].completedWorkouts).toBe(2);
  });

  it("reconhece a função delete_student_active_plan ainda não criada", () => {
    expect(isDeleteActivePlanFunctionMissing({ code: "PGRST202", message: "Could not find the function public.delete_student_active_plan in the schema cache" })).toBe(true);
    expect(isDeleteActivePlanFunctionMissing({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isDeleteActivePlanFunctionMissing(null)).toBe(false);
  });
});
