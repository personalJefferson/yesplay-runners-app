/**
 * Lista completa do ranking para o aluno.
 *
 * O aluno só carrega o próprio cadastro no app (RLS), então o ranking
 * dele nascia com uma linha só: ele mesmo (relato de Jefferson em
 * 2026-12-27). A lista completa vem do servidor (/api/ranking), que
 * devolve só nome, contagem e sequência de cada aluno ativo — nada de
 * ficha de saúde, mensalidade, mensagens ou treinos dos colegas.
 *
 * Regra vigente (decisão de Jefferson em 2026-12-26): feito e adaptado
 * contam igual, todos juntos, sequência desempata e depois o nome.
 * Aluno ativo sem nenhum treino realizado aparece com 0, para a lista
 * ser completa de verdade. Pausado fica fora enquanto estiver pausado.
 */

export interface RankingStudentRow {
  id: string;
  full_name: string;
  paused_at?: string | null;
  profile_id?: string | null;
}

export interface RankingWorkoutRow {
  id: string;
  student_id: string;
  /** Status gravado no treino: pending | done | adapted | missed. */
  status: string;
  /** Data do treino (aaaa-mm-dd), para o ranking do mês corrente. */
  scheduled_on?: string | null;
}

export interface RankingFeedbackRow {
  workout_id: string;
  student_id: string;
  /** Status do registro: done | adapted | missed. */
  status: string;
  created_at: string;
}

export interface RankingRow {
  name: string;
  completedWorkouts: number;
  streak: number;
  position: number;
  isSelf: boolean;
}

export function buildRankingRows(
  students: RankingStudentRow[],
  workouts: RankingWorkoutRow[],
  feedback: RankingFeedbackRow[],
  selfProfileId?: string,
  monthISO?: string,
): RankingRow[] {
  const feedbackByWorkout = new Map(feedback.map((row) => [row.workout_id, row]));
  const completedByStudent = new Map<string, number>();
  for (const workout of workouts) {
    const status = feedbackByWorkout.get(workout.id)?.status || workout.status;
    if (
      (status === "done" || status === "adapted") &&
      (!monthISO || workout.scheduled_on?.startsWith(monthISO))
    ) {
      completedByStudent.set(
        workout.student_id,
        (completedByStudent.get(workout.student_id) || 0) + 1,
      );
    }
  }

  const feedbackByStudent = new Map<string, RankingFeedbackRow[]>();
  for (const row of feedback) {
    const list = feedbackByStudent.get(row.student_id) || [];
    list.push(row);
    feedbackByStudent.set(row.student_id, list);
  }
  const streakOf = (studentId: string): number => {
    const rows = [...(feedbackByStudent.get(studentId) || [])].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    let streak = 0;
    for (const row of rows) {
      if (row.status === "missed") break;
      streak += 1;
    }
    return streak;
  };

  return students
    .filter((student) => !student.paused_at)
    .map((student) => ({
      name: student.full_name,
      completedWorkouts: completedByStudent.get(student.id) || 0,
      streak: streakOf(student.id),
      isSelf: Boolean(selfProfileId && student.profile_id === selfProfileId),
    }))
    .sort(
      (a, b) =>
        b.completedWorkouts - a.completedWorkouts ||
        b.streak - a.streak ||
        a.name.localeCompare(b.name, "pt-BR"),
    )
    .map((row, index) => ({ ...row, position: index + 1 }));
}
