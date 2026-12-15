import { describe, expect, it } from "vitest";
import {
  buildPixPayload,
  buildStudentMonthlyPix,
  crc16Ccitt,
  pixTxid,
} from "./pix";

describe("Pix direto do treinador (BR Code)", () => {
  it("CRC16-CCITT bate com o valor de conferência conhecido", () => {
    expect(crc16Ccitt("123456789")).toBe("29B1");
  });

  it("monta o payload com chave, valor, nome, cidade e txid", () => {
    const payload = buildPixPayload({ amount: 85, txid: "YP202612ABC123" });
    expect(payload.startsWith("000201010211")).toBe(true);
    expect(payload).toContain("0014br.gov.bcb.pix");
    expect(payload).toContain("0114+5551998199349");
    expect(payload).toContain("52040000");
    expect(payload).toContain("5303986");
    expect(payload).toContain("540585.00");
    expect(payload).toContain("5802BR");
    expect(payload).toContain("5915JEFFERSON LOPES");
    expect(payload).toContain("6007TAQUARA");
    expect(payload).toContain("62180514YP202612ABC123");
  });

  it("fecha o payload com o CRC16 correto dos campos anteriores", () => {
    const payload = buildPixPayload({ amount: 90.5, txid: "YP202701XYZ" });
    expect(payload).toContain("540590.50");
    expect(payload.slice(-8, -4)).toBe("6304");
    expect(payload.slice(-4)).toBe(crc16Ccitt(payload.slice(0, -4)));
    expect(payload.slice(-4)).toMatch(/^[0-9A-F]{4}$/);
  });

  it("txid identifica aluno e mês, só alfanumérico e até 25 caracteres", () => {
    const txid = pixTxid("3f8a1c2e-1111-4222-8333-444455556666", new Date(2026, 11, 15));
    expect(txid).toBe("YP2026123F8A1C2E1111");
    expect(txid.length).toBeLessThanOrEqual(25);
    expect(txid).toMatch(/^[A-Za-z0-9]+$/);
  });

  it("Pix do mês usa a mensalidade do aluno e o mês de referência", () => {
    const payload = buildStudentMonthlyPix(
      "3f8a1c2e-1111-4222-8333-444455556666",
      120,
      new Date(2026, 11, 5),
    );
    expect(payload).toContain("5406120.00");
    expect(payload).toContain("YP2026123F8A1C2E1111");
    expect(payload.slice(-4)).toBe(crc16Ccitt(payload.slice(0, -4)));
  });

  it("recusa valor inválido", () => {
    expect(() => buildPixPayload({ amount: 0, txid: "YP1" })).toThrow();
    expect(() => buildPixPayload({ amount: Number.NaN, txid: "YP1" })).toThrow();
  });
});
