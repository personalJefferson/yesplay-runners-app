-- YesPlay Runners — correção do cadastro por convite
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
-- Problema: a trava da 0007 recusava o cadastro dentro da trigger e o
-- Supabase mostrava só "Database error saving new user", sem o motivo
-- (geralmente e-mail digitado diferente do e-mail do convite).
-- Correção: função de validação que o app chama ANTES de criar a conta,
-- para mostrar o motivo certo; triggers reafirmadas na ordem correta.

create or replace function public.validate_student_invite(invite_code text, invite_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.student_invites%rowtype;
begin
  select * into invite from public.student_invites where code = trim(invite_code);
  if not found then
    return 'invalido';
  end if;
  if invite.accepted_at is not null then
    return 'usado';
  end if;
  if invite.expires_at <= now() then
    return 'expirado';
  end if;
  if invite.student_id is null then
    return 'sem_aluno';
  end if;
  if lower(invite.email) <> lower(trim(invite_email)) then
    return 'email_diferente';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.validate_student_invite(text, text) from public;
grant execute on function public.validate_student_invite(text, text) to anon, authenticated;

-- Trava no banco continua: sem convite válido para o e-mail, não cadastra;
-- conta nova nunca nasce treinador se já existe treinador.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
  invite_code text := nullif(trim(new.raw_user_meta_data ->> 'invite_code'), '');
  final_role public.user_role := 'student';
  coach_exists boolean := exists (select 1 from public.profiles where role = 'coach');
begin
  if coach_exists then
    if invite_code is null or public.validate_student_invite(invite_code, new.email) <> 'ok' then
      raise exception 'Cadastro somente por convite do treinador. Use o mesmo e-mail que ele cadastrou.';
    end if;
  elsif requested_role = 'coach' then
    final_role := 'coach';
  end if;

  insert into public.profiles (id, role, full_name, email, phone)
  values (
    new.id,
    final_role,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email,
    nullif(new.raw_user_meta_data ->> 'phone', '')
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        phone = coalesce(excluded.phone, public.profiles.phone),
        updated_at = now();

  return new;
end;
$$;

-- Aceite automático no cadastro, respeitando bloqueio manual.
create or replace function public.accept_invite_from_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_code text := nullif(trim(new.raw_user_meta_data ->> 'invite_code'), '');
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

-- Ordem: perfil primeiro (on_auth_user_created), aceite depois
-- (on_auth_user_created_accept_invite roda depois, pela ordem alfabética).
drop trigger if exists on_auth_user_accept_invite on auth.users;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

drop trigger if exists on_auth_user_created_accept_invite on auth.users;
create trigger on_auth_user_created_accept_invite
after insert on auth.users
for each row execute function public.accept_invite_from_signup();

notify pgrst, 'reload schema';
