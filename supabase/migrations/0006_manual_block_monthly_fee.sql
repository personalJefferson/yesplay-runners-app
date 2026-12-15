-- YesPlay Runners — bloqueio manual do treinador + mensalidade por aluno
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.

alter table public.students
  add column if not exists manual_block boolean not null default false;

alter table public.students
  add column if not exists monthly_fee numeric(10,2) not null default 85.00
  check (monthly_fee > 0);

-- Se o aluno foi bloqueado antes de criar a conta, já nasce bloqueado
-- ao aceitar o convite (cadastro novo ou aceite logado).
create or replace function public.accept_student_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.student_invites%rowtype;
  current_email text;
  blocked boolean;
begin
  if auth.uid() is null then
    raise exception 'Faça login antes de aceitar o convite.';
  end if;

  select email into current_email from auth.users where id = auth.uid();

  select * into invite
  from public.student_invites
  where code = invite_code
    and accepted_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Convite inválido, expirado ou já utilizado.';
  end if;

  if lower(invite.email) <> lower(current_email) then
    raise exception 'Este convite foi emitido para outro e-mail.';
  end if;

  if invite.student_id is null then
    raise exception 'Convite sem aluno vinculado. Peça um novo convite ao treinador.';
  end if;

  update public.students
  set profile_id = auth.uid(), updated_at = now()
  where id = invite.student_id
  returning manual_block into blocked;

  update public.profiles
  set role = 'student',
      access_status = case when blocked then 'blocked'::public.access_status else access_status end,
      updated_at = now()
  where id = auth.uid();

  update public.student_invites
  set accepted_at = now(), accepted_by = auth.uid()
  where id = invite.id;

  return invite.student_id;
end;
$$;

revoke all on function public.accept_student_invite(text) from public;
grant execute on function public.accept_student_invite(text) to authenticated;

create or replace function public.accept_invite_from_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_code text := nullif(new.raw_user_meta_data ->> 'invite_code', '');
  invite public.student_invites%rowtype;
  blocked boolean;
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
    returning manual_block into blocked;

    if blocked then
      update public.profiles
      set access_status = 'blocked', updated_at = now()
      where id = new.id;
    end if;

    update public.student_invites
    set accepted_at = now(), accepted_by = new.id
    where id = invite.id;
  end if;

  return new;
end;
$$;
