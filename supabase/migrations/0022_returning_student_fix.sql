-- YesPlay Runners — correção do retorno de aluno excluído
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- Problema real (2026-12-20): aluno excluído, recadastrado com o mesmo
-- e-mail e convite novo, tocava "Já tenho conta neste e-mail", entrava
-- com a senha antiga e caía na mensagem de conta excluída, sem vincular.
-- O vínculo dependia só do código guardado na tela; se ele se perdia
-- (link aberto de outro jeito, atalho, código não digitado), nada
-- procurava o convite válido que já estava esperando no banco.
--
-- Correção: accept_returning_student_invite_v2 aceita o código quando
-- ele vem, e sem código (ou com link velho/expirado/já usado) procura
-- um convite válido, não usado e não expirado para o e-mail
-- autenticado. Entrar com e-mail e senha já prova a identidade; o
-- convite válido do treinador para esse e-mail é a autorização.
--
-- Travas (todas no banco, iguais às da 0020):
-- - só convite válido, não expirado e não usado (usado pela mesma
--   pessoa já vinculada devolve sucesso, sem duplicar nada);
-- - e-mail autenticado igual ao e-mail do convite e do cadastro;
-- - treinador dono e professor visitante nunca viram aluno por aqui;
-- - cadastro já vinculado a outro login não é roubado/trocado, e login
--   já vinculado a outro cadastro não troca de aluno;
-- - bloqueio manual do novo cadastro nasce respeitado; aluno pausado
--   volta pausado (a pausa é do cadastro, não do login);
-- - alerta de novo aluno para o treinador cai uma vez só.
-- Sem convite válido para o e-mail, devolve erro em português com a
-- saída (abrir o link do convite ou pedir um novo ao treinador).

create or replace function public.accept_returning_student_invite_v2(invite_code text default null)
returns jsonb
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
  clean_code text := nullif(trim(coalesce(invite_code, '')), '');
  invite_usable boolean := false;
  student_paused boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Faça login antes de aceitar o convite.';
  end if;

  select email into current_email from auth.users where id = auth.uid();
  if current_email is null then
    raise exception 'Faça login antes de aceitar o convite.';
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

  -- 1) Código informado: usa se for deste e-mail e estiver utilizável.
  if clean_code is not null then
    select * into invite
    from public.student_invites
    where code = clean_code
    for update;

    if found and invite.student_id is not null then
      select * into student_row
      from public.students
      where id = invite.student_id
      for update;

      if found then
        -- Repetição segura: já aceito por este login e já vinculado.
        if invite.accepted_at is not null
           and invite.accepted_by = auth.uid()
           and student_row.profile_id = auth.uid() then
          return jsonb_build_object(
            'student_id', student_row.id,
            'role', 'student',
            'access_status', case when student_row.manual_block then 'blocked' else 'active' end
          );
        end if;

        invite_usable :=
          invite.accepted_at is null
          and invite.expires_at > now()
          and lower(invite.email) = lower(current_email)
          and lower(student_row.email) = lower(current_email)
          and (student_row.profile_id is null or student_row.profile_id = auth.uid());
      end if;
    end if;
  end if;

  -- 2) Sem código utilizável: procura convite válido do e-mail
  -- autenticado, para cadastro ainda sem login ligado (ou já ligado a
  -- este login). É o caso do aluno excluído que voltou e perdeu o link.
  if not invite_usable then
    select i.* into invite
    from public.student_invites i
    join public.students s on s.id = i.student_id
    where i.accepted_at is null
      and i.expires_at > now()
      and lower(i.email) = lower(current_email)
      and lower(s.email) = lower(current_email)
      and (s.profile_id is null or s.profile_id = auth.uid())
    order by i.created_at desc
    limit 1
    for update of i;

    if not found then
      raise exception 'Nenhum convite válido para este e-mail. Abra o link de convite que o treinador enviou ou peça um novo convite a ele.';
    end if;

    select * into student_row
    from public.students
    where id = invite.student_id
    for update;
  end if;

  if linked_student_id is not null and linked_student_id <> student_row.id then
    raise exception 'Este login já está vinculado a outro cadastro de aluno. Fale com o treinador.';
  end if;

  if student_row.profile_id is not null and student_row.profile_id <> auth.uid() then
    raise exception 'Este cadastro já está vinculado a outro login. Fale com o treinador.';
  end if;

  -- Pausa é do cadastro: se o SQL do Pausar aluno ainda não rodou, a
  -- coluna não existe e o retorno segue sem pausa, sem quebrar.
  begin
    execute 'select paused_at is not null from public.students where id = $1'
      into student_paused using student_row.id;
  exception when undefined_column then
    student_paused := false;
  end;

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

  return jsonb_build_object(
    'student_id', student_row.id,
    'role', 'student',
    'access_status', case when student_row.manual_block then 'blocked' else 'active' end,
    'paused', student_paused
  );
end;
$$;

revoke all on function public.accept_returning_student_invite_v2(text) from public, anon;
grant execute on function public.accept_returning_student_invite_v2(text) to authenticated;

-- A função antiga (0020) passa a delegar para a corrigida, para
-- qualquer caminho que ainda chame ela ganhar a mesma correção.
create or replace function public.accept_returning_student_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  return (public.accept_returning_student_invite_v2(invite_code) ->> 'student_id')::uuid;
end;
$$;

revoke all on function public.accept_returning_student_invite(text) from public, anon;
grant execute on function public.accept_returning_student_invite(text) to authenticated;

notify pgrst, 'reload schema';
