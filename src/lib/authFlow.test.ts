import { describe, expect, it } from "vitest";
import {
  EXISTING_ACCOUNT_NOTICE,
  isAlreadyRegisteredError,
  isReturningStudentFunctionMissing,
  returningInviteDecision,
  translateAuthError,
} from "./authFlow";

describe("aluno que voltou: conta já existe", () => {
  it("reconhece o erro de conta já registrada", () => {
    expect(isAlreadyRegisteredError({ message: "User already registered" })).toBe(true);
    expect(isAlreadyRegisteredError({ code: "user_already_exists", message: "x" })).toBe(true);
    expect(isAlreadyRegisteredError({ message: "Invalid login credentials" })).toBe(false);
  });

  it("traduz para português guiando para entrar com a senha antiga", () => {
    const message = translateAuthError({ message: "User already registered" });
    expect(message).toBe(EXISTING_ACCOUNT_NOTICE);
    expect(message).toContain("senha antiga");
    expect(message).toContain("Esqueci minha senha");
    expect(message).not.toContain("already registered");
  });

  it("traduz os erros comuns de autenticação sem inglês cru", () => {
    const cases: [string, string][] = [
      ["Invalid login credentials", "E-mail ou senha incorretos"],
      ["Email not confirmed", "ainda não foi confirmado"],
      ["Password should be at least 8 characters", "senha está fraca"],
      ["Unable to validate email address: invalid format", "não parece válido"],
      ["email rate limit exceeded", "Muitas tentativas"],
      ["Database error saving new user", "Não foi possível concluir com este convite"],
      ["Failed to fetch", "Sem conexão"],
    ];
    for (const [raw, expected] of cases) {
      const message = translateAuthError({ message: raw });
      expect(message).toContain(expected);
      expect(message).not.toContain(raw);
    }
  });

  it("mantém mensagem do banco que já está em português", () => {
    expect(translateAuthError({ message: "Este convite foi emitido para outro e-mail." }))
      .toBe("Este convite foi emitido para outro e-mail.");
  });

  it("reconhece a função nova ainda não ativada no banco", () => {
    expect(isReturningStudentFunctionMissing({
      message: "Could not find the function public.accept_returning_student_invite(invite_code) in the schema cache",
    })).toBe(true);
    expect(isReturningStudentFunctionMissing({ message: "Convite inválido, expirado ou já utilizado." })).toBe(false);
  });
});

describe("aluno que voltou: quem pode vincular o convite depois do login", () => {
  it("aluno sem perfil (excluído que voltou) vincula", () => {
    expect(returningInviteDecision({ pendingInviteCode: "abc", profileRole: null })).toBe("vincular");
  });

  it("aluno com perfil vincula", () => {
    expect(returningInviteDecision({ pendingInviteCode: "abc", profileRole: "student" })).toBe("vincular");
  });

  it("treinador e professor visitante nunca vinculam", () => {
    expect(returningInviteDecision({ pendingInviteCode: "abc", profileRole: "coach" }))
      .toBe("ignorar-treinador-ou-visitante");
    expect(returningInviteDecision({ pendingInviteCode: "abc", profileRole: "visitor" }))
      .toBe("ignorar-treinador-ou-visitante");
  });

  it("sem convite pendente, login normal não muda", () => {
    expect(returningInviteDecision({ pendingInviteCode: "", profileRole: null })).toBe("sem-convite");
    expect(returningInviteDecision({ pendingInviteCode: "  ", profileRole: "student" })).toBe("sem-convite");
  });
});

describe("aluno que voltou: travas da função no banco", () => {
  it("migration protege vínculo, papel, bloqueio manual e alerta único", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/migrations/0020_returning_student.sql", "utf8");
    // Convite válido, não expirado, não usado por outra pessoa.
    expect(sql).toContain("invite.expires_at <= now()");
    expect(sql).toContain("Este convite já foi utilizado");
    // E-mail autenticado igual ao convite e ao cadastro.
    expect(sql).toContain("lower(invite.email) <> lower(current_email)");
    expect(sql).toContain("lower(student_row.email) <> lower(current_email)");
    // Treinador e visitante nunca viram aluno.
    expect(sql).toContain("current_role in ('coach', 'visitor')");
    // Não rouba cadastro nem troca login já vinculado.
    expect(sql).toContain("linked_student_id <> student_row.id");
    expect(sql).toContain("student_row.profile_id <> auth.uid()");
    // Recria perfil respeitando bloqueio manual.
    expect(sql).toContain("insert into public.profiles");
    expect(sql).toContain("when student_row.manual_block then 'blocked'");
    // Alerta de novo aluno uma vez só.
    expect(sql).toContain("kind = 'novo-aluno'");
    expect(sql).toContain("where not exists");
  });
});
