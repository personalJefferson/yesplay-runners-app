/**
 * Pix direto do treinador (BR Code / EMV copia e cola).
 *
 * Jefferson autorizou exibir a própria chave aos alunos em 2026-12-15.
 * O pagamento cai direto na conta dele, sem taxa e sem confirmação
 * automática: o aluno avisa pelo app e o treinador confere e libera
 * manualmente. Se o Asaas for configurado no futuro, a cobrança por
 * lá continua existindo em /api/asaas/charge.
 */

// Chave telefone do treinador: no BR Code vai em formato internacional.
export const COACH_PIX_KEY = "+5551998199349";
export const COACH_PIX_KEY_DISPLAY = "51998199349";
export const COACH_PIX_RECEIVER_NAME = "JEFFERSON LOPES";
export const COACH_PIX_CITY = "TAQUARA";

function emvField(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

function normalizeMerchantText(value: string, maxLength: number): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .trim()
    .slice(0, maxLength);
}

/** CRC16-CCITT (polinômio 0x1021, inicial 0xFFFF), como pede o BR Code. */
export function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let index = 0; index < payload.length; index += 1) {
    crc ^= payload.charCodeAt(index) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * Identificador da transação: aluno + mês/ano de referência.
 * Só alfanumérico, até 25 caracteres, sem dado sensível
 * (usa um trecho do id interno do aluno, não nome/CPF/e-mail).
 */
export function pixTxid(studentId: string, referenceDate: Date = new Date()): string {
  const yearMonth = `${referenceDate.getFullYear()}${String(referenceDate.getMonth() + 1).padStart(2, "0")}`;
  const studentPart = String(studentId || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 12);
  return `YP${yearMonth}${studentPart}`.slice(0, 25);
}

export interface PixPayloadInput {
  amount: number;
  txid: string;
  key?: string;
  receiverName?: string;
  city?: string;
}

/** Monta o Pix copia e cola (BR Code EMV) com valor fechado. */
export function buildPixPayload({ amount, txid, key, receiverName, city }: PixPayloadInput): string {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Valor do Pix inválido.");
  const cleanTxid = String(txid || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 25) || "***";
  const merchantAccount = emvField("00", "br.gov.bcb.pix") + emvField("01", key || COACH_PIX_KEY);
  const additionalData = emvField("05", cleanTxid);
  const payloadWithoutCrc = [
    emvField("00", "01"),
    emvField("01", "11"), // QR estático reutilizável
    emvField("26", merchantAccount),
    emvField("52", "0000"),
    emvField("53", "986"),
    emvField("54", value.toFixed(2)),
    emvField("58", "BR"),
    emvField("59", normalizeMerchantText(receiverName || COACH_PIX_RECEIVER_NAME, 25)),
    emvField("60", normalizeMerchantText(city || COACH_PIX_CITY, 15)),
    emvField("62", additionalData),
    "6304",
  ].join("");
  return payloadWithoutCrc + crc16Ccitt(payloadWithoutCrc);
}

/** Pix do mês de um aluno, direto para a chave do treinador. */
export function buildStudentMonthlyPix(studentId: string, amount: number, referenceDate: Date = new Date()): string {
  return buildPixPayload({ amount, txid: pixTxid(studentId, referenceDate) });
}
