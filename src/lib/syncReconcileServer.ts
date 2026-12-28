import type { SupabaseClient } from "@supabase/supabase-js";
import { stravaAlertSummary } from "./strava";
import { garminAlertSummary } from "./garmin";
import { polarAlertSummary } from "./polar";

/**
 * Reconcilia treino sincronizado preso em "pendente" (relato de
 * Jefferson em 2026-12-28: Rodagem · 7 km com Dados do Strava e
 * parciais no cartão, mas o treino não alterou para feito).
 *
 * Como isso acontecia: a atividade era gravada já vinculada ao treino
 * do dia (workout_id + match_kind feito/ja-registrado) e só depois o
 * status/feedback eram aplicados, sem conferir erro. Se essa segunda
 * parte falhasse — ou o feedback fosse apagado depois — o treino
 * ficava pendente para sempre, porque reimportar a mesma atividade
 * caía no caminho "já existe" e devolvia "ignorado" sem reaplicar o
 * casamento. E no desfecho "ja-registrado" o status nunca era tocado.
 *
 * Regra da reconciliação (a de Jefferson: casou com o treino do dia,
 * marca feito sempre):
 * - Só atividade VINCULADA a treino do MESMO dia local
 *   (America/Sao_Paulo) e com match_kind feito/ja-registrado.
 *   Avulsa/prova (sem vínculo) e treino de outro dia nunca entram —
 *   prova continua fora do ranking e "voltar para pendente", que
 *   desvincula a atividade, continua valendo.
 * - Só corrige quando não há registro do aluno mandando no status:
 *   sem feedback, ou feedback ainda "pending". Feedback manual
 *   feito/adaptado/não feito é preservado (esforço, dor e comentário
 *   intactos); nesse caso só alinhamos a linha do treino ao registro.
 * - Cria/completa o feedback com o resumo sincronizado e o
 *   esforço/dor/comentário que a atividade avulsa carregava, marca o
 *   treino como feito e avisa o treinador uma vez só (dedupe_key).
 */

interface SourceConfig {
  table: "strava_activities" | "garmin_activities" | "polar_activities";
  source: "strava" | "garmin" | "polar";
  externalColumn: "strava_activity_id" | "garmin_activity_id" | "polar_activity_id";
  durationColumn: "moving_time_seconds" | "duration_seconds";
  label: string;
  emoji: string;
}

const SOURCES: SourceConfig[] = [
  {
    table: "strava_activities", source: "strava",
    externalColumn: "strava_activity_id",
    durationColumn: "moving_time_seconds", label: "Strava", emoji: "🏃",
  },
  {
    table: "garmin_activities", source: "garmin",
    externalColumn: "garmin_activity_id",
    durationColumn: "duration_seconds", label: "Garmin", emoji: "⌚",
  },
  {
    table: "polar_activities", source: "polar",
    externalColumn: "polar_activity_id",
    durationColumn: "duration_seconds", label: "Polar", emoji: "❤️",
  },
];

type Row = Record<string, unknown>;

function chunk<T>(items: T[], size: number): T[][] {
  const parts: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    parts.push(items.slice(index, index + size));
  }
  return parts;
}

/**
 * Corrige os treinos presos em pendente dos alunos dados e devolve
 * quantos foram marcados como feito. Idempotente: rodar de novo com
 * tudo certo não muda nada nem duplica aviso.
 */
export async function reconcileSyncedWorkouts(
  admin: SupabaseClient,
  studentIds: string[],
): Promise<number> {
  const ids = [...new Set(studentIds.filter(Boolean))];
  if (!ids.length) return 0;

  // Candidatos: treino pendente datado, ou registro ainda pendente
  // (a tela mostra o status do registro quando ele existe).
  const candidateIds = new Set<string>();
  for (const part of chunk(ids, 100)) {
    const { data: pendingWorkouts } = await admin
      .from("workouts")
      .select("id")
      .in("student_id", part)
      .eq("status", "pending")
      .not("scheduled_on", "is", null)
      .limit(1000);
    for (const row of pendingWorkouts || []) candidateIds.add(row.id);
    const { data: pendingFeedback } = await admin
      .from("workout_feedback")
      .select("workout_id")
      .in("student_id", part)
      .eq("status", "pending")
      .limit(1000);
    for (const row of pendingFeedback || []) candidateIds.add(row.workout_id);
  }
  if (!candidateIds.size) return 0;

  const workouts = new Map<string, Row>();
  for (const part of chunk([...candidateIds], 200)) {
    const { data } = await admin
      .from("workouts")
      .select("id, student_id, scheduled_on, status")
      .in("id", part);
    for (const row of data || []) workouts.set(row.id, row as Row);
  }
  const feedbackByWorkout = new Map<string, Row>();
  for (const part of chunk([...candidateIds], 200)) {
    const { data } = await admin
      .from("workout_feedback")
      .select("id, workout_id, status, actual_km, avg_pace_seconds, avg_heart_rate, duration_minutes, effort, pain, comment")
      .in("workout_id", part);
    for (const row of data || []) feedbackByWorkout.set(row.workout_id, row as Row);
  }

  // Atividades vinculadas a esses treinos, nas três fontes.
  interface LinkedActivity { config: SourceConfig; row: Row }
  const linkedByWorkout = new Map<string, LinkedActivity[]>();
  for (const config of SOURCES) {
    for (const part of chunk([...candidateIds], 200)) {
      const { data, error } = await admin
        .from(config.table)
        .select(`id, student_id, workout_id, match_kind, local_date, distance_km, ${config.durationColumn}, avg_pace_seconds, avg_heart_rate, ${config.externalColumn}, effort, pain, comment`)
        .in("workout_id", part)
        .in("match_kind", ["feito", "ja-registrado"]);
      if (error) continue; // tabela ainda não ativada: a outra fonte segue
      for (const row of (data || []) as Row[]) {
        const workoutId = String(row.workout_id);
        const list = linkedByWorkout.get(workoutId) || [];
        list.push({ config, row });
        linkedByWorkout.set(workoutId, list);
      }
    }
  }
  if (!linkedByWorkout.size) return 0;

  // Nome/coach só para o aviso ao treinador.
  const students = new Map<string, Row>();
  const involvedStudentIds = [...new Set(
    [...linkedByWorkout.keys()]
      .map((workoutId) => String(workouts.get(workoutId)?.student_id || ""))
      .filter(Boolean),
  )];
  for (const part of chunk(involvedStudentIds, 200)) {
    const { data } = await admin
      .from("students").select("id, coach_id, full_name").in("id", part);
    for (const row of data || []) students.set(row.id, row as Row);
  }

  let fixed = 0;
  const now = new Date().toISOString();
  for (const [workoutId, activities] of linkedByWorkout) {
    const workout = workouts.get(workoutId);
    if (!workout?.scheduled_on) continue;
    const scheduledOn = String(workout.scheduled_on).slice(0, 10);
    // Só o treino do mesmo dia local da atividade: vínculo com treino
    // de outro dia é extra/prova e nunca marca feito aqui.
    const activity = activities.find(
      (item) => String(item.row.local_date).slice(0, 10) === scheduledOn,
    );
    if (!activity) continue;
    const feedback = feedbackByWorkout.get(workoutId);
    if (feedback && feedback.status !== "pending") {
      // Registro do aluno manda (feito/adaptado/não feito manual):
      // só alinha a linha do treino, sem tocar no registro.
      if (workout.status !== feedback.status) {
        await admin.from("workouts")
          .update({ status: feedback.status, updated_at: now })
          .eq("id", workoutId);
      }
      continue;
    }

    const { config, row } = activity;
    const distanceKm = Number(row.distance_km || 0);
    const durationSeconds = Number(row[config.durationColumn] || 0);
    const summary = {
      status: "done",
      actual_km: distanceKm || null,
      duration_minutes: durationSeconds
        ? Math.round((durationSeconds / 60) * 100) / 100 : null,
      avg_pace_seconds: row.avg_pace_seconds ?? null,
      avg_heart_rate: row.avg_heart_rate ?? null,
      source: config.source,
      [config.externalColumn]: row[config.externalColumn],
      updated_at: now,
    };
    if (feedback) {
      // Registro pendente: vira feito completando o que falta, sem
      // apagar esforço/dor/comentário que o aluno já escreveu.
      const fill: Row = { ...summary };
      if (feedback.actual_km != null) delete fill.actual_km;
      if (feedback.avg_pace_seconds != null) delete fill.avg_pace_seconds;
      if (feedback.avg_heart_rate != null) delete fill.avg_heart_rate;
      if (feedback.duration_minutes != null) delete fill.duration_minutes;
      if (!feedback.effort && row.effort) fill.effort = row.effort;
      if (!feedback.pain && row.pain) fill.pain = row.pain;
      if (!feedback.comment && row.comment) fill.comment = row.comment;
      await admin.from("workout_feedback").update(fill).eq("id", feedback.id);
    } else {
      await admin.from("workout_feedback").upsert({
        workout_id: workoutId,
        student_id: workout.student_id,
        ...summary,
        effort: row.effort ?? null,
        pain: row.pain ?? null,
        comment: row.comment ?? null,
      }, { onConflict: "workout_id", ignoreDuplicates: true });
    }
    const { error: workoutError } = await admin.from("workouts")
      .update({ status: "done", updated_at: now })
      .eq("id", workoutId);
    if (workoutError) continue;
    fixed += 1;

    const student = students.get(String(workout.student_id));
    if (student?.coach_id) {
      const alertInput = {
        distanceKm, movingTimeSeconds: durationSeconds,
        avgPaceSeconds: row.avg_pace_seconds != null ? Number(row.avg_pace_seconds) : undefined,
      };
      const alertSummary = config.source === "strava"
        ? stravaAlertSummary(alertInput)
        : config.source === "garmin"
          ? garminAlertSummary(alertInput)
          : polarAlertSummary(alertInput);
      // Mesmo dedupe_key da importação: se o aviso original já saiu,
      // este não duplica; se nunca saiu, o treinador fica sabendo.
      await admin.from("coach_notifications").insert({
        coach_id: student.coach_id,
        student_id: workout.student_id,
        kind: config.source,
        message: `${config.emoji} Treino sincronizado do ${config.label}: ${student.full_name} fez ${alertSummary} e o treino do dia foi marcado como feito. Confira os dados do ${config.label} em Treinos do aluno.`,
        urgent: false,
        dedupe_key: `${config.source}-${row[config.externalColumn]}`,
      });
    }
  }
  return fixed;
}
