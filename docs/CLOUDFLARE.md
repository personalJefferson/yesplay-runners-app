# Publicar na Cloudflare Workers (gratuito)

O app roda na Cloudflare pelo adapter OpenNext (`@opennextjs/cloudflare`), sem
alterar o funcionamento na Vercel. O plano gratuito dos Workers permite uso
comercial e inclui 100 mil requisições/dia e 5 Cron Triggers por conta.

## Comandos

- `npm run build` — na Cloudflare (Workers Builds define `WORKERS_CI=1`)
  gera o Worker via OpenNext; na Vercel/local, construção normal do Next.
  Ou seja: o comando de build padrão do painel da Cloudflare já funciona.
- `npm run cf:build` — gera o Worker em `.open-next/`
- `npm run preview` — build + roda local no runtime dos Workers
- `npm run deploy` — build + publica (exige login na conta Cloudflare)

## Variáveis de ambiente (cadastrar no painel da Cloudflare)

Em Workers & Pages > yesplay-runners > Settings > Variables and secrets.
As `NEXT_PUBLIC_*` de execução bastam: o app busca a configuração pública em
`/api/config` ao abrir. Cadastrá-las também como variáveis de build
(Settings > Build > Build variables) continua válido, mas não é obrigatório.

Obrigatórias para sair do modo demonstração:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (segredo)
- `CRON_SECRET` (segredo; protege a rota diária de cobrança)
- `NEXT_PUBLIC_APP_URL` (endereço público do app na Cloudflare)

Quando conectar as integrações:

- `ASAAS_API_KEY` (segredo), `ASAAS_BASE_URL`, `ASAAS_WEBHOOK_TOKEN` (segredo)
- `WHATSAPP_ACCESS_TOKEN` (segredo), `WHATSAPP_PHONE_NUMBER_ID`
- `OPENAI_API_KEY` (segredo, opcional), `OPENAI_MODEL` (opcional)

Nunca coloque valores reais no repositório nem envie por chat.

## Cron de cobrança

`wrangler.jsonc` agenda `0 12 * * *` (12:00 UTC, 09:00 em Brasília), igual ao
cron da Vercel. O `custom-worker.mjs` recebe o evento e chama
`/api/cron/billing` com o `CRON_SECRET`. Enquanto a Vercel estiver no ar,
mantenha o cron ativo em um lugar só para não duplicar avisos/bloqueios.
