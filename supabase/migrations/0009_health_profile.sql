-- YesPlay Runners — ficha de saúde do aluno
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
-- Dados sensíveis: a RLS existente já limita a leitura (treinador vê todos,
-- aluno só o próprio cadastro) e o ranking não expõe estes campos.

alter table public.students
  add column if not exists injury_history text,
  add column if not exists health_conditions text,
  add column if not exists weight_kg numeric(6,2)
    check (weight_kg is null or (weight_kg >= 20 and weight_kg <= 300)),
  add column if not exists height_cm numeric(6,2)
    check (height_cm is null or (height_cm >= 100 and height_cm <= 250)),
  add column if not exists body_fat_percent numeric(5,2)
    check (body_fat_percent is null or (body_fat_percent >= 1 and body_fat_percent <= 70));

-- O aluno NÃO tem policy de update geral em students (não pode mexer em
-- mensalidade, bloqueio etc.). Ele atualiza só a própria ficha de saúde
-- por esta função restrita, que grava apenas os cinco campos abaixo.
create or replace function public.update_my_health_profile(
  p_injury_history text,
  p_health_conditions text,
  p_weight_kg numeric,
  p_height_cm numeric,
  p_body_fat_percent numeric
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

  update public.students
  set injury_history = nullif(btrim(coalesce(p_injury_history, '')), ''),
      health_conditions = nullif(btrim(coalesce(p_health_conditions, '')), ''),
      weight_kg = p_weight_kg,
      height_cm = p_height_cm,
      body_fat_percent = p_body_fat_percent,
      updated_at = now()
  where profile_id = auth.uid();

  if not found then
    raise exception 'Cadastro de aluno não encontrado para este login.';
  end if;
end;
$$;

revoke all on function public.update_my_health_profile(text, text, numeric, numeric, numeric) from public;
grant execute on function public.update_my_health_profile(text, text, numeric, numeric, numeric) to authenticated;

notify pgrst, 'reload schema';
