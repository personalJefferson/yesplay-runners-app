-- YesPlay Runners — configuração da cobrança da mensalidade
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- Jefferson definiu em 2026-12-16: as mensalidades ficam ativas a partir de
-- janeiro de 2027, sem ele precisar gerar cobrança antes disso, com um campo
-- no painel (Pagamentos) para trocar a data da cobrança. Esta tabela guarda
-- os dois ajustes: a data de início da cobrança e o dia do vencimento.
-- Antes da data de início, o app não cobra, não marca atraso e não bloqueia
-- por mensalidade (o bloqueio manual continua valendo).
--
-- Todo usuário logado lê a configuração (o aluno precisa saber quando a
-- mensalidade começa); só o treinador altera.

create table if not exists public.billing_settings (
  id integer primary key check (id = 1),
  billing_start_date date not null default date '2027-01-01',
  due_day integer not null default 10 check (due_day between 1 and 28),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

-- Linha única com o padrão: cobrança ativa a partir de 01/01/2027, dia 10.
insert into public.billing_settings (id, billing_start_date, due_day)
values (1, date '2027-01-01', 10)
on conflict (id) do nothing;

alter table public.billing_settings enable row level security;

revoke all on public.billing_settings from anon, authenticated;
grant select, insert, update on public.billing_settings to authenticated;
grant all on public.billing_settings to service_role;

-- Aluno e treinador leem a configuração da cobrança.
drop policy if exists "logados leem a configuracao da cobranca" on public.billing_settings;
create policy "logados leem a configuracao da cobranca" on public.billing_settings
for select using (auth.uid() is not null);

-- Só o treinador cria/altera a configuração.
drop policy if exists "treinador altera a configuracao da cobranca" on public.billing_settings;
create policy "treinador altera a configuracao da cobranca" on public.billing_settings
for insert with check (public.is_coach());

drop policy if exists "treinador atualiza a configuracao da cobranca" on public.billing_settings;
create policy "treinador atualiza a configuracao da cobranca" on public.billing_settings
for update using (public.is_coach()) with check (public.is_coach());

notify pgrst, 'reload schema';
