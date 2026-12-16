-- Editar treino publicado é só do professor/treinador.
-- A policy "aluno atualiza status do próprio treino" (0001) permite UPDATE
-- na linha inteira: sem esta trava, o aluno poderia alterar título, data,
-- distância e descrição do próprio treino direto pela API, mesmo sem botão
-- na tela. Esta trigger limita quem não é treinador a mudar só o status
-- (feito/adaptado/não feito, usado ao enviar o feedback).

create or replace function public.enforce_workout_edit_coach_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sem usuário logado (service role/cron) ou treinador: sem restrição.
  if auth.uid() is null or public.is_coach() then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.cycle_id is distinct from old.cycle_id
     or new.student_id is distinct from old.student_id
     or new.week_number is distinct from old.week_number
     or new.scheduled_on is distinct from old.scheduled_on
     or new.weekday is distinct from old.weekday
     or new.title is distinct from old.title
     or new.workout_type is distinct from old.workout_type
     or new.description is distinct from old.description
     or new.planned_km is distinct from old.planned_km
     or new.created_at is distinct from old.created_at then
    raise exception 'Só o professor pode editar o treino. O aluno só marca como feito, adaptado ou não feito.';
  end if;

  return new;
end;
$$;

drop trigger if exists workouts_edit_coach_only on public.workouts;
create trigger workouts_edit_coach_only
before update on public.workouts
for each row execute function public.enforce_workout_edit_coach_only();

notify pgrst, 'reload schema';
