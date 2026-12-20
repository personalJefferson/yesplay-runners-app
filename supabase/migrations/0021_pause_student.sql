-- YesPlay Runners — Pausar aluno (sem excluir)
-- Aprovado por Jefferson em 2026-12-20: aluno que parou um tempo mantém
-- cadastro, zonas, ficha de saúde, treinos antigos, feedback, evolução,
-- mensagens, provas e pagamentos antigos. Enquanto pausado: sem
-- mensalidade nova, sem atraso, sem bloqueio por cobrança, fora da
-- Criação de treinos e do ranking, e continua falando em Mensagens.
-- Ao reativar, a mensalidade só volta a nascer no mês seguinte.
--
-- Cobrança já nascida e ainda não paga quando pausa: a linha fica
-- guardada no histórico como cancelada (nada é apagado) e não vira
-- dívida na volta. Mensalidade já paga continua paga.
-- Pausa e bloqueio manual são coisas diferentes: reativar não
-- desbloqueia bloqueio manual e pagar não reativa aluno pausado.
-- Idempotente: pode executar de novo sem duplicar nada.

alter table public.students
  add column if not exists paused_at timestamptz;

alter table public.students
  add column if not exists billing_resume_month date;

create or replace function public.set_student_paused(
  p_student_id uuid,
  p_paused boolean
)
returns table (paused_at timestamptz, billing_resume_month date)
language plpgsql
security definer
set search_path = public
as $$
declare
  student_row public.students%rowtype;
  resume_month date;
begin
  -- Só o treinador dono do aluno pausa/reativa (aluno e professor
  -- visitante nunca, nem chamando a função direto).
  select * into student_row
  from public.students
  where id = p_student_id and coach_id = auth.uid()
  for update;

  if not found or not public.is_coach() then
    raise exception 'Só o treinador pode pausar ou reativar aluno.';
  end if;

  if p_paused then
    if student_row.paused_at is null then
      update public.students
      set paused_at = now(), updated_at = now()
      where id = p_student_id
      returning students.paused_at into student_row.paused_at;

      -- Cobrança não paga fica no histórico como cancelada: sem
      -- atraso, sem bloqueio e sem dívida quando ele voltar.
      update public.payments
      set status = 'cancelled', updated_at = now()
      where student_id = p_student_id
        and status in ('pending', 'overdue', 'blocked');

      -- Pausar não é bloquear: se o acesso estava bloqueado só por
      -- mensalidade, libera para ele ver o aviso de pausa e Mensagens.
      -- Bloqueio manual continua valendo.
      if student_row.profile_id is not null and not student_row.manual_block then
        update public.profiles
        set access_status = 'active', updated_at = now()
        where id = student_row.profile_id;
      end if;
    end if;
  else
    if student_row.paused_at is not null then
      -- Mensalidade volta no mês seguinte ao da reativação (fuso de SP):
      -- o mês da volta e os meses pausados não são cobrados.
      resume_month := (
        date_trunc('month', (now() at time zone 'America/Sao_Paulo')::date)
        + interval '1 month'
      )::date;

      update public.students
      set paused_at = null,
          billing_resume_month = resume_month,
          updated_at = now()
      where id = p_student_id
      returning students.paused_at, students.billing_resume_month
      into student_row.paused_at, student_row.billing_resume_month;

      -- Reativar não desbloqueia bloqueio manual.
      if student_row.profile_id is not null then
        update public.profiles
        set access_status = case
              when student_row.manual_block then 'blocked'::public.access_status
              else 'active'::public.access_status
            end,
            updated_at = now()
        where id = student_row.profile_id;
      end if;
    end if;
  end if;

  return query
  select s.paused_at, s.billing_resume_month
  from public.students s
  where s.id = p_student_id;
end;
$$;

revoke all on function public.set_student_paused(uuid, boolean) from public;
grant execute on function public.set_student_paused(uuid, boolean) to authenticated;

-- Ranking no banco também deixa pausado de fora enquanto estiver pausado.
create or replace view public.student_ranking as
select
  s.id as student_id,
  s.full_name,
  count(w.id) filter (where c.status = 'published') as planned,
  count(w.id) filter (where c.status = 'published' and w.status = 'done') as completed,
  count(w.id) filter (where c.status = 'published' and w.status = 'adapted') as adapted,
  case
    when count(w.id) filter (where c.status = 'published') = 0 then 0
    else round(
      100.0 * (
        count(w.id) filter (where c.status = 'published' and w.status = 'done')
        + 0.5 * count(w.id) filter (where c.status = 'published' and w.status = 'adapted')
      ) / count(w.id) filter (where c.status = 'published')
    )
  end as adherence_percent
from public.students s
left join public.workouts w on w.student_id = s.id
left join public.training_cycles c on c.id = w.cycle_id
where s.active and s.paused_at is null
group by s.id, s.full_name;

alter view public.student_ranking set (security_invoker = true);
grant select on public.student_ranking to authenticated, service_role;
