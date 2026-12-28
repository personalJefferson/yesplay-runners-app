import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPages } from "./pagedQuery";
import {
  buildRankingRows,
  type RankingFeedbackRow,
  type RankingRow,
  type RankingStudentRow,
  type RankingWorkoutRow,
} from "./ranking";
import { getSupabaseAdminClient } from "./supabase";

/**
 * Lista completa do ranking no servidor.
 *
 * O aluno só enxerga o próprio cadastro (RLS), então a lista com todos
 * os colegas nasce aqui, com a chave do servidor, devolvendo só nome,
 * contagem de treinos realizados e sequência. Ficha de saúde,
 * mensalidade, mensagens e treinos dos outros alunos nunca saem daqui.
 * Professor visitante não chama esta rota (a rota recusa o papel) e
 * aluno pausado/bloqueado também não: a tela dele nem mostra ranking.
 */

export interface RankingOutcome {
  ok: boolean;
  status: number;
  message?: string;
  rows: RankingRow[];
}

export async function loadRankingForActor(
  actor: { userId: string; role: string },
  admin: SupabaseClient | null = getSupabaseAdminClient(),
): Promise<RankingOutcome> {
  if (actor.role !== "coach" && actor.role !== "student") {
    return {
      ok: false,
      status: 403,
      message: "Este acesso é somente visualização e não pode usar este recurso.",
      rows: [],
    };
  }
  if (!admin) {
    return {
      ok: false,
      status: 503,
      message: "Ranking ainda não configurado no servidor.",
      rows: [],
    };
  }

  let coachId = actor.userId;
  if (actor.role === "student") {
    const { data: self, error } = await admin
      .from("students")
      .select("coach_id, paused_at, manual_block")
      .eq("profile_id", actor.userId)
      .eq("active", true)
      .maybeSingle();
    if (error || !self?.coach_id) {
      return { ok: false, status: 403, message: "Seu acesso não está ativo no app.", rows: [] };
    }
    if (self.paused_at || self.manual_block) {
      return { ok: false, status: 403, message: "Ranking indisponível para esta conta.", rows: [] };
    }
    coachId = self.coach_id;
  }

  const { data: studentRows, error: studentsError } = await admin
    .from("students")
    .select("id, full_name, paused_at, profile_id")
    .eq("active", true)
    .eq("coach_id", coachId)
    .order("full_name");
  if (studentsError) {
    return { ok: false, status: 503, message: "Não consegui carregar o ranking agora.", rows: [] };
  }
  const students = (studentRows || []) as RankingStudentRow[];
  const studentIds = students.map((student) => student.id);
  if (!studentIds.length) return { ok: true, status: 200, rows: [] };

  // Mesma base da contagem do painel: treinos de ciclos publicados,
  // com o registro (feedback) mandando no status. Paginado para não
  // cortar em 1.000 linhas com dezembro + janeiro publicados.
  const [workoutResult, feedbackResult] = await Promise.all([
    fetchAllPages<RankingWorkoutRow>((from, to) =>
      admin
        .from("workouts")
        .select("id, student_id, status, scheduled_on, training_cycles!inner(status)")
        .in("student_id", studentIds)
        .eq("training_cycles.status", "published")
        .order("id")
        .range(from, to),
    ),
    fetchAllPages<RankingFeedbackRow>((from, to) =>
      admin
        .from("workout_feedback")
        .select("workout_id, student_id, status, created_at")
        .in("student_id", studentIds)
        .order("created_at", { ascending: false })
        .order("workout_id")
        .range(from, to),
    ),
  ]);
  if (workoutResult.error || feedbackResult.error) {
    return { ok: false, status: 503, message: "Não consegui carregar o ranking agora.", rows: [] };
  }

  return {
    ok: true,
    status: 200,
    rows: buildRankingRows(
      students,
      workoutResult.data || [],
      feedbackResult.data || [],
      actor.role === "student" ? actor.userId : undefined,
      // Ranking do mês corrente (America/Sao_Paulo), zerando na virada.
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
      }).format(new Date()),
    ),
  };
}
