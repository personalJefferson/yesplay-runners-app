/**
 * Sincronização Garmin Connect — regras puras de casamento.
 *
 * Mesma decisão de Jefferson no Strava (2026-12-22, "Sempre"): casando
 * com o treino planejado do dia, a atividade marca FEITO sozinho
 * sempre, mesmo com distância bem abaixo da planejada. Adaptado
 * continua só manual; o aluno completa esforço/dor depois.
 *
 * Starter é push: a Garmin envia atividades novas depois da conexão,
 * sem histórico anterior e sem busca de reserva. Só resumo entra no
 * app: distância, tempo, pace médio, FC média, data/hora e parciais
 * por km calculadas dos samples (distância acumulada + tempo), sem
 * guardar latitude/longitude nem trajeto. Dado do Garmin nunca vai
 * para IA.
 */
import {
  formatStravaDuration,
  formatStravaPace,
  formatStravaStartedAt,
  matchStravaActivity,
  saoPauloDateOf,
  type PlannedWorkoutRef,
  type StravaMatchOutcome,
  type StravaSplit,
} from "./strava";

export const GARMIN_SETUP_MESSAGE =
  "A sincronização com o Garmin ainda não foi ativada no banco. Jefferson precisa executar o arquivo yesplay-garmin.sql no Supabase; até lá, registre o treino como antes.";
export const GARMIN_NOT_CONFIGURED_MESSAGE =
  "⌚ Garmin em preparação: a conexão ainda não foi ativada no servidor. Assim que estiver pronta, o botão Conectar Garmin aparece aqui. Por enquanto, registre o treino como antes.";
export const GARMIN_PERMISSION = "ACTIVITY_EXPORT";

export interface GarminActivitySummary {
  /** activityId da Garmin (texto, único por atividade). */
  garminActivityId: string;
  summaryId?: string;
  activityType: string;
  startedAt: string;
  localDate: string;
  distanceKm: number;
  durationSeconds: number;
  avgPaceSeconds?: number;
  avgHeartRate?: number;
  splits?: StravaSplit[];
}

export type GarminMatchOutcome = StravaMatchOutcome;

/** Corrida (rua, trail, esteira) entra; caminhada só para iniciante. */
export function isSyncableGarminType(activityType: string, studentLevel?: string | null): boolean {
  const type = String(activityType || "").toUpperCase();
  if (["RUNNING", "TRAIL_RUNNING", "TREADMILL_RUNNING", "INDOOR_RUNNING", "TRACK_RUNNING", "VIRTUAL_RUN"].includes(type)) return true;
  if (type === "WALKING" || type === "CASUAL_WALKING" || type === "SPEED_WALKING") {
    return studentLevel === "iniciante";
  }
  return false;
}

interface GarminRawSummary {
  summaryId?: string | number;
  activityId?: string | number;
  activityType?: string;
  startTimeInSeconds?: number;
  durationInSeconds?: number;
  distanceInMeters?: number;
  averageSpeedInMetersPerSecond?: number;
  averagePaceInMinutesPerKilometer?: number;
  averageHeartRateInBeatsPerMinute?: number;
  manual?: boolean;
}

interface GarminRawSample {
  totalDistanceInMeters?: number;
  timerDurationInSeconds?: number;
  movingDurationInSeconds?: number;
  heartRate?: number;
}

export interface GarminRawDetail {
  summaryId?: string | number;
  activityId?: string | number;
  summary?: GarminRawSummary;
  samples?: GarminRawSample[];
  laps?: unknown[];
}

/**
 * Parciais por km a partir dos samples do Activity Details: usa só
 * distância acumulada, tempo de timer e FC — latitude/longitude dos
 * samples são ignoradas e nunca guardadas. Interpola o instante em
 * que cada km fechou; o parcial final quebrado entra como fração.
 */
export function garminSplitsFromSamples(samples: GarminRawSample[] | undefined): StravaSplit[] {
  if (!Array.isArray(samples)) return [];
  const points = samples
    .map((s) => ({
      dist: Number(s.totalDistanceInMeters || 0),
      time: Number(s.timerDurationInSeconds ?? s.movingDurationInSeconds ?? 0),
      hr: Number(s.heartRate || 0),
    }))
    .filter((p) => p.dist > 0 && p.time > 0)
    .sort((a, b) => a.dist - b.dist);
  if (points.length < 2) return [];
  const totalKm = points[points.length - 1].dist / 1000;
  if (totalKm < 0.2) return [];

  const timeAt = (meters: number): number => {
    let prev = { dist: 0, time: 0 };
    for (const point of points) {
      if (point.dist >= meters) {
        const span = point.dist - prev.dist;
        if (span <= 0) return point.time;
        return prev.time + ((meters - prev.dist) / span) * (point.time - prev.time);
      }
      prev = point;
    }
    return points[points.length - 1].time;
  };
  const avgHrBetween = (fromM: number, toM: number): number | undefined => {
    const hrs = points.filter((p) => p.dist > fromM && p.dist <= toM && p.hr > 0).map((p) => p.hr);
    return hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : undefined;
  };

  const splits: StravaSplit[] = [];
  const fullKm = Math.floor(totalKm);
  for (let km = 1; km <= fullKm; km += 1) {
    const seconds = Math.round(timeAt(km * 1000) - timeAt((km - 1) * 1000));
    if (seconds < 60 || seconds > 3600) continue;
    splits.push({
      km, distanceKm: 1, paceSeconds: seconds, movingTimeSeconds: seconds,
      avgHeartRate: avgHrBetween((km - 1) * 1000, km * 1000),
    });
  }
  const restKm = Math.round((totalKm - fullKm) * 100) / 100;
  if (restKm >= 0.1) {
    const seconds = Math.round(timeAt(totalKm * 1000) - timeAt(fullKm * 1000));
    const pace = Math.round(seconds / restKm);
    if (seconds > 0 && pace >= 60 && pace <= 3600) {
      splits.push({
        km: fullKm + 1, distanceKm: restKm, paceSeconds: pace, movingTimeSeconds: seconds,
        avgHeartRate: avgHrBetween(fullKm * 1000, totalKm * 1000),
      });
    }
  }
  return splits;
}

/** Resumo da atividade do push da Garmin, sem mapa nem dado bruto. */
export function summarizeGarminActivity(raw: GarminRawSummary): GarminActivitySummary | null {
  const id = raw.activityId != null ? String(raw.activityId) : "";
  const startSeconds = Number(raw.startTimeInSeconds || 0);
  if (!id || !(startSeconds > 0)) return null;
  const startedAt = new Date(startSeconds * 1000).toISOString();
  const distanceKm = Math.round((Number(raw.distanceInMeters || 0) / 1000) * 100) / 100;
  const duration = Math.round(Number(raw.durationInSeconds || 0));
  const paceFromGarmin = Number(raw.averagePaceInMinutesPerKilometer || 0) * 60;
  const speed = Number(raw.averageSpeedInMetersPerSecond || 0);
  const pace = paceFromGarmin > 0 ? Math.round(paceFromGarmin)
    : speed > 0 ? Math.round(1000 / speed)
    : distanceKm > 0 && duration > 0 ? Math.round(duration / distanceKm) : undefined;
  return {
    garminActivityId: id,
    summaryId: raw.summaryId != null ? String(raw.summaryId) : undefined,
    activityType: String(raw.activityType || ""),
    startedAt,
    localDate: saoPauloDateOf(startedAt),
    distanceKm,
    durationSeconds: duration,
    avgPaceSeconds: pace && pace >= 60 && pace <= 3600 ? pace : undefined,
    avgHeartRate: raw.averageHeartRateInBeatsPerMinute
      ? Math.round(Number(raw.averageHeartRateInBeatsPerMinute)) : undefined,
  };
}

/** Activity Details: resumo + parciais dos samples (sem trajeto). */
export function summarizeGarminDetail(raw: GarminRawDetail): GarminActivitySummary | null {
  const base = raw.summary ? { ...raw.summary } : {};
  if (base.activityId == null && raw.activityId != null) base.activityId = raw.activityId;
  if (base.summaryId == null && raw.summaryId != null) base.summaryId = raw.summaryId;
  const summary = summarizeGarminActivity(base);
  if (!summary) return null;
  const splits = garminSplitsFromSamples(raw.samples);
  return splits.length ? { ...summary, splits } : summary;
}

/** Casamento idêntico ao do Strava: casou com o dia, feito sempre. */
export function matchGarminActivity(
  activity: Pick<GarminActivitySummary, "localDate">,
  planned: PlannedWorkoutRef[],
): GarminMatchOutcome {
  return matchStravaActivity(activity, planned);
}

export function garminMatchLabel(matchKind: string): string {
  if (matchKind === "feito") return "Treino do dia marcado como feito ✓";
  if (matchKind === "ja-registrado") return "Treino do dia já estava registrado";
  if (matchKind === "excluido") return "Treino excluído pelo treinador — atividade guardada, sem marcar outro treino";
  return "Sem treino na planilha nesse dia — entrou como avulso na evolução";
}

export function isGarminSetupMissing(error: { message?: string; code?: string } | null | undefined): boolean {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("garmin_connections") ||
    message.includes("garmin_activities") ||
    (message.includes("garmin") && (message.includes("does not exist") || message.includes("schema cache")))
  );
}

export interface GarminWorkoutData {
  distanceKm: number;
  movingTimeSeconds?: number;
  avgPaceSeconds?: number;
  avgHeartRate?: number;
  startedAt?: string;
  localDate?: string;
  splits?: StravaSplit[];
}

function kmBR(km: number): string {
  return `${String(Math.round(km * 100) / 100).replace(".", ",")} km`;
}

/** Linhas do bloco "Dados do Garmin": planejado × feito num olhar. */
export function garminDataLines(plannedKm: number, data: GarminWorkoutData): string[] {
  const doneParts = [kmBR(data.distanceKm)];
  const duration = formatStravaDuration(data.movingTimeSeconds);
  if (duration) doneParts.push(`em ${duration}`);
  const pace = formatStravaPace(data.avgPaceSeconds);
  if (pace) doneParts.push(`pace médio ${pace}`);
  if (data.avgHeartRate) doneParts.push(`FC média ${Math.round(data.avgHeartRate)} bpm`);
  const lines = [`Feito: ${doneParts.join(" · ")}`];
  if (plannedKm > 0) {
    lines.push(`Planejado: ${kmBR(plannedKm)} — fez ${Math.round((data.distanceKm / plannedKm) * 100)}% do planejado`);
  }
  const when = formatStravaStartedAt(data.startedAt, data.localDate);
  if (when) lines.push(`Atividade em ${when}`);
  return lines;
}

export function garminAlertSummary(data: GarminWorkoutData): string {
  const parts = [kmBR(data.distanceKm)];
  const pace = formatStravaPace(data.avgPaceSeconds);
  if (pace) parts.push(`pace médio ${pace}`);
  const duration = formatStravaDuration(data.movingTimeSeconds);
  if (duration) parts.push(`em ${duration}`);
  return parts.join(" · ");
}

export function garminConnectedAlertMessage(studentName: string, connectedCount: number): string {
  const count = Math.max(1, Math.round(connectedCount) || 1);
  return `⌚ ${studentName} conectou o Garmin. Agora são ${count} aluno(s) com Garmin conectado.`;
}

export function garminConnectedDedupeKey(studentId: string, connectedAt: string): string {
  return `garmin-conectado-${studentId}-${connectedAt}`;
}

export function shouldNotifyGarminConnection(existingConnection: unknown): boolean {
  return !existingConnection;
}

/**
 * Permissões devolvidas pela Garmin, normalizadas para lista de textos.
 * O Start Guide 1.2.0 atualizou a resposta do endpoint de permissões:
 * na prática ela vem como objeto `{ "permissions": ["ACTIVITY_EXPORT", ...] }`,
 * e versões antigas devolviam a lista pura `["ACTIVITY_EXPORT", ...]`.
 * Aceitar os dois formatos (e itens como objeto) sem afrouxar a exigência:
 * só conta se ACTIVITY_EXPORT estiver de fato na lista.
 */
export function normalizeGarminPermissions(permissions: unknown): string[] {
  const raw: unknown[] = Array.isArray(permissions)
    ? permissions
    : permissions && typeof permissions === "object"
      ? (() => {
          const record = permissions as Record<string, unknown>;
          for (const key of ["permissions", "userPermissions", "grantedPermissions"]) {
            if (Array.isArray(record[key])) return record[key] as unknown[];
          }
          return [];
        })()
      : typeof permissions === "string"
        ? permissions.split(",")
        : [];
  const names = raw.map((item) => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      for (const key of ["permission", "name", "type", "value"]) {
        if (typeof record[key] === "string") return record[key] as string;
      }
    }
    return "";
  });
  return [...new Set(names.map((name) => name.trim().toUpperCase()).filter(Boolean))];
}

export function garminPermissionGranted(permissions: unknown): boolean {
  return normalizeGarminPermissions(permissions).includes(GARMIN_PERMISSION);
}
