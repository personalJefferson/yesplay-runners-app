/**
 * Sincronização Polar (AccessLink) — regras puras de casamento.
 *
 * Mesma decisão de Jefferson no Strava/Garmin: casando com o treino
 * planejado do dia, a corrida marca FEITO sozinho sempre, mesmo com
 * distância bem abaixo da planejada. Adaptado continua só manual; o
 * aluno completa esforço/dor depois.
 *
 * AccessLink é self-serve (qualquer conta Polar Flow cria o cliente)
 * e só leitura: a API pública não escreve treino no calendário nem no
 * relógio (escopos v4 são todos :read), então aqui só entra o treino
 * feito. Só resumo: distância, tempo, pace médio, FC média, data/hora
 * e parciais por km calculadas das amostras de distância/FC, sem
 * pedir rota e sem guardar mapa/trajeto. Dado do Polar nunca vai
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

export const POLAR_SETUP_MESSAGE =
  "A sincronização com o Polar ainda não foi ativada no banco. Jefferson precisa executar o arquivo yesplay-polar.sql no Supabase; até lá, registre o treino como antes.";
export const POLAR_NOT_CONFIGURED_MESSAGE =
  "❤️ Polar em preparação: a conexão ainda não foi ativada no servidor. Assim que estiver pronta, o botão Conectar Polar aparece aqui. Por enquanto, registre o treino como antes.";
export const POLAR_SCOPE = "accesslink.read_all";

export interface PolarActivitySummary {
  /** id (hash) do exercício no AccessLink, único por atividade. */
  polarActivityId: string;
  activityType: string;
  startedAt: string;
  localDate: string;
  distanceKm: number;
  durationSeconds: number;
  avgPaceSeconds?: number;
  avgHeartRate?: number;
  splits?: StravaSplit[];
}

export type PolarMatchOutcome = StravaMatchOutcome;

/**
 * Esportes do Polar que entram: corrida (rua, trail, esteira, pista)
 * sempre; caminhada só para iniciante (corre e caminha). O campo
 * `sport` do AccessLink vem em maiúsculas (RUNNING, TRAIL_RUNNING...)
 * e `detailed_sport_info` refina (RUNNING_TREADMILL etc.).
 */
export function isSyncablePolarType(
  sport: string,
  detailedSportInfo?: string | null,
  studentLevel?: string | null,
): boolean {
  const type = String(sport || "").toUpperCase();
  const detailed = String(detailedSportInfo || "").toUpperCase();
  if (
    ["RUNNING", "TRAIL_RUNNING", "TREADMILL_RUNNING", "INDOOR_RUNNING", "TRACK_RUNNING", "ROAD_RUNNING"].includes(type)
    || detailed.startsWith("RUNNING")
    || detailed.includes("TRAIL_RUNNING")
  ) return true;
  if (type === "WALKING" || detailed.startsWith("WALKING") || detailed.includes("NORDIC_WALKING")) {
    return studentLevel === "iniciante";
  }
  return false;
}

/** Duração ISO 8601 do Polar ("PT2H44M", "PT40M39S") em segundos. */
export function parsePolarDuration(duration: string | undefined): number {
  const match = String(duration || "").match(/^P(?:\d+D)?T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/);
  if (!match) return 0;
  return Math.round(
    Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0),
  );
}

export interface PolarRawSample {
  "recording-rate"?: number;
  "sample-type"?: string | number;
  data?: string;
}

export interface PolarRawExercise {
  id?: string;
  start_time?: string;
  start_time_utc_offset?: number;
  duration?: string;
  distance?: number;
  sport?: string;
  detailed_sport_info?: string;
  heart_rate?: { average?: number; maximum?: number };
  samples?: PolarRawSample[];
}

/**
 * Parciais por km das amostras do exercício: distância acumulada
 * (sample-type 10, metros) com o relógio da gravação e FC média por
 * km (sample-type 0). Só aceita se a distância acumulada fecha com a
 * distância total do exercício (±20%) — amostra em outro formato não
 * vira parcial inventada. Rota nunca é pedida nem guardada.
 */
export function polarSplitsFromSamples(
  samples: PolarRawSample[] | undefined,
  totalDistanceKm: number,
): StravaSplit[] {
  if (!Array.isArray(samples) || !(totalDistanceKm >= 0.2)) return [];
  const byType = (type: string) => samples.find(
    (sample) => String(sample["sample-type"]) === type,
  );
  const distanceSample = byType("10");
  if (!distanceSample?.data) return [];
  const rate = Number(distanceSample["recording-rate"] || 0);
  if (!(rate > 0)) return [];
  const distances = distanceSample.data.split(",").map((value) => Number(value));
  if (distances.length < 2 || distances.some((value) => !Number.isFinite(value) || value < 0)) {
    return [];
  }
  const totalMeters = distances[distances.length - 1];
  if (totalMeters < 200) return [];
  const expectedMeters = totalDistanceKm * 1000;
  if (Math.abs(totalMeters - expectedMeters) > expectedMeters * 0.2) return [];
  // Distância acumulada não anda para trás (pausa mantém o valor).
  for (let index = 1; index < distances.length; index += 1) {
    if (distances[index] < distances[index - 1] - 1) return [];
  }
  const hrSample = byType("0");
  const heartRates = hrSample?.data
    ? hrSample.data.split(",").map((value) => Number(value))
    : [];
  const hrRate = Number(hrSample?.["recording-rate"] || rate);

  const timeAt = (meters: number): number => {
    let prevDist = 0;
    let prevTime = 0;
    for (let index = 0; index < distances.length; index += 1) {
      const dist = distances[index];
      const time = index * rate;
      if (dist >= meters) {
        const span = dist - prevDist;
        if (span <= 0) return time;
        return prevTime + ((meters - prevDist) / span) * (time - prevTime);
      }
      prevDist = dist;
      prevTime = time;
    }
    return (distances.length - 1) * rate;
  };
  const avgHrBetween = (fromSeconds: number, toSeconds: number): number | undefined => {
    if (!heartRates.length || !(hrRate > 0)) return undefined;
    const values = heartRates.filter((value, index) => {
      const time = index * hrRate;
      return time > fromSeconds && time <= toSeconds && value > 0;
    });
    return values.length
      ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
      : undefined;
  };

  const totalKm = totalMeters / 1000;
  const splits: StravaSplit[] = [];
  const fullKm = Math.floor(totalKm);
  for (let km = 1; km <= fullKm; km += 1) {
    const start = timeAt((km - 1) * 1000);
    const end = timeAt(km * 1000);
    const seconds = Math.round(end - start);
    if (seconds < 60 || seconds > 3600) continue;
    splits.push({
      km, distanceKm: 1, paceSeconds: seconds, movingTimeSeconds: seconds,
      avgHeartRate: avgHrBetween(start, end),
    });
  }
  const restKm = Math.round((totalKm - fullKm) * 100) / 100;
  if (restKm >= 0.1) {
    const start = timeAt(fullKm * 1000);
    const end = timeAt(totalMeters);
    const seconds = Math.round(end - start);
    const pace = Math.round(seconds / restKm);
    if (seconds > 0 && pace >= 60 && pace <= 3600) {
      splits.push({
        km: fullKm + 1, distanceKm: restKm, paceSeconds: pace, movingTimeSeconds: seconds,
        avgHeartRate: avgHrBetween(start, end),
      });
    }
  }
  return splits;
}

/**
 * Resumo do exercício do AccessLink, sem mapa nem dado bruto.
 * start_time vem no horário local do relógio, com o deslocamento em
 * minutos em start_time_utc_offset; a data do casamento é a de
 * America/Sao_Paulo, como nas outras fontes.
 */
export function summarizePolarExercise(raw: PolarRawExercise): PolarActivitySummary | null {
  const id = raw.id != null ? String(raw.id) : "";
  const startLocal = String(raw.start_time || "");
  if (!id || !startLocal) return null;
  const offsetMinutes = Number(raw.start_time_utc_offset || 0);
  const asUtc = new Date(`${startLocal.replace(/Z$/, "")}Z`).getTime();
  if (!Number.isFinite(asUtc)) return null;
  const startedAt = new Date(asUtc - offsetMinutes * 60_000).toISOString();
  const distanceKm = Math.round((Number(raw.distance || 0) / 1000) * 100) / 100;
  const duration = parsePolarDuration(raw.duration);
  const pace = distanceKm > 0 && duration > 0 ? Math.round(duration / distanceKm) : undefined;
  const splits = polarSplitsFromSamples(raw.samples, distanceKm);
  return {
    polarActivityId: id,
    activityType: String(raw.sport || raw.detailed_sport_info || ""),
    startedAt,
    localDate: saoPauloDateOf(startedAt),
    distanceKm,
    durationSeconds: duration,
    avgPaceSeconds: pace && pace >= 60 && pace <= 3600 ? pace : undefined,
    avgHeartRate: raw.heart_rate?.average
      ? Math.round(Number(raw.heart_rate.average)) : undefined,
    ...(splits.length ? { splits } : {}),
  };
}

/** Casamento idêntico ao do Strava/Garmin: casou com o dia, feito sempre. */
export function matchPolarActivity(
  activity: Pick<PolarActivitySummary, "localDate">,
  planned: PlannedWorkoutRef[],
): PolarMatchOutcome {
  return matchStravaActivity(activity, planned);
}

export function polarMatchLabel(matchKind: string): string {
  if (matchKind === "feito") return "Treino do dia marcado como feito ✓";
  if (matchKind === "ja-registrado") return "Treino do dia já estava registrado";
  if (matchKind === "excluido") return "Treino excluído pelo treinador — atividade guardada, sem marcar outro treino";
  return "Sem treino na planilha nesse dia — entrou como avulso na evolução";
}

export function isPolarSetupMissing(error: { message?: string; code?: string } | null | undefined): boolean {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("polar_connections") ||
    message.includes("polar_activities") ||
    message.includes("polar_webhook") ||
    (message.includes("polar") && (message.includes("does not exist") || message.includes("schema cache")))
  );
}

export interface PolarWorkoutData {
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

/** Linhas do bloco "Dados do Polar": planejado × feito num olhar. */
export function polarDataLines(plannedKm: number, data: PolarWorkoutData): string[] {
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

export function polarAlertSummary(data: PolarWorkoutData): string {
  const parts = [kmBR(data.distanceKm)];
  const pace = formatStravaPace(data.avgPaceSeconds);
  if (pace) parts.push(`pace médio ${pace}`);
  const duration = formatStravaDuration(data.movingTimeSeconds);
  if (duration) parts.push(`em ${duration}`);
  return parts.join(" · ");
}

export function polarConnectedAlertMessage(studentName: string, connectedCount: number): string {
  const count = Math.max(1, Math.round(connectedCount) || 1);
  return `❤️ ${studentName} conectou o Polar. Agora são ${count} aluno(s) com Polar conectado.`;
}

export function polarConnectedDedupeKey(studentId: string, connectedAt: string): string {
  return `polar-conectado-${studentId}-${connectedAt}`;
}

export function shouldNotifyPolarConnection(existingConnection: unknown): boolean {
  return !existingConnection;
}
