// Mensagens entre treinador e aluno: lógica pura (agrupar conversas,
// contar não lidas, detectar tabela ainda não criada no Supabase).

export type MessageSenderRole = "coach" | "student";

export interface ChatMessage {
  id: string;
  studentId: string;
  senderRole: MessageSenderRole;
  body: string;
  createdAt: string; // ISO
  readAt?: string | null;
}

export interface ConversationSummary {
  studentId: string;
  lastMessage?: ChatMessage;
  unreadCount: number; // mensagens do aluno que o treinador ainda não leu
  total: number;
}

function byCreatedAt(a: ChatMessage, b: ChatMessage): number {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

export function sortMessages(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort(byCreatedAt);
}

export function messagesForStudent(messages: ChatMessage[], studentId: string): ChatMessage[] {
  return sortMessages(messages.filter((message) => message.studentId === studentId));
}

/** Não lidas de um lado: quem recebeu ainda não abriu a conversa. */
export function countUnread(messages: ChatMessage[], receivedFrom: MessageSenderRole, studentId?: string): number {
  return messages.filter((message) =>
    message.senderRole === receivedFrom
    && !message.readAt
    && (!studentId || message.studentId === studentId),
  ).length;
}

/**
 * Resumo das conversas para o treinador, uma por aluno (inclui alunos sem
 * mensagem, para ele poder começar a conversa). Não lidas primeiro, depois
 * conversa mais recente; quem nunca conversou vai para o fim.
 */
export function summarizeConversations(messages: ChatMessage[], studentIds: string[]): ConversationSummary[] {
  const summaries = studentIds.map((studentId) => {
    const own = messagesForStudent(messages, studentId);
    return {
      studentId,
      lastMessage: own[own.length - 1],
      unreadCount: countUnread(own, "student"),
      total: own.length,
    };
  });
  return summaries.sort((a, b) => {
    if ((b.unreadCount > 0) !== (a.unreadCount > 0)) return b.unreadCount > 0 ? 1 : -1;
    const aWhen = a.lastMessage?.createdAt || "";
    const bWhen = b.lastMessage?.createdAt || "";
    return bWhen < aWhen ? -1 : bWhen > aWhen ? 1 : 0;
  });
}

export function messagePreview(body: string, maxLength = 90): string {
  const clean = body.replace(/\s+/g, " ").trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 1)}…` : clean;
}

export function formatMessageTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = date.toDateString() === now.toDateString();
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return `hoje, ${time}`;
  return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${time}`;
}

/**
 * A tabela messages só existe depois que o treinador executa o SQL
 * yesplay-mensagens.sql. Antes disso o PostgREST devolve erro de tabela
 * ausente (PGRST205/42P01) e o app mostra aviso amigável em vez de quebrar.
 */
export function isMessagesTableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const message = (error.message || "").toLowerCase();
  return message.includes("messages")
    && (message.includes("does not exist")
      || message.includes("schema cache")
      || message.includes("could not find")
      || message.includes("not find"));
}
