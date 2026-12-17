-- YesPlay Runners — excluir todos os treinos de um aluno (mantém o cadastro)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- delete_student_workouts apaga, numa transação só, os ciclos, treinos e
-- feedback do aluno — e os alertas nascidos desse feedback (feedback, dor,
-- treino perdido, evolução), para não sobrar aviso órfão. Mantém cadastro,
-- zonas, ficha de saúde, mensagens, provas, pagamentos, convite e conta.
-- Só o treinador dono do aluno pode executar. Não tem volta.

create or replace function public.delete_student_workouts(p_student_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student public.students%rowtype;
  v_workouts integer;
begin
  if not public.is_coach() then
    raise exception 'Somente o treinador pode excluir os treinos do aluno.';
  end if;

  select * into v_student
  from public.students
  where id = p_student_id;

  if not found then
    raise exception 'Aluno não encontrado.';
  end if;

  if v_student.coach_id <> auth.uid() then
    raise exception 'Este aluno não está vinculado ao seu painel.';
  end if;

  select count(*) into v_workouts
  from public.workouts
  where student_id = p_student_id;

  -- Alertas do feedback apagado somem junto; mensagem, pagamento, atraso
  -- e novo aluno continuam, porque o cadastro continua.
  delete from public.coach_notifications
  where student_id = p_student_id
    and kind in ('feedback', 'dor', 'treino-perdido', 'evolucao');

  delete from public.workout_feedback where student_id = p_student_id;
  delete from public.workouts where student_id = p_student_id;
  delete from public.training_cycles where student_id = p_student_id;

  return v_student.full_name || ':' || v_workouts::text;
end;
$$;

revoke all on function public.delete_student_workouts(uuid) from public, anon;
grant execute on function public.delete_student_workouts(uuid) to authenticated;

notify pgrst, 'reload schema';
