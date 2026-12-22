-- Preparação longa gera ciclo com mais de 12 semanas (meses de
-- preparação x 4, até 48; período por datas pode passar disso).
-- A faixa original (1..12) barrava a publicação desses ciclos.
-- Idempotente: pode executar mais de uma vez.
alter table public.training_cycles
  drop constraint if exists training_cycles_weeks_check;
alter table public.training_cycles
  add constraint training_cycles_weeks_check check (weeks between 1 and 104);
