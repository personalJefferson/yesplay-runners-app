// Recuperação de vínculo errado: atividade sincronizada (prova/extra
// de um dia) vinculada a treino da planilha de OUTRO dia — o caso de
// 2026-12-27, corrida de domingo 27/12 marcada no treino de segunda
// 28/12. A correção de casamento impede repetir; isto desfaz o que já
// foi gravado errado, sem apagar esforço/dor/comentário.
//
// Não corrigimos sozinhos na leitura: vínculo de dia trocado pode ser
// escolha legítima do aluno (correu em dia trocado e vinculou na mão),
// então quem desfaz é o aluno/treinador tocando no botão, com
// confirmação. Vínculo do mesmo dia nunca é oferecido para desfazer.

export function isMismatchedLink(
  activityLocalDate?: string | null,
  workoutScheduledOn?: string | null,
): boolean {
  if (!activityLocalDate || !workoutScheduledOn) return false;
  return activityLocalDate.slice(0, 10) !== workoutScheduledOn.slice(0, 10);
}

function shortDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export function unlinkConfirmationText(activityLocalDate: string, workoutScheduledOn: string): string {
  return (
    `Essa corrida é de ${shortDate(activityLocalDate)}, mas está vinculada ao treino de ` +
    `${shortDate(workoutScheduledOn)}. Desvincular? O treino de ${shortDate(workoutScheduledOn)} ` +
    `volta a pendente, a corrida de ${shortDate(activityLocalDate)} vira extra/prova fora do ` +
    `ranking, e esforço, dor e comentário já escritos acompanham a corrida — nada é apagado.`
  );
}

export interface CarriedFeedback {
  effort?: number;
  pain?: string;
  comment?: string;
}

/** Feedback que acompanha a avulsa: o da própria atividade manda; o do
 * registro do treino só completa o que falta (nunca sobrescreve). */
export function mergeCarriedFeedback(
  activity: CarriedFeedback,
  workoutFeedback?: CarriedFeedback | null,
): { effort: number | null; pain: string | null; comment: string | null } {
  return {
    effort: activity.effort ?? workoutFeedback?.effort ?? null,
    pain: activity.pain || workoutFeedback?.pain || null,
    comment: activity.comment || workoutFeedback?.comment || null,
  };
}
