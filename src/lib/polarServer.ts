import { createHmac, timingSafeEqual } from "crypto";
import { carriedAvulsaFeedback } from "./avulsaFeedbackServer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dispatchPolarConnectedPush } from "./pushServer";
import { enrichCrossSourceDuplicate, findCrossSourceDuplicate } from "./syncDedupeServer";
import { reconcileSyncedWorkouts } from "./syncReconcileServer";
import { normalizeServerSecret } from "./supabase";
import { isImportableDate, isManualLinkDateValid, saoPauloDateOf } from "./strava";
import {
  createOAuthState,
  studentForProfile,
  verifyOAuthState,
  type StravaStudent,
} from "./stravaServer";
import {
  isPolarSetupMissing,
  isSyncablePolarType,
  matchPolarActivity,
  polarAlertSummary,
  polarConnectedAlertMessage,
  polarConnectedDedupeKey,
  shouldNotifyPolarConnection,
  summarizePolarExercise,
  POLAR_NOT_CONFIGURED_MESSAGE,
  POLAR_SCOPE,
  POLAR_SETUP_MESSAGE,
  type PolarActivitySummary,
  type PolarRawExercise,
} from "./polar";

/**
 * Sincronização Polar (AccessLink) no servidor.
 *
 * OAuth2 conforme a documentação oficial: authorize em
 * flow.polar.com/oauth2/authorization (scope accesslink.read_all),
 * token em polarremote.com/v2/oauth2/token (Basic client_id:secret),
 * registro do usuário em POST /v3/users (member-id = aluno) e
 * exercícios em GET /v3/exercises?samples=true (últimos 30 dias, só
 * os enviados ao Flow depois do registro; rota nunca é pedida).
 * Webhook EXERCISE avisa quando há exercício novo; a conferência ao
 * abrir o app busca os últimos dias como reserva. A API pública do
 * Polar é só leitura (escopos v4 todos :read): não há envio da
 * planilha para o relógio. Tokens só aqui e no banco. Casando com o
 * treino do dia marca FEITO sempre (decisão de Jefferson), sem
 * duplicar feedback manual e sem apagar esforço/dor/comentário.
 * Só resumo: sem mapa/trajeto, sem IA.
 */

const POLAR_AUTHORIZE = "https://flow.polar.com/oauth2/authorization";
const POLAR_TOKEN = "https://polarremote.com/v2/oauth2/token";
const POLAR_API = "https://www.polaraccesslink.com";

export interface PolarConfig {
  clientId: string;
  clientSecret: string;
}

export function polarConfig(): PolarConfig | null {
  const clientId = normalizeServerSecret(process.env.POLAR_CLIENT_ID);
  const clientSecret = normalizeServerSecret(process.env.POLAR_CLIENT_SECRET);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export { createOAuthState, studentForProfile, verifyOAuthState };
export type PolarStudent = StravaStudent;

export function polarAuthorizeUrl(origin: string, config: PolarConfig, state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: `${origin}/api/polar/callback`,
    scope: POLAR_SCOPE,
    state,
  });
  return `${POLAR_AUTHORIZE}?${params}`;
}

function basicAuth(config: PolarConfig): string {
  return `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;
}

// ---- Conexão ----

interface ConnectionRow {
  id: string;
  student_id: string;
  profile_id: string;
  coach_id: string;
  polar_user_id: string;
  access_token: string;
  expires_at: string | null;
  connected_at: string;
  last_sync_at: string | null;
}

async function connectionForStudent(admin: SupabaseClient, studentId: string) {
  const { data, error } = await admin
    .from("polar_connections").select("*").eq("student_id", studentId).maybeSingle();
  return { connection: (data as ConnectionRow | null) || null, error };
}

async function notifyCoachPolarConnected(
  admin: SupabaseClient,
  student: PolarStudent,
  connectedAt: string,
): Promise<void> {
  try {
    const { count } = await admin
      .from("polar_connections")
      .select("student_id", { count: "exact", head: true })
      .eq("coach_id", student.coachId);
    const connectedCount = count && count > 0 ? count : 1;
    const dedupeKey = polarConnectedDedupeKey(student.id, connectedAt);
    const { data: notification, error } = await admin
      .from("coach_notifications")
      .insert({
        coach_id: student.coachId,
        student_id: student.id,
        kind: "polar",
        message: polarConnectedAlertMessage(student.name, connectedCount),
        urgent: false,
        dedupe_key: dedupeKey,
      })
      .select("id")
      .maybeSingle();
    if (error || !notification) return;
    await dispatchPolarConnectedPush(
      {
        coachId: student.coachId,
        studentName: student.name,
        connectedCount,
        notificationId: notification.id,
        dedupeKey,
      },
      admin,
    );
  } catch {
    // Aviso é acompanhamento; conectar não pode falhar por isso.
  }
}

export async function completePolarConnection(
  admin: SupabaseClient,
  config: PolarConfig,
  origin: string,
  profileId: string,
  code: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; studentName: string } | { ok: false; message: string }> {
  const { student } = await studentForProfile(admin, profileId);
  if (!student) return { ok: false, message: "Cadastro de aluno não encontrado para este login." };

  const tokenResponse = await fetchFn(POLAR_TOKEN, {
    method: "POST",
    headers: {
      Authorization: basicAuth(config),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json;charset=UTF-8",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${origin}/api/polar/callback`,
    }).toString(),
  }).catch(() => null);
  if (!tokenResponse?.ok) {
    return { ok: false, message: "O Polar não aceitou a conexão. Toque em Conectar Polar e tente de novo." };
  }
  const tokens = await tokenResponse.json().catch(() => ({})) as {
    access_token?: string; expires_in?: number; x_user_id?: number | string;
  };
  if (!tokens.access_token || tokens.x_user_id == null) {
    return { ok: false, message: "O Polar não devolveu a conta do aluno. Tente conectar de novo." };
  }
  const polarUserId = String(tokens.x_user_id);

  // Registro obrigatório antes de ler qualquer dado (member-id nosso).
  // 409 = já registrado neste cliente (reconexão): segue normal.
  const registerResponse = await fetchFn(`${POLAR_API}/v3/users`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tokens.access_token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ "member-id": student.id }),
  }).catch(() => null);
  if (!registerResponse || (registerResponse.status >= 400 && registerResponse.status !== 409)) {
    return {
      ok: false,
      message: "Faltou aceitar os consentimentos obrigatórios na conta Polar. Confira em account.polar.com e toque em Conectar Polar de novo.",
    };
  }

  const { data: other } = await admin
    .from("polar_connections").select("student_id")
    .eq("polar_user_id", polarUserId).maybeSingle();
  if (other && other.student_id !== student.id) {
    return { ok: false, message: "Esta conta do Polar já está conectada a outro aluno do app." };
  }

  const { connection: existingConnection } = await connectionForStudent(admin, student.id);
  const isNewConnection = shouldNotifyPolarConnection(existingConnection);
  const connectedAt = new Date().toISOString();
  const { error } = await admin.from("polar_connections").upsert({
    student_id: student.id,
    profile_id: student.profileId,
    coach_id: student.coachId,
    polar_user_id: polarUserId,
    access_token: tokens.access_token,
    expires_at: tokens.expires_in
      ? new Date(Date.now() + Number(tokens.expires_in) * 1000).toISOString()
      : null,
    connected_at: connectedAt,
    updated_at: connectedAt,
  }, { onConflict: "student_id" });
  if (error) {
    return { ok: false, message: isPolarSetupMissing(error) ? POLAR_SETUP_MESSAGE : "Não deu para guardar a conexão. Tente de novo." };
  }
  if (isNewConnection) await notifyCoachPolarConnected(admin, student, connectedAt);
  // Webhook de exercícios novos, criado uma vez pelo servidor.
  await ensurePolarWebhook(admin, config, origin, fetchFn).catch(() => undefined);
  return { ok: true, studentName: student.name };
}

/** Desconectar: desregistra no Polar e apaga tokens e resumos guardados. */
export async function disconnectPolar(
  admin: SupabaseClient,
  config: PolarConfig,
  studentId: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const { connection } = await connectionForStudent(admin, studentId);
  if (connection) {
    try {
      await fetchFn(`${POLAR_API}/v3/users/${connection.polar_user_id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${connection.access_token}` },
      });
    } catch {
      // Desregistrar no Polar é o ideal; apagar aqui vale de qualquer jeito.
    }
  }
  await admin.from("polar_activities").delete().eq("student_id", studentId);
  await admin.from("polar_connections").delete().eq("student_id", studentId);
}

// ---- Webhook (EXERCISE) ----

/**
 * Garante o webhook único do cliente apontando para o app. A chave de
 * assinatura só vem na criação: fica guardada no banco, só servidor.
 * Se já existe webhook nosso, confere/ativa; se existe para outro
 * endereço, atualiza (a assinatura antiga continua valendo no Polar,
 * mas sem a chave guardada não dá para conferir — nesse caso o
 * webhook é recriado para nascer com chave conhecida).
 */
export async function ensurePolarWebhook(
  admin: SupabaseClient,
  config: PolarConfig,
  origin: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const url = `${origin}/api/polar/webhook`;
  const headers = {
    Authorization: basicAuth(config),
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const { data: stored } = await admin
    .from("polar_webhook").select("*").eq("id", 1).maybeSingle();
  const listResponse = await fetchFn(`${POLAR_API}/v3/webhooks`, { headers }).catch(() => null);
  const list = listResponse?.ok
    ? ((await listResponse.json().catch(() => ({}))) as { data?: { id: string; url: string; active?: boolean }[] }).data || []
    : [];
  const existing = list[0];
  if (existing && existing.url === url && stored?.signature_secret) {
    if (existing.active === false) {
      await fetchFn(`${POLAR_API}/v3/webhooks/activate`, { method: "POST", headers }).catch(() => null);
    }
    return;
  }
  if (existing) {
    await fetchFn(`${POLAR_API}/v3/webhooks/${existing.id}`, { method: "DELETE", headers }).catch(() => null);
  }
  const createResponse = await fetchFn(`${POLAR_API}/v3/webhooks`, {
    method: "POST",
    headers,
    body: JSON.stringify({ events: ["EXERCISE"], url }),
  }).catch(() => null);
  if (!createResponse?.ok) return;
  const created = (await createResponse.json().catch(() => ({}))) as {
    data?: { id?: string; signature_secret_key?: string };
  };
  if (created.data?.signature_secret_key) {
    await admin.from("polar_webhook").upsert({
      id: 1,
      webhook_id: created.data.id || null,
      url,
      signature_secret: created.data.signature_secret_key,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
  }
}

/** Assinatura HMAC-SHA256 do corpo, como a documentação do Polar pede. */
export function polarWebhookSignatureValid(
  rawBody: string,
  signature: string | null,
  secret: string | null | undefined,
): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const given = signature.trim().toLowerCase();
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export interface PolarWebhookPayload {
  event?: string;
  user_id?: number | string;
  entity_id?: string;
  url?: string;
}

/**
 * Aviso do Polar de exercício novo: busca o exercício com o token do
 * aluno e importa. PING (criação do webhook) só confirma recebimento.
 * Assinatura conferida na rota quando a chave está guardada.
 */
export async function handlePolarWebhook(
  admin: SupabaseClient,
  config: PolarConfig,
  payload: PolarWebhookPayload,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  if (payload.event !== "EXERCISE" || payload.user_id == null || !payload.entity_id) return;
  const { data: connection } = await admin
    .from("polar_connections").select("*")
    .eq("polar_user_id", String(payload.user_id)).maybeSingle();
  if (!connection) return;
  const student = await studentForConnection(admin, connection as ConnectionRow);
  if (!student) return;
  const exercise = await fetchPolarExercise(
    connection as ConnectionRow, String(payload.entity_id), fetchFn,
  );
  if (!exercise) return;
  const summary = summarizePolarExercise(exercise);
  if (!summary) return;
  await importPolarActivity(
    admin, student, saoPauloDateOf((connection as ConnectionRow).connected_at), summary,
  );
  await admin.from("polar_connections")
    .update({ last_sync_at: new Date().toISOString() })
    .eq("id", (connection as ConnectionRow).id);
  void config;
}

async function studentForConnection(
  admin: SupabaseClient,
  connection: ConnectionRow,
): Promise<PolarStudent | null> {
  const { data: studentRow } = await admin
    .from("students").select("id, profile_id, coach_id, full_name, level, paused_at")
    .eq("id", connection.student_id).maybeSingle();
  if (!studentRow) return null;
  return {
    id: studentRow.id, profileId: studentRow.profile_id, coachId: studentRow.coach_id,
    name: studentRow.full_name, level: studentRow.level || "", pausedAt: studentRow.paused_at,
  };
}

async function fetchPolarExercise(
  connection: ConnectionRow,
  exerciseId: string,
  fetchFn: typeof fetch,
): Promise<PolarRawExercise | null> {
  const response = await fetchFn(
    `${POLAR_API}/v3/exercises/${encodeURIComponent(exerciseId)}?samples=true`,
    { headers: { Authorization: `Bearer ${connection.access_token}`, Accept: "application/json" } },
  ).catch(() => null);
  if (!response?.ok) return null;
  return await response.json().catch(() => null) as PolarRawExercise | null;
}

// ---- Importação e casamento ----

async function plannedWorkoutsForMatch(
  admin: SupabaseClient,
  studentId: string,
  localDate: string,
) {
  const { data: workoutRows } = await admin
    .from("workouts")
    .select("id, scheduled_on, weekday, planned_km, status, training_cycles!inner(status)")
    .eq("student_id", studentId)
    .eq("scheduled_on", localDate)
    .eq("training_cycles.status", "published");
  const workoutIds = (workoutRows || []).map((row) => row.id);
  const { data: feedbackRows } = workoutIds.length
    ? await admin.from("workout_feedback").select("workout_id").in("workout_id", workoutIds)
    : { data: [] as { workout_id: string }[] };
  const withFeedback = new Set((feedbackRows || []).map((row) => row.workout_id));
  return (workoutRows || []).map((row) => ({
    id: row.id, scheduledOn: row.scheduled_on, weekday: row.weekday,
    plannedKm: Number(row.planned_km || 0),
    status: row.status, hasFeedback: withFeedback.has(row.id),
  }));
}

async function applyPolarMatch(
  admin: SupabaseClient,
  student: PolarStudent,
  summary: PolarActivitySummary,
  outcome: { kind: "feito" | "ja-registrado"; workoutId: string },
  carried?: { effort?: number; pain?: string; comment?: string },
) {
  const { workoutId } = outcome;
  if (outcome.kind === "feito") {
    await admin.from("workout_feedback").upsert({
      workout_id: workoutId,
      student_id: student.id,
      status: "done",
      actual_km: summary.distanceKm,
      duration_minutes: Math.round((summary.durationSeconds / 60) * 100) / 100,
      avg_pace_seconds: summary.avgPaceSeconds ?? null,
      avg_heart_rate: summary.avgHeartRate ?? null,
      source: "polar",
      polar_activity_id: summary.polarActivityId,
      effort: carried?.effort ?? null,
      pain: carried?.pain ?? null,
      comment: carried?.comment ?? null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "workout_id", ignoreDuplicates: true });
    await admin.from("workouts").update({ status: "done", updated_at: new Date().toISOString() })
      .eq("id", workoutId);
    await admin.from("coach_notifications").insert({
      coach_id: student.coachId,
      student_id: student.id,
      kind: "polar",
      message: `❤️ Treino sincronizado do Polar: ${student.name} fez ${polarAlertSummary({ distanceKm: summary.distanceKm, movingTimeSeconds: summary.durationSeconds, avgPaceSeconds: summary.avgPaceSeconds })} e o treino do dia foi marcado como feito. Confira os dados do Polar em Treinos do aluno.`,
      urgent: false,
      dedupe_key: `polar-${summary.polarActivityId}`,
    });
    return;
  }
  const { data: feedback } = await admin
    .from("workout_feedback")
    .select("id, status, actual_km, avg_pace_seconds, avg_heart_rate, polar_activity_id, duration_minutes, effort, pain, comment")
    .eq("workout_id", workoutId).maybeSingle();
  // "Já registrado" sem registro de verdade não deixa o treino
  // pendente: casou com o treino do dia, marca feito sempre.
  if (!feedback || feedback.status === "pending") {
    await applyPolarMatch(admin, student, summary, { kind: "feito", workoutId }, {
      effort: carried?.effort ?? feedback?.effort ?? undefined,
      pain: carried?.pain ?? feedback?.pain ?? undefined,
      comment: carried?.comment ?? feedback?.comment ?? undefined,
    });
    if (feedback) {
      await admin.from("workout_feedback")
        .update({ status: "done", updated_at: new Date().toISOString() })
        .eq("id", feedback.id);
    }
    return;
  }
  const fill: Record<string, unknown> = {};
  if (feedback.actual_km == null) fill.actual_km = summary.distanceKm;
  if (feedback.avg_pace_seconds == null && summary.avgPaceSeconds) {
    fill.avg_pace_seconds = summary.avgPaceSeconds;
  }
  if (feedback.avg_heart_rate == null && summary.avgHeartRate) {
    fill.avg_heart_rate = summary.avgHeartRate;
  }
  if (feedback.duration_minutes == null && summary.durationSeconds) {
    fill.duration_minutes = Math.round((summary.durationSeconds / 60) * 100) / 100;
  }
  if (feedback.polar_activity_id == null) fill.polar_activity_id = summary.polarActivityId;
  if (feedback.effort == null && carried?.effort) fill.effort = carried.effort;
  if (!feedback.pain && carried?.pain) fill.pain = carried.pain;
  if (!feedback.comment && carried?.comment) fill.comment = carried.comment;
  if (Object.keys(fill).length) {
    await admin.from("workout_feedback").update(fill).eq("id", feedback.id);
  }
}

async function rematchStandaloneActivity(
  admin: SupabaseClient,
  student: PolarStudent,
  activityRowId: string,
  summary: PolarActivitySummary,
): Promise<"feito" | "ja-registrado" | null> {
  const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
  const outcome = matchPolarActivity(summary, planned);
  if (outcome.kind === "avulso") return null;
  const { error } = await admin.from("polar_activities").update({
    workout_id: outcome.workoutId, match_kind: outcome.kind,
    updated_at: new Date().toISOString(),
  }).eq("id", activityRowId).eq("match_kind", "avulso");
  if (error) return null;
  await applyPolarMatch(admin, student, summary, outcome, await carriedAvulsaFeedback(admin, "polar", activityRowId));
  return outcome.kind;
}

export async function importPolarActivity(
  admin: SupabaseClient,
  student: PolarStudent,
  connectedLocalDate: string,
  summary: PolarActivitySummary,
): Promise<"feito" | "avulso" | "ja-registrado" | "ignorado"> {
  if (!isSyncablePolarType(summary.activityType, summary.activityType, student.level)) return "ignorado";
  if (!isImportableDate(summary.localDate, connectedLocalDate)) return "ignorado";

  const { data: existing } = await admin
    .from("polar_activities").select("id, match_kind, workout_id, splits")
    .eq("polar_activity_id", summary.polarActivityId).maybeSingle();
  if (existing) {
    await admin.from("polar_activities").update({
      distance_km: summary.distanceKm,
      duration_seconds: summary.durationSeconds,
      avg_pace_seconds: summary.avgPaceSeconds ?? null,
      avg_heart_rate: summary.avgHeartRate ?? null,
      ...(summary.splits?.length ? { splits: summary.splits } : {}),
      updated_at: new Date().toISOString(),
    }).eq("id", existing.id);
    if (existing.match_kind === "avulso") {
      const rematched = await rematchStandaloneActivity(admin, student, existing.id, summary);
      if (rematched) return rematched;
    }
    if ((existing as { workout_id?: string | null }).workout_id) {
      const fixed = await reconcileSyncedWorkouts(admin, [student.id]);
      if (fixed > 0) return "feito";
    }
    return "ignorado";
  }

  // Mesma corrida já veio pelo Strava/Garmin: conta uma vez só.
  const fingerprint = {
    startedAt: summary.startedAt, distanceKm: summary.distanceKm,
    durationSeconds: summary.durationSeconds,
    avgHeartRate: summary.avgHeartRate, splitsCount: summary.splits?.length,
  };
  const duplicate = await findCrossSourceDuplicate(admin, student.id, ["strava", "garmin"], fingerprint);
  if (duplicate) {
    if (duplicate.matchKind === "excluido") return "ja-registrado";
    const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
    const outcome = matchPolarActivity(summary, planned);
    const workoutId = duplicate.workoutId
      || (outcome.kind === "avulso" ? null : outcome.workoutId);
    await enrichCrossSourceDuplicate(
      admin, duplicate, { ...fingerprint, splits: summary.splits }, workoutId,
    );
    if (workoutId) {
      const kind = duplicate.workoutId || outcome.kind === "ja-registrado"
        ? "ja-registrado" as const : "feito" as const;
      await applyPolarMatch(admin, student, summary, { kind, workoutId });
      return kind;
    }
    return "ja-registrado";
  }

  const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
  const outcome = matchPolarActivity(summary, planned);
  const { error: insertError } = await admin.from("polar_activities").insert({
    student_id: student.id,
    polar_activity_id: summary.polarActivityId,
    workout_id: outcome.kind === "avulso" ? null : outcome.workoutId,
    activity_type: summary.activityType,
    started_at: summary.startedAt,
    local_date: summary.localDate,
    distance_km: summary.distanceKm,
    duration_seconds: summary.durationSeconds,
    avg_pace_seconds: summary.avgPaceSeconds ?? null,
    avg_heart_rate: summary.avgHeartRate ?? null,
    splits: summary.splits?.length ? summary.splits : null,
    match_kind: outcome.kind,
  });
  if (insertError) return "ignorado";
  if (outcome.kind !== "avulso") await applyPolarMatch(admin, student, summary, outcome);
  return outcome.kind;
}

/**
 * Conferência ao abrir o app / Buscar últimos 7 dias: lista os
 * exercícios recentes do AccessLink (só os enviados ao Flow depois
 * do registro) e importa os que faltam, recasa avulsas e corrige
 * treino preso em pendente. Reserva do webhook, sem duplicar.
 */
export async function syncPolarRecent(
  admin: SupabaseClient,
  config: PolarConfig,
  student: PolarStudent,
  origin: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ matched: number; imported: number }> {
  const { connection } = await connectionForStudent(admin, student.id);
  if (!connection) return { matched: 0, imported: 0 };
  await ensurePolarWebhook(admin, config, origin, fetchFn).catch(() => undefined);
  const response = await fetchFn(`${POLAR_API}/v3/exercises?samples=true`, {
    headers: { Authorization: `Bearer ${connection.access_token}`, Accept: "application/json" },
  }).catch(() => null);
  let matched = 0;
  let imported = 0;
  if (response?.ok) {
    const exercises = await response.json().catch(() => []) as PolarRawExercise[];
    const connectedLocalDate = saoPauloDateOf(connection.connected_at);
    for (const exercise of Array.isArray(exercises) ? exercises : []) {
      const summary = summarizePolarExercise(exercise);
      if (!summary) continue;
      const result = await importPolarActivity(admin, student, connectedLocalDate, summary);
      if (result === "feito") { matched += 1; imported += 1; }
      else if (result === "avulso" || result === "ja-registrado") imported += 1;
    }
    await admin.from("polar_connections")
      .update({ last_sync_at: new Date().toISOString() })
      .eq("id", connection.id);
  }
  // Avulsa guardada com planilha publicada depois + pendente preso.
  const { data: rows } = await admin
    .from("polar_activities")
    .select("id, polar_activity_id, activity_type, started_at, local_date, distance_km, duration_seconds, avg_pace_seconds, avg_heart_rate")
    .eq("student_id", student.id)
    .eq("match_kind", "avulso")
    .order("local_date", { ascending: false })
    .limit(30);
  for (const row of rows || []) {
    const rematched = await rematchStandaloneActivity(admin, student, row.id, {
      polarActivityId: String(row.polar_activity_id),
      activityType: row.activity_type,
      startedAt: row.started_at,
      localDate: String(row.local_date).slice(0, 10),
      distanceKm: Number(row.distance_km || 0),
      durationSeconds: Number(row.duration_seconds || 0),
      avgPaceSeconds: row.avg_pace_seconds ?? undefined,
      avgHeartRate: row.avg_heart_rate != null ? Number(row.avg_heart_rate) : undefined,
    });
    if (rematched === "feito") matched += 1;
  }
  matched += await reconcileSyncedWorkouts(admin, [student.id]);
  return { matched, imported };
}

/** Vínculo manual de atividade avulsa a treino pendente da planilha. */
export async function linkPolarActivityToWorkout(
  admin: SupabaseClient,
  student: PolarStudent,
  activityRowId: string,
  workoutId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data: activity } = await admin
    .from("polar_activities")
    .select("id, polar_activity_id, activity_type, started_at, local_date, distance_km, duration_seconds, avg_pace_seconds, avg_heart_rate, match_kind")
    .eq("id", activityRowId)
    .eq("student_id", student.id)
    .maybeSingle();
  if (!activity) return { ok: false, message: "Atividade do Polar não encontrada." };
  if (activity.match_kind !== "avulso" && activity.match_kind !== "excluido") {
    return { ok: false, message: "Essa atividade já está vinculada a um treino da planilha." };
  }
  const { data: workout } = await admin
    .from("workouts")
    .select("id, scheduled_on, training_cycles!inner(status)")
    .eq("id", workoutId)
    .eq("student_id", student.id)
    .eq("training_cycles.status", "published")
    .maybeSingle();
  if (!workout) return { ok: false, message: "Treino da planilha não encontrado." };
  if (!isManualLinkDateValid(String(activity.local_date).slice(0, 10), workout.scheduled_on)) {
    return { ok: false, message: "Essa corrida só pode vincular a treino do mesmo dia ou de dia passado recente — treino futuro não recebe atividade de hoje. Ela continua avulsa na evolução, fora do ranking." };
  }
  const { data: feedback } = await admin
    .from("workout_feedback").select("id").eq("workout_id", workoutId).maybeSingle();
  if (feedback) {
    return { ok: false, message: "Esse treino já tem registro. Escolha um treino ainda pendente para vincular." };
  }
  const { error } = await admin.from("polar_activities").update({
    workout_id: workoutId, match_kind: "feito", updated_at: new Date().toISOString(),
  }).eq("id", activity.id).in("match_kind", ["avulso", "excluido"]);
  if (error) return { ok: false, message: "Não deu para vincular agora. Tente de novo." };
  await applyPolarMatch(admin, student, {
    polarActivityId: String(activity.polar_activity_id),
    activityType: activity.activity_type,
    startedAt: activity.started_at,
    localDate: String(activity.local_date).slice(0, 10),
    distanceKm: Number(activity.distance_km || 0),
    durationSeconds: Number(activity.duration_seconds || 0),
    avgPaceSeconds: activity.avg_pace_seconds ?? undefined,
    avgHeartRate: activity.avg_heart_rate != null ? Number(activity.avg_heart_rate) : undefined,
  }, { kind: "feito", workoutId }, await carriedAvulsaFeedback(admin, "polar", activity.id));
  return { ok: true };
}

// ---- Estado para a tela ----

export interface PolarStatus {
  configured: boolean;
  setupMissing?: boolean;
  message?: string;
  connected: boolean;
  connectedAt?: string;
  lastSyncAt?: string | null;
  activities: {
    id: string;
    localDate: string;
    activityType: string;
    distanceKm: number;
    avgPaceSeconds?: number;
    avgHeartRate?: number;
    matchKind: string;
    workoutId?: string;
    workoutScheduledOn?: string;
    effort?: number;
    pain?: string;
    comment?: string;
  }[];
}

export async function polarStatusForStudent(
  admin: SupabaseClient | null,
  studentId: string,
): Promise<PolarStatus> {
  if (!admin || !polarConfig()) {
    return { configured: false, connected: false, activities: [], message: POLAR_NOT_CONFIGURED_MESSAGE };
  }
  const { connection, error } = await connectionForStudent(admin, studentId);
  if (error && isPolarSetupMissing(error)) {
    return { configured: false, setupMissing: true, connected: false, activities: [], message: POLAR_SETUP_MESSAGE };
  }
  const withFeedback = await admin
    .from("polar_activities")
    .select("id, local_date, activity_type, distance_km, avg_pace_seconds, avg_heart_rate, match_kind, workout_id, effort, pain, comment")
    .eq("student_id", studentId)
    .order("local_date", { ascending: false })
    .limit(30);
  const rows = withFeedback.error
    ? (await admin
      .from("polar_activities")
      .select("id, local_date, activity_type, distance_km, avg_pace_seconds, avg_heart_rate, match_kind, workout_id")
      .eq("student_id", studentId)
      .order("local_date", { ascending: false })
      .limit(30)).data
    : withFeedback.data;
  const linkedWorkoutIds = [...new Set(((rows || []) as Record<string, any>[])
    .map((row) => row.workout_id).filter(Boolean))];
  const workoutDates = new Map<string, string>();
  if (linkedWorkoutIds.length) {
    const { data: linkedWorkouts } = await admin
      .from("workouts").select("id, scheduled_on").in("id", linkedWorkoutIds);
    for (const workout of linkedWorkouts || []) {
      if (workout.scheduled_on) workoutDates.set(workout.id, String(workout.scheduled_on).slice(0, 10));
    }
  }
  return {
    configured: true,
    connected: Boolean(connection),
    connectedAt: connection?.connected_at,
    lastSyncAt: connection?.last_sync_at,
    activities: ((rows || []) as Record<string, any>[]).map((row) => ({
      id: row.id, localDate: row.local_date, activityType: row.activity_type,
      distanceKm: Number(row.distance_km || 0),
      avgPaceSeconds: row.avg_pace_seconds ?? undefined,
      avgHeartRate: row.avg_heart_rate != null ? Number(row.avg_heart_rate) : undefined,
      matchKind: row.match_kind, workoutId: row.workout_id || undefined,
      workoutScheduledOn: row.workout_id ? workoutDates.get(row.workout_id) : undefined,
      effort: row.effort ?? undefined, pain: row.pain || undefined,
      comment: row.comment || undefined,
    })),
  };
}
