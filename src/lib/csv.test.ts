import { describe, expect, it } from "vitest";
import { parseStudentsCsv } from "./csv";

describe("importação de alunos por CSV", () => {
  it("lê o modelo com frequência, zonas e metas", () => {
    const result = parseStudentsCsv(
      "nome,email,whatsapp,cpf,frequencia,nivel,objetivo,z1,z2,z3,z4,z5,meta_5km,meta_10km,meta_21km\n" +
        "Ana Exemplo,ana@exemplo.com,5551999990001,,5,avançado,21 km,6'15–5'35,5'30–5'05,5'00–4'40,4'34–4'21,≤4'20,,4'34–4'21,4'50–4'40",
    );
    expect(result.errors).toEqual([]);
    expect(result.students).toHaveLength(1);
    expect(result.students[0].frequency).toBe(5);
    expect(result.students[0].targets).toEqual([
      { distance: "10 km", pace: "4'34–4'21" },
      { distance: "21 km", pace: "4'50–4'40" },
    ]);
  });

  it("aceita WhatsApp vazio para completar depois", () => {
    const result = parseStudentsCsv(
      "nome,email,whatsapp,frequencia\n" + "Ana,ana@exemplo.com,,3",
    );
    expect(result.errors).toEqual([]);
    expect(result.students).toHaveLength(1);
    expect(result.students[0].phone).toBe("");
  });

  it("aponta e-mail duplicado, WhatsApp curto e frequência inválida", () => {
    const result = parseStudentsCsv(
      "nome,email,whatsapp,frequencia\n" +
        "Ana,ana@exemplo.com,5551999990001,3\n" +
        "Outra,ana@exemplo.com,999,7",
    );
    expect(result.students).toHaveLength(1);
    expect(result.errors.join(" ")).toContain("duplicado");
    expect(result.errors.join(" ")).toContain("WhatsApp");
    expect(result.errors.join(" ")).toContain("frequência");
  });
});
