import { describe, expect, it } from "vitest";
import { mustChangePassword, suggestProvisionalPassword, validateProvisionalPassword } from "./studentAccount";
import { setStudentProvisionalPassword } from "./studentAccountServer";

type Row = Record<string, any>;
function fakeAdmin(tables: Record<string, Row[]>, authUsers: Row[]) {
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    const neqFilters: [string, unknown][] = [];
    let patch: Row | null = null;
    let upsertRow: Row | null = null;
    const match = (row: Row) =>
      filters.every(([c, v]) => row[c] === v) && neqFilters.every(([c, v]) => row[c] !== v);
    const run = () => {
      const rows = tables[table] || (tables[table] = []);
      if (upsertRow) {
        const found = rows.find((r) => r.id === upsertRow!.id);
        if (found) Object.assign(found, upsertRow); else rows.push(upsertRow);
        return { data: [upsertRow], error: null };
      }
      if (patch) {
        const updated = rows.filter(match);
        updated.forEach((r) => Object.assign(r, patch));
        return { data: updated, error: null };
      }
      return { data: rows.filter(match), error: null };
    };
    const builder: any = {
      select: () => builder,
      eq: (c: string, v: unknown) => { filters.push([c, v]); return builder; },
      neq: (c: string, v: unknown) => { neqFilters.push([c, v]); return builder; },
      update: (p: Row) => { patch = p; return builder; },
      upsert: (r: Row) => { upsertRow = r; return Promise.resolve(run()); },
      maybeSingle: () => Promise.resolve({ data: run().data[0] || null, error: null }),
      then: (resolve: any) => resolve(run()),
    };
    return builder;
  };
  return {
    from,
    auth: {
      admin: {
        getUserById: (id: string) => Promise.resolve({
          data: { user: authUsers.find((u) => u.id === id) || null }, error: null,
        }),
        createUser: (input: Row) => {
          const user = { id: `auth-${authUsers.length + 1}`, email: input.email, user_metadata: input.user_metadata };
          authUsers.push(user);
          return Promise.resolve({ data: { user }, error: null });
        },
        updateUserById: (id: string, input: Row) => {
          const user = authUsers.find((u) => u.id === id);
          if (user) { user.email = input.email; user.user_metadata = input.user_metadata; user.passwordSet = true; }
          return Promise.resolve({ data: { user }, error: null });
        },
      },
    },
  } as any;
}

const student = { id: "s1", coach_id: "coach1", full_name: "Aluno Teste", email: "aluno@exemplo.com", phone: "5551999999999", profile_id: null };

describe("senha provisória do aluno", () => {
  it("valida tamanho e sugere senha forte", () => {
    expect(validateProvisionalPassword("curta")).toContain("8");
    expect(validateProvisionalPassword("corrida123!")).toBeNull();
    expect(suggestProvisionalPassword(() => 0.5).length).toBeGreaterThanOrEqual(8);
    expect(mustChangePassword({ must_change_password: true })).toBe(true);
    expect(mustChangePassword({})).toBe(false);
  });

  it("cria conta nova já confirmada e vincula, sem devolver a senha", async () => {
    const tables = { students: [{ ...student }], profiles: [] as Row[] };
    const authUsers: Row[] = [];
    const result = await setStudentProvisionalPassword(fakeAdmin(tables, authUsers), "coach1", "s1", "corrida123!");
    expect(result.ok).toBe(true);
    expect(result.created).toBe(true);
    expect(result.message).not.toContain("corrida123!");
    expect(tables.students[0].profile_id).toBe("auth-1");
    expect(tables.profiles[0]).toMatchObject({ id: "auth-1", role: "student", email: "aluno@exemplo.com" });
    expect(authUsers[0].user_metadata.must_change_password).toBe(true);
  });

  it("reseta login existente sem apagar cadastro nem duplicar", async () => {
    const tables = {
      students: [{ ...student, profile_id: "auth-9" }],
      profiles: [{ id: "auth-9", role: "student", email: "aluno@exemplo.com", full_name: "Aluno Teste" }],
    };
    const authUsers: Row[] = [{ id: "auth-9", email: "aluno@exemplo.com", user_metadata: {} }];
    const result = await setStudentProvisionalPassword(fakeAdmin(tables, authUsers), "coach1", "s1", "novaSenha1!");
    expect(result.ok).toBe(true);
    expect(result.created).toBe(false);
    expect(authUsers).toHaveLength(1);
    expect(authUsers[0].passwordSet).toBe(true);
    expect(tables.students).toHaveLength(1);
    expect(tables.students[0].profile_id).toBe("auth-9");
  });

  it("recusa aluno de outro treinador e e-mail de acesso não-aluno", async () => {
    const tables = { students: [{ ...student }], profiles: [] as Row[] };
    const wrong = await setStudentProvisionalPassword(fakeAdmin(tables, []), "outro", "s1", "corrida123!");
    expect(wrong.ok).toBe(false);
    const tables2 = {
      students: [{ ...student }],
      profiles: [{ id: "x", role: "coach", email: "aluno@exemplo.com" }],
    };
    const coachEmail = await setStudentProvisionalPassword(fakeAdmin(tables2, []), "coach1", "s1", "corrida123!");
    expect(coachEmail.ok).toBe(false);
  });
});
