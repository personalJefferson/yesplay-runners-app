-- YesPlay Runners — excluir só a planilha ativa de um aluno (mantém o histórico)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- delete_student_active_plan apaga, numa transação só, apenas os treinos
-- publicados do aluno com data de hoje em diante (hoje em
-- America/Sao_Paulo), ainda pendentes e sem feedback registrado — a
-- parte ativa da planilha, para o treinador pôr outra no lugar.
-- Mantém treinos passados, treinos já registrados (feito/adaptado/não
-- feito), treinos sem data, todo o feedback, evolução, ranking,
-- cadastro, zonas, ficha de saúde, mensagens, provas, pagamentos,
-- convite e conta. Ciclo que ficar sem nenhum treino é removido; ciclo
-- com histórico continua. Como só saem treinos sem feedback, nenhum
-- alerta de feedback fica órfão (coach_notifications nem guarda
-- workout_id). Só o treinador dono do aluno pode executar; aluno e
-- professor visitante não apagam nada. Retorna quantos treinos saíram.

create or replace function public.delete_student_active_plan(p_student_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student public.students%rowtype;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_deleted integer;
begin
  if not public.is_coach() then
    raise exception 'Somente o treinador pode excluir a planilha ativa do aluno.';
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

  with target as (
    select w.id, w.cycle_id
    from public.workouts w
    join public.training_cycles c on c.id = w.cycle_id
    where w.student_id = p_student_id
      and c.status = 'published'
      and w.scheduled_on is not null
      and w.scheduled_on >= v_today
      and w.status = 'pending'
      and not exists (
        select 1 from public.workout_feedback f where f.workout_id = w.id
      )
  ),
  cycle_totals as (
    select w.cycle_id, count(*) as total
    from public.workouts w
    where w.cycle_id in (select cycle_id from target)
    group by w.cycle_id
  ),
  deleted as (
    delete from public.workouts w
    using target t
    where w.id = t.id
    returning w.cycle_id
  ),
  deleted_counts as (
    select cycle_id, count(*) as removed
    from deleted
    group by cycle_id
  ),
  removed_cycles as (
    -- Só remove o ciclo que ficou vazio com esta exclusão; ciclo com
    -- treino passado/registrado/sem data continua com o histórico.
    delete from public.training_cycles c
    using cycle_totals t
    join deleted_counts d on d.cycle_id = t.cycle_id
    where c.id = t.cycle_id
      and t.total = d.removed
    returning c.id
  )
  select (select count(*) from deleted) into v_deleted;

  return coalesce(v_deleted, 0);
end;
$$;

revoke all on function public.delete_student_active_plan(uuid) from public, anon;
grant execute on function public.delete_student_active_plan(uuid) to authenticated;

notify pgrst, 'reload schema';
