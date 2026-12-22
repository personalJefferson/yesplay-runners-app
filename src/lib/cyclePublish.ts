// Publicação de ciclo: o banco nasceu aceitando weeks entre 1 e 12
// (migration 0001), mas preparação longa legítima gera mais semanas
// (meses de preparação × 4, até 48; período por datas pode passar
// disso). A migration 0027 alarga a faixa para 1..104. Enquanto o SQL
// não roda, a publicação tenta de novo com o teto antigo no campo
// weeks — é só metadado do ciclo (título e resumo guardam o período
// real) e nenhum treino se perde.

export const CYCLE_WEEKS_DB_MAX = 104;
export const CYCLE_WEEKS_LEGACY_MAX = 12;

export function cycleWeeksForDatabase(weeks: number): number {
  if (!Number.isFinite(weeks) || weeks < 1) return 1;
  return Math.min(Math.round(weeks), CYCLE_WEEKS_DB_MAX);
}

export function isCycleWeeksConstraintError(message: string | null | undefined): boolean {
  return Boolean(message && message.includes("training_cycles_weeks_check"));
}

/** Valor de weeks para a nova tentativa quando a faixa antiga barra. */
export function legacyCycleWeeks(weeks: number): number {
  return Math.min(cycleWeeksForDatabase(weeks), CYCLE_WEEKS_LEGACY_MAX);
}

export function cyclePublishFailureMessage(studentName: string): string {
  return `Não salvou no banco, então o ciclo de ${studentName} NÃO foi publicado e o aluno ainda não vê nada. O rascunho continua na tela: confira a conexão e toque em aprovar de novo, sem perder o trabalho.`;
}
