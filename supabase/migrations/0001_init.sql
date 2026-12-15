-- YesPlay Runners — schema inicial (Supabase/Postgres)
-- Execute no SQL Editor do Supabase ou via Supabase CLI: supabase db push

create extension if not exists pgcrypto;

create type public.user_role as enum ('coach', 'student');
create type public.access_status as enum ('active', 'blocked');
create type public.cycle_status as enum ('draft', 'published', 'archived');
create type public.workout_status as enum ('pending', 'done', 'adapted', 'missed');
create type public.payment_status as enum ('pending', 'paid', 'overdue', 'blocked', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'student',
  full_name text not null,
  email text not null unique,
  phone text,
  access_status public.access_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  coach_id uuid not null references public.profiles(id) on delete restrict,
  full_name text not null,
  email text not null,
  phone text not null,
  cpf text,
  frequency smallint not null check (frequency in (3, 4, 5)),
  level text not null default 'intermediário',
  goal text not null default '',
  zones jsonb not null default '{}'::jsonb,
  targets jsonb not null default '[]'::jsonb,
  asaas_customer_id text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (coach_id, email)
);

create table public.training_cycles (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete restrict,
  title text not null,
  goal text not null default '',
  weeks smallint not null check (weeks between 1 and 12),
  starts_on date not null,
  status public.cycle_status not null default 'draft',
  source text not null default 'regras-yesplay' check (source in ('regras-yesplay', 'ia', 'manual')),
  summary text not null default '',
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'published' or approved_at is not null)
);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.training_cycles(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  week_number smallint not null check (week_number >= 1),
  scheduled_on date,
  weekday text not null,
  title text not null,
  workout_type text not null,
  description text not null,
  planned_km numeric(6,2) not null default 0 check (planned_km >= 0),
  status public.workout_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workout_feedback (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null unique references public.workouts(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status public.workout_status not null,
  actual_km numeric(6,2) check (actual_km is null or actual_km >= 0),
  duration_minutes numeric(7,2) check (duration_minutes is null or duration_minutes >= 0),
  avg_pace_seconds integer check (avg_pace_seconds is null or avg_pace_seconds > 0),
  effort smallint check (effort between 1 and 10),
  pain text,
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  reference_month date not null,
  amount_brl numeric(10,2) not null default 85.00 check (amount_brl > 0),
  due_date date not null,
  status public.payment_status not null default 'pending',
  asaas_payment_id text unique,
  pix_copy_paste text,
  pix_qr_code text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, reference_month)
);

create table public.coach_notifications (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  kind text not null check (kind in ('feedback', 'dor', 'treino-perdido', 'evolucao', 'atraso', 'pagamento')),
  message text not null,
  urgent boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.message_log (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references public.students(id) on delete set null,
  channel text not null check (channel in ('whatsapp', 'email')),
  template text not null,
  status text not null,
  provider_id text,
  error text,
  created_at timestamptz not null default now()
);

create index students_coach_idx on public.students(coach_id, active);
create index cycles_student_idx on public.training_cycles(student_id, status, starts_on desc);
create index workouts_student_idx on public.workouts(student_id, scheduled_on);
create index payments_due_idx on public.payments(due_date, status);
create index notifications_coach_idx on public.coach_notifications(coach_id, read_at, created_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
for each row execute function public.touch_updated_at();
create trigger students_touch before update on public.students
for each row execute function public.touch_updated_at();
create trigger cycles_touch before update on public.training_cycles
for each row execute function public.touch_updated_at();
create trigger workouts_touch before update on public.workouts
for each row execute function public.touch_updated_at();
create trigger payments_touch before update on public.payments
for each row execute function public.touch_updated_at();

create or replace function public.is_coach()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'coach'
  );
$$;

create or replace function public.current_student_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.students where profile_id = auth.uid() limit 1;
$$;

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
where s.active
group by s.id, s.full_name;

alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.training_cycles enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_feedback enable row level security;
alter table public.payments enable row level security;
alter table public.coach_notifications enable row level security;
alter table public.message_log enable row level security;

create policy "perfil próprio ou treinador" on public.profiles
for select using (id = auth.uid() or public.is_coach());
create policy "treinador gerencia perfis" on public.profiles
for all using (public.is_coach()) with check (public.is_coach());
create policy "usuário atualiza o próprio perfil" on public.profiles
for update using (id = auth.uid()) with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

create policy "treinador gerencia alunos" on public.students
for all using (public.is_coach()) with check (public.is_coach());
create policy "aluno vê o próprio cadastro" on public.students
for select using (profile_id = auth.uid());

create policy "treinador gerencia ciclos" on public.training_cycles
for all using (public.is_coach()) with check (public.is_coach());
create policy "aluno vê ciclos publicados" on public.training_cycles
for select using (
  student_id = public.current_student_id()
  and status = 'published'
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.access_status = 'active')
);

create policy "treinador gerencia treinos" on public.workouts
for all using (public.is_coach()) with check (public.is_coach());
create policy "aluno vê treinos publicados" on public.workouts
for select using (
  student_id = public.current_student_id()
  and exists (
    select 1 from public.training_cycles c
    join public.profiles p on p.id = auth.uid()
    where c.id = workouts.cycle_id and c.status = 'published' and p.access_status = 'active'
  )
);
create policy "aluno atualiza status do próprio treino" on public.workouts
for update using (student_id = public.current_student_id())
with check (student_id = public.current_student_id());

create policy "treinador vê feedbacks" on public.workout_feedback
for select using (public.is_coach());
create policy "aluno gerencia o próprio feedback" on public.workout_feedback
for all using (student_id = public.current_student_id())
with check (student_id = public.current_student_id());

create policy "treinador gerencia pagamentos" on public.payments
for all using (public.is_coach()) with check (public.is_coach());
create policy "aluno vê os próprios pagamentos" on public.payments
for select using (student_id = public.current_student_id());

create policy "treinador vê notificações" on public.coach_notifications
for all using (coach_id = auth.uid() and public.is_coach())
with check (coach_id = auth.uid() and public.is_coach());

create policy "treinador vê mensagens" on public.message_log
for select using (public.is_coach());
