import { beforeAll, describe, expect, it } from "vitest";
import { bytesToBase64Url, encryptVapidPrivateKey, generateVapidKeys } from "./pushCrypto";
import {
  dispatchPushEvent,
  feedbackIsNew,
  isRecentEvent,
  pushConfigFailure,
  savePushSubscription,
  validateSubscription,
} from "./pushServer";

process.env.SUPABASE_SERVICE_ROLE_KEY = "segredo-de-teste";

type Row = Record<string, unknown>;

class FakeQuery {
  private filters: [string, unknown][] = [];
  private inFilter: [string, unknown[]] | null = null;
  private op: "select" | "delete" | "update" = "select";
  private patch: Row = {};

  constructor(private db: FakeDb, private table: string) {}

  select() { return this; }
  eq(column: string, value: unknown) { this.filters.push([column, value]); return this; }
  in(column: string, values: unknown[]) { this.inFilter = [column, values]; return this; }
  order() { return this; }
  limit() { return this; }
  delete() { this.op = "delete"; return this; }
  update(patch: Row) { this.op = "update"; this.patch = patch; return this; }

  private rows(): Row[] {
    return (this.db.tables[this.table] || []).filter((row) =>
      this.filters.every(([column, value]) => row[column] === value) &&
      (!this.inFilter || this.inFilter[1].includes(row[this.inFilter[0]])),
    );
  }

  async maybeSingle() {
    return { data: this.rows()[0] || null, error: null };
  }

  then(resolve: (value: { data: Row[]; error: null }) => void) {
    if (this.op === "delete") {
      const doomed = new Set(this.rows());
      this.db.tables[this.table] = (this.db.tables[this.table] || []).filter((row) => !doomed.has(row));
      resolve({ data: [], error: null });
      return;
    }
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
    push_config: [],
    push_subscriptions: [],
    push_dispatch_log: [],
    students: [],
    workout_feedback: [],
    messages: [],
    coach_notifications: [],
  };

  from(table: string) {
    const db = this;
    const query = new FakeQuery(db, table);
    return Object.assign(query, {
      async insert(row: Row) {
        const rows = (db.tables[table] ||= []);
        if (table === "push_dispatch_log" && rows.some((item) => item.event_key === row.event_key)) {
          return { error: { code: "23505", message: "duplicate key" } };
        }
        if (table === "push_config" && rows.some((item) => item.id === row.id)) {
          return { error: { code: "23505", message: "duplicate key" } };
        }
        rows.push({ ...row });
        return { error: null };
      },
      async upsert(row: Row) {
        const rows = (db.tables[table] ||= []);
        const index = rows.findIndex((item) => item.endpoint === row.endpoint);
        if (index >= 0) rows[index] = { ...rows[index], ...row };
        else rows.push({ id: `sub-${rows.length + 1}`, ...row });
        return { error: null };
      },
    });
  }
}

const NOW = Date.parse("2026-12-19T12:00:00Z");
const recent = new Date(NOW - 60_000).toISOString();

async function deviceSubscription(profileId: string, endpoint: string): Promise<Row> {
  const device = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", device.publicKey));
  return {
    id: `sub-${profileId}`,
    profile_id: profileId,
    endpoint,
    p256dh: bytesToBase64Url(publicRaw),
    auth: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16))),
  };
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
  db.tables.students.push({
    id: "aluno-1", full_name: "Ana Paula", coach_id: "treinador-1", profile_id: "perfil-aluno-1",
  });
  db.tables.push_subscriptions.push(
    await deviceSubscription("treinador-1", "https://push.exemplo.com/treinador"),
    await deviceSubscription("perfil-aluno-1", "https://push.exemplo.com/aluno"),
  );
  return db;
}

function okFetch(calls: string[]) {
  return async (url: string) => {
    calls.push(String(url));
    return { status: 201, ok: true } as Response;
  };
}

describe("disparo de push conferido no banco", () => {
  beforeAll(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "segredo-de-teste";
  });

  it("feedback novo do aluno avisa o treinador uma vez só", async () => {
    const db = await seededDb();
    db.tables.workout_feedback.push({
      workout_id: "treino-1", student_id: "aluno-1", status: "done", actual_km: 10,
      created_at: recent, updated_at: recent,
    });
    const calls: string[] = [];
    const actor = { userId: "perfil-aluno-1", role: "student" };
    const first = await dispatchPushEvent(actor, { type: "feedback", id: "treino-1" }, db as never, okFetch(calls) as never, NOW);
    expect(first).toMatchObject({ status: 200, configured: true, sent: 1, recipients: 1 });
    expect(calls).toEqual(["https://push.exemplo.com/treinador"]);

    const second = await dispatchPushEvent(actor, { type: "feedback", id: "treino-1" }, db as never, okFetch(calls) as never, NOW);
    expect(second.skipped).toBe("duplicado");
    expect(calls).toHaveLength(1);
  });

  it("corrigir o feedback depois não avisa de novo", async () => {
    const db = await seededDb();
    db.tables.workout_feedback.push({
      workout_id: "treino-1", student_id: "aluno-1", status: "done", actual_km: 10,
      created_at: new Date(NOW - 30 * 60_000).toISOString(),
      updated_at: recent,
    });
    const outcome = await dispatchPushEvent(
      { userId: "perfil-aluno-1", role: "student" },
      { type: "feedback", id: "treino-1" },
      db as never,
      okFetch([]) as never,
      NOW,
    );
    expect(outcome.sent).toBe(0);
    expect(["antigo", "atualizacao"]).toContain(outcome.skipped);
  });

  it("aluno não dispara push pelo feedback de outro aluno", async () => {
    const db = await seededDb();
    db.tables.workout_feedback.push({
      workout_id: "treino-1", student_id: "aluno-1", status: "done", actual_km: 10,
      created_at: recent, updated_at: recent,
    });
    const outcome = await dispatchPushEvent(
      { userId: "perfil-outro-aluno", role: "student" },
      { type: "feedback", id: "treino-1" },
      db as never,
      okFetch([]) as never,
      NOW,
    );
    expect(outcome.status).toBe(403);
    expect(outcome.sent).toBe(0);
  });

  it("professor visitante não dispara nem cadastra assinatura", async () => {
    const db = await seededDb();
    const visitor = { userId: "visitante-1", role: "visitor" };
    const outcome = await dispatchPushEvent(visitor, { type: "mensagem", id: "m1" }, db as never, okFetch([]) as never, NOW);
    expect(outcome.status).toBe(403);
    const saved = await savePushSubscription(
      visitor,
      { endpoint: "https://push.exemplo.com/x", keys: { p256dh: "abc", auth: "def" } },
      null,
      db as never,
    );
    expect(saved.status).toBe(403);
  });

  it("recado do treinador vai para o aluno e mensagem do aluno vai para o treinador", async () => {
    const db = await seededDb();
    db.tables.messages.push(
      {
        id: "m1", student_id: "aluno-1", coach_id: "treinador-1", sender_role: "coach",
        sender_profile_id: "treinador-1", body: "Amanhã reduz o longo.", created_at: recent,
      },
      {
        id: "m2", student_id: "aluno-1", coach_id: "treinador-1", sender_role: "student",
        sender_profile_id: "perfil-aluno-1", body: "Posso trocar o sábado?", created_at: recent,
      },
    );
    const calls: string[] = [];
    const toStudent = await dispatchPushEvent(
      { userId: "treinador-1", role: "coach" }, { type: "mensagem", id: "m1" }, db as never, okFetch(calls) as never, NOW,
    );
    const toCoach = await dispatchPushEvent(
      { userId: "perfil-aluno-1", role: "student" }, { type: "mensagem", id: "m2" }, db as never, okFetch(calls) as never, NOW,
    );
    expect(toStudent.sent).toBe(1);
    expect(toCoach.sent).toBe(1);
    expect(calls).toEqual(["https://push.exemplo.com/aluno", "https://push.exemplo.com/treinador"]);
  });

  it("treino atualizado só aceita o aviso real de edição do treinador", async () => {
    const db = await seededDb();
    db.tables.messages.push(
      {
        id: "m3", student_id: "aluno-1", coach_id: "treinador-1", sender_role: "coach",
        sender_profile_id: "treinador-1",
        body: "Atualizei seu treino de 20/12: Longo · 14 km. Confere em Minha semana.",
        created_at: recent,
      },
      {
        id: "m4", student_id: "aluno-1", coach_id: "treinador-1", sender_role: "coach",
        sender_profile_id: "treinador-1", body: "Recado comum.", created_at: recent,
      },
    );
    const calls: string[] = [];
    const real = await dispatchPushEvent(
      { userId: "treinador-1", role: "coach" }, { type: "treino-atualizado", id: "m3" }, db as never, okFetch(calls) as never, NOW,
    );
    const forged = await dispatchPushEvent(
      { userId: "treinador-1", role: "coach" }, { type: "treino-atualizado", id: "m4" }, db as never, okFetch(calls) as never, NOW,
    );
    expect(real.sent).toBe(1);
    expect(forged.status).toBe(403);
  });

  it("assinatura expirada (410) é removida e não conta como enviada", async () => {
    const db = await seededDb();
    db.tables.messages.push({
      id: "m1", student_id: "aluno-1", coach_id: "treinador-1", sender_role: "coach",
      sender_profile_id: "treinador-1", body: "Recado.", created_at: recent,
    });
    const goneFetch = async () => ({ status: 410, ok: false }) as Response;
    const outcome = await dispatchPushEvent(
      { userId: "treinador-1", role: "coach" }, { type: "mensagem", id: "m1" }, db as never, goneFetch as never, NOW,
    );
    expect(outcome.sent).toBe(0);
    expect(db.tables.push_subscriptions.some((row) => row.profile_id === "perfil-aluno-1")).toBe(false);
    expect(db.tables.push_subscriptions.some((row) => row.profile_id === "treinador-1")).toBe(true);
  });

  it("já paguei e novo aluno avisam o treinador", async () => {
    const db = await seededDb();
    db.tables.coach_notifications.push(
      { id: "n1", coach_id: "treinador-1", student_id: "aluno-1", kind: "pagamento", created_at: recent },
      { id: "n2", coach_id: "treinador-1", student_id: "aluno-1", kind: "novo-aluno", created_at: recent },
    );
    const calls: string[] = [];
    const actor = { userId: "perfil-aluno-1", role: "student" };
    expect((await dispatchPushEvent(actor, { type: "pagamento", id: "n1" }, db as never, okFetch(calls) as never, NOW)).sent).toBe(1);
    expect((await dispatchPushEvent(actor, { type: "novo-aluno" }, db as never, okFetch(calls) as never, NOW)).sent).toBe(1);
    expect(calls).toEqual(["https://push.exemplo.com/treinador", "https://push.exemplo.com/treinador"]);
  });
});

describe("regras puras do disparo", () => {
  it("evento antigo não avisa", () => {
    expect(isRecentEvent(new Date(NOW - 10 * 60_000).toISOString(), NOW)).toBe(true);
    expect(isRecentEvent(new Date(NOW - 60 * 60_000).toISOString(), NOW)).toBe(false);
  });

  it("feedback novo x atualização", () => {
    expect(feedbackIsNew(recent, recent)).toBe(true);
    expect(feedbackIsNew(new Date(NOW - 3600_000).toISOString(), recent)).toBe(false);
  });

  it("separa SQL não executado, chave recusada e falha temporária", () => {
    expect(pushConfigFailure({ code: "PGRST205", message: "Could not find the table 'public.push_config'" }).reason).toBe("sql");
    expect(pushConfigFailure({ code: "42501", message: "permission denied for table push_config" }).reason).toBe("chave");
    expect(pushConfigFailure({ status: 401, message: "Invalid API key" }).reason).toBe("chave");
    expect(pushConfigFailure({ status: 401, message: "Forbidden use of secret API key in browser" }).reason).toBe("chave");
    expect(pushConfigFailure({ message: "fetch failed" }).reason).toBe("conexao");
  });

  it("assinatura precisa de endpoint https e chaves", () => {
    expect(validateSubscription({ endpoint: "https://push.exemplo.com/x", keys: { p256dh: "a", auth: "b" } })).toBeNull();
    expect(validateSubscription({ endpoint: "http://push.exemplo.com/x", keys: { p256dh: "a", auth: "b" } })).not.toBeNull();
    expect(validateSubscription({ endpoint: "https://push.exemplo.com/x" })).not.toBeNull();
  });
});
