-- YesPlay Runners — parciais por km do Strava
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada. Precisa do yesplay-strava.sql antes.
--
-- Guarda, junto do resumo já existente, as parciais por km de cada
-- atividade sincronizada (número do km, distância do parcial, pace,
-- tempo e FC média do parcial) para Jefferson verificar como foi o
-- treino km a km. Sem mapa/trajeto. A leitura segue a mesma regra do
-- resumo: aluno vê o próprio, treinador vê o dos alunos dele,
-- professor visitante não vê nada.
--
-- Sem esta coluna, a sincronização continua normal, só sem as
-- parciais; depois de executar, tocar em "Buscar últimos 7 dias" no
-- app traz as parciais das atividades já importadas.

alter table public.strava_activities
  add column if not exists splits jsonb;

comment on column public.strava_activities.splits is
  'Parciais por km do Strava: [{km, distanceKm, paceSeconds, movingTimeSeconds, avgHeartRate}]';

notify pgrst, 'reload schema';
