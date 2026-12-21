import {
  demoAlerts,
  demoStudents,
  generateCycle,
  rankStudents,
  type CoachAlert,
  type Student,
  type Workout,
} from "./domain";

/**
 * Professor visitante: acesso somente visualização para conhecer o app.
 *
 * Isolamento em camadas:
 * - No banco, o visitante nasce com papel próprio ("visitor"), que não é
 *   treinador nem aluno: as políticas RLS existentes negam alunos,
 *   treinos, mensagens, pagamentos, fichas, provas e alertas reais.
 * - Na tela, a área do visitante usa SOMENTE os dados fictícios daqui
 *   (demoStudents/demoAlerts, todos marcados "(demo)"), sem nenhuma
 *   consulta às tabelas reais. Nada do que ele vê vem do banco.
 * - Somente leitura: a área do visitante não tem formulário nem botão
 *   de criar/editar/excluir; e no banco ele não tem permissão de escrita
 *   em nenhuma tabela do app.
 */

export const VISITOR_INVITE_DAYS = 14;

export interface VisitorInvite {
  id: string;
  email: string;
  fullName: string;
  code: string;
  expiresAt: string;
  acceptedAt: string | null;
  acceptedBy: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export type VisitorInviteStatus = "pendente" | "aceito" | "expirado" | "revogado";

export function visitorInviteStatus(
  invite: Pick<VisitorInvite, "acceptedAt" | "expiresAt" | "revokedAt">,
  nowISO: string,
): VisitorInviteStatus {
  if (invite.revokedAt) return "revogado";
  if (invite.acceptedAt) return "aceito";
  if (invite.expiresAt <= nowISO) return "expirado";
  return "pendente";
}

export const visitorInviteStatusLabel: Record<VisitorInviteStatus, string> = {
  pendente: "Convite enviado, aguardando cadastro",
  aceito: "Acesso ativo (só visualização)",
  expirado: "Convite expirado",
  revogado: "Acesso revogado",
};

export function validateVisitorInviteForm(name: string, email: string): string | null {
  if (!name.trim()) return "Informe o nome do professor visitante.";
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return "Informe um e-mail válido para o professor visitante. O convite só funciona nesse e-mail.";
  }
  return null;
}

export function visitorInviteLink(origin: string, code: string): string {
  return `${origin}/?convite-professor=${code}`;
}

/**
 * O SQL do professor visitante ainda não foi executado no Supabase?
 * Nesse caso o painel avisa e não finge que o convite foi criado.
 */
export function isVisitorAccessMissing(error: { message?: string } | null | undefined): boolean {
  const message = (error?.message || "").toLowerCase();
  return (
    message.includes("coach_visitor_invites") ||
    message.includes("validate_visitor_invite") ||
    message.includes("revoke_visitor_access") ||
    message.includes("reactivate_visitor_access") ||
    (message.includes("schema cache") && message.includes("visitor"))
  );
}

/**
 * Decisão de login para quem tem papel de visitante no banco.
 * Revogado não entra; qualquer outro papel não é tratado aqui.
 */
export function visitorLoginDecision(
  profileRole: string | null | undefined,
  accessStatus: string | null | undefined,
): "visitor" | "revoked" | null {
  if (profileRole !== "visitor") return null;
  return accessStatus === "blocked" ? "revoked" : "visitor";
}

export interface VisitorDemoData {
  students: Student[];
  workouts: Workout[];
  alerts: CoachAlert[];
  ranking: (Student & { completedWorkouts: number; position: number })[];
}

/**
 * Dados fictícios da área do visitante. São os mesmos alunos de
 * demonstração do app, sem e-mail/telefone/CPF nem ficha de saúde,
 * para não parecer dado de verdade nem expor contato de ninguém.
 */
export function visitorDemoData(): VisitorDemoData {
  const students: Student[] = demoStudents.map((student) => ({
    ...student,
    email: "",
    phone: "",
    cpf: undefined,
    birthDate: undefined,
    profileId: undefined,
    coachId: undefined,
    injuryHistory: undefined,
    healthConditions: undefined,
    weightKg: undefined,
    heightCm: undefined,
    bodyFatPercent: undefined,
  }));
  const workouts = students.flatMap((student) =>
    generateCycle({ student }).workouts.filter((workout) => workout.week === 1),
  );
  return {
    students,
    workouts,
    alerts: demoAlerts,
    ranking: rankStudents(students),
  };
}
