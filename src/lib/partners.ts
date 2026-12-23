// Parcerias de consultas (aba Consultas), pedido de Jefferson em
// 2026-12-23: profissionais parceiras com desconto para os alunos,
// marcando direto pelo WhatsApp de cada uma.

export interface Partner {
  id: string;
  name: string;
  specialty: string;
  whatsapp: string;
  discount: string;
  sortOrder: number;
}

export interface PartnerForm {
  name: string;
  specialty: string;
  whatsapp: string;
  discount: string;
}

export const emptyPartnerForm: PartnerForm = {
  name: "",
  specialty: "",
  whatsapp: "",
  discount: "",
};

// As quatro parcerias que Jefferson passou (nome certo da fisio:
// Cristine Rodrigues, confirmado por ele em 2026-12-23). O desconto
// quem define é a própria profissional na marcação.
export const seedPartners: Omit<Partner, "id">[] = [
  { name: "Natalia Cruz", specialty: "Nutricionista", whatsapp: "51981111801", discount: "", sortOrder: 1 },
  { name: "Jaine Rodrigues", specialty: "Quiropraxia", whatsapp: "51933002628", discount: "", sortOrder: 2 },
  { name: "Suellen Porto", specialty: "Massagista", whatsapp: "51995384413", discount: "", sortOrder: 3 },
  { name: "Cristine Rodrigues", specialty: "Fisioterapia", whatsapp: "51995372743", discount: "", sortOrder: 4 },
];

// Professor visitante nunca vê telefone real: cartões fictícios.
export const demoPartners: Partner[] = [
  { id: "parceria-demo-1", name: "Nutricionista (demo)", specialty: "Nutrição esportiva", whatsapp: "", discount: "desconto de demonstração", sortOrder: 1 },
  { id: "parceria-demo-2", name: "Fisioterapeuta (demo)", specialty: "Fisioterapia", whatsapp: "", discount: "", sortOrder: 2 },
];

/** Só dígitos, com DDI 55 na frente quando vier só DDD + número. */
export function normalizeWhatsapp(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  return `55${digits}`;
}

export function isValidWhatsapp(raw: string): boolean {
  const digits = normalizeWhatsapp(raw);
  // 55 + DDD (2) + número (8 ou 9 dígitos).
  return /^55\d{10,11}$/.test(digits);
}

export function partnerWhatsappMessage(partner: Pick<Partner, "name">): string {
  const firstName = partner.name.trim().split(/\s+/)[0] || "";
  return `Olá, ${firstName}! Sou aluno(a) da YesPlay Runners e queria marcar uma consulta com o desconto da parceria. Pode me passar os horários disponíveis?`;
}

export function partnerWhatsappLink(partner: Pick<Partner, "name" | "whatsapp">): string {
  const digits = normalizeWhatsapp(partner.whatsapp);
  if (!isValidWhatsapp(partner.whatsapp)) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(partnerWhatsappMessage(partner))}`;
}

export function partnerDiscountLabel(partner: Pick<Partner, "discount">): string {
  const discount = (partner.discount || "").trim();
  // Sem valor fixo combinado: quem define o desconto é a própria
  // profissional na marcação (Jefferson, 2026-12-23). O campo editável
  // é opcional, para se um dia combinarem um valor.
  return discount
    ? `Desconto para alunos YesPlay Runners: ${discount}`
    : "Desconto para alunos YesPlay Runners — valor direto com a profissional";
}

export function validatePartnerForm(form: PartnerForm): string {
  if (!form.name.trim()) return "Coloque o nome da profissional.";
  if (!form.specialty.trim()) return "Coloque a especialidade (ex.: Nutricionista, Fisioterapia).";
  if (!isValidWhatsapp(form.whatsapp)) {
    return "Confira o WhatsApp: precisa ter DDD + número (ex.: 51 98111-1801).";
  }
  return "";
}

export function isPartnersTableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const message = (error.message || "").toLowerCase();
  return error.code === "42P01" || error.code === "PGRST205"
    || (message.includes("partner_consultations") && (message.includes("does not exist") || message.includes("could not find") || message.includes("schema cache")));
}

/** Troca o cartão salvo na lista, mantendo a ordem — edição de nome
 *  aparece na hora para treinador e aluno. */
export function mergeSavedPartner(partners: Partner[], saved: Partner): Partner[] {
  return [...partners.filter((item) => item.id !== saved.id), saved]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

/** Update que não atinge nenhuma linha (RLS/dono diferente) volta
 *  PGRST116 no .single(): isso é "não salvou", nunca sucesso. */
export function isPartnerSaveNoRows(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const message = (error.message || "").toLowerCase();
  return error.code === "PGRST116" || message.includes("0 rows") || message.includes("no rows");
}
