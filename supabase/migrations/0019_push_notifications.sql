-- YesPlay Runners — notificações push no celular (Web Push)
-- Execute uma vez no SQL Editor do Supabase. Idempotente: pode rodar de novo.
--
-- Como funciona:
-- - Cada aparelho (treinador ou aluno) que toca em "Ativar notificações
--   no celular" guarda aqui a assinatura do navegador. Cada um só
--   cadastra, lê e apaga as próprias assinaturas; professor visitante
--   não tem política nenhuma e não recebe nem dispara aviso.
-- - As chaves VAPID nascem no servidor na primeira ativação. A chave
--   privada fica CIFRADA nesta tabela, que só o servidor lê (nenhuma
--   política para usuários logados). A chave pública pode ser mostrada
--   ao navegador, é pública por desenho.
-- - O registro de disparos evita aviso duplicado do mesmo evento
--   (ex.: feedback atualizado não avisa de novo).
-- - O envio é feito pelo servidor do app (Cloudflare), que precisa do
--   segredo SUPABASE_SERVICE_ROLE_KEY cadastrado direto no painel da
--   Cloudflare. Sem esse segredo, o app avisa o treinador em português
--   e nenhum push sai; o resto do app segue normal.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists push_subscriptions_profile_idx
  on public.push_subscriptions(profile_id);

create table if not exists public.push_config (
  id integer primary key check (id = 1),
  vapid_public_key text not null,
  vapid_private_encrypted text not null,
  vapid_private_iv text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.push_dispatch_log (
  event_key text primary key,
  kind text not null,
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
alter table public.push_config enable row level security;
alter table public.push_dispatch_log enable row level security;

-- Assinaturas: cada um só mexe nas próprias, e só treinador/aluno.
-- Endpoint e chaves da assinatura nunca aparecem para outra pessoa.
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

drop policy if exists "cada um gerencia as próprias assinaturas push" on public.push_subscriptions;
create policy "cada um gerencia as próprias assinaturas push" on public.push_subscriptions
for all using (
  profile_id = auth.uid()
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role::text in ('coach', 'student')
  )
)
with check (
  profile_id = auth.uid()
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role::text in ('coach', 'student')
  )
);

-- Configuração VAPID e registro de disparos: só o servidor (service_role).
-- Sem política para logados, ninguém lê a chave privada pelo cliente.
revoke all on public.push_config from anon, authenticated;
grant all on public.push_config to service_role;
revoke all on public.push_dispatch_log from anon, authenticated;
grant all on public.push_dispatch_log to service_role;

notify pgrst, 'reload schema';
