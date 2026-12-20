/**
 * Pausar aluno (aprovado por Jefferson em 2026-12-20): aluno que parou
 * um tempo não é excluído — cadastro, zonas, ficha, treinos antigos,
 * feedback, evolução, mensagens, provas e pagamentos antigos ficam.
 * Enquanto pausado não nasce mensalidade, não atrasa, não bloqueia por
 * cobrança, ele sai da Criação de treinos e do ranking, e continua
 * falando com o treinador em Mensagens. Ao reativar, a mensalidade só
 * volta a nascer no mês seguinte ao da volta.
 */

export interface PausableStudent {
  pausedAt?: string | null;
  billingResumeMonth?: string | null;
}

export const PAUSED_STUDENT_NOTICE =
  "Sua conta está pausada pelo treinador. Seus treinos antigos e sua evolução estão guardados, sem mensalidade enquanto estiver pausado. Fale com o treinador em Mensagens para combinar a volta.";

export function isStudentPaused(student: PausableStudent | null | undefined): boolean {
  return Boolean(student?.pausedAt);
}

/** Mês em que a mensalidade volta a nascer: o mês seguinte à reativação. */
export function billingResumeMonthAfter(reactivationISO: string): string {
  const [year, month] = reactivationISO.slice(0, 10).split("-").map(Number);
  const next = new Date(Date.UTC(year, month, 1));
  return next.toISOString().slice(0, 10);
}

/**
 * Sem cobrança neste mês de referência: aluno pausado, ou reativado e
 * ainda antes do mês em que a mensalidade volta (mês da volta não cobra).
 */
export function isBillingExemptForMonth(
  student: PausableStudent | null | undefined,
  referenceMonth: string,
): boolean {
  if (!student) return false;
  if (isStudentPaused(student)) return true;
  const resume = student.billingResumeMonth?.slice(0, 10);
  return Boolean(resume && referenceMonth < resume);
}

/** Quem pode receber treino novo na Criação de treinos: pausado fica fora. */
export function creationEligibleStudents<T extends PausableStudent>(students: T[]): T[] {
  return students.filter((student) => !isStudentPaused(student));
}

/** SQL da pausa ainda não executado no Supabase? */
export function isPauseSetupMissing(error: { message?: string } | null | undefined): boolean {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("set_student_paused") ||
    message.includes("paused_at") ||
    message.includes("billing_resume_month")
  );
}

export const PAUSE_SETUP_MESSAGE =
  "O Pausar aluno ainda não foi ativado no banco. Execute uma vez o SQL yesplay-pausar-aluno.sql no editor SQL do Supabase e tente de novo. Nada foi alterado.";
