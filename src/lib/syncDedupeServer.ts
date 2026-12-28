import type { SupabaseClient } from "@supabase/supabase-js";
import { isSameRun, runCompleteness, type RunFingerprint } from "./syncDedupe";
import type { StravaSplit } from "./strava";

/**
 * Procura a mesma corrida já importada pela outra fonte
 * (Strava × Garmin × Polar) para o aluno. Achando, a segunda fonte não cria
 * registro novo: só completa o que falta (parciais/FC) no registro
 * que já existe e no feedback, preservando esforço/dor/comentário.
 * Assim ranking, evolução e cartões contam a corrida uma vez só.
 */

export type SyncSource = "strava" | "garmin" | "polar";

export interface CrossSourceDuplicate {
  table: "strava_activities" | "garmin_activities" | "polar_activities";
  id: string;
  workoutId: string | null;
  matchKind: string;
  fingerprint: RunFingerprint;
  hasSplits: boolean;
  hasHeartRate: boolean;
}

const TABLE: Record<SyncSource, CrossSourceDuplicate["table"]> = {
  strava: "strava_activities",
  garmin: "garmin_activities",
  polar: "polar_activities",
};

export async function findCrossSourceDuplicate(
  admin: SupabaseClient,
  studentId: string,
  otherSource: SyncSource | SyncSource[],
  run: RunFingerprint,
): Promise<CrossSourceDuplicate | null> {
  const sources = Array.isArray(otherSource) ? otherSource : [otherSource];
  for (const source of sources) {
    const duplicate = await findDuplicateInSource(admin, studentId, source, run);
    if (duplicate) return duplicate;
  }
  return null;
}

async function findDuplicateInSource(
  admin: SupabaseClient,
  studentId: string,
  otherSource: SyncSource,
  run: RunFingerprint,
): Promise<CrossSourceDuplicate | null> {
  const table = TABLE[otherSource];
  const durationColumn = otherSource === "strava" ? "moving_time_seconds" : "duration_seconds";
  const start = new Date(run.startedAt).getTime();
  if (!Number.isFinite(start)) return null;
  const from = new Date(start - 15 * 60 * 1000).toISOString();
  const to = new Date(start + 15 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from(table)
    .select(`id, workout_id, match_kind, started_at, distance_km, ${durationColumn}, avg_heart_rate, splits`)
    .eq("student_id", studentId)
    .gte("started_at", from)
    .lte("started_at", to)
    .limit(10);
  if (error || !data?.length) return null;
  for (const row of data as Record<string, unknown>[]) {
    const splits = Array.isArray(row.splits) ? row.splits : [];
    const fingerprint: RunFingerprint = {
      startedAt: String(row.started_at),
      distanceKm: Number(row.distance_km || 0),
      durationSeconds: Number(row[durationColumn] || 0),
      avgHeartRate: row.avg_heart_rate != null ? Number(row.avg_heart_rate) : undefined,
      splitsCount: splits.length || undefined,
    };
    if (isSameRun(run, fingerprint)) {
      return {
        table,
        id: String(row.id),
        workoutId: (row.workout_id as string) || null,
        matchKind: String(row.match_kind || ""),
        fingerprint,
        hasSplits: splits.length > 0,
        hasHeartRate: fingerprint.avgHeartRate != null,
      };
    }
  }
  return null;
}

/**
 * Completa o registro da outra fonte com o que a fonte nova tem de
 * mais completo (parciais/FC que faltavam) e, se a corrida já casou
 * com um treino, vincula a atividade avulsa duplicada a esse treino
 * como "ja-registrado" para não aparecer duas vezes como avulsa.
 * Nunca apaga nem sobrescreve dado existente.
 */
export async function enrichCrossSourceDuplicate(
  admin: SupabaseClient,
  duplicate: CrossSourceDuplicate,
  incoming: RunFingerprint & { splits?: StravaSplit[] },
  workoutId: string | null,
): Promise<void> {
  const patch: Record<string, unknown> = {};
  if (!duplicate.hasSplits && incoming.splits?.length) patch.splits = incoming.splits;
  if (!duplicate.hasHeartRate && incoming.avgHeartRate) {
    patch.avg_heart_rate = incoming.avgHeartRate;
  }
  if (workoutId && duplicate.matchKind === "avulso") {
    patch.workout_id = workoutId;
    patch.match_kind = "ja-registrado";
  }
  if (!Object.keys(patch).length) return;
  if (runCompleteness(incoming) < runCompleteness(duplicate.fingerprint)
    && !("workout_id" in patch)) return;
  await admin.from(duplicate.table)
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", duplicate.id);
}
