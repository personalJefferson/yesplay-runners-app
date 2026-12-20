/**
 * Fluxo de entrada de quem já teve conta no app.
 *
 * Excluir um aluno apaga o cadastro e o perfil no app, mas a conta de
 * login (Supabase Auth) continua existindo. Se o treinador recadastra o
 * aluno com o mesmo e-mail e manda um convite novo, criar a conta de novo
 * é recusado ("User already registered"). O caminho certo é entrar com a
 * senha antiga (ou recuperar a senha) e o app vincula o convite válido
 * ao novo cadastro depois do login, com a trava no banco.
 */

export type AuthErrorLike = { message?: string; code?: string; status?: number } | null | undefined;

function errorText(error: AuthErrorLike): string {
  return `${error?.code || ""} ${error?.message || ""}`.toLowerCase();
}

/** A conta de login já existe para este e-mail (aluno que voltou). */
export function isAlreadyRegisteredError(error: AuthErrorLike): boolean {
  const text = errorText(error);
  return (
    text.includes("user already registered") ||
    text.includes("already been registered") ||
    text.includes("user_already_exists") ||
    text.includes("email_exists") ||
    text.includes("already exists")
  );
}

export const EXISTING_ACCOUNT_NOTICE =
  "Este e-mail já tem uma conta no app. Entre com a senha antiga que o convite novo vincula seu login ao cadastro atual. Se não lembra a senha, toque em “Esqueci minha senha”.";

export const RETURNING_STUDENT_NOT_ACTIVATED =
  "Sua conta foi reconhecida, mas o retorno de aluno ainda não foi ativado pelo treinador. Avise o treinador para ativar e abra este mesmo link de novo depois; seu convite não foi gasto.";

/** A função nova de aceite ainda não existe no banco (SQL não executado). */
export function isReturningStudentFunctionMissing(error: AuthErrorLike): boolean {
  const text = errorText(error);
  return (
    text.includes("accept_returning_student_invite") &&
    (text.includes("could not find") ||
      text.includes("does not exist") ||
      text.includes("schema cache") ||
      text.includes("pgrst202"))
  );
}

/**
 * Traduz os erros comuns de autenticação para português claro, sempre
 * com o próximo passo. Nenhum erro cru em inglês chega ao aluno.
 */
export function translateAuthError(error: AuthErrorLike, fallback = "Não foi possível concluir. Confira os dados e tente de novo."): string {
  const text = errorText(error);
  if (isAlreadyRegisteredError(error)) return EXISTING_ACCOUNT_NOTICE;
  if (text.includes("invalid login credentials") || text.includes("invalid_credentials")) {
    return "E-mail ou senha incorretos. Confira e tente de novo; se não lembra a senha, toque em “Esqueci minha senha”.";
  }
  if (text.includes("email not confirmed") || text.includes("email_not_confirmed")) {
    return "Seu e-mail ainda não foi confirmado. Abra a mensagem de confirmação que chegou no seu e-mail e depois entre com sua senha.";
  }
  if (text.includes("password should be") || text.includes("weak_password") || text.includes("password is too weak")) {
    return "A senha está fraca ou curta demais. Use pelo menos 8 caracteres, misturando letras e números.";
  }
  if (text.includes("unable to validate email") || text.includes("invalid email") || text.includes("email_address_invalid")) {
    return "Este e-mail não parece válido. Confira se digitou o mesmo e-mail que o treinador cadastrou.";
  }
  if (text.includes("rate limit") || text.includes("too many requests") || text.includes("over_email_send_rate_limit") || error?.status === 429) {
    return "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.";
  }
  if (text.includes("signup") && text.includes("disabled")) {
    return "O cadastro está temporariamente fechado. Fale com o treinador.";
  }
  if (text.includes("database error")) {
    return "Não foi possível concluir com este convite. Confira se o e-mail é o mesmo que o treinador cadastrou; se estiver certo, peça um novo convite.";
  }
  if (text.includes("failed to fetch") || text.includes("network") || text.includes("fetch failed")) {
    return "Sem conexão com o app agora. Confira sua internet e tente de novo.";
  }
  if (text.includes("token has expired") || text.includes("otp_expired") || text.includes("expired")) {
    return "Este link expirou. Peça um novo link ao treinador ou toque em “Esqueci minha senha” para receber outro.";
  }
  // Mensagens que já nascem em português no banco passam como estão.
  const message = error?.message?.trim();
  if (message && (/[áàâãéêíóôõúç]/i.test(message) || /\b(convite|treinador|aluno|conta|senha|cadastro|acesso)\b/i.test(message))) return message;
  return fallback;
}

export type ReturningInviteDecision =
  | "vincular"
  | "ignorar-treinador-ou-visitante"
  | "sem-convite";

/**
 * Depois do login, só tenta vincular o convite pendente quando quem
 * entrou é aluno ou ainda não tem perfil (aluno excluído que voltou).
 * Treinador e professor visitante nunca viram aluno por esse caminho;
 * a trava final é a função no banco.
 */
export function returningInviteDecision(input: {
  pendingInviteCode: string;
  profileRole: string | null | undefined;
}): ReturningInviteDecision {
  if (!input.pendingInviteCode.trim()) return "sem-convite";
  if (input.profileRole === "coach" || input.profileRole === "visitor") {
    return "ignorar-treinador-ou-visitante";
  }
  return "vincular";
}

/** Chave temporária para o convite sobreviver ao vai-e-vem da recuperação de senha. */
export const PENDING_INVITE_STORAGE_KEY = "yesplay-convite-pendente";

/**
 * Login válido, mas ainda sem cadastro ligado. Nunca é beco sem saída:
 * sempre diz o próximo passo (abrir o link do convite ou pedir outro).
 */
export const UNLINKED_LOGIN_MESSAGE =
  "Seu login existe, mas ainda não está ligado a um cadastro de aluno. Abra o link de convite que o treinador enviou, toque em “Já tenho conta neste e-mail” e entre com a senha antiga. Se o link expirou, peça um novo convite ao treinador.";

/** A função nova (v2) ainda não existe no banco (SQL de correção não executado). */
export function isReturningStudentV2Missing(error: AuthErrorLike): boolean {
  const text = errorText(error);
  return (
    text.includes("accept_returning_student_invite_v2") &&
    (text.includes("could not find") ||
      text.includes("does not exist") ||
      text.includes("schema cache") ||
      text.includes("pgrst202"))
  );
}

/** Não há convite válido para o e-mail autenticado (resposta do banco). */
export function isNoReturningInviteError(error: AuthErrorLike): boolean {
  return errorText(error).includes("nenhum convite válido");
}

/**
 * Recupera o código do convite de onde ele estiver: estado da tela,
 * URL do link aberto ou armazenamento do aparelho. O vínculo não pode
 * depender só do estado, que se perde se o link for aberto de outro
 * jeito (atalho, outro navegador, código não digitado).
 */
export function resolvePendingInviteCode(input: {
  stateCode?: string | null;
  urlSearch?: string | null;
  storedCode?: string | null;
}): string {
  const fromState = (input.stateCode || "").trim();
  if (fromState) return fromState;
  if (input.urlSearch) {
    const fromUrl = (new URLSearchParams(input.urlSearch).get("convite") || "").trim();
    if (fromUrl) return fromUrl;
  }
  return (input.storedCode || "").trim();
}

export type ReturningLinkAttempt =
  | "vincular-com-codigo"
  | "procurar-convite-do-email"
  | "ignorar-treinador-ou-visitante";

/**
 * Depois do login, tenta vincular sempre que quem entrou é aluno ou
 * ainda não tem perfil (aluno excluído que voltou) — mesmo sem o código
 * guardado na tela, porque o banco procura um convite válido, não usado
 * e não expirado para o e-mail autenticado. Sem isso, o aluno excluído
 * caía na mensagem de conta excluída mesmo com convite válido esperando.
 * Treinador e professor visitante nunca viram aluno por esse caminho.
 */
export function returningLinkAttempt(input: {
  pendingInviteCode: string;
  profileRole: string | null | undefined;
}): ReturningLinkAttempt {
  if (input.profileRole === "coach" || input.profileRole === "visitor") {
    return "ignorar-treinador-ou-visitante";
  }
  if (input.pendingInviteCode.trim()) return "vincular-com-codigo";
  return "procurar-convite-do-email";
}
