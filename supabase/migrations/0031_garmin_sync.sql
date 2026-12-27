-- YesPlay Runners — sincronização Garmin Connect (Activity API, Starter)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada.
--
-- Como funciona:
-- - O aluno toca "Conectar Garmin" uma vez e autoriza no Garmin
--   Connect (OAuth 2.0 com PKCE, permissão ACTIVITY_EXPORT). Os
--   tokens ficam só nesta tabela, sem nenhuma política de leitura
--   para o navegador: só o servidor do app (chave secreta) enxerga.
-- - A Garmin envia por push as atividades novas depois da conexão
--   (sem histórico anterior). garmin_activities guarda só o RESUMO
--   (distância, tempo, pace médio, FC média, data/hora, parciais por
--   km). Sem mapa/trajeto. Aluno vê as próprias, treinador as dos
--   alunos dele; professor visitante não vê nada.
-- - Casando com o treino planejado do dia, marca FEITO sozinho sempre
--   (mesma decisão do Strava); o aluno completa esforço, dor e
--   comentário depois. Feedback manual/arquivo nunca é sobrescrito.
-- - Desconectar no app ou revogar no Garmin apaga tokens e resumos.

create table if not exists public.garmin_connections (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.students(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  garmin_user_id text not null unique,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  permissions text not null default '',
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.garmin_activities (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  garmin_activity_id text not null unique,
  workout_id uuid references public.workouts(id) on delete set null,
  activity_type text not null,
  started_at timestamptz not null,
  local_date date not null,
  distance_km numeric(7,2) not null default 0,
  duration_seconds integer not null default 0,
  avg_pace_seconds integer,
  avg_heart_rate numeric(6,1),
  splits jsonb,
  -- feito: casou com o planejado e marcou feito
  -- ja-registrado: treino do dia já tinha feedback manual/arquivo
  -- avulso: sem treino planejado no dia (só evolução, sem ranking)
  -- excluido: treinador excluiu o treino; atividade guardada sem recasar
  match_kind text not null check (match_kind in ('feito', 'ja-registrado', 'avulso', 'excluido')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists garmin_activities_student_idx
  on public.garmin_activities (student_id, local_date desc);

alter table public.workout_feedback
  add column if not exists garmin_activity_id text;
create unique index if not exists workout_feedback_garmin_activity_idx
  on public.workout_feedback (garmin_activity_id)
  where garmin_activity_id is not null;

-- Alerta do treinador quando um aluno conecta ou um treino sincroniza.
alter table public.coach_notifications
  drop constraint if exists coach_notifications_kind_check;
alter table public.coach_notifications
  add constraint coach_notifications_kind_check
  check (kind in (
    'feedback', 'dor', 'treino-perdido', 'evolucao', 'atraso',
    'pagamento', 'mensagem', 'novo-aluno', 'aniversario', 'strava',
    'garmin'
  ));

alter table public.garmin_connections enable row level security;
alter table public.garmin_activities enable row level security;

revoke all on public.garmin_connections from anon, authenticated;
revoke all on public.garmin_activities from anon, authenticated;

drop policy if exists "aluno e treinador veem resumo garmin" on public.garmin_activities;
create policy "aluno e treinador veem resumo garmin" on public.garmin_activities
  for select to authenticated
  using (exists (
    select 1 from public.students s
    where s.id = garmin_activities.student_id
      and (s.profile_id = auth.uid() or s.coach_id = auth.uid())
  ));
grant select on public.garmin_activities to authenticated;

notify pgrst, 'reload schema';

-- Excluir um treino também guarda a atividade do Garmin sem recasar.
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
  select * into v_workout from public.workouts where id = p_workout_id;
  if not found then
    raise exception 'Treino não encontrado. Recarregue a página e tente de novo.';
  end if;
  select * into v_student from public.students where id = v_workout.student_id;
  if not found or v_student.coach_id <> auth.uid() then
    raise exception 'Este aluno não está vinculado ao seu painel.';
  end if;
  update public.strava_activities
  set workout_id = null, match_kind = 'excluido', updated_at = now()
  where workout_id = p_workout_id;
  update public.garmin_activities
  set workout_id = null, match_kind = 'excluido', updated_at = now()
  where workout_id = p_workout_id;
  delete from public.workout_feedback where workout_id = p_workout_id;
  delete from public.workouts where id = p_workout_id;
  if v_workout.cycle_id is not null then
    select count(*) into v_cycle_remaining
    from public.workouts where cycle_id = v_workout.cycle_id;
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
