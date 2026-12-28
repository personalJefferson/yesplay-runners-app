import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { carriedAvulsaFeedback } from "./avulsaFeedbackServer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dispatchStravaConnectedPush } from "./pushServer";
import { enrichCrossSourceDuplicate, findCrossSourceDuplicate } from "./syncDedupeServer";
import { reconcileSyncedWorkouts } from "./syncReconcileServer";
import { getSupabaseAdminClient, normalizeServerSecret } from "./supabase";
import { todayInSaoPaulo } from "./studentWeek";
import {
  isImportableDate,
  isManualLinkDateValid,
  isStravaSetupMissing,
  isStravaSplitsSetupMissing,
  isSyncableSport,
  matchStravaActivity,
  saoPauloDateOf,
  shouldNotifyStravaConnection,
  stravaAlertSummary,
  stravaConnectedAlertMessage,
  stravaConnectedDedupeKey,
  stravaScopeGranted,
  summarizeStravaActivity,
  summarizeStravaSplits,
  STRAVA_NOT_CONFIGURED_MESSAGE,
  STRAVA_SCOPE,
  STRAVA_SETUP_MESSAGE,
  STRAVA_SPLITS_SETUP_MESSAGE,
  type StravaActivitySummary,
  type StravaSplit,
} from "./strava";

/**
 * Sincronização Strava no servidor (piloto Jefferson + 9 alunos).
 *
 * Tokens só aqui e no banco (strava_connections, sem leitura pelo
 * navegador). O aluno autoriza uma vez (activity:read_all, incluindo
 * atividades privadas); atividade nova chega pelo webhook do Strava e
 * a abertura do app confere de novo como reserva. Casando com o
 * treino planejado do dia marca FEITO sempre (decisão de Jefferson
 * em 2026-12-22), sem duplicar feedback manual/arquivo e sem apagar
 * esforço/dor/comentário do aluno. Só resumo: sem mapa, sem IA.
 */

const STRAVA_API = "https://www.strava.com/api/v3";
const STRAVA_OAUTH = "https://www.strava.com/oauth";

export interface StravaConfig {
  clientId: string;
  clientSecret: string;
}

export function stravaConfig(): StravaConfig | null {
  const clientId = normalizeServerSecret(process.env.STRAVA_CLIENT_ID);
  const clientSecret = normalizeServerSecret(process.env.STRAVA_CLIENT_SECRET);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function appOrigin(request: Request): string {
  const configured = normalizeServerSecret(process.env.NEXT_PUBLIC_APP_URL);
  if (configured) return configured.replace(/\/$/, "");
  return new URL(request.url).origin;
}

// ---- Estado anti-CSRF do OAuth (assinado, sem tabela nova) ----

export interface StravaOAuthState {
  profileId: string;
  nonce: string;
  exp: number;
}

function signState(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createOAuthState(profileId: string, secret: string): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString("base64url");
  const body: StravaOAuthState = { profileId, nonce, exp: Date.now() + 15 * 60 * 1000 };
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return { state: `${payload}.${signState(payload, secret)}`, nonce };
}

export function verifyOAuthState(
  state: string | null,
  cookieNonce: string | null,
  secret: string,
): StravaOAuthState | null {
  if (!state || !cookieNonce) return null;
  const [payload, signature] = state.split(".");
  if (!payload || !signature) return null;
  const expected = signState(payload, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString()) as StravaOAuthState;
    if (!body.profileId || body.nonce !== cookieNonce || body.exp < Date.now()) return null;
    return body;
  } catch {
    return null;
  }
}

export function stravaAuthorizeUrl(origin: string, config: StravaConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: `${origin}/api/strava/callback`,
    response_type: "code",
    approval_prompt: "auto",
    scope: STRAVA_SCOPE,
    state,
  });
  return `${STRAVA_OAUTH}/authorize?${params}`;
}

// ---- Aluno dono da conexão ----

export interface StravaStudent {
  id: string;
  profileId: string;
  coachId: string;
  name: string;
  level: string;
  pausedAt?: string | null;
}

export async function studentForProfile(
  admin: SupabaseClient,
  profileId: string,
): Promise<{ student?: StravaStudent; setupMissing?: boolean }> {
  const { data, error } = await admin
    .from("students")
    .select("id, profile_id, coach_id, full_name, level, paused_at, active")
    .eq("profile_id", profileId)
    .eq("active", true)
    .maybeSingle();
  if (error) return { setupMissing: isStravaSetupMissing(error) };
  if (!data) return {};
  return {
    student: {
      id: data.id, profileId: data.profile_id, coachId: data.coach_id,
      name: data.full_name, level: data.level || "", pausedAt: data.paused_at,
    },
  };
}

interface ConnectionRow {
  id: string;
  student_id: string;
  profile_id: string;
  coach_id: string;
  strava_athlete_id: number;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  scope: string;
  connected_at: string;
  last_sync_at: string | null;
}

async function connectionForStudent(admin: SupabaseClient, studentId: string) {
  const { data, error } = await admin
    .from("strava_connections").select("*").eq("student_id", studentId).maybeSingle();
  return { connection: (data as ConnectionRow | null) || null, error };
}

async function stravaFetch(
  config: StravaConfig,
  admin: SupabaseClient,
  connection: ConnectionRow,
  path: string,
  fetchFn: typeof fetch,
): Promise<Response> {
  let token = connection.access_token;
  if (new Date(connection.expires_at).getTime() < Date.now() + 60_000) {
    const refreshed = await fetchFn(`${STRAVA_OAUTH}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: config.clientId, client_secret: config.clientSecret,
        grant_type: "refresh_token", refresh_token: connection.refresh_token,
      }),
    });
    if (!refreshed.ok) throw new Error("strava-refresh-falhou");
    const data = await refreshed.json() as {
      access_token: string; refresh_token: string; expires_at: number;
    };
    token = data.access_token;
    connection.access_token = data.access_token;
    connection.refresh_token = data.refresh_token;
    connection.expires_at = new Date(data.expires_at * 1000).toISOString();
    await admin.from("strava_connections").update({
      access_token: data.access_token, refresh_token: data.refresh_token,
      expires_at: connection.expires_at, updated_at: new Date().toISOString(),
    }).eq("id", connection.id);
  }
  return fetchFn(`${STRAVA_API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ---- Importação e casamento ----

export interface StravaImportOutcome {
  imported: number;
  matched: number;
  standalone: number;
  skipped: number;
  /** Treinos presos em pendente corrigidos para feito nesta conferência. */
  fixed?: number;
}

/** Treinos publicados do aluno que podem casar: só os da data local da atividade. */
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

/**
 * Aplica o casamento: feito sempre (decisão de Jefferson), feedback
 * nasce com o resumo e o aluno completa esforço/dor/comentário depois
 * no mesmo registro. Já registrado: só completa campo vazio do
 * feedback existente, sem sobrescrever o que o aluno escreveu.
 */
async function applyStravaMatch(
  admin: SupabaseClient,
  student: StravaStudent,
  summary: StravaActivitySummary,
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
      duration_minutes: Math.round((summary.movingTimeSeconds / 60) * 100) / 100,
      avg_pace_seconds: summary.avgPaceSeconds ?? null,
      avg_heart_rate: summary.avgHeartRate ?? null,
      source: "strava",
      strava_activity_id: summary.stravaActivityId,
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
      kind: "strava",
      message: `🏃 Treino sincronizado do Strava: ${student.name} fez ${stravaAlertSummary(summary)} e o treino do dia foi marcado como feito. Confira os dados do Strava em Treinos do aluno.`,
      urgent: false,
      dedupe_key: `strava-${summary.stravaActivityId}`,
    });
    return;
  }
  const { data: feedback } = await admin
    .from("workout_feedback")
    .select("id, status, actual_km, avg_pace_seconds, avg_heart_rate, strava_activity_id, duration_minutes, effort, pain, comment")
    .eq("workout_id", workoutId).maybeSingle();
  // "Já registrado" sem registro de verdade (feedback apagado depois
  // ou ainda pendente) não pode deixar o treino pendente: casou com
  // o treino do dia, marca feito sempre (relato de 2026-12-28,
  // Rodagem com Dados do Strava presa em pendente).
  if (!feedback || feedback.status === "pending") {
    await applyStravaMatch(admin, student, summary, { kind: "feito", workoutId }, {
      effort: carried?.effort ?? feedback?.effort ?? undefined,
      pain: carried?.pain ?? feedback?.pain ?? undefined,
      comment: carried?.comment ?? feedback?.comment ?? undefined,
    });
    if (feedback) {
      // O upsert do caminho feito ignora duplicado: o registro
      // pendente que já existia vira feito aqui, sem apagar o que
      // o aluno escreveu.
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
  if (feedback.duration_minutes == null && summary.movingTimeSeconds) {
    fill.duration_minutes = Math.round((summary.movingTimeSeconds / 60) * 100) / 100;
  }
  if (feedback.strava_activity_id == null) fill.strava_activity_id = summary.stravaActivityId;
  // Feedback postado na avulsa acompanha, sem sobrescrever o manual.
  if (feedback.effort == null && carried?.effort) fill.effort = carried.effort;
  if (!feedback.pain && carried?.pain) fill.pain = carried.pain;
  if (!feedback.comment && carried?.comment) fill.comment = carried.comment;
  if (Object.keys(fill).length) {
    await admin.from("workout_feedback").update(fill).eq("id", feedback.id);
  }
}

/**
 * Recasa uma atividade que entrou avulsa: se a planilha publicada
 * depois passou a ter treino naquele dia, marca feito agora, sem
 * duplicar feedback nem apagar esforço/dor/comentário.
 */
async function rematchStandaloneActivity(
  admin: SupabaseClient,
  student: StravaStudent,
  activityRowId: string,
  summary: StravaActivitySummary,
): Promise<"feito" | "ja-registrado" | null> {
  const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
  const outcome = matchStravaActivity(summary, planned);
  if (outcome.kind === "avulso") return null;
  const { error } = await admin.from("strava_activities").update({
    workout_id: outcome.workoutId, match_kind: outcome.kind,
    updated_at: new Date().toISOString(),
  }).eq("id", activityRowId).eq("match_kind", "avulso");
  if (error) return null;
  await applyStravaMatch(admin, student, summary, outcome, await carriedAvulsaFeedback(admin, "strava", activityRowId));
  return outcome.kind;
}

interface StravaDetailContext {
  config: StravaConfig;
  connection: ConnectionRow;
  fetchFn: typeof fetch;
}

/**
 * Parciais por km do detalhe da atividade. Busca uma vez por
 * atividade nova (ou sem parciais guardadas, no "Buscar últimos 7
 * dias") e guarda — nunca a cada abertura, para respeitar o limite
 * de chamadas da API. Falha aqui não trava a importação.
 */
async function fetchActivitySplits(
  admin: SupabaseClient,
  detail: StravaDetailContext,
  stravaActivityId: number,
): Promise<StravaSplit[] | undefined> {
  try {
    const response = await stravaFetch(
      detail.config, admin, detail.connection,
      `/activities/${stravaActivityId}`, detail.fetchFn,
    );
    if (!response.ok) return undefined;
    const raw = await response.json() as { splits_metric?: never[] };
    return summarizeStravaSplits(raw.splits_metric);
  } catch {
    return undefined;
  }
}

/** Atualiza a atividade; sem a coluna das parciais (SQL não executado), grava o resto. */
async function updateActivityRow(
  admin: SupabaseClient,
  id: string,
  patch: Record<string, unknown>,
) {
  const { error } = await admin.from("strava_activities").update(patch).eq("id", id);
  if (error && isStravaSplitsSetupMissing(error) && "splits" in patch) {
    const { splits: _splits, ...rest } = patch;
    await admin.from("strava_activities").update(rest).eq("id", id);
  }
}

export async function importStravaActivity(
  admin: SupabaseClient,
  student: StravaStudent,
  connectedLocalDate: string,
  summary: StravaActivitySummary,
  backfillDays: number,
  detail?: StravaDetailContext,
): Promise<"feito" | "avulso" | "ja-registrado" | "ignorado"> {
  if (!isSyncableSport(summary.sportType, student.level)) return "ignorado";
  if (!isImportableDate(summary.localDate, connectedLocalDate, backfillDays)) return "ignorado";

  let splitsColumnMissing = false;
  let { data: existing, error: existingError } = await admin
    .from("strava_activities").select("id, match_kind, workout_id, splits")
    .eq("strava_activity_id", summary.stravaActivityId).maybeSingle();
  if (existingError && isStravaSplitsSetupMissing(existingError)) {
    splitsColumnMissing = true;
    ({ data: existing } = await admin
      .from("strava_activities").select("id, match_kind, workout_id")
      .eq("strava_activity_id", summary.stravaActivityId).maybeSingle());
  }
  // Parciais: o webhook já traz no detalhe; na lista, busca o detalhe
  // uma vez para atividade nova ou ainda sem parciais guardadas
  // (só no "Buscar últimos 7 dias", para não refazer a cada abertura
  // enquanto a coluna não existe ou a atividade não tem parciais —
  // lista vazia guardada também conta como já buscado).
  let splits = summary.splits;
  const storedSplits = (existing as { splits?: unknown } | null)?.splits;
  if (splits === undefined && detail && !splitsColumnMissing
    && (!existing || (storedSplits == null && backfillDays > 0))) {
    splits = await fetchActivitySplits(admin, detail, summary.stravaActivityId);
  }
  if (existing) {
    // Edição no Strava: atualiza o resumo sem mexer em esforço/dor.
    await updateActivityRow(admin, existing.id, {
      distance_km: summary.distanceKm, moving_time_seconds: summary.movingTimeSeconds,
      avg_pace_seconds: summary.avgPaceSeconds ?? null,
      avg_heart_rate: summary.avgHeartRate ?? null,
      ...(splits !== undefined ? { splits } : {}),
      updated_at: new Date().toISOString(),
    });
    // Avulsa de antes: a planilha pode ter sido publicada depois
    // (ex.: Jefferson põe os 5 dias com terça) — tenta casar de novo.
    if (existing.match_kind === "avulso") {
      const rematched = await rematchStandaloneActivity(admin, student, existing.id, summary);
      if (rematched) return rematched;
    }
    // Atividade já vinculada ao treino do dia, mas o treino preso em
    // pendente (a aplicação do feito falhou na importação ou o
    // feedback foi apagado depois): reaplica agora em vez de ignorar
    // para sempre. Registro manual do aluno continua mandando.
    if ((existing as { workout_id?: string | null }).workout_id) {
      const fixed = await reconcileSyncedWorkouts(admin, [student.id]);
      if (fixed > 0) return "feito";
    }
    return "ignorado";
  }

  // Mesma corrida já veio pelo Garmin: conta uma vez só. Não cria
  // registro novo; completa parciais/FC que faltavam e o feedback
  // (sem tocar esforço/dor/comentário). Treino excluído pelo
  // treinador não recasa pela outra fonte.
  const fingerprint = {
    startedAt: summary.startedAt, distanceKm: summary.distanceKm,
    durationSeconds: summary.movingTimeSeconds,
    avgHeartRate: summary.avgHeartRate, splitsCount: splits?.length,
  };
  const duplicate = await findCrossSourceDuplicate(admin, student.id, ["garmin", "polar"], fingerprint);
  if (duplicate) {
    if (duplicate.matchKind === "excluido") return "ja-registrado";
    const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
    const outcome = matchStravaActivity(summary, planned);
    const workoutId = duplicate.workoutId
      || (outcome.kind === "avulso" ? null : outcome.workoutId);
    await enrichCrossSourceDuplicate(admin, duplicate, { ...fingerprint, splits }, workoutId);
    if (workoutId) {
      const kind = duplicate.workoutId || outcome.kind === "ja-registrado"
        ? "ja-registrado" as const : "feito" as const;
      await applyStravaMatch(admin, student, summary, { kind, workoutId });
      return kind;
    }
    return "ja-registrado";
  }

  const planned = await plannedWorkoutsForMatch(admin, student.id, summary.localDate);
  const outcome = matchStravaActivity(summary, planned);

  const workoutId = outcome.kind === "avulso" ? null : outcome.workoutId;
  const insertRow: Record<string, unknown> = {
    student_id: student.id,
    strava_activity_id: summary.stravaActivityId,
    workout_id: workoutId,
    sport_type: summary.sportType,
    started_at: summary.startedAt,
    local_date: summary.localDate,
    distance_km: summary.distanceKm,
    moving_time_seconds: summary.movingTimeSeconds,
    avg_pace_seconds: summary.avgPaceSeconds ?? null,
    avg_heart_rate: summary.avgHeartRate ?? null,
    match_kind: outcome.kind,
    ...(splits !== undefined ? { splits } : {}),
  };
  let { error: insertError } = await admin.from("strava_activities").insert(insertRow);
  if (insertError && isStravaSplitsSetupMissing(insertError) && "splits" in insertRow) {
    // Coluna das parciais ainda não criada: importa sem elas.
    const { splits: _splits, ...rest } = insertRow;
    ({ error: insertError } = await admin.from("strava_activities").insert(rest));
  }
  if (insertError) return "ignorado"; // corrida de webhook + abertura: o outro já importou

  if (outcome.kind !== "avulso") {
    await applyStravaMatch(admin, student, summary, outcome);
  }
  return outcome.kind;
}

export async function syncStudentActivities(
  admin: SupabaseClient,
  config: StravaConfig,
  student: StravaStudent,
  options: { backfillDays?: number; fetchFn?: typeof fetch } = {},
): Promise<StravaImportOutcome & { connected: boolean }> {
  const fetchFn = options.fetchFn || fetch;
  const { connection } = await connectionForStudent(admin, student.id);
  if (!connection) return { connected: false, imported: 0, matched: 0, standalone: 0, skipped: 0 };
  const connectedLocalDate = saoPauloDateOf(connection.connected_at);
  const backfillDays = options.backfillDays || 0;
  const after = Math.floor(
    new Date(`${connectedLocalDate}T00:00:00-03:00`).getTime() / 1000,
  ) - backfillDays * 86400;
  const response = await stravaFetch(
    config, admin, connection,
    `/athlete/activities?after=${after}&per_page=50`, fetchFn,
  );
  if (!response.ok) throw new Error(`strava-atividades-${response.status}`);
  const activities = (await response.json()) as unknown[];
  const outcome: StravaImportOutcome = { imported: 0, matched: 0, standalone: 0, skipped: 0 };
  for (const raw of activities) {
    const summary = summarizeStravaActivity(raw as never);
    if (!summary) { outcome.skipped += 1; continue; }
    const result = await importStravaActivity(
      admin, student, connectedLocalDate, summary, backfillDays,
      { config, connection, fetchFn },
    );
    if (result === "ignorado") outcome.skipped += 1;
    else {
      outcome.imported += 1;
      if (result === "feito") outcome.matched += 1;
      if (result === "avulso") outcome.standalone += 1;
    }
  }
  // Reprocessa avulsas guardadas que a busca não trouxe (fora da
  // janela/página): planilha publicada depois recasa na abertura do
  // app ou no "Buscar últimos 7 dias", marcando feito sem duplicar.
  const { data: standaloneRows } = await admin
    .from("strava_activities")
    .select("id, strava_activity_id, sport_type, started_at, local_date, distance_km, moving_time_seconds, avg_pace_seconds, avg_heart_rate")
    .eq("student_id", student.id)
    .eq("match_kind", "avulso")
    .order("local_date", { ascending: false })
    .limit(30);
  for (const row of standaloneRows || []) {
    const summary: StravaActivitySummary = {
      stravaActivityId: Number(row.strava_activity_id),
      sportType: row.sport_type,
      startedAt: row.started_at,
      localDate: String(row.local_date).slice(0, 10),
      distanceKm: Number(row.distance_km || 0),
      movingTimeSeconds: Number(row.moving_time_seconds || 0),
      elapsedTimeSeconds: Number(row.moving_time_seconds || 0),
      avgPaceSeconds: row.avg_pace_seconds ?? undefined,
      avgHeartRate: row.avg_heart_rate != null ? Number(row.avg_heart_rate) : undefined,
    };
    const rematched = await rematchStandaloneActivity(admin, student, row.id, summary);
    if (rematched) {
      outcome.imported += 1;
      if (rematched === "feito") outcome.matched += 1;
    }
  }
  // Treino já vinculado ao dia, mas preso em pendente: corrige na
  // abertura do app, sem apagar esforço/dor/comentário.
  const fixed = await reconcileSyncedWorkouts(admin, [student.id]);
  if (fixed > 0) {
    outcome.fixed = fixed;
    outcome.matched += fixed;
    outcome.imported += fixed;
  }
  await admin.from("strava_connections")
    .update({ last_sync_at: new Date().toISOString() }).eq("id", connection.id);
  return { connected: true, ...outcome };
}

/**
 * Vínculo manual: aluno correu em dia trocado e a atividade entrou
 * avulsa; ele escolhe o treino da planilha e ela marca esse treino
 * como feito com o resumo do Strava. Só treino publicado do próprio
 * aluno, ainda sem registro — feedback existente nunca é sobrescrito.
 */
export async function linkStravaActivityToWorkout(
  admin: SupabaseClient,
  student: StravaStudent,
  activityRowId: string,
  workoutId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data: activity } = await admin
    .from("strava_activities")
    .select("id, strava_activity_id, sport_type, started_at, local_date, distance_km, moving_time_seconds, avg_pace_seconds, avg_heart_rate, match_kind")
    .eq("id", activityRowId)
    .eq("student_id", student.id)
    .maybeSingle();
  if (!activity) return { ok: false, message: "Atividade do Strava não encontrada." };
  // Avulsa ou de treino excluído pelo treinador: só volta a marcar um
  // treino se o aluno vincular na mão aqui — nunca sozinha.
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
  // Nunca vincular a treino futuro: corrida/prova de hoje não entra no
  // treino de amanhã (no domingo a semana visível já é a seguinte).
  if (!isManualLinkDateValid(String(activity.local_date).slice(0, 10), workout.scheduled_on)) {
    return { ok: false, message: "Essa corrida só pode vincular a treino do mesmo dia ou de dia passado recente — treino futuro não recebe atividade de hoje. Ela continua avulsa na evolução, fora do ranking." };
  }
  const { data: feedback } = await admin
    .from("workout_feedback").select("id").eq("workout_id", workoutId).maybeSingle();
  if (feedback) {
    return { ok: false, message: "Esse treino já tem registro. Escolha um treino ainda pendente para vincular." };
  }
  const { error } = await admin.from("strava_activities").update({
    workout_id: workoutId, match_kind: "feito", updated_at: new Date().toISOString(),
  }).eq("id", activity.id).in("match_kind", ["avulso", "excluido"]);
  if (error) return { ok: false, message: "Não deu para vincular agora. Tente de novo." };
  await applyStravaMatch(admin, student, {
    stravaActivityId: Number(activity.strava_activity_id),
    sportType: activity.sport_type,
    startedAt: activity.started_at,
    localDate: String(activity.local_date).slice(0, 10),
    distanceKm: Number(activity.distance_km || 0),
    movingTimeSeconds: Number(activity.moving_time_seconds || 0),
    elapsedTimeSeconds: Number(activity.moving_time_seconds || 0),
    avgPaceSeconds: activity.avg_pace_seconds ?? undefined,
    avgHeartRate: activity.avg_heart_rate != null ? Number(activity.avg_heart_rate) : undefined,
  }, { kind: "feito", workoutId }, await carriedAvulsaFeedback(admin, "strava", activity.id));
  return { ok: true };
}

/** Atividade apagada no Strava: desfaz o que veio dela, sem apagar o que o aluno escreveu. */
export async function removeStravaActivity(admin: SupabaseClient, stravaActivityId: number) {
  const { data: activity } = await admin
    .from("strava_activities").select("id, workout_id, match_kind")
    .eq("strava_activity_id", stravaActivityId).maybeSingle();
  if (!activity) return;
  if (activity.workout_id) {
    const { data: feedback } = await admin
      .from("workout_feedback")
      .select("id, effort, pain, comment, source")
      .eq("workout_id", activity.workout_id).maybeSingle();
    const studentWrote = Boolean(feedback && (feedback.effort || feedback.pain || feedback.comment));
    if (feedback?.source === "strava" && !studentWrote) {
      await admin.from("workout_feedback").delete().eq("id", feedback.id);
      await admin.from("workouts").update({ status: "pending", updated_at: new Date().toISOString() })
        .eq("id", activity.workout_id);
    } else if (feedback) {
      // Aluno já completou esforço/dor: o registro dele fica, só solta o vínculo.
      await admin.from("workout_feedback")
        .update({ strava_activity_id: null }).eq("id", feedback.id);
    }
  }
  await admin.from("strava_activities").delete().eq("id", activity.id);
}

// ---- Webhook (aviso automático do Strava) ----

async function webhookVerifyToken(admin: SupabaseClient, config: StravaConfig): Promise<string> {
  const { data } = await admin
    .from("strava_webhook_config").select("verify_token").eq("id", 1).maybeSingle();
  if (data?.verify_token) return data.verify_token;
  // Derivado do segredo do app: Jefferson não precisa guardar outro.
  const token = createHmac("sha256", config.clientSecret)
    .update("yesplay-strava-webhook").digest("hex");
  await admin.from("strava_webhook_config")
    .upsert({ id: 1, verify_token: token }, { onConflict: "id" });
  return token;
}

/** Cria a subscription do webhook uma vez; falha aqui não trava a conexão. */
export async function ensureStravaWebhook(
  admin: SupabaseClient,
  config: StravaConfig,
  origin: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const { data } = await admin
      .from("strava_webhook_config").select("subscription_id").eq("id", 1).maybeSingle();
    if (data?.subscription_id) return true;
    const verifyToken = await webhookVerifyToken(admin, config);
    const response = await fetchFn(`${STRAVA_API}/push_subscriptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: Number(config.clientId) || config.clientId,
        client_secret: config.clientSecret,
        callback_url: `${origin}/api/strava/webhook`,
        verify_token: verifyToken,
      }),
    });
    if (!response.ok) return false;
    const created = await response.json() as { id?: number };
    if (!created.id) return false;
    await admin.from("strava_webhook_config")
      .update({ subscription_id: created.id, updated_at: new Date().toISOString() })
      .eq("id", 1);
    return true;
  } catch {
    return false;
  }
}

export async function verifyStravaWebhook(
  admin: SupabaseClient,
  config: StravaConfig,
  mode: string | null,
  token: string | null,
  challenge: string | null,
): Promise<string | null> {
  if (mode !== "subscribe" || !challenge) return null;
  const expected = await webhookVerifyToken(admin, config);
  return token === expected ? challenge : null;
}

export interface StravaWebhookEvent {
  object_type?: string;
  object_id?: number;
  aspect_type?: string;
  owner_id?: number;
  updates?: { authorized?: string };
}

export async function handleStravaWebhookEvent(
  admin: SupabaseClient,
  config: StravaConfig,
  origin: string,
  event: StravaWebhookEvent,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  if (event.object_type === "athlete" && event.updates?.authorized === "false") {
    // Aluno desconectou no Strava: apaga tokens e resumos vindos de lá.
    const { data: connection } = await admin
      .from("strava_connections").select("student_id")
      .eq("strava_athlete_id", event.owner_id).maybeSingle();
    if (connection) {
      await admin.from("strava_activities").delete().eq("student_id", connection.student_id);
      await admin.from("strava_connections").delete().eq("student_id", connection.student_id);
    }
    return;
  }
  if (event.object_type !== "activity" || !event.object_id) return;
  if (event.aspect_type === "delete") {
    await removeStravaActivity(admin, event.object_id);
    return;
  }
  const { data: connection } = await admin
    .from("strava_connections").select("*")
    .eq("strava_athlete_id", event.owner_id).maybeSingle();
  if (!connection) return;
  const { data: studentRow } = await admin
    .from("students").select("id, profile_id, coach_id, full_name, level, paused_at")
    .eq("id", connection.student_id).maybeSingle();
  if (!studentRow) return;
  const student: StravaStudent = {
    id: studentRow.id, profileId: studentRow.profile_id, coachId: studentRow.coach_id,
    name: studentRow.full_name, level: studentRow.level || "", pausedAt: studentRow.paused_at,
  };
  const response = await stravaFetch(
    config, admin, connection as ConnectionRow, `/activities/${event.object_id}`, fetchFn,
  );
  if (!response.ok) return;
  const summary = summarizeStravaActivity(await response.json() as never);
  if (!summary) return;
  await importStravaActivity(
    admin, student, saoPauloDateOf(connection.connected_at), summary, 0,
    { config, connection: connection as ConnectionRow, fetchFn },
  );
  void origin;
}

// ---- Conexão / desconexão / estado para a tela ----

/**
 * Avisa o treinador que um aluno conectou o Strava, com a contagem
 * real de atletas conectados, para ele acompanhar o piloto de 10 e
 * saber quando pedir a revisão ao Strava. Alerta em Alertas + push;
 * falha aqui nunca desfaz a conexão. Professor visitante nunca chega
 * aqui: só aluno com cadastro conecta, e o aviso vai para o treinador
 * dono do aluno.
 */
async function notifyCoachStravaConnected(
  admin: SupabaseClient,
  student: StravaStudent,
  connectedAt: string,
): Promise<void> {
  try {
    const { count } = await admin
      .from("strava_connections")
      .select("student_id", { count: "exact", head: true })
      .eq("coach_id", student.coachId);
    const connectedCount = count && count > 0 ? count : 1;
    const dedupeKey = stravaConnectedDedupeKey(student.id, connectedAt);
    const { data: notification, error } = await admin
      .from("coach_notifications")
      .insert({
        coach_id: student.coachId,
        student_id: student.id,
        kind: "strava",
        message: stravaConnectedAlertMessage(student.name, connectedCount),
        urgent: false,
        dedupe_key: dedupeKey,
      })
      .select("id")
      .maybeSingle();
    // Mesma conexão já avisada (dedupe_key único): não duplica nem empurra de novo.
    if (error || !notification) return;
    await dispatchStravaConnectedPush(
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
    // Aviso é acompanhamento do piloto; conectar não pode falhar por isso.
  }
}

export async function completeStravaConnection(
  admin: SupabaseClient,
  config: StravaConfig,
  origin: string,
  profileId: string,
  code: string,
  scope: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; studentName: string } | { ok: false; message: string }> {
  if (!stravaScopeGranted(scope)) {
    return {
      ok: false,
      message: "Faltou autorizar a leitura das atividades (incluindo as privadas) na tela do Strava. Toque em Conectar Strava de novo e deixe a permissão marcada.",
    };
  }
  const { student, setupMissing } = await studentForProfile(admin, profileId);
  if (setupMissing) return { ok: false, message: STRAVA_SETUP_MESSAGE };
  if (!student) return { ok: false, message: "Cadastro de aluno não encontrado para este login." };

  const response = await fetchFn(`${STRAVA_OAUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: config.clientId, client_secret: config.clientSecret,
      code, grant_type: "authorization_code",
    }),
  });
  if (!response.ok) {
    return { ok: false, message: "O Strava não aceitou a conexão. Toque em Conectar Strava e tente de novo." };
  }
  const data = await response.json() as {
    access_token: string; refresh_token: string; expires_at: number;
    athlete?: { id: number };
  };
  if (!data.athlete?.id) return { ok: false, message: "O Strava não devolveu a conta do atleta." };

  const { data: other } = await admin
    .from("strava_connections").select("student_id")
    .eq("strava_athlete_id", data.athlete.id).maybeSingle();
  if (other && other.student_id !== student.id) {
    return { ok: false, message: "Esta conta do Strava já está conectada a outro aluno do app." };
  }

  // Quem já estava conectado e autoriza de novo não é atleta novo no
  // piloto: não avisa. Desconectou (a conexão é apagada) e conectou de
  // novo, avisa outra vez.
  const { connection: existingConnection } = await connectionForStudent(admin, student.id);
  const isNewConnection = shouldNotifyStravaConnection(existingConnection);
  const connectedAt = new Date().toISOString();
  const { error } = await admin.from("strava_connections").upsert({
    student_id: student.id,
    profile_id: student.profileId,
    coach_id: student.coachId,
    strava_athlete_id: data.athlete.id,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: new Date(data.expires_at * 1000).toISOString(),
    scope: scope || STRAVA_SCOPE,
    connected_at: connectedAt,
    updated_at: connectedAt,
  }, { onConflict: "student_id" });
  if (error) {
    return { ok: false, message: isStravaSetupMissing(error) ? STRAVA_SETUP_MESSAGE : "Não deu para guardar a conexão. Tente de novo." };
  }
  if (isNewConnection) {
    await notifyCoachStravaConnected(admin, student, connectedAt);
  }
  await ensureStravaWebhook(admin, config, origin, fetchFn);
  // Primeira conferência já na conexão (só de hoje em diante).
  try {
    await syncStudentActivities(admin, config, student, { fetchFn });
  } catch {
    // A abertura do app confere de novo; conectar não pode falhar por isso.
  }
  return { ok: true, studentName: student.name };
}

export async function disconnectStrava(
  admin: SupabaseClient,
  config: StravaConfig,
  studentId: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const { connection } = await connectionForStudent(admin, studentId);
  if (connection) {
    try {
      await fetchFn(`${STRAVA_OAUTH}/deauthorize`, {
        method: "POST",
        headers: { Authorization: `Bearer ${connection.access_token}` },
      });
    } catch {
      // Revogar no Strava é o ideal; apagar aqui vale de qualquer jeito.
    }
    void config;
  }
  await admin.from("strava_connections").delete().eq("student_id", studentId);
}

export interface StravaStatus {
  configured: boolean;
  setupMissing?: boolean;
  message?: string;
  connected: boolean;
  connectedAt?: string;
  lastSyncAt?: string | null;
  activities: {
    id: string;
    localDate: string;
    sportType: string;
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

export async function stravaStatusForStudent(
  admin: SupabaseClient | null,
  studentId: string,
): Promise<StravaStatus> {
  if (!admin || !stravaConfig()) {
    return { configured: false, connected: false, activities: [], message: STRAVA_NOT_CONFIGURED_MESSAGE };
  }
  const { connection, error } = await connectionForStudent(admin, studentId);
  if (error && isStravaSetupMissing(error)) {
    return { configured: false, setupMissing: true, connected: false, activities: [], message: STRAVA_SETUP_MESSAGE };
  }
  const withSplits = await admin
    .from("strava_activities")
    .select("id, local_date, sport_type, distance_km, avg_pace_seconds, avg_heart_rate, match_kind, workout_id, splits, effort, pain, comment")
    .eq("student_id", studentId)
    .order("local_date", { ascending: false })
    .limit(30);
  // Sem a coluna das parciais (SQL não executado): sincronização segue
  // normal e a tela avisa em português o que falta ativar.
  const splitsSetupMissing = Boolean(
    withSplits.error && (isStravaSplitsSetupMissing(withSplits.error) ||
      /effort|pain|comment/.test(withSplits.error.message || "")),
  );
  const rows = splitsSetupMissing
    ? (await admin
      .from("strava_activities")
      .select("id, local_date, sport_type, distance_km, avg_pace_seconds, avg_heart_rate, match_kind, workout_id")
      .eq("student_id", studentId)
      .order("local_date", { ascending: false })
      .limit(30)).data
    : withSplits.data;
  // Data do treino vinculado: a tela oferece desvincular quando a
  // corrida é de outro dia (extra/prova no treino de amanhã).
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
    ...(splitsSetupMissing ? { message: STRAVA_SPLITS_SETUP_MESSAGE } : {}),
    connected: Boolean(connection),
    connectedAt: connection?.connected_at,
    lastSyncAt: connection?.last_sync_at,
    activities: ((rows || []) as Record<string, any>[]).map((row) => ({
      id: row.id, localDate: row.local_date, sportType: row.sport_type,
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

export { getSupabaseAdminClient, todayInSaoPaulo };
