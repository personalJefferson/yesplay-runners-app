// Corrigir o status de um treino direto no cartão, mesmo se o aluno
// colocou errado: Pendente, Feito, Adaptado ou Não feito.
// Pedido de Jefferson em 2026-12-27: "só coloca ali no treino a opção
// pendente até mesmo se o aluno colocar errado" — o treino de segunda
// 28/12 estava Feito pela corrida de prova de domingo 27/12.

export type CorrectableStatus = "pendente" | "feito" | "adaptado" | "nao-feito";

export const CORRECTABLE_STATUSES: CorrectableStatus[] = [
  "pendente",
  "feito",
  "adaptado",
  "nao-feito",
];

export function isCorrectableStatus(value: unknown): value is CorrectableStatus {
  return typeof value === "string" && (CORRECTABLE_STATUSES as string[]).includes(value);
}

export function dbStatusFor(status: CorrectableStatus): "pending" | "done" | "adapted" | "missed" {
  return status === "pendente"
    ? "pending"
    : status === "feito"
      ? "done"
      : status === "adaptado"
        ? "adapted"
        : "missed";
}

const LABEL: Record<CorrectableStatus, string> = {
  pendente: "Pendente",
  feito: "Feito",
  adaptado: "Adaptado",
  "nao-feito": "Não feito",
};

export function statusCorrectionLabel(status: CorrectableStatus): string {
  return status === "pendente" ? "Voltar para pendente" : LABEL[status];
}

function shortDate(iso?: string | null): string {
  return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "deste treino";
}

/** Confirmação em português, dizendo o efeito antes de confirmar. */
export function statusCorrectionConfirmation(
  target: CorrectableStatus,
  scheduledOn?: string | null,
): string {
  const day = shortDate(scheduledOn);
  if (target === "pendente") {
    return (
      `Voltar o treino de ${day} para pendente? O registro sai deste treino ` +
      `(não conta no ranking nem na evolução deste dia). Se houver corrida ` +
      `sincronizada do Strava/Garmin vinculada, ela não é apagada: vira ` +
      `extra/prova fora do ranking, levando esforço, dor e comentário já ` +
      `escritos. Sem corrida vinculada, o feedback escrito neste treino sai junto.`
    );
  }
  if (target === "nao-feito") {
    return `Marcar o treino de ${day} como não feito? Ele deixa de contar no ranking. Esforço, dor e comentário já escritos ficam no registro.`;
  }
  return `Marcar o treino de ${day} como ${LABEL[target].toLowerCase()}? Feito e adaptado contam igual no ranking. Esforço, dor e comentário já escritos ficam no registro.`;
}
