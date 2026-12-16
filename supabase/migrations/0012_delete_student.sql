-- YesPlay Runners — excluir aluno e apagar feedback individual
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- delete_student apaga, numa transação só, tudo do aluno: alertas,
-- mensagens, provas, feedback, treinos e ciclos, pagamentos, convites,
-- o cadastro e o perfil dele no app. Só o treinador dono do aluno pode
-- executar. A conta de login (Supabase Auth) não é apagada por aqui:
-- sem perfil e sem convite válido, o aluno excluído não volta a entrar
-- (cadastro continua somente por convite). Para apagar também o login,
-- remova o usuário em Authentication -> Users no painel do Supabase.

create or replace function public.delete_student(p_student_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student public.students%rowtype;
begin
  if not public.is_coach() then
    raise exception 'Somente o treinador pode excluir aluno.';
  end if;

  select * into v_student
  from public.students
  where id = p_student_id;

  if not found then
    raise exception 'Aluno não encontrado. Ele pode já ter sido excluído.';
  end if;

  if v_student.coach_id <> auth.uid() then
    raise exception 'Este aluno não está vinculado ao seu painel.';
  end if;

  -- Ordem respeitando as chaves estrangeiras. As tabelas de mensagens e
  -- provas só existem depois dos SQLs delas; se ainda não existirem,
  -- pula sem erro.
  delete from public.coach_notifications where student_id = p_student_id;
  delete from public.message_log where student_id = p_student_id;

  if to_regclass('public.messages') is not null then
    execute 'delete from public.messages where student_id = $1' using p_student_id;
  end if;

  if to_regclass('public.student_races') is not null then
    execute 'delete from public.student_races where student_id = $1' using p_student_id;
  end if;

  delete from public.workout_feedback where student_id = p_student_id;
  delete from public.workouts where student_id = p_student_id;
  delete from public.training_cycles where student_id = p_student_id;
  delete from public.payments where student_id = p_student_id;
  delete from public.student_invites where student_id = p_student_id;

  if v_student.profile_id is not null then
    -- Convites aceitos por esse login (mesmo sem aluno vinculado) e
    -- mensagens enviadas por ele não podem sobrar segurando o perfil.
    delete from public.student_invites where accepted_by = v_student.profile_id;
    if to_regclass('public.messages') is not null then
      execute 'delete from public.messages where sender_profile_id = $1' using v_student.profile_id;
    end if;
  end if;

  delete from public.students where id = p_student_id;

  -- Perfil do aluno no app (nunca o do treinador). Sem perfil, o login
  -- antigo não entra mais e cadastro novo só nasce por convite.
  if v_student.profile_id is not null and v_student.profile_id <> auth.uid() then
    delete from public.profiles
    where id = v_student.profile_id and role = 'student';
  end if;

  return v_student.full_name;
end;
$$;

revoke all on function public.delete_student(uuid) from public, anon;
grant execute on function public.delete_student(uuid) to authenticated;

-- Apagar uma mensagem de feedback individual: o treinador pode apagar o
-- feedback de um treino sem excluir o aluno. (Alertas de
-- coach_notifications ele já podia apagar pela política existente.)
drop policy if exists "treinador apaga feedback" on public.workout_feedback;
create policy "treinador apaga feedback" on public.workout_feedback
for delete using (public.is_coach());

notify pgrst, 'reload schema';
