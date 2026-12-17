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

  it("antes de janeiro de 2027 avisa que a mensalidade ainda não começou", () => {
    const before = buildInviteWhatsAppMessage(
      "Ana", "ana@exemplo.com", "https://app.exemplo/?convite=abc123",
      { billingStartDate: "2027-01-01", dueDay: 10 }, "2026-12-16",
    );
    expect(before).toContain("Mensalidade começa em janeiro de 2027 e vence dia 10");
    expect(before).toContain("Até lá, nada a pagar");
  });

  it("com a cobrança ativa e outro vencimento, acompanha o dia configurado", () => {
    const after = buildInviteWhatsAppMessage(
      "Ana", "ana@exemplo.com", "https://app.exemplo/?convite=abc123",
      { billingStartDate: "2027-01-01", dueDay: 15 }, "2027-02-01",
    );
    expect(after).toContain("Mensalidade vence dia 15");
    expect(after).not.toContain("nada a pagar");
  });

  it("não inclui chave Pix nem dados sensíveis", () => {
    expect(message.toLowerCase()).not.toContain("chave pix");
    expect(message).not.toMatch(/\b\d{11}\b/);
  });
});
