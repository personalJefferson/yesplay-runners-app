-- YesPlay Runners — mensagens entre treinador e aluno
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
-- Conversa privada por aluno: treinador fala com todos; aluno só vê a própria.
-- Aluno bloqueado continua podendo mandar mensagem (ajuda a resolver o
-- pagamento), sem liberar treinos. Mensagem do aluno gera alerta automático
-- em coach_notifications para o treinador.

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null check (sender_role in ('coach', 'student')),
  sender_profile_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists messages_student_idx
  on public.messages(student_id, created_at);
create index if not exists messages_unread_idx
  on public.messages(student_id, sender_role) where read_at is null;

alter table public.messages enable row level security;

-- Permissões mínimas: ninguém apaga nem edita mensagem enviada; o único
-- update permitido é marcar como lida (coluna read_at). RLS vale por cima.
revoke all on public.messages from anon, authenticated;
grant select, insert on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;
grant all on public.messages to service_role;

drop policy if exists "treinador lê mensagens" on public.messages;
create policy "treinador lê mensagens" on public.messages
for select using (public.is_coach());

drop policy if exists "treinador envia mensagem" on public.messages;
create policy "treinador envia mensagem" on public.messages
for insert with check (
  public.is_coach()
  and sender_role = 'coach'
  and sender_profile_id = auth.uid()
  and coach_id = auth.uid()
);

drop policy if exists "treinador marca mensagens como lidas" on public.messages;
create policy "treinador marca mensagens como lidas" on public.messages
for update using (public.is_coach() and sender_role = 'student')
with check (public.is_coach() and sender_role = 'student');

drop policy if exists "aluno lê as próprias mensagens" on public.messages;
create policy "aluno lê as próprias mensagens" on public.messages
for select using (student_id = public.current_student_id());

drop policy if exists "aluno envia mensagem ao treinador" on public.messages;
create policy "aluno envia mensagem ao treinador" on public.messages
for insert with check (
  student_id = public.current_student_id()
  and sender_role = 'student'
  and sender_profile_id = auth.uid()
  and coach_id = (select s.coach_id from public.students s where s.id = student_id)
);

drop policy if exists "aluno marca mensagens como lidas" on public.messages;
create policy "aluno marca mensagens como lidas" on public.messages
for update using (student_id = public.current_student_id() and sender_role = 'coach')
with check (student_id = public.current_student_id() and sender_role = 'coach');

-- Novo tipo de alerta: mensagem do aluno
alter table public.coach_notifications
  drop constraint if exists coach_notifications_kind_check;
alter table public.coach_notifications
  add constraint coach_notifications_kind_check
  check (kind in ('feedback', 'dor', 'treino-perdido', 'evolucao', 'atraso', 'pagamento', 'mensagem'));

-- Mensagem do aluno vira notificação para o treinador automaticamente,
-- mesmo se o app fechar no meio do envio.
create or replace function public.notify_coach_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_name text;
begin
  if new.sender_role = 'student' then
    select full_name into v_student_name
    from public.students where id = new.student_id;
    insert into public.coach_notifications (coach_id, student_id, kind, message, urgent)
    values (
      new.coach_id,
      new.student_id,
      'mensagem',
      coalesce(v_student_name, 'Aluno') || ' mandou uma mensagem: ' || left(new.body, 140),
      false
    );
  end if;
  return new;
end;
$$;

drop trigger if exists on_message_created_notify_coach on public.messages;
create trigger on_message_created_notify_coach
after insert on public.messages
for each row execute function public.notify_coach_new_message();

notify pgrst, 'reload schema';
