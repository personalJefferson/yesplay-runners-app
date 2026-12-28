/**
 * Conta do aluno criada/resetada pelo treinador com senha provisória.
 * A outra opção continua sendo o convite: o aluno cria a própria conta.
 * A senha nunca é guardada no banco do app nem enviada automaticamente;
 * o treinador digita, passa ao aluno pelo canal dele, e o aluno troca
 * depois em Minha ficha de saúde → Trocar minha senha.
 */
export const PROVISIONAL_PASSWORD_MIN = 8;

export function validateProvisionalPassword(password: string): string | null {
  if (!password || password.length < PROVISIONAL_PASSWORD_MIN) {
    return `A senha provisória precisa ter pelo menos ${PROVISIONAL_PASSWORD_MIN} caracteres.`;
  }
  if (password.length > 72) return "A senha provisória é longa demais (máximo 72 caracteres).";
  return null;
}

/** Sugestão forte e fácil de ditar: palavra + número + símbolo. */
export function suggestProvisionalPassword(random: () => number = Math.random): string {
  const words = ["corrida", "treino", "ritmo", "foco", "passo", "meta", "pista", "vento"];
  const word = words[Math.floor(random() * words.length) % words.length];
  const number = 100 + Math.floor(random() * 900);
  return `${word}${number}!`;
}

export function mustChangePassword(userMetadata: unknown): boolean {
  return Boolean(
    userMetadata && typeof userMetadata === "object"
    && (userMetadata as Record<string, unknown>).must_change_password === true,
  );
}
