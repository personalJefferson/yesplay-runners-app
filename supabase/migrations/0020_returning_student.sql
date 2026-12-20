-- YesPlay Runners — retorno de aluno excluído (conta de login já existe)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- Excluir um aluno apaga o cadastro e o perfil no app, mas a conta de
-- login (Supabase Auth) continua existindo. Se o treinador recadastra o
-- aluno com o mesmo e-mail e manda um convite novo, criar a conta de novo
-- é recusado ("User already registered"). O caminho certo: o aluno entra
-- com a senha antiga (ou recupera a senha) e esta função vincula o
-- convite válido ao novo cadastro, recriando o perfil que foi apagado.
--
-- Travas (todas no banco):
-- - só com convite válido, não expirado e não usado (usado pela mesma
--   pessoa já vinculada devolve sucesso, sem duplicar nada);
-- - e-mail autenticado igual ao e-mail do convite e do cadastro;
-- - treinador dono e professor visitante nunca viram aluno por aqui;
-- - cadastro já vinculado a outro login não é roubado/trocado, e login
--   já vinculado a outro cadastro não troca de aluno;
-- - bloqueio manual do novo cadastro nasce respeitado;
-- - alerta de novo aluno para o treinador cai uma vez só.
-- Cadastro novo sem conta anterior e cadastro sem convite não mudam.

create or replace function public.accept_returning_student_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.student_invites%rowtype;
  student_row public.students%rowtype;
  current_email text;
  current_role text;
  linked_student_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Faça login antes de aceitar o convite.';
  end if;

  select email into current_email from auth.users where id = auth.uid();
  if current_email is null then
    raise exception 'Faça login antes de aceitar o convite.';
  end if;

  select * into invite
  from public.student_invites
  where code = trim(invite_code)
  for update;

  if not found then
    raise exception 'Convite inválido. Abra o link que o treinador enviou, sem digitar o código na mão.';
  end if;

  if invite.student_id is null then
    raise exception 'Convite sem aluno vinculado. Peça um novo convite ao treinador.';
  end if;

  select * into student_row
  from public.students
  where id = invite.student_id
  for update;

  if not found then
    raise exception 'Convite sem aluno vinculado. Peça um novo convite ao treinador.';
  end if;

  -- Repetição segura: convite já aceito por este mesmo login, já
  -- vinculado a este cadastro, devolve sucesso sem duplicar alerta.
  if invite.accepted_at is not null then
    if invite.accepted_by = auth.uid() and student_row.profile_id = auth.uid() then
      return student_row.id;
    end if;
    raise exception 'Este convite já foi utilizado. Se você já criou a conta, use Entrar com seu e-mail e senha.';
  end if;

  if invite.expires_at <= now() then
    raise exception 'Este convite expirou. Peça um novo convite ao treinador.';
  end if;

  if lower(invite.email) <> lower(current_email)
     or lower(student_row.email) <> lower(current_email) then
    raise exception 'Este convite foi emitido para outro e-mail. Entre com o mesmo e-mail que o treinador cadastrou.';
  end if;

  select role::text into current_role from public.profiles where id = auth.uid();
  if current_role in ('coach', 'visitor') then
    raise exception 'Este acesso não pode aceitar convite de aluno.';
  end if;

  -- Login já vinculado a outro cadastro não troca de aluno.
  select id into linked_student_id
  from public.students
  where profile_id = auth.uid()
  limit 1;
  if linked_student_id is not null and linked_student_id <> student_row.id then
    raise exception 'Este login já está vinculado a outro cadastro de aluno. Fale com o treinador.';
  end if;

  -- Cadastro já vinculado a outro login não é roubado/trocado.
  if student_row.profile_id is not null and student_row.profile_id <> auth.uid() then
    raise exception 'Este cadastro já está vinculado a outro login. Fale com o treinador.';
  end if;

  -- Recria o perfil apagado na exclusão (ou atualiza o existente),
  -- respeitando o bloqueio manual do novo cadastro.
  insert into public.profiles (id, role, full_name, email, phone, access_status)
  values (
    auth.uid(),
    'student',
    student_row.full_name,
    current_email,
    student_row.phone,
    case when student_row.manual_block then 'blocked'::public.access_status
         else 'active'::public.access_status end
  )
  on conflict (id) do update
    set role = 'student',
        full_name = excluded.full_name,
        email = excluded.email,
        phone = coalesce(excluded.phone, public.profiles.phone),
        access_status = excluded.access_status,
        updated_at = now();

  update public.students
  set profile_id = auth.uid(), updated_at = now()
  where id = student_row.id;

  update public.student_invites
  set accepted_at = now(), accepted_by = auth.uid()
  where id = invite.id;

  -- Um alerta por aluno, igual ao cadastro novo: não duplica.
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

  return student_row.id;
end;
$$;

revoke all on function public.accept_returning_student_invite(text) from public, anon;
grant execute on function public.accept_returning_student_invite(text) to authenticated;

-- O aceite logado antigo passa a usar a mesma função segura (o cadastro
-- novo chama ele depois do aceite automático e cai na repetição segura).
create or replace function public.accept_student_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.accept_returning_student_invite(invite_code);
end;
$$;

revoke all on function public.accept_student_invite(text) from public, anon;
grant execute on function public.accept_student_invite(text) to authenticated;

-- Aceite automático no cadastro novo: mesma função da 0017, agora sem
-- roubar cadastro já vinculado a outro login nem marcar o convite como
-- usado nesse caso.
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
      and profile_id is null
      and lower(email) = lower(new.email)
      and not exists (
        select 1 from public.students other
        where other.profile_id = new.id and other.id <> invite.student_id
      )
    returning * into student_row;

    if student_row.id is not null then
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
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';
