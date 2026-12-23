-- YesPlay Runners — avisos automáticos de mensalidade
-- Pedido de Jefferson em 2026-12-23: quem paga antes e ele marca como
-- pago não recebe mensagem; os outros recebem aviso no vencimento e
-- outro aos 10 dias de atraso, pelo WhatsApp oficial quando conectado
-- e pelo app (Mensagens + push) enquanto não estiver.
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada.
--
-- Como funciona:
-- - payments.paid_reported_at guarda quando o aluno tocou "Já paguei".
--   Um gatilho no alerta de pagamento grava isso sozinho, então quem
--   avisou que pagou não recebe cobrança enquanto Jefferson confere.
-- - billing_notices é o registro de cada aviso enviado (canal e data),
--   para Jefferson conferir em Pagamentos. A chave única
--   (aluno + mês + tipo) garante um aviso de cada tipo por mês, mesmo
--   se a régua diária rodar duas vezes ou em dois lugares.
-- - Só o treinador lê os avisos dos alunos dele; só o servidor escreve.
--   Professor visitante não lê nem dispara nada.

alter table public.payments
  add column if not exists paid_reported_at timestamptz;

comment on column public.payments.paid_reported_at is
  'Quando o aluno tocou "Já paguei" e aguarda o treinador conferir e liberar.';

create table if not exists public.billing_notices (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  reference_month date not null,
  kind text not null check (kind in ('vencimento', 'atraso-10')),
  channel text not null check (channel in ('app', 'whatsapp')),
  status text not null default 'enviando'
    check (status in ('enviando', 'enviado', 'falhou')),
  message_id uuid references public.messages(id) on delete set null,
  provider_id text,
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, reference_month, kind)
);

create index if not exists billing_notices_coach_idx
  on public.billing_notices(coach_id, reference_month, created_at desc);

drop trigger if exists billing_notices_touch on public.billing_notices;
create trigger billing_notices_touch
  before update on public.billing_notices
  for each row execute function public.touch_updated_at();

alter table public.billing_notices enable row level security;

revoke all on public.billing_notices from anon, authenticated;
grant select on public.billing_notices to authenticated;
grant all on public.billing_notices to service_role;

drop policy if exists "treinador lê avisos de mensalidade" on public.billing_notices;
create policy "treinador lê avisos de mensalidade"
  on public.billing_notices
  for select using (coach_id = auth.uid() and public.is_coach());

-- "Já paguei" grava paid_reported_at sozinho: o aluno cria o alerta de
-- pagamento (como já fazia) e este gatilho marca a mensalidade do mês
-- citado como informada, sem o aluno ganhar escrita em payments.
-- O mês vem do texto do alerta ("mensalidade de janeiro de 2027");
-- sem reconhecer o mês, usa o mês corrente em America/Sao_Paulo.
create or replace function public.mark_payment_reported_from_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month_names text[] := array[
    'janeiro','fevereiro','março','abril','maio','junho',
    'julho','agosto','setembro','outubro','novembro','dezembro'
  ];
  v_reference date;
  v_due_day integer := 10;
  v_fee numeric;
  i integer;
begin
  if new.kind <> 'pagamento' or new.student_id is null then
    return new;
  end if;

  for i in 1..12 loop
    if new.message ilike '%' || v_month_names[i] || ' de %' then
      v_reference := make_date(
        substring(new.message from (v_month_names[i] || ' de ([0-9]{4})'))::integer,
        i,
        1
      );
      exit;
    end if;
  end loop;
  if v_reference is null then
    v_reference := date_trunc(
      'month', (now() at time zone 'America/Sao_Paulo')
    )::date;
  end if;

  if to_regclass('public.billing_settings') is not null then
    select due_day into v_due_day from public.billing_settings where id = 1;
  end if;
  v_due_day := coalesce(v_due_day, 10);
  select coalesce(monthly_fee, 85) into v_fee
    from public.students where id = new.student_id;

  insert into public.payments (
    student_id, reference_month, amount_brl, due_date, status, paid_reported_at
  ) values (
    new.student_id,
    v_reference,
    coalesce(v_fee, 85),
    v_reference + (v_due_day - 1),
    'pending',
    now()
  )
  on conflict (student_id, reference_month) do update
    set paid_reported_at = excluded.paid_reported_at
    where public.payments.status <> 'paid';

  return new;
end;
$$;

drop trigger if exists on_payment_alert_mark_reported on public.coach_notifications;
create trigger on_payment_alert_mark_reported
  after insert on public.coach_notifications
  for each row execute function public.mark_payment_reported_from_alert();

notify pgrst, 'reload schema';
