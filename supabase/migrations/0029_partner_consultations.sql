-- YesPlay Runners — aba Consultas (parcerias com desconto)
-- Pedido de Jefferson em 2026-12-23: parcerias que dão desconto nas
-- consultas para os alunos (nutricionista, quiropraxia, massagista e
-- fisioterapia), com botão que abre direto o WhatsApp de marcação de
-- cada profissional.
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar
-- de novo sem duplicar nada.
--
-- Como funciona:
-- - partner_consultations guarda nome, especialidade, WhatsApp de
--   marcação e o desconto (texto livre, preenchido pelo treinador).
-- - As quatro parcerias que Jefferson passou já nascem semeadas, sem
--   desconto inventado: ele preenche o desconto de cada uma na edição
--   dentro do app, quando souber.
-- - Aluno ativo e treinador leem; só o treinador dono cria, edita e
--   remove. Professor visitante não lê nada (vê só demonstração
--   fictícia no app) e ninguém sem login vê telefone.

create table if not exists public.partner_consultations (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  specialty text not null,
  whatsapp text not null,
  discount text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (coach_id, whatsapp)
);

create index if not exists partner_consultations_coach_idx
  on public.partner_consultations(coach_id, sort_order, created_at);

drop trigger if exists partner_consultations_touch on public.partner_consultations;
create trigger partner_consultations_touch
  before update on public.partner_consultations
  for each row execute function public.touch_updated_at();

alter table public.partner_consultations enable row level security;

revoke all on public.partner_consultations from anon, authenticated;
grant select, insert, update, delete on public.partner_consultations to authenticated;
grant all on public.partner_consultations to service_role;

-- Treinador dono gerencia as parcerias dele.
drop policy if exists "treinador gerencia parcerias" on public.partner_consultations;
create policy "treinador gerencia parcerias"
  on public.partner_consultations
  for all
  using (coach_id = auth.uid() and public.is_coach())
  with check (coach_id = auth.uid() and public.is_coach());

-- Aluno ativo do treinador lê as parcerias para marcar consulta.
-- Aluno pausado/bloqueado não lê (a aba também some para ele), e
-- professor visitante não é aluno de ninguém: não lê telefone real.
drop policy if exists "aluno ativo lê parcerias do treinador" on public.partner_consultations;
create policy "aluno ativo lê parcerias do treinador"
  on public.partner_consultations
  for select using (
    exists (
      select 1
      from public.students s
      join public.profiles p on p.id = auth.uid()
      where s.profile_id = auth.uid()
        and s.coach_id = partner_consultations.coach_id
        and s.active
        and s.paused_at is null
        and p.role = 'student'
        and p.access_status = 'active'
    )
  );

-- Semeia as quatro parcerias para cada treinador cadastrado, sem
-- duplicar se o SQL rodar de novo (unique por treinador + WhatsApp).
insert into public.partner_consultations (coach_id, name, specialty, whatsapp, discount, sort_order)
select coach.id, seed.name, seed.specialty, seed.whatsapp, '', seed.sort_order
from public.profiles coach
cross join (values
  ('Natalia Cruz', 'Nutricionista', '51981111801', 1),
  ('Jaine Rodrigues', 'Quiropraxia', '51933002628', 2),
  ('Suellen Porto', 'Massagista', '51995384413', 3),
  ('Cristiane Rodrigues', 'Fisioterapia', '51995372743', 4)
) as seed(name, specialty, whatsapp, sort_order)
where coach.role = 'coach'
on conflict (coach_id, whatsapp) do nothing;
