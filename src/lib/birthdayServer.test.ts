import { describe, expect, it } from "vitest";
import { ensureBirthdayReminders } from "./birthdayServer";
import { bytesToBase64Url, encryptVapidPrivateKey, generateVapidKeys } from "./pushCrypto";

process.env.SUPABASE_SERVICE_ROLE_KEY = "segredo-de-teste";

type Row = Record<string, unknown>;

class FakeQuery {
  private filters: [string, unknown][] = [];
  private notNull: string[] = [];
  private op: "select" | "update" = "select";
  private patch: Row = {};

  constructor(private db: FakeDb, private table: string) {}

  select() { return this; }
  eq(column: string, value: unknown) { this.filters.push([column, value]); return this; }
  in(column: string, values: unknown[]) {
    this.filters.push([column, values]);
    return this;
  }
  not(column: string) { this.notNull.push(column); return this; }
  update(patch: Row) { this.op = "update"; this.patch = patch; return this; }

  private rows(): Row[] {
    return (this.db.tables[this.table] || []).filter((row) =>
      this.filters.every(([column, value]) =>
        Array.isArray(value) ? value.includes(row[column]) : row[column] === value,
      ) && this.notNull.every((column) => row[column] != null),
    );
  }

  async maybeSingle() {
    return { data: this.rows()[0] || null, error: null };
  }

  then(resolve: (value: { data: Row[]; error: null }) => void) {
    if (this.op === "update") {
      for (const row of this.rows()) Object.assign(row, this.patch);
      resolve({ data: [], error: null });
      return;
    }
    resolve({ data: this.rows(), error: null });
  }
}

class FakeDb {
  tables: Record<string, Row[]> = {
    students: [],
    coach_notifications: [],
    push_config: [],
    push_subscriptions: [],
    push_dispatch_log: [],
  };
  missingBirthColumn = false;

  from(table: string) {
    const db = this;
    const query = new FakeQuery(db, table);
    const originalThen = query.then.bind(query);
    return Object.assign(query, {
      then(resolve: (value: { data: Row[]; error: unknown }) => void) {
        if (db.missingBirthColumn && table === "students") {
          resolve({
            data: [],
            error: { code: "42703", message: "column students.birth_date does not exist" },
          });
          return;
        }
        originalThen(resolve as never);
      },
      insert(row: Row) {
        const rows = (db.tables[table] ||= []);
        const duplicate =
          (table === "coach_notifications" &&
            row.dedupe_key &&
            rows.some((item) => item.dedupe_key === row.dedupe_key)) ||
          (table === "push_dispatch_log" &&
            rows.some((item) => item.event_key === row.event_key));
        const result = duplicate
          ? { data: null, error: { code: "23505", message: "duplicate key" } }
          : { data: { id: `${table}-${rows.length + 1}`, ...row }, error: null };
        if (!duplicate) rows.push({ id: `${table}-${rows.length + 1}`, ...row });
        return {
          select: () => ({
            single: async () => result,
          }),
          then: (resolve: (value: typeof result) => void) => resolve(result),
        };
      },
    });
  }
}

async function seededDb(): Promise<FakeDb> {
  const db = new FakeDb();
  const keys = await generateVapidKeys();
  const sealed = await encryptVapidPrivateKey(keys.privateKey, "segredo-de-teste");
  db.tables.push_config.push({
    id: 1,
    vapid_public_key: keys.publicKey,
    vapid_private_encrypted: sealed.ciphertext,
    vapid_private_iv: sealed.iv,
  });
  const device = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", device.publicKey));
  db.tables.push_subscriptions.push({
    id: "sub-coach",
    profile_id: "treinador-1",
    endpoint: "https://push.exemplo.com/treinador",
    p256dh: bytesToBase64Url(publicRaw),
    auth: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16))),
  });
  db.tables.students.push(
    // Aniversário hoje, pausado: continua lembrando.
    { id: "a", full_name: "Ana Paula", coach_id: "treinador-1", profile_id: "perfil-a", birth_date: "1990-12-21", active: true, paused_at: "2026-12-01T00:00:00Z" },
    // Aniversário hoje, bloqueado manualmente: continua lembrando.
    { id: "b", full_name: "Bia", coach_id: "treinador-1", profile_id: "perfil-b", birth_date: "1995-12-21", active: true, manual_block: true },
    // Inativo/excluído: não lembra.
    { id: "c", full_name: "Caio", coach_id: "treinador-1", profile_id: "perfil-c", birth_date: "1990-12-21", active: false },
    // Outro dia: não lembra hoje.
    { id: "d", full_name: "Dani", coach_id: "treinador-1", profile_id: "perfil-d", birth_date: "1990-12-22", active: true },
  );
  return db;
}

describe("lembrete de aniversário no servidor", () => {
  it("cria alerta e push uma vez por aluno no ano, sem duplicar ao rodar de novo", async () => {
    const db = await seededDb();
    const calls: string[] = [];
    const fetchFn = async (url: string) => {
      calls.push(String(url));
      return { status: 201, ok: true } as Response;
    };
    const first = await ensureBirthdayReminders("2026-12-21", {
      admin: db as never,
      fetchFn: fetchFn as never,
    });
    expect(first).toMatchObject({ due: 2, created: 2, already: 0, pushSent: 2 });
    expect(db.tables.coach_notifications).toHaveLength(2);
    expect(db.tables.coach_notifications[0].message).toBe(
      "🎂 Aniversário hoje: Ana Paula faz 36 anos",
    );
    expect(calls).toEqual([
      "https://push.exemplo.com/treinador",
      "https://push.exemplo.com/treinador",
    ]);

    const second = await ensureBirthdayReminders("2026-12-21", {
      admin: db as never,
      fetchFn: fetchFn as never,
    });
    expect(second).toMatchObject({ due: 2, created: 0, already: 2, pushSent: 0 });
    expect(db.tables.coach_notifications).toHaveLength(2);
    expect(calls).toHaveLength(2);
  });

  it("abertura do painel limita ao treinador e ficha limita ao próprio aluno", async () => {
    const db = await seededDb();
    const fetchFn = async () => ({ status: 201, ok: true }) as Response;
    const byStudent = await ensureBirthdayReminders("2026-12-21", {
      admin: db as never,
      fetchFn: fetchFn as never,
      studentProfileId: "perfil-a",
    });
    expect(byStudent).toMatchObject({ due: 1, created: 1 });
    const otherCoach = await ensureBirthdayReminders("2026-12-21", {
      admin: db as never,
      fetchFn: fetchFn as never,
      coachId: "outro-treinador",
    });
    expect(otherCoach).toMatchObject({ due: 0, created: 0 });
  });

  it("SQL não executado avisa em português sem criar alerta", async () => {
    const db = await seededDb();
    db.missingBirthColumn = true;
    const outcome = await ensureBirthdayReminders("2026-12-21", { admin: db as never });
    expect(outcome.setupMissing).toBe(true);
    expect(outcome.message).toContain("yesplay-aniversario-aluno.sql");
    expect(db.tables.coach_notifications).toHaveLength(0);
  });
});
