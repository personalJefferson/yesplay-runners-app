import { createHash, randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dispatchGarminConnectedPush } from "./pushServer";
import { getSupabaseAdminClient, normalizeServerSecret } from "./supabase";
import { isImportableDate, saoPauloDateOf } from "./strava";
import {
  createOAuthState,
  studentForProfile,
  verifyOAuthState,
  type StravaStudent,
} from "./stravaServer";
import {
  garminAlertSummary,
  garminConnectedAlertMessage,
  garminConnectedDedupeKey,
  garminPermissionGranted,
  isGarminSetupMissing,
  normalizeGarminPermissions,
  isSyncableGarminType,
  matchGarminActivity,
  shouldNotifyGarminConnection,
  summarizeGarminActivity,
  summarizeGarminDetail,
  GARMIN_NOT_CONFIGURED_MESSAGE,
  GARMIN_SETUP_MESSAGE,
  type GarminActivitySummary,
  type GarminRawDetail,
} from "./garmin";

/**
 * Sincronização Garmin Connect no servidor (Activity API, Starter).
 *
 * OAuth 2.0 com PKCE conforme a especificação oficial da Garmin:
 * authorize em connect.garmin.com/oauth2Confirm, token/refresh em
 * connectapi.garmin.com/di-oauth2-service/oauth/token, user id e
 * permissões em apis.garmin.com/wellness-api/rest/user/*. Starter é
 * push: atividade nova chega no webhook configurado nas API Tools
 * (activities + activityDetails para as parciais), sem histórico e
 * sem busca de reserva. Tokens só aqui e no banco. Casando com o
 * treino do dia marca FEITO sempre (decisão de Jefferson), sem
 * duplicar feedback manual e sem apagar esforço/dor/comentário.
 * Só resumo: sem mapa/trajeto, sem IA.
 */

const GARMIN_AUTHORIZE = "https://connect.garmin.com/oauth2Confirm";
const GARMIN_TOKEN = "https://connectapi.garmin.com/di-oauth2-service/oauth/token";
const GARMIN_API = "https://apis.garmin.com/wellness-api/rest";

export interface GarminConfig {
  clientId: string;
  clientSecret: string;
}

export function garminConfig(): GarminConfig | null {
  const clientId = normalizeServerSecret(process.env.GARMIN_CLIENT_ID);
  const clientSecret = normalizeServerSecret(process.env.GARMIN_CLIENT_SECRET);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export { createOAuthState, studentForProfile, verifyOAuthState };
export type GarminStudent = StravaStudent;

// ---- PKCE ----

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function garminAuthorizeUrl(
  origin: string,
  config: GarminConfig,
  state: string,
  challenge: string,
): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    code_challenge: challenge,
    code_challenge_method: "S256",
    redirect_uri: `${origin}/api/garmin/callback`,
    state,
  });
  return `${GARMIN_AUTHORIZE}?${params}`;
}

// ---- Conexão ----

interface ConnectionRow {
  id: string;
  student_id: string;
  profile_id: string;
  coach_id: string;
  garmin_user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  permissions: string;
  connected_at: string;
  last_sync_at: string | null;
}

async function connectionForStudent(admin: SupabaseClient, studentId: string) {
  const { data, error } = await admin
    .from("garmin_connections").select("*").eq("student_id", studentId).maybeSingle();
  return { connection: (data as ConnectionRow | null) || null, error };
}

interface GarminTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

async function garminTokenRequest(
  config: GarminConfig,
  params: Record<string, string>,
  fetchFn: typeof fetch,
): Promise<GarminTokens | null> {
  const response = await fetchFn(GARMIN_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...params,
    }).toString(),
  });
  if (!response.ok) return null;
  const data = await response.json() as Partial<GarminTokens>;
  if (!data.access_token || !data.refresh_token) return null;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: Number(data.expires_in || 86400),
  };
}

/** Access token válido, renovando (refresh rotaciona) quando preciso. */
async function freshAccessToken(
  admin: SupabaseClient,
  config: GarminConfig,
  connection: ConnectionRow,
  fetchFn: typeof fetch,
): Promise<string | null> {
  if (new Date(connection.expires_at).getTime() > Date.now() + 600_000) {
    return connection.access_token;
  }
  const tokens = await garminTokenRequest(config, {
    grant_type: "refresh_token",
    refresh_token: connection.refresh_token,
  }, fetchFn);
  if (!tokens) return null;
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
  await admin.from("garmin_connections").update({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  }).eq("id", connection.id);
  connection.access_token = tokens.access_token;
  connection.refresh_token = tokens.refresh_token;
  connection.expires_at = expiresAt;
  return tokens.access_token;
}

async function notifyCoachGarminConnected(
  admin: SupabaseClient,
  student: GarminStudent,
  connectedAt: string,
): Promise<void> {
  try {
    const { count } = await admin
      .from("garmin_connections")
      .select("student_id", { count: "exact", head: true })
      .eq("coach_id", student.coachId);
    const connectedCount = count && count > 0 ? count : 1;
    const dedupeKey = garminConnectedDedupeKey(student.id, connectedAt);
    const { data: notification, error } = await admin
      .from("coach_notifications")
      .insert({
        coach_id: student.coachId,
        student_id: student.id,
        kind: "garmin",
        message: garminConnectedAlertMessage(student.name, connectedCount),
        urgent: false,
        dedupe_key: dedupeKey,
      })
      .select("id")
      .maybeSingle();
    if (error || !notification) return;
    await dispatchGarminConnectedPush(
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

export async function completeGarminConnection(
  admin: SupabaseClient,
  config: GarminConfig,
  origin: string,
  profileId: string,
  code: string,
  codeVerifier: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; studentName: string } | { ok: false; message: string }> {
  const { student } = await studentForProfile(admin, profileId);
  if (!student) return { ok: false, message: "Cadastro de aluno não encontrado para este login." };

  const tokens = await garminTokenRequest(config, {
    grant_type: "authorization_code",
    code,
    code_verifier: codeVerifier,
    redirect_uri: `${origin}/api/garmin/callback`,
  }, fetchFn);
  if (!tokens) {
    return { ok: false, message: "O Garmin não aceitou a conexão. Toque em Conectar Garmin e tente de novo." };
  }
  const headers = { Authorization: `Bearer ${tokens.access_token}` };
  const idResponse = await fetchFn(`${GARMIN_API}/user/id`, { headers });
  if (!idResponse.ok) {
    return { ok: false, message: "O Garmin não devolveu a conta do aluno. Tente conectar de novo." };
  }
  const { userId } = await idResponse.json() as { userId?: string };
  if (!userId) return { ok: false, message: "O Garmin não devolveu a conta do aluno. Tente conectar de novo." };
  // A permissão recém-autorizada pode demorar um instante a propagar, e a
  // resposta atual vem como { permissions: [...] } (Start Guide 1.2.0+).
  // Consulta de novo algumas vezes antes de desistir — sem afrouxar a
  // exigência: só conecta com ACTIVITY_EXPORT confirmado pela Garmin.
  let permissions: string[] = [];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, attempt * 900));
    try {
      const permissionsResponse = await fetchFn(`${GARMIN_API}/user/permissions`, { headers });
      if (permissionsResponse.ok) {
        permissions = normalizeGarminPermissions(await permissionsResponse.json() as unknown);
      }
    } catch {
      // Falha de rede na consulta: tenta de novo na próxima volta.
    }
    if (garminPermissionGranted(permissions)) break;
  }
  if (!garminPermissionGranted(permissions)) {
    return {
      ok: false,
      message: "Faltou autorizar o compartilhamento de atividades na tela do Garmin. Toque em Conectar Garmin de novo e deixe a permissão de atividades marcada.",
    };
  }

  const { data: other } = await admin
    .from("garmin_connections").select("student_id")
    .eq("garmin_user_id", userId).maybeSingle();
  if (other && other.student_id !== student.id) {
    return { ok: false, message: "Esta conta do Garmin já está conectada a outro aluno do app." };
  }

  const { connection: existingConnection } = await connectionForStudent(admin, student.id);
  const isNewConnection = shouldNotifyGarminConnection(existingConnection);
  const connectedAt = new Date().toISOString();
  const { error } = await admin.from("garmin_connections").upsert({
    student_id: student.id,
    profile_id: student.profileId,
    coach_id: student.coachId,
    garmin_user_id: userId,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
    permissions: permissions.join(","),
    connected_at: connectedAt,
    updated_at: connectedAt,
  }, { onConflict: "student_id" });
  if (error) {
    return { ok: false, message: isGarminSetupMissing(error) ? GARMIN_SETUP_MESSAGE : "Não deu para guardar a conexão. Tente de novo." };
  }
  if (isNewConnection) await notifyCoachGarminConnected(admin, student, connectedAt);
  return { ok: true, studentName: student.name };
}

/** Desconectar: revoga no Garmin e apaga tokens e resumos guardados. */
export async function disconnectGarmin(
  admin: SupabaseClient,
  config: GarminConfig,
  studentId: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const { connection } = await connectionForStudent(admin, studentId);
  if (connection) {
    try {
      const token = await freshAccessToken(admin, config, connection, fetchFn);
      if (token) {
        await fetchFn(`${GARMIN_API}/user/registration`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {
      // Revogar no Garmin é o ideal; apagar aqui vale de qualquer jeito.
    }
  }
  await admin.from("garmin_activities").delete().eq("student_id", studentId);
  await admin.from("garmin_connections").delete().eq("student_id", studentId);
}

/** Revogação vinda do Garmin: apaga tokens e resumos do aluno. */
export async function removeGarminConnectionByUserId(
  admin: SupabaseClient,
  garminUserId: string,
): Promise<void> {
  const { data: connection } = await admin
    .from("garmin_connections").select("student_id")
    .eq("garmin_user_id", garminUserId).maybeSingle();
  if (!connection) return;
  await admin.from("garmin_activities").delete().eq("student_id", connection.student_id);
  await admin.from("garmin_connections").delete().eq("student_id", connection.student_id);
}

// ---- Importação e casamento (push) ----

async function plannedWorkoutsForMatch(
  admin: SupabaseClient,
  studentId: string,
  localDate: string,
) {
  const { data: workoutRows } = await admin
    .from("workouts")
    .select("id, scheduled_on, weekday, planned_km, status, training_cycles!inner(status)")
    .eq("student_id", studentId)
    .or(`scheduled_on.eq.${localDate},scheduled_on.is.null`)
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

async function applyGarminMatch(
  admin: SupabaseClient,
  student: GarminStudent,
  summary: GarminActivitySummary,
  outcome: { kind: "feito" | "ja-registrado"; workoutId: string },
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
      source: "garmin",
      garmin_activity_id: summary.garminActivityId,
      updated_at: new Date().toISOString(),
    }, { onConflict: "workout_id", ignoreDuplicates: true });
    await admin.from("workouts").update({ status: "done", updated_at: new Date().toISOString() })
      .eq("id", workoutId);
    await admin.from("coach_notifications").insert({
      coach_id: student.coachId,
      student_id: student.id,
      kind: "garmin",
      message: `⌚ Treino sincronizado do Garmin: ${student.name} fez ${garminAlertSummary({ distanceKm: summary.distanceKm, movingTimeSeconds: summary.durationSeconds, avgPaceSeconds: summary.avgPaceSeconds })} e o treino do dia foi marcado como feito. Confira os dados do Garmin em Treinos do aluno.`,
      urgent: false,
      dedupe_key: `garmin-${summary.garminActivityId}`,
    });
    return;
  }
  const { data: feedback } = await admin
    .from("workout_feedback")
    .select("id, actual_km, avg_pace_seconds, avg_heart_rate, garmin_activity_id, duration_minutes")
    .eq("workout_id", workoutId).maybeSingle();
  if (!feedback) return;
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
  if (feedback.garmin_activity_id == null) fill.garmin_activity_id = summary.garminActivityId;
  if (Object.keys(fill).length) {
    await admin.from("workout_feedback").update(fill).eq("id", feedback.id);
  }
}

async function rematchStandaloneActivity(
  admin: SupabaseClient,
  student: GarminStudent,
  activityRowId: string,
  summary: GarminActivitySummary,
): Promise<"feito" | "ja-registrado" | null> {
  const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
  const outcome = matchGarminActivity(summary, planned);
  if (outcome.kind === "avulso") return null;
  const { error } = await admin.from("garmin_activities").update({
    workout_id: outcome.workoutId, match_kind: outcome.kind,
    updated_at: new Date().toISOString(),
  }).eq("id", activityRowId).eq("match_kind", "avulso");
  if (error) return null;
  await applyGarminMatch(admin, student, summary, outcome);
  return outcome.kind;
}

export async function importGarminActivity(
  admin: SupabaseClient,
  student: GarminStudent,
  connectedLocalDate: string,
  summary: GarminActivitySummary,
): Promise<"feito" | "avulso" | "ja-registrado" | "ignorado"> {
  if (!isSyncableGarminType(summary.activityType, student.level)) return "ignorado";
  if (!isImportableDate(summary.localDate, connectedLocalDate)) return "ignorado";

  const { data: existing } = await admin
    .from("garmin_activities").select("id, match_kind, splits")
    .eq("garmin_activity_id", summary.garminActivityId).maybeSingle();
  if (existing) {
    // Push repetido (resumo + detalhe, ou retry da Garmin): atualiza o
    // resumo e completa as parciais, sem duplicar nem mexer em
    // esforço/dor. Atividade de treino excluído nunca recasa sozinha.
    await admin.from("garmin_activities").update({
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
    return "ignorado";
  }

  const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
  const outcome = matchGarminActivity(summary, planned);
  const { error: insertError } = await admin.from("garmin_activities").insert({
    student_id: student.id,
    garmin_activity_id: summary.garminActivityId,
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
  if (insertError) return "ignorado"; // push repetido em paralelo: o outro já importou
  if (outcome.kind !== "avulso") await applyGarminMatch(admin, student, summary, outcome);
  return outcome.kind;
}

/** Recasa avulsas guardadas (planilha publicada depois do treino). */
export async function rematchGarminStandalone(
  admin: SupabaseClient,
  student: GarminStudent,
): Promise<{ matched: number }> {
  const { data: rows } = await admin
    .from("garmin_activities")
    .select("id, garmin_activity_id, activity_type, started_at, local_date, distance_km, duration_seconds, avg_pace_seconds, avg_heart_rate")
    .eq("student_id", student.id)
    .eq("match_kind", "avulso")
    .order("local_date", { ascending: false })
    .limit(30);
  let matched = 0;
  for (const row of rows || []) {
    const rematched = await rematchStandaloneActivity(admin, student, row.id, {
      garminActivityId: String(row.garmin_activity_id),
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
  return { matched };
}

/** Vínculo manual de atividade avulsa a treino pendente da planilha. */
export async function linkGarminActivityToWorkout(
  admin: SupabaseClient,
  student: GarminStudent,
  activityRowId: string,
  workoutId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data: activity } = await admin
    .from("garmin_activities")
    .select("id, garmin_activity_id, activity_type, started_at, local_date, distance_km, duration_seconds, avg_pace_seconds, avg_heart_rate, match_kind")
    .eq("id", activityRowId)
    .eq("student_id", student.id)
    .maybeSingle();
  if (!activity) return { ok: false, message: "Atividade do Garmin não encontrada." };
  if (activity.match_kind !== "avulso" && activity.match_kind !== "excluido") {
    return { ok: false, message: "Essa atividade já está vinculada a um treino da planilha." };
  }
  const { data: workout } = await admin
    .from("workouts")
    .select("id, training_cycles!inner(status)")
    .eq("id", workoutId)
    .eq("student_id", student.id)
    .eq("training_cycles.status", "published")
    .maybeSingle();
  if (!workout) return { ok: false, message: "Treino da planilha não encontrado." };
  const { data: feedback } = await admin
    .from("workout_feedback").select("id").eq("workout_id", workoutId).maybeSingle();
  if (feedback) {
    return { ok: false, message: "Esse treino já tem registro. Escolha um treino ainda pendente para vincular." };
  }
  const { error } = await admin.from("garmin_activities").update({
    workout_id: workoutId, match_kind: "feito", updated_at: new Date().toISOString(),
  }).eq("id", activity.id).in("match_kind", ["avulso", "excluido"]);
  if (error) return { ok: false, message: "Não deu para vincular agora. Tente de novo." };
  await applyGarminMatch(admin, student, {
    garminActivityId: String(activity.garmin_activity_id),
    activityType: activity.activity_type,
    startedAt: activity.started_at,
    localDate: String(activity.local_date).slice(0, 10),
    distanceKm: Number(activity.distance_km || 0),
    durationSeconds: Number(activity.duration_seconds || 0),
    avgPaceSeconds: activity.avg_pace_seconds ?? undefined,
    avgHeartRate: activity.avg_heart_rate != null ? Number(activity.avg_heart_rate) : undefined,
  }, { kind: "feito", workoutId });
  return { ok: true };
}

// ---- Webhook (push da Garmin) ----

export interface GarminPushBody {
  activities?: (Record<string, unknown> & { userId?: string })[];
  activityDetails?: (GarminRawDetail & { userId?: string })[];
  manuallyUpdatedActivities?: (Record<string, unknown> & { userId?: string })[];
  deregistrations?: { userId?: string }[];
  userPermissionsChange?: { userId?: string; permissions?: string[] }[];
}

async function studentForGarminUser(admin: SupabaseClient, garminUserId: string) {
  const { data: connection } = await admin
    .from("garmin_connections").select("*")
    .eq("garmin_user_id", garminUserId).maybeSingle();
  if (!connection) return null;
  const { data: studentRow } = await admin
    .from("students").select("id, profile_id, coach_id, full_name, level, paused_at")
    .eq("id", connection.student_id).maybeSingle();
  if (!studentRow) return null;
  const student: GarminStudent = {
    id: studentRow.id, profileId: studentRow.profile_id, coachId: studentRow.coach_id,
    name: studentRow.full_name, level: studentRow.level || "", pausedAt: studentRow.paused_at,
  };
  return { connection: connection as ConnectionRow, student };
}

export async function handleGarminPush(
  admin: SupabaseClient,
  body: GarminPushBody,
): Promise<void> {
  for (const item of body.deregistrations || []) {
    if (item.userId) await removeGarminConnectionByUserId(admin, item.userId);
  }
  for (const item of body.userPermissionsChange || []) {
    if (!item.userId) continue;
    if (!garminPermissionGranted(item.permissions)) {
      // Aluno desligou o compartilhamento de atividades no Garmin.
      await removeGarminConnectionByUserId(admin, item.userId);
    } else {
      await admin.from("garmin_connections")
        .update({ permissions: normalizeGarminPermissions(item.permissions).join(","), updated_at: new Date().toISOString() })
        .eq("garmin_user_id", item.userId);
    }
  }
  const summaries: { userId?: string; summary: GarminActivitySummary | null }[] = [
    ...(body.activities || []).map((raw) => ({
      userId: raw.userId,
      summary: summarizeGarminActivity(raw as never),
    })),
    ...(body.manuallyUpdatedActivities || []).map((raw) => ({
      userId: raw.userId,
      summary: summarizeGarminActivity(raw as never),
    })),
    ...(body.activityDetails || []).map((raw) => ({
      userId: raw.userId,
      summary: summarizeGarminDetail(raw),
    })),
  ];
  for (const { userId, summary } of summaries) {
    if (!userId || !summary) continue;
    const found = await studentForGarminUser(admin, userId);
    if (!found) continue; // usuário desconhecido: nada a guardar
    await importGarminActivity(
      admin, found.student, saoPauloDateOf(found.connection.connected_at), summary,
    );
    await admin.from("garmin_connections")
      .update({ last_sync_at: new Date().toISOString() })
      .eq("id", found.connection.id);
  }
}

// ---- Estado para a tela ----

export interface GarminStatus {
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
  }[];
}

export async function garminStatusForStudent(
  admin: SupabaseClient | null,
  studentId: string,
): Promise<GarminStatus> {
  if (!admin || !garminConfig()) {
    return { configured: false, connected: false, activities: [], message: GARMIN_NOT_CONFIGURED_MESSAGE };
  }
  const { connection, error } = await connectionForStudent(admin, studentId);
  if (error && isGarminSetupMissing(error)) {
    return { configured: false, setupMissing: true, connected: false, activities: [], message: GARMIN_SETUP_MESSAGE };
  }
  const { data: rows } = await admin
    .from("garmin_activities")
    .select("id, local_date, activity_type, distance_km, avg_pace_seconds, avg_heart_rate, match_kind, workout_id")
    .eq("student_id", studentId)
    .order("local_date", { ascending: false })
    .limit(30);
  return {
    configured: true,
    connected: Boolean(connection),
    connectedAt: connection?.connected_at,
    lastSyncAt: connection?.last_sync_at,
    activities: (rows || []).map((row) => ({
      id: row.id, localDate: row.local_date, activityType: row.activity_type,
      distanceKm: Number(row.distance_km || 0),
      avgPaceSeconds: row.avg_pace_seconds ?? undefined,
      avgHeartRate: row.avg_heart_rate != null ? Number(row.avg_heart_rate) : undefined,
      matchKind: row.match_kind, workoutId: row.workout_id || undefined,
    })),
  };
}

export { getSupabaseAdminClient };
