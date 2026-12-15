-- YesPlay Runners — cadastro do treinador, convites e registro de alunos
-- Execute depois de 0001_init.sql.

create table public.student_invites (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  email text not null,
  code text not null unique,
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (length(code) >= 8)
);

create index student_invites_email_idx on public.student_invites(lower(email), accepted_at, expires_at);
create index student_invites_coach_idx on public.student_invites(coach_id, created_at desc);

alter table public.student_invites enable row level security;

create policy "treinador gerencia convites" on public.student_invites
for all using (coach_id = auth.uid() and public.is_coach())
with check (coach_id = auth.uid() and public.is_coach());

-- Cria o perfil automaticamente quando alguém se cadastra no Supabase Auth.
-- Segurança: só o primeiro usuário pode nascer como treinador pela tela pública.
-- Depois disso, novos cadastros nascem como aluno e precisam de convite para vincular.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
  final_role public.user_role := 'student';
begin
  if requested_role = 'coach'
     and not exists (select 1 from public.profiles where role = 'coach') then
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Aceita um convite depois que o aluno já criou login/senha.
-- Vincula students.profile_id ao usuário autenticado e marca o convite como usado.
create or replace function public.accept_student_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.student_invites%rowtype;
  current_email text;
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
  where id = invite.student_id;

  update public.profiles
  set role = 'student', updated_at = now()
  where id = auth.uid();

  update public.student_invites
  set accepted_at = now(), accepted_by = auth.uid()
  where id = invite.id;

  return invite.student_id;
end;
$$;

revoke all on function public.accept_student_invite(text) from public;
grant execute on function public.accept_student_invite(text) to authenticated;

-- Convite também pode ser aceito automaticamente no cadastro quando o código
-- é enviado em raw_user_meta_data.invite_code e o e-mail confere.
create or replace function public.accept_invite_from_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_code text := nullif(new.raw_user_meta_data ->> 'invite_code', '');
  invite public.student_invites%rowtype;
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
    where id = invite.student_id;

    update public.student_invites
    set accepted_at = now(), accepted_by = new.id
    where id = invite.id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_accept_invite on auth.users;
create trigger on_auth_user_accept_invite
after insert on auth.users
for each row execute function public.accept_invite_from_signup();
