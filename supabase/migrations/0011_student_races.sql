-- YesPlay Runners — provas do aluno (prova alvo do ciclo de treinos)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
-- O aluno cadastra as próprias provas; o treinador vê (e pode editar) as de
-- todos os alunos. A próxima prova principal orienta o gerador de ciclo:
-- o rascunho mira a prova, com semana leve (taper) e a prova no dia dela,
-- sempre editável e publicado só com a aprovação do treinador.

create table if not exists public.student_races (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  race_date date not null,
  distance_km numeric(6,2) not null check (distance_km > 0 and distance_km <= 300),
  goal_time text check (goal_time is null or char_length(goal_time) <= 30),
  location text check (location is null or char_length(location) <= 120),
  priority text not null default 'principal' check (priority in ('principal', 'secundaria')),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_races_student_date_idx
  on public.student_races(student_id, race_date);

alter table public.student_races enable row level security;

revoke all on public.student_races from anon, authenticated;
grant select, insert, update, delete on public.student_races to authenticated;
grant all on public.student_races to service_role;

-- Treinador lê e edita as provas de todos os alunos dele.
drop policy if exists "treinador gerencia provas dos alunos" on public.student_races;
create policy "treinador gerencia provas dos alunos" on public.student_races
for all using (public.is_coach()) with check (public.is_coach());

-- Aluno lê, cadastra, edita e apaga somente as próprias provas.
drop policy if exists "aluno gerencia as próprias provas" on public.student_races;
create policy "aluno gerencia as próprias provas" on public.student_races
for all using (student_id = public.current_student_id())
with check (student_id = public.current_student_id());

notify pgrst, 'reload schema';
