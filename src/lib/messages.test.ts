import { describe, expect, it } from "vitest";
import {
  countUnread,
  formatMessageTime,
  isMessagesTableMissing,
  messagePreview,
  messagesForStudent,
  summarizeConversations,
  type ChatMessage,
} from "./messages";

const msg = (partial: Partial<ChatMessage>): ChatMessage => ({
  id: Math.random().toString(36).slice(2),
  studentId: "aluno-1",
  senderRole: "student",
  body: "Oi, professor!",
  createdAt: "2026-12-15T10:00:00.000Z",
  readAt: null,
  ...partial,
});

describe("mensagens treinador x aluno", () => {
  it("conta não lidas de cada lado, com filtro por aluno", () => {
    const messages = [
      msg({ senderRole: "student" }),
      msg({ senderRole: "student", readAt: "2026-12-15T11:00:00.000Z" }),
      msg({ senderRole: "coach" }),
      msg({ senderRole: "student", studentId: "aluno-2" }),
    ];
    expect(countUnread(messages, "student")).toBe(2); // para o treinador
    expect(countUnread(messages, "coach")).toBe(1); // para o aluno
    expect(countUnread(messages, "student", "aluno-1")).toBe(1);
  });

  it("agrupa conversas: não lidas primeiro, depois mais recentes, sem conversa no fim", () => {
    const messages = [
      msg({ studentId: "a", createdAt: "2026-12-15T09:00:00.000Z", readAt: "2026-12-15T09:05:00.000Z", body: "antiga lida" }),
      msg({ studentId: "b", createdAt: "2026-12-15T08:00:00.000Z", body: "não lida" }),
      msg({ studentId: "a", senderRole: "coach", createdAt: "2026-12-15T12:00:00.000Z", body: "resposta" }),
    ];
    const summaries = summarizeConversations(messages, ["a", "b", "c"]);
    expect(summaries.map((item) => item.studentId)).toEqual(["b", "a", "c"]);
    expect(summaries[0].unreadCount).toBe(1);
    expect(summaries[1].lastMessage?.body).toBe("resposta");
    expect(summaries[2].total).toBe(0);
    expect(summaries[2].lastMessage).toBeUndefined();
  });

  it("ordena as mensagens do aluno da mais antiga para a mais nova", () => {
    const messages = [
      msg({ createdAt: "2026-12-15T12:00:00.000Z", body: "segunda" }),
      msg({ createdAt: "2026-12-15T10:00:00.000Z", body: "primeira" }),
      msg({ studentId: "outro", body: "de outro aluno" }),
    ];
    expect(messagesForStudent(messages, "aluno-1").map((item) => item.body)).toEqual(["primeira", "segunda"]);
  });

  it("prévia curta e horário em português", () => {
    expect(messagePreview("  Treino   feito\n hoje  ")).toBe("Treino feito hoje");
    expect(messagePreview("x".repeat(200))).toHaveLength(90);
    const now = new Date("2026-12-15T15:00:00-03:00");
    expect(formatMessageTime("2026-12-15T14:30:00-03:00", now)).toContain("hoje");
    expect(formatMessageTime("2026-12-14T14:30:00-03:00", now)).toContain("14/12");
  });

  it("detecta tabela de mensagens ainda não criada", () => {
    expect(isMessagesTableMissing({ code: "PGRST205", message: "Could not find the table 'public.messages' in the schema cache" })).toBe(true);
    expect(isMessagesTableMissing({ code: "42P01", message: 'relation "public.messages" does not exist' })).toBe(true);
    expect(isMessagesTableMissing({ code: "42501", message: "permission denied for table messages" })).toBe(false);
    expect(isMessagesTableMissing(null)).toBe(false);
  });
});
