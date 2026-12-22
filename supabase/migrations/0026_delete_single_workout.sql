-- YesPlay Runners — excluir um treino só da planilha de um aluno
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- delete_student_workout apaga, numa transação só, um único treino
-- publicado do aluno (ex.: aluno de 4 dias que vai fazer 3 — o
-- treinador tira o dia que sobra sem apagar a planilha inteira).
-- Se o treino já tinha feedback/registro, o registro sai junto (e
-- portanto sai da evolução e do ranking daquele dia). Atividade do
-- Strava vinculada não é apagada: fica guardada com
-- match_kind = 'excluido' e sem workout_id, para nunca recasar
-- sozinha num "Buscar últimos 7 dias" e marcar outro treino — só
-- volta a marcar um treino se o aluno vincular na mão, em
-- "Vincular a este treino", a um treino pendente da planilha.
-- Ciclo que ficar sem nenhum treino é removido. Só o treinador dono
-- do aluno pode executar; aluno e professor visitante não apagam
-- nada. Retorna true se o treino saiu.

-- Novo estado da atividade do Strava: treino excluído pelo treinador.
alter table public.strava_activities
  drop constraint if exists strava_activities_match_kind_check;
alter table public.strava_activities
  add constraint strava_activities_match_kind_check
  check (match_kind in ('feito', 'ja-registrado', 'avulso', 'excluido'));

create or replace function public.delete_student_workout(p_workout_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workout public.workouts%rowtype;
  v_student public.students%rowtype;
  v_cycle_remaining integer;
begin
  if not public.is_coach() then
    raise exception 'Somente o treinador pode excluir um treino do aluno.';
  end if;

  select * into v_workout
  from public.workouts
  where id = p_workout_id;

  if not found then
    raise exception 'Treino não encontrado. Recarregue a página e tente de novo.';
  end if;

  select * into v_student
  from public.students
  where id = v_workout.student_id;

  if not found or v_student.coach_id <> auth.uid() then
    raise exception 'Este aluno não está vinculado ao seu painel.';
  end if;

  -- Atividade do Strava vinculada: guarda o resumo, mas desvincula e
  -- marca 'excluido' para não recasar sozinha depois.
  update public.strava_activities
  set workout_id = null,
      match_kind = 'excluido',
      updated_at = now()
  where workout_id = p_workout_id;

  -- Registro do aluno naquele treino sai junto.
  delete from public.workout_feedback where workout_id = p_workout_id;
  delete from public.workouts where id = p_workout_id;

  -- Ciclo que ficou vazio some; ciclo com outros treinos continua.
  if v_workout.cycle_id is not null then
    select count(*) into v_cycle_remaining
    from public.workouts
    where cycle_id = v_workout.cycle_id;
    if v_cycle_remaining = 0 then
      delete from public.training_cycles where id = v_workout.cycle_id;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.delete_student_workout(uuid) from public, anon;
grant execute on function public.delete_student_workout(uuid) to authenticated;

notify pgrst, 'reload schema';
