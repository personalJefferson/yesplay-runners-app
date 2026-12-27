-- YesPlay Runners — feedback da atividade avulsa sincronizada
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada.
--
-- Aluno sem treino planejado no dia que fez uma prova/corrida: a
-- atividade do Strava/Garmin entra avulsa e agora ele completa
-- esforço, dor e comentário nela mesma. Não vira treino planejado e
-- não conta no ranking. Se depois vincular a um treino pendente, o
-- feedback acompanha para o registro daquele treino.
-- Leitura continua pelas políticas existentes (aluno dono e
-- treinador); a escrita é só pelo servidor do app.

alter table public.strava_activities
  add column if not exists effort smallint check (effort between 1 and 10),
  add column if not exists pain text,
  add column if not exists comment text,
  add column if not exists feedback_at timestamptz;

alter table public.garmin_activities
  add column if not exists effort smallint check (effort between 1 and 10),
  add column if not exists pain text,
  add column if not exists comment text,
  add column if not exists feedback_at timestamptz;
