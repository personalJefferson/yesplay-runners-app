import { describe, expect, it } from "vitest";
import {
  demoPartners,
  isPartnersTableMissing,
  isValidWhatsapp,
  normalizeWhatsapp,
  partnerDiscountLabel,
  partnerWhatsappLink,
  partnerWhatsappMessage,
  seedPartners,
  validatePartnerForm,
} from "./partners";

describe("parcerias de consultas", () => {
  it("semeia as quatro profissionais que Jefferson passou, sem desconto inventado", () => {
    expect(seedPartners.map((partner) => partner.name)).toEqual([
      "Natalia Cruz",
      "Jaine Rodrigues",
      "Suellen Porto",
      "Cristiane Rodrigues",
    ]);
    expect(seedPartners.every((partner) => partner.discount === "")).toBe(true);
    expect(seedPartners.map((partner) => partner.whatsapp)).toEqual([
      "51981111801",
      "51933002628",
      "51995384413",
      "51995372743",
    ]);
  });

  it("monta o link wa.me com DDI 55, DDD 51 e a mensagem pronta", () => {
    const link = partnerWhatsappLink(seedPartners[0]);
    expect(link.startsWith("https://wa.me/5551981111801?text=")).toBe(true);
    expect(decodeURIComponent(link.split("?text=")[1])).toBe(
      "Olá, Natalia! Sou aluno(a) da YesPlay Runners e queria marcar uma consulta com o desconto da parceria. Pode me passar os horários disponíveis?",
    );
    expect(partnerWhatsappMessage(seedPartners[1])).toContain("Olá, Jaine!");
  });

  it("aceita WhatsApp digitado com ou sem DDI e recusa número incompleto", () => {
    expect(normalizeWhatsapp("(51) 98111-1801")).toBe("5551981111801");
    expect(normalizeWhatsapp("+55 51 98111-1801")).toBe("5551981111801");
    expect(isValidWhatsapp("51 98111-1801")).toBe(true);
    expect(isValidWhatsapp("98111-1801")).toBe(false);
    expect(isValidWhatsapp("")).toBe(false);
    expect(partnerWhatsappLink({ name: "X", whatsapp: "123" })).toBe("");
  });

  it("desconto vazio mostra só o selo, sem percentual inventado", () => {
    expect(partnerDiscountLabel({ discount: "" })).toBe("Desconto para alunos YesPlay Runners — valor direto com a profissional");
    expect(partnerDiscountLabel({ discount: "  " })).toBe("Desconto para alunos YesPlay Runners — valor direto com a profissional");
    expect(partnerDiscountLabel({ discount: "15% na consulta" }))
      .toBe("Desconto para alunos YesPlay Runners: 15% na consulta");
  });

  it("visitante só vê cartões fictícios, sem telefone real", () => {
    expect(demoPartners.every((partner) => partner.whatsapp === "")).toBe(true);
    expect(demoPartners.every((partner) => partnerWhatsappLink(partner) === "")).toBe(true);
    expect(demoPartners.some((partner) => partner.name.includes("Natalia"))).toBe(false);
  });

  it("valida o formulário de edição do treinador", () => {
    expect(validatePartnerForm({ name: "", specialty: "Fisio", whatsapp: "51995372743", discount: "" }))
      .toContain("nome");
    expect(validatePartnerForm({ name: "Cristiane", specialty: "", whatsapp: "51995372743", discount: "" }))
      .toContain("especialidade");
    expect(validatePartnerForm({ name: "Cristiane", specialty: "Fisioterapia", whatsapp: "123", discount: "" }))
      .toContain("WhatsApp");
    expect(validatePartnerForm({ name: "Cristiane", specialty: "Fisioterapia", whatsapp: "51 99537-2743", discount: "" }))
      .toBe("");
  });

  it("reconhece a tabela ainda não criada", () => {
    expect(isPartnersTableMissing({ code: "42P01", message: "relation does not exist" })).toBe(true);
    expect(isPartnersTableMissing({ code: "PGRST205", message: "Could not find the table 'public.partner_consultations' in the schema cache" })).toBe(true);
    expect(isPartnersTableMissing({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isPartnersTableMissing(null)).toBe(false);
  });
});
