-- YesPlay Runners — professor visitante (somente visualização)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- Jefferson pode convidar outro professor para CONHECER o app sem ver
-- nenhum aluno de verdade:
-- - O visitante nasce com papel próprio ("visitor"), que não é treinador
--   nem aluno. Todas as políticas existentes (alunos, treinos, feedback,
--   mensagens, pagamentos, provas, alertas, convites de aluno) só liberam
--   treinador ou o próprio aluno, então o visitante não lê nem escreve
--   nada real, nem direto pela API.
-- - Na tela, ele vê só a demonstração com alunos fictícios "(demo)".
-- - Jefferson pode BLOQUEAR e DESBLOQUEAR o visitante no painel, e
--   também revogar o convite. Bloqueado não entra; e ele não consegue
--   se desbloquear sozinho pela API (a política de atualizar o próprio
--   perfil agora trava papel e status de acesso).
-- - Cadastro continua só por convite: sem convite válido de aluno ou de
--   professor visitante para o e-mail, nenhuma conta nova nasce.

-- Novo papel. (Comparações neste arquivo usam role::text para o script
-- inteiro poder rodar de uma vez logo depois de criar o valor novo.)
alter type public.user_role add value if not exists 'visitor';

create table if not exists public.coach_visitor_invites (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  code text not null unique,
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (length(code) >= 16)
);

create index if not exists coach_visitor_invites_coach_idx
  on public.coach_visitor_invites(coach_id, created_at desc);
create index if not exists coach_visitor_invites_email_idx
  on public.coach_visitor_invites(lower(email), accepted_at, expires_at);

alter table public.coach_visitor_invites enable row level security;

revoke all on public.coach_visitor_invites from anon, authenticated;
grant select, insert, update, delete on public.coach_visitor_invites to authenticated;
grant all on public.coach_visitor_invites to service_role;

-- Só o treinador dono gerencia os convites de visitante dele.
-- O visitante não tem política nenhuma nesta tabela: não lê nem escreve.
drop policy if exists "treinador gerencia convites de visitante" on public.coach_visitor_invites;
create policy "treinador gerencia convites de visitante" on public.coach_visitor_invites
for all using (coach_id = auth.uid() and public.is_coach())
with check (coach_id = auth.uid() and public.is_coach());

-- Validação antes de criar a conta, para o app mostrar o motivo certo
-- (mesmo desenho do convite de aluno).
create or replace function public.validate_visitor_invite(invite_code text, invite_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.coach_visitor_invites%rowtype;
begin
  select * into invite from public.coach_visitor_invites where code = trim(invite_code);
  if not found then
    return 'invalido';
  end if;
  if invite.revoked_at is not null then
    return 'revogado';
  end if;
  if invite.accepted_at is not null then
    return 'usado';
  end if;
  if invite.expires_at <= now() then
    return 'expirado';
  end if;
  if lower(invite.email) <> lower(trim(invite_email)) then
    return 'email_diferente';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.validate_visitor_invite(text, text) from public;
grant execute on function public.validate_visitor_invite(text, text) to anon, authenticated;

-- Cadastro: convite de aluno válido nasce aluno; convite de professor
-- visitante válido nasce visitante; sem convite válido, recusa.
-- Conta nova nunca nasce treinador se já existe treinador.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
  invite_code text := nullif(trim(new.raw_user_meta_data ->> 'invite_code'), '');
  visitor_code text := nullif(trim(new.raw_user_meta_data ->> 'visitor_invite_code'), '');
  final_role public.user_role := 'student';
  coach_exists boolean := exists (select 1 from public.profiles where role = 'coach');
begin
  if coach_exists then
    if visitor_code is not null
       and public.validate_visitor_invite(visitor_code, new.email) = 'ok' then
      final_role := 'visitor';
    elsif invite_code is not null
       and public.validate_student_invite(invite_code, new.email) = 'ok' then
      final_role := 'student';
    else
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

-- Aceite automático no cadastro: aluno (mesma função da 0015, com o
-- alerta de novo aluno) e professor visitante (só marca o convite como
-- usado; nenhum dado real é vinculado ao visitante).
create or replace function public.accept_invite_from_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_code text := nullif(trim(new.raw_user_meta_data ->> 'invite_code'), '');
  visitor_code text := nullif(trim(new.raw_user_meta_data ->> 'visitor_invite_code'), '');
  invite public.student_invites%rowtype;
  student_row public.students%rowtype;
begin
  if visitor_code is not null then
    update public.coach_visitor_invites
    set accepted_at = now(), accepted_by = new.id
    where code = visitor_code
      and accepted_at is null
      and revoked_at is null
      and expires_at > now()
      and lower(email) = lower(new.email);
    return new;
  end if;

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

-- Visitante (e treinador) não aceita convite de aluno logado: o aceite
-- mudaria o papel da conta. Mesma função da 0006, com essa trava.
create or replace function public.accept_student_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.student_invites%rowtype;
  current_email text;
  current_role text;
  blocked boolean;
begin
  if auth.uid() is null then
    raise exception 'Faça login antes de aceitar o convite.';
  end if;

  select role::text into current_role from public.profiles where id = auth.uid();
  if current_role in ('visitor', 'coach') then
    raise exception 'Este acesso não pode aceitar convite de aluno.';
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

-- Bloquear / desbloquear o professor visitante (só o treinador dono do
-- convite). Bloqueado não entra no app; desbloquear devolve a
-- visualização. Convite revogado se reativa pela função abaixo.
create or replace function public.set_visitor_blocked(p_invite_id uuid, p_blocked boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.coach_visitor_invites%rowtype;
begin
  if not public.is_coach() then
    raise exception 'Somente o treinador pode bloquear ou desbloquear o professor visitante.';
  end if;

  select * into invite from public.coach_visitor_invites where id = p_invite_id;
  if not found or invite.coach_id <> auth.uid() then
    raise exception 'Convite de professor visitante não encontrado no seu painel.';
  end if;
  if invite.revoked_at is not null then
    raise exception 'Este acesso foi revogado. Reative o convite para liberar de novo.';
  end if;
  if invite.accepted_by is null then
    raise exception 'O professor visitante ainda não criou a conta. Para cancelar, revogue o convite.';
  end if;

  update public.profiles
  set access_status = case when p_blocked then 'blocked'::public.access_status else 'active'::public.access_status end,
      updated_at = now()
  where id = invite.accepted_by and role::text = 'visitor';

  if not found then
    raise exception 'Conta do professor visitante não encontrada.';
  end if;

  return invite.email;
end;
$$;

revoke all on function public.set_visitor_blocked(uuid, boolean) from public, anon;
grant execute on function public.set_visitor_blocked(uuid, boolean) to authenticated;

-- Revogar: cancela convite pendente e bloqueia quem já tinha entrado.
create or replace function public.revoke_visitor_access(p_invite_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.coach_visitor_invites%rowtype;
begin
  if not public.is_coach() then
    raise exception 'Somente o treinador pode revogar o professor visitante.';
  end if;

  select * into invite from public.coach_visitor_invites where id = p_invite_id;
  if not found or invite.coach_id <> auth.uid() then
    raise exception 'Convite de professor visitante não encontrado no seu painel.';
  end if;

  update public.coach_visitor_invites
  set revoked_at = now()
  where id = invite.id;

  if invite.accepted_by is not null then
    update public.profiles
    set access_status = 'blocked', updated_at = now()
    where id = invite.accepted_by and role::text = 'visitor';
  end if;

  return invite.email;
end;
$$;

revoke all on function public.revoke_visitor_access(uuid) from public, anon;
grant execute on function public.revoke_visitor_access(uuid) to authenticated;

-- Reativar um acesso revogado (ou convite expirado): quem já tem conta
-- volta a entrar; quem ainda não cadastrou ganha novo prazo no mesmo link.
create or replace function public.reactivate_visitor_access(p_invite_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.coach_visitor_invites%rowtype;
begin
  if not public.is_coach() then
    raise exception 'Somente o treinador pode reativar o professor visitante.';
  end if;

  select * into invite from public.coach_visitor_invites where id = p_invite_id;
  if not found or invite.coach_id <> auth.uid() then
    raise exception 'Convite de professor visitante não encontrado no seu painel.';
  end if;

  update public.coach_visitor_invites
  set revoked_at = null,
      expires_at = case
        when accepted_at is null and expires_at <= now() then now() + interval '14 days'
        else expires_at
      end
  where id = invite.id;

  if invite.accepted_by is not null then
    update public.profiles
    set access_status = 'active', updated_at = now()
    where id = invite.accepted_by and role::text = 'visitor';
  end if;

  return invite.email;
end;
$$;

revoke all on function public.reactivate_visitor_access(uuid) from public, anon;
grant execute on function public.reactivate_visitor_access(uuid) to authenticated;

-- Trava de auto-desbloqueio: atualizar o próprio perfil não muda papel
-- nem status de acesso (vale para visitante e para aluno bloqueado).
drop policy if exists "usuário atualiza o próprio perfil" on public.profiles;
create policy "usuário atualiza o próprio perfil" on public.profiles
for update using (id = auth.uid())
with check (
  id = auth.uid()
  and role = (select role from public.profiles where id = auth.uid())
  and access_status = (select access_status from public.profiles where id = auth.uid())
);

-- Configuração da cobrança: só treinador e aluno cadastrado leem
-- (visitante não precisa e não lê).
drop policy if exists "logados leem a configuracao da cobranca" on public.billing_settings;
create policy "logados leem a configuracao da cobranca" on public.billing_settings
for select using (public.is_coach() or public.current_student_id() is not null);

-- Ranking do banco respeitando a RLS de quem consulta: sem isso, a view
-- rodava com permissão do dono e qualquer logado lia nome e adesão de
-- todos os alunos. O ranking da tela continua calculado no app.
alter view public.student_ranking set (security_invoker = true);

notify pgrst, 'reload schema';
