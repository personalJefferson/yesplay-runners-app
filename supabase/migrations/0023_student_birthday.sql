-- YesPlay Runners — data de nascimento e lembrete de aniversário
-- Pedido de Jefferson em 2026-12-21: no cadastro do aluno, pôr a data
-- de nascimento e, no dia do aniversário, mandar um lembrete para ele.
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada.
--
-- Como funciona:
-- - students.birth_date é opcional e privado: a RLS existente já limita
--   a leitura (treinador vê os alunos dele, aluno só o próprio cadastro,
--   professor visitante não vê aluno real) e o ranking não expõe a data.
-- - No dia do aniversário (America/Sao_Paulo), a régua diária do app
--   cria um alerta em coach_notifications e dispara push só para o
--   treinador. Nada é enviado ao aluno automaticamente.
-- - dedupe_key garante um lembrete por aluno por ano, mesmo se a régua
--   rodar duas vezes (cron + abertura do painel no mesmo dia).

alter table public.students
  add column if not exists birth_date date
    check (birth_date is null or birth_date >= date '1900-01-01');

comment on column public.students.birth_date is
  'Data de nascimento opcional do aluno; só treinador e o próprio aluno veem.';

-- Novo tipo de alerta e chave anti-duplicação dos alertas gerados
-- pela régua (aniversário). Alertas antigos ficam com dedupe_key nulo.
alter table public.coach_notifications
  add column if not exists dedupe_key text;

alter table public.coach_notifications
  drop constraint if exists coach_notifications_kind_check;
alter table public.coach_notifications
  add constraint coach_notifications_kind_check
  check (kind in (
    'feedback', 'dor', 'treino-perdido', 'evolucao', 'atraso',
    'pagamento', 'mensagem', 'novo-aluno', 'aniversario'
  ));

create unique index if not exists coach_notifications_dedupe_key_idx
  on public.coach_notifications (dedupe_key)
  where dedupe_key is not null;

-- O aluno corrige a própria data de nascimento na ficha, junto da
-- ficha de saúde, pela mesma função restrita (nunca ganha update geral
-- em students: mensalidade, bloqueio e pausa seguem só do treinador).
drop function if exists public.update_my_health_profile(text, text, numeric, numeric, numeric);
create or replace function public.update_my_health_profile(
  p_injury_history text,
  p_health_conditions text,
  p_weight_kg numeric,
  p_height_cm numeric,
  p_body_fat_percent numeric,
  p_birth_date date default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Faça login antes de atualizar sua ficha de saúde.';
  end if;
  if p_weight_kg is not null and (p_weight_kg < 20 or p_weight_kg > 300) then
    raise exception 'Peso fora da faixa: informe entre 20 e 300 kg, ou deixe vazio.';
  end if;
  if p_height_cm is not null and (p_height_cm < 100 or p_height_cm > 250) then
    raise exception 'Altura fora da faixa: informe em cm, por exemplo 175, ou deixe vazio.';
  end if;
  if p_body_fat_percent is not null and (p_body_fat_percent < 1 or p_body_fat_percent > 70) then
    raise exception 'Percentual de gordura fora da faixa: informe entre 1%% e 70%%, ou deixe vazio.';
  end if;
  if p_birth_date is not null and (
    p_birth_date > (now() at time zone 'America/Sao_Paulo')::date
    or p_birth_date < date '1900-01-01'
  ) then
    raise exception 'Data de nascimento inválida: confira dia, mês e ano, ou deixe vazio.';
  end if;

  update public.students
  set injury_history = nullif(btrim(coalesce(p_injury_history, '')), ''),
      health_conditions = nullif(btrim(coalesce(p_health_conditions, '')), ''),
      weight_kg = p_weight_kg,
      height_cm = p_height_cm,
      body_fat_percent = p_body_fat_percent,
      birth_date = p_birth_date,
      updated_at = now()
  where profile_id = auth.uid();

  if not found then
    raise exception 'Cadastro de aluno não encontrado para este login.';
  end if;
end;
$$;

revoke all on function public.update_my_health_profile(text, text, numeric, numeric, numeric, date) from public;
grant execute on function public.update_my_health_profile(text, text, numeric, numeric, numeric, date) to authenticated;

notify pgrst, 'reload schema';
