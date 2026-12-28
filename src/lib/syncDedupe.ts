/**
 * Deduplicação entre fontes de sincronização (Strava × Garmin × Polar).
 *
 * Aluno com mais de uma fonte conectada pode mandar a MESMA corrida
 * por duas delas (relógio que também envia ao Strava, por exemplo). A corrida conta
 * uma vez só: mesmo início aproximado e distância/duração compatíveis
 * = mesma corrida. Corridas diferentes no mesmo dia (início distante
 * ou distância/duração bem diferentes) entram as duas.
 */

export interface RunFingerprint {
  startedAt: string;
  distanceKm: number;
  durationSeconds: number;
  avgHeartRate?: number;
  splitsCount?: number;
}

/** Início pode variar segundos entre fontes; 10 min cobre relógio adiantado. */
export const SAME_RUN_START_WINDOW_SECONDS = 10 * 60;

export function isSameRun(a: RunFingerprint, b: RunFingerprint): boolean {
  const startA = new Date(a.startedAt).getTime();
  const startB = new Date(b.startedAt).getTime();
  if (!Number.isFinite(startA) || !Number.isFinite(startB)) return false;
  if (Math.abs(startA - startB) > SAME_RUN_START_WINDOW_SECONDS * 1000) return false;
  const distanceDiff = Math.abs(a.distanceKm - b.distanceKm);
  const distanceTolerance = Math.max(0.3, Math.max(a.distanceKm, b.distanceKm) * 0.03);
  if (distanceDiff > distanceTolerance) return false;
  if (a.durationSeconds > 0 && b.durationSeconds > 0) {
    const durationDiff = Math.abs(a.durationSeconds - b.durationSeconds);
    const durationTolerance = Math.max(180, Math.max(a.durationSeconds, b.durationSeconds) * 0.08);
    if (durationDiff > durationTolerance) return false;
  }
  return true;
}

/** Fonte mais completa: parciais valem mais, depois FC. */
export function runCompleteness(run: RunFingerprint): number {
  return (run.splitsCount ? 2 : 0) + (run.avgHeartRate ? 1 : 0);
}
