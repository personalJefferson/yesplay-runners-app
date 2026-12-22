/**
 * Sincronização Strava (piloto) — regras puras de casamento.
 *
 * Decisão de Jefferson em 2026-12-22 ("Sempre"): casando com o treino
 * planejado do dia, a atividade marca FEITO sozinho sempre, mesmo com
 * distância bem abaixo da planejada e sem esperar confirmação do aluno.
 * Adaptado continua existindo só para registro manual do aluno, que
 * depois completa esforço/dor/comentário no feedback existente.
 *
 * Só resumo entra no app: distância, tempo, pace médio, FC média e
 * data/hora. Sem mapa/trajeto, e dado do Strava nunca vai para IA
 * (a análise do mês da Criação de treinos segue só com o feedback
 * registrado no YesPlay).
 */

export const STRAVA_SCOPE = "activity:read_all";
export const STRAVA_SETUP_MESSAGE =
  "A sincronização com o Strava ainda não foi ativada no banco. Jefferson precisa executar o arquivo yesplay-strava.sql no Supabase; até lá, registre o treino como antes.";
export const STRAVA_NOT_CONFIGURED_MESSAGE =
  "A sincronização com o Strava ainda não foi configurada no servidor (faltam as chaves do Strava na Cloudflare).";

export interface StravaActivitySummary {
  stravaActivityId: number;
  sportType: string;
  /** Instante de início (ISO UTC) como o Strava entrega. */
  startedAt: string;
  /** Data local da atividade (aaaa-mm-dd) em America/Sao_Paulo. */
  localDate: string;
  distanceKm: number;
  movingTimeSeconds: number;
  elapsedTimeSeconds: number;
  avgPaceSeconds?: number;
  avgHeartRate?: number;
}

export interface PlannedWorkoutRef {
  id: string;
  scheduledOn?: string | null;
  plannedKm: number;
  status: string;
  hasFeedback: boolean;
}

export type StravaMatchOutcome =
  | { kind: "feito"; workoutId: string }
  | { kind: "ja-registrado"; workoutId: string }
  | { kind: "avulso" };

/** Corrida, trail e esteira entram; caminhada só para iniciante (corre e caminha). */
export function isSyncableSport(sportType: string, studentLevel?: string | null): boolean {
  if (["Run", "TrailRun", "VirtualRun"].includes(sportType)) return true;
  if (sportType === "Walk") return studentLevel === "iniciante";
  return false;
}

/** Data (aaaa-mm-dd) de um instante no fuso America/Sao_Paulo. */
export function saoPauloDateOf(instantISO: string): string {
  const date = new Date(instantISO);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

interface StravaApiActivity {
  id?: number;
  sport_type?: string;
  type?: string;
  start_date?: string;
  start_date_local?: string;
  distance?: number;
  moving_time?: number;
  elapsed_time?: number;
  average_speed?: number;
  average_heartrate?: number;
}

/** Resumo da atividade da API do Strava, sem mapa nem dado bruto. */
export function summarizeStravaActivity(raw: StravaApiActivity): StravaActivitySummary | null {
  const id = Number(raw.id);
  const startedAt = raw.start_date || "";
  if (!Number.isFinite(id) || id <= 0 || !startedAt) return null;
  const distanceKm = Math.round((Number(raw.distance || 0) / 1000) * 100) / 100;
  const moving = Math.round(Number(raw.moving_time || 0));
  const speed = Number(raw.average_speed || 0);
  const pace = speed > 0 ? Math.round(1000 / speed) : distanceKm > 0 && moving > 0
    ? Math.round(moving / distanceKm)
    : undefined;
  return {
    stravaActivityId: id,
    sportType: raw.sport_type || raw.type || "",
    startedAt,
    localDate: saoPauloDateOf(startedAt),
    distanceKm,
    movingTimeSeconds: moving,
    elapsedTimeSeconds: Math.round(Number(raw.elapsed_time || moving)),
    avgPaceSeconds: pace && pace >= 60 && pace <= 3600 ? pace : undefined,
    avgHeartRate: raw.average_heartrate ? Math.round(Number(raw.average_heartrate)) : undefined,
  };
}

/**
 * Casa a atividade com o treino planejado do mesmo dia (fuso de São
 * Paulo). Regra de Jefferson: casou, marca feito sempre — a distância
 * não muda o resultado. Se o treino do dia já tem feedback (manual ou
 * arquivo), não duplica nem sobrescreve: só completa o que faltar.
 * Sem treino planejado no dia, entra avulso (evolução, sem ranking).
 * Com mais de um planejado no dia, prefere o pendente sem feedback.
 */
export function matchStravaActivity(
  activity: Pick<StravaActivitySummary, "localDate">,
  planned: PlannedWorkoutRef[],
): StravaMatchOutcome {
  const sameDay = planned.filter((workout) => workout.scheduledOn === activity.localDate);
  if (!sameDay.length) return { kind: "avulso" };
  const pending = sameDay.find((workout) => !workout.hasFeedback && workout.status === "pending")
    || sameDay.find((workout) => !workout.hasFeedback);
  if (pending) return { kind: "feito", workoutId: pending.id };
  return { kind: "ja-registrado", workoutId: sameDay[0].id };
}

/** Só entra atividade de hoje em diante da conexão (sem bagunçar o passado). */
export function isImportableDate(localDate: string, connectedLocalDate: string, backfillDays = 0): boolean {
  if (!localDate || !connectedLocalDate) return false;
  if (localDate >= connectedLocalDate) return true;
  if (backfillDays <= 0) return false;
  const floor = new Date(`${connectedLocalDate}T12:00:00Z`);
  floor.setUTCDate(floor.getUTCDate() - backfillDays);
  return localDate >= floor.toISOString().slice(0, 10);
}

export function isStravaSetupMissing(error: { message?: string; code?: string } | null | undefined): boolean {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("strava_connections") ||
    message.includes("strava_activities") ||
    message.includes("strava_webhook_config") ||
    (message.includes("strava") && (message.includes("does not exist") || message.includes("schema cache")))
  );
}

export function stravaScopeGranted(scope: string | null | undefined): boolean {
  return String(scope || "").split(/[,\s]+/).includes("activity:read_all");
}
