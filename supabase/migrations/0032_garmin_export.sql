-- YesPlay Runners — exportação de treinos planejados para o Garmin
-- Connect (Training API). Execute uma vez no SQL Editor do Supabase.
-- Idempotente: pode rodar de novo sem duplicar nada.
--
-- Como funciona:
-- - O aluno conectado ao Garmin, com a permissão de treinos
--   (WORKOUT_IMPORT) autorizada, toca "Enviar treinos para o Garmin"
--   e os treinos publicados de hoje até 14 dias vão para o calendário
--   do Garmin Connect dele, sincronizando para o relógio.
-- - garmin_workout_exports guarda o vínculo treino do app ↔ workout
--   do Garmin: reenviar atualiza o mesmo workout em vez de duplicar,
--   e treino excluído/despublicado sai do Garmin na próxima
--   sincronização. workout_id não tem chave estrangeira de propósito:
--   se o treinador excluir o treino, o vínculo sobrevive para o app
--   conseguir remover a cópia do Garmin.
-- - Só o servidor do app (chave secreta) enxerga esta tabela.

create table if not exists public.garmin_workout_exports (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  workout_id uuid not null unique,
  garmin_workout_id text not null,
  garmin_schedule_id text,
  garmin_owner_id text,
  scheduled_on date not null,
  title text not null default '',
  content_hash text not null default '',
  last_status text not null default '',
  last_error text,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists garmin_workout_exports_student_idx
  on public.garmin_workout_exports (student_id, scheduled_on);

alter table public.garmin_workout_exports enable row level security;

revoke all on public.garmin_workout_exports from anon, authenticated;

notify pgrst, 'reload schema';
