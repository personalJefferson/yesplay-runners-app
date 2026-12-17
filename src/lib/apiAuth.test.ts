import { describe, expect, it } from "vitest";
import { apiRoleAllowed } from "./apiAuth";

describe("trava das rotas de API", () => {
  it("professor visitante não usa IA, WhatsApp nem cobrança", () => {
    expect(apiRoleAllowed("visitor", ["coach"])).toBe(false);
    expect(apiRoleAllowed("visitor", ["coach", "student"])).toBe(false);
    expect(apiRoleAllowed(null, ["coach"])).toBe(false);
    expect(apiRoleAllowed(undefined, ["coach", "student"])).toBe(false);
  });

  it("treinador e aluno seguem usando o que já usavam", () => {
    expect(apiRoleAllowed("coach", ["coach"])).toBe(true);
    expect(apiRoleAllowed("coach", ["coach", "student"])).toBe(true);
    expect(apiRoleAllowed("student", ["coach", "student"])).toBe(true);
    expect(apiRoleAllowed("student", ["coach"])).toBe(false);
  });
});
