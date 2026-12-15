-- YesPlay Runners — cadastro novo somente por convite de aluno
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
-- O treinador já existe: nenhuma conta nova nasce como treinador e, sem
-- convite válido para o e-mail, o cadastro é recusado no banco.
-- (Numa instalação nova, sem nenhum treinador, o primeiro cadastro ainda
-- pode nascer como treinador para não travar a implantação.)

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
  invite_code text := nullif(new.raw_user_meta_data ->> 'invite_code', '');
  final_role public.user_role := 'student';
  coach_exists boolean := exists (select 1 from public.profiles where role = 'coach');
begin
  if coach_exists then
    if invite_code is null or not exists (
      select 1 from public.student_invites
      where code = invite_code
        and accepted_at is null
        and expires_at > now()
        and lower(email) = lower(new.email)
        and student_id is not null
    ) then
      raise exception 'Cadastro somente por convite do treinador. Abra o link de convite que ele enviou.';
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
