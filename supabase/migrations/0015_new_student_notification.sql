-- YesPlay Runners — notificação de novo aluno no app
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
-- Quando o aluno aceita o convite e cria a conta, cai um alerta em
-- Alertas no painel do treinador: "🎉 Novo aluno no app: [nome] se
-- cadastrou agora". Dispara uma vez por aluno (no aceite do convite,
-- dentro do banco), nunca a cada login.

-- Novo tipo de alerta.
alter table public.coach_notifications
  drop constraint if exists coach_notifications_kind_check;
alter table public.coach_notifications
  add constraint coach_notifications_kind_check
  check (kind in ('feedback', 'dor', 'treino-perdido', 'evolucao', 'atraso', 'pagamento', 'mensagem', 'novo-aluno'));

-- Aceite automático no cadastro (mesma função da 0008, respeitando
-- bloqueio manual), agora avisando o treinador do cadastro novo.
create or replace function public.accept_invite_from_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_code text := nullif(trim(new.raw_user_meta_data ->> 'invite_code'), '');
  invite public.student_invites%rowtype;
  student_row public.students%rowtype;
begin
  if invite_code is null then
    return new;
  end if;

  select * into invite
  from public.student_invites
  where code = invite_code
    and accepted_at is null
    and expires_at > now()
    and lower(email) = lower(new.email)
  for update;

  if found and invite.student_id is not null then
    update public.students
    set profile_id = new.id, updated_at = now()
    where id = invite.student_id
    returning * into student_row;

    if student_row.manual_block then
      update public.profiles
      set access_status = 'blocked', updated_at = now()
      where id = new.id;
    end if;

    update public.student_invites
    set accepted_at = now(), accepted_by = new.id
    where id = invite.id;

    -- Um alerta por aluno, só no cadastro: se já existe alerta de
    -- novo aluno para ele, não duplica.
    insert into public.coach_notifications (coach_id, student_id, kind, message, urgent)
    select student_row.coach_id,
           student_row.id,
           'novo-aluno',
           '🎉 Novo aluno no app: ' || student_row.full_name || ' se cadastrou agora',
           false
    where not exists (
      select 1 from public.coach_notifications
      where student_id = student_row.id and kind = 'novo-aluno'
    );
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';
