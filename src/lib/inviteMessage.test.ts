import { describe, expect, it } from "vitest";
import { buildInviteWhatsAppMessage } from "./inviteMessage";

describe("buildInviteWhatsAppMessage", () => {
  const message = buildInviteWhatsAppMessage("Ana", "ana@exemplo.com", "https://app.exemplo/?convite=abc123");

  it("mantém link do convite, e-mail e validade", () => {
    expect(message).toContain("https://app.exemplo/?convite=abc123");
    expect(message).toContain("ana@exemplo.com");
    expect(message).toContain("14 dias");
  });

  it("inclui os primeiros passos do aluno", () => {
    expect(message).toContain("Minha ficha de saúde");
    expect(message).toContain("pace e velocidade");
    expect(message).toContain("GPX, TCX ou FIT");
    expect(message).toContain("exportam pelo site");
    expect(message).toContain("vence dia 10");
    expect(message).toContain("Gerar Pix do mês");
    expect(message).toContain("Já paguei, avisar o treinador");
  });

  it("não inclui chave Pix nem dados sensíveis", () => {
    expect(message.toLowerCase()).not.toContain("chave pix");
    expect(message).not.toMatch(/\b\d{11}\b/);
  });
});
