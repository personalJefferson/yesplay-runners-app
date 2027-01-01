-- YesPlay Runners — vencimento da mensalidade por aluno específico
-- Pedido de Jefferson em 2027-01-01: em Pagamentos, o campo
-- "Dia do vencimento" troca de todos; ele quer trocar de um aluno
-- específico. Execute uma vez no SQL Editor do Supabase.
-- Idempotente: pode rodar de novo sem erro e sem duplicar nada.
--
-- Como funciona:
-- - students.billing_due_day guarda o dia próprio do aluno (1–28).
--   Vazio (null) = vence no dia geral de Pagamentos (padrão dia 10).
-- - Quem tem dia próprio vence nesse dia todo mês: cobrança do mês,
--   atraso, avisos (vencimento e +10 dias) e bloqueio (+15 dias)
--   acompanham o dia dele. Trocar o dia geral não muda esse aluno.
-- - O gatilho do "Já paguei" passa a gravar o vencimento pelo dia
--   do aluno quando a linha do mês nasce por ele.

alter table public.students
  add column if not exists billing_due_day integer;

comment on column public.students.billing_due_day is
  'Dia próprio de vencimento da mensalidade (1–28). Null = usa o dia geral de Pagamentos.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'students_billing_due_day_range'
      and conrelid = 'public.students'::regclass
  ) then
    alter table public.students
      add constraint students_billing_due_day_range
      check (billing_due_day is null or (billing_due_day >= 1 and billing_due_day <= 28));
  end if;
end $$;

-- "Já paguei" grava paid_reported_at sozinho (migration 0028). Aqui a
-- função é recriada igual, só preferindo o dia próprio do aluno ao
-- montar o vencimento da linha do mês.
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
  v_student_due_day integer;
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
  select billing_due_day, coalesce(monthly_fee, 85)
    into v_student_due_day, v_fee
    from public.students where id = new.student_id;
  -- Dia próprio do aluno manda; sem ele, o dia geral.
  v_due_day := coalesce(v_student_due_day, v_due_day, 10);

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
