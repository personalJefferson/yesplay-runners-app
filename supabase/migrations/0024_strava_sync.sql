-- YesPlay Runners — sincronização Strava (piloto: Jefferson + 9 alunos)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada.
--
-- Como funciona:
-- - O aluno toca "Conectar Strava" uma vez e autoriza no Strava
--   (leitura de atividades, incluindo privadas). Os tokens ficam só
--   nesta tabela, sem nenhuma política de leitura para o navegador:
--   só o servidor do app (chave secreta) enxerga. Aluno nunca vê
--   token de outro; professor visitante nunca acessa.
-- - strava_activities guarda só o RESUMO de cada atividade (distância,
--   tempo, pace médio, FC média, data/hora). Sem mapa/trajeto.
--   O aluno vê as próprias e o treinador vê as dos alunos dele.
-- - Casando com o treino planejado do dia, marca FEITO sozinho sempre
--   (decisão de Jefferson em 2026-12-22); o aluno completa esforço,
--   dor e comentário depois no feedback. Feedback manual/arquivo já
--   existente nunca é duplicado nem sobrescrito.
-- - Só entra atividade de hoje em diante da conexão.

create table if not exists public.strava_connections (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.students(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  strava_athlete_id bigint not null unique,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  scope text not null default '',
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.strava_activities (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  strava_activity_id bigint not null unique,
  workout_id uuid references public.workouts(id) on delete set null,
  sport_type text not null,
  started_at timestamptz not null,
  local_date date not null,
  distance_km numeric(7,2) not null default 0,
  moving_time_seconds integer not null default 0,
  avg_pace_seconds integer,
  avg_heart_rate numeric(6,1),
  -- feito: casou com o planejado e marcou feito
  -- ja-registrado: treino do dia já tinha feedback manual/arquivo
  -- avulso: sem treino planejado no dia (só evolução, sem ranking)
  match_kind text not null check (match_kind in ('feito', 'ja-registrado', 'avulso')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists strava_activities_student_idx
  on public.strava_activities (student_id, local_date desc);

-- Configuração do aviso automático do Strava (webhook): uma linha só,
-- guardada pelo servidor. Sem leitura pelo navegador.
create table if not exists public.strava_webhook_config (
  id integer primary key check (id = 1),
  subscription_id bigint,
  verify_token text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Origem do feedback, para saber o que veio do Strava sem apagar
-- esforço/dor/comentário que o aluno escreveu depois.
alter table public.workout_feedback
  add column if not exists source text not null default 'manual';
alter table public.workout_feedback
  add column if not exists strava_activity_id bigint;
alter table public.workout_feedback
  add column if not exists avg_heart_rate numeric(6,1);
create unique index if not exists workout_feedback_strava_activity_idx
  on public.workout_feedback (strava_activity_id)
  where strava_activity_id is not null;

-- Alerta do treinador quando um treino sincroniza.
alter table public.coach_notifications
  drop constraint if exists coach_notifications_kind_check;
alter table public.coach_notifications
  add constraint coach_notifications_kind_check
  check (kind in (
    'feedback', 'dor', 'treino-perdido', 'evolucao', 'atraso',
    'pagamento', 'mensagem', 'novo-aluno', 'aniversario', 'strava'
  ));

alter table public.strava_connections enable row level security;
alter table public.strava_activities enable row level security;
alter table public.strava_webhook_config enable row level security;

-- Tokens e webhook: nenhuma política = navegador não lê nem escreve.
-- Só o servidor do app, com a chave secreta, acessa.
revoke all on public.strava_connections from anon, authenticated;
revoke all on public.strava_activities from anon, authenticated;
revoke all on public.strava_webhook_config from anon, authenticated;

-- Resumo da atividade: aluno vê o próprio, treinador vê o dos alunos
-- dele. Professor visitante não é nenhum dos dois: não vê nada.
drop policy if exists "aluno e treinador veem resumo strava" on public.strava_activities;
create policy "aluno e treinador veem resumo strava" on public.strava_activities
  for select to authenticated
  using (exists (
    select 1 from public.students s
    where s.id = strava_activities.student_id
      and (s.profile_id = auth.uid() or s.coach_id = auth.uid())
  ));
grant select on public.strava_activities to authenticated;

notify pgrst, 'reload schema';
