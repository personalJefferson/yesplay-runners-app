-- YesPlay Runners — feedback do treinador no cartão do treino
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada.
--
-- Pedido de Jefferson em 2026-12-27: em Treinos do aluno, ao lado de
-- Editar/Excluir, um botão para ele dar o feedback sobre o treino
-- feito sem sair para a aba Mensagens. Um comentário por treino (ou
-- por corrida avulsa sincronizada), editável e apagável pelo
-- treinador. O aluno vê no cartão do treino e recebe o aviso em
-- Mensagens (message_id guarda esse aviso; editar atualiza os dois
-- sem novo push, apagar remove os dois).
-- Não confundir com o feedback do aluno (workout_feedback), intacto.
-- Escrita só pelo servidor do app; leitura: treinador dono e o
-- próprio aluno. Professor visitante não lê nada real.

create table if not exists public.coach_workout_comments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  workout_id uuid references public.workouts(id) on delete cascade,
  activity_source text check (activity_source in ('strava', 'garmin')),
  activity_id uuid,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  message_id uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (workout_id is not null and activity_source is null and activity_id is null)
    or (workout_id is null and activity_source is not null and activity_id is not null)
  )
);

create unique index if not exists coach_workout_comments_workout_idx
  on public.coach_workout_comments(workout_id) where workout_id is not null;
create unique index if not exists coach_workout_comments_activity_idx
  on public.coach_workout_comments(activity_source, activity_id) where activity_id is not null;
create index if not exists coach_workout_comments_student_idx
  on public.coach_workout_comments(student_id, created_at desc);

alter table public.coach_workout_comments enable row level security;

revoke all on public.coach_workout_comments from anon, authenticated;
grant select on public.coach_workout_comments to authenticated;
grant all on public.coach_workout_comments to service_role;

drop policy if exists "treinador lê feedback dele nos treinos" on public.coach_workout_comments;
create policy "treinador lê feedback dele nos treinos"
  on public.coach_workout_comments
  for select using (coach_id = auth.uid() and public.is_coach());

drop policy if exists "aluno lê feedback do treinador nos treinos dele" on public.coach_workout_comments;
create policy "aluno lê feedback do treinador nos treinos dele"
  on public.coach_workout_comments
  for select using (student_id = public.current_student_id());

notify pgrst, 'reload schema';
