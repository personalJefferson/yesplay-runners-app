# YesPlay Runners — app dos alunos

Primeira versão do app real da YesPlay Runners, em português brasileiro e mobile-first/PWA.
Ela foi construída para o Jefferson revisar e navegar **antes** de criar contas externas.
Nada aqui está publicado e nenhuma cobrança real é feita sem as chaves configuradas.

## O que já funciona

- Modo demonstração local com alunos fictícios, sem precisar de conta.
- Cadastro do treinador, convite individual e registro de aluno vinculados ao Supabase Auth.
- Importação inicial dos alunos por CSV, pela tela do treinador ou por script, com prévia e erros.
- Scripts de verificação, seed do treinador, importação e novo convite.
- Checklist completo de publicação em `docs/CHECKLIST_PUBLICACAO.md`.
- Painel do treinador com alunos, pagamentos, alertas e ranking.
- Cadastro/edição de aluno com frequência de 3, 4 ou 5 dias, objetivo, nível e zonas Z1–Z5.
- Gerador de ciclo de 4–5 semanas:
  - **3 dias:** segunda forte, quarta leve/regenerativa, sábado longo progressivo.
  - **4 dias:** segunda leve, terça forte, quinta ritmo, sábado longo de 15–20 km.
  - **5 dias:** modelo de 4 dias + quarta leve em Z1/Z2.
  - Semana de recuperação, simulado/reavaliação, aquecimento padrão, educativos/mobilidade e volume semanal.
- Rascunho editável: a IA nunca publica sozinha; o treinador revisa e aprova.
- Visão do aluno da semana, marcação de feito/adaptado/não feito e feedback com distância,
  pace, esforço 1–10, dor/desconforto e comentário.
- Evolução com volume semanal, pace, metas por distância e adesão.
- Ranking único por percentual da planilha cumprida; treino adaptado vale metade.
- Mensalidade de R$ 85 via Pix, vencimento dia 10, avisos nos dias 5, 10, 13, 17 e 24,
  bloqueio no dia 25 e tela de pagamento para aluno bloqueado.
- Rotas preparadas para Asaas, WhatsApp oficial, IA opcional e cron de cobrança.
- Schema completo do Supabase/Postgres com RLS em `supabase/migrations/0001_init.sql`.
- Testes unitários das regras de cobrança, ranking e modelos de treino.

## Rodar localmente

Pré-requisito: Node.js 20 ou mais recente.

```bash
cd ~/workspace/yesplay-runners-app
npm install
npm run dev
```

Abra `http://localhost:3000`. Sem variáveis de ambiente, o app entra em
**demonstração local** e salva as alterações apenas no navegador.

Validação:

```bash
npm run setup:check
npm test
npm run typecheck
npm run build
```

Comandos de setup depois de criar o Supabase:

```bash
npm run seed
npm run import:students -- caminho/alunos.csv
npm run invite:create -- aluno@email.com
```

## Contas que o Jefferson criará no nome dele

Não envie senhas nem chaves por chat. As chaves vão somente no arquivo `.env.local`
do computador ou nas Environment Variables da Vercel.

### 1. Supabase — login e banco de dados

1. Crie uma conta e um projeto novo no Supabase.
2. Abra **SQL Editor** e execute, nesta ordem:
   `supabase/migrations/0001_init.sql` e `supabase/migrations/0002_auth_invites.sql`
   (ou use a CLI: `supabase link` e `supabase db push`).
3. Em **Authentication**, habilite login por e-mail/senha.
4. Preencha `COACH_NAME`, `COACH_EMAIL` e `COACH_PASSWORD` no `.env.local` e rode
   `npm run seed`, ou use a aba **Criar conta do treinador** na tela inicial.
   Somente o primeiro cadastro público nasce como treinador.
5. Importe os alunos pelo CSV. Cada aluno recebe um convite individual, cria a própria
   senha e o app vincula `students.profile_id` automaticamente.
6. Copie de **Project Settings > API**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (somente servidor/Vercel; nunca exponha no navegador)

### 2. Asaas — Pix no CPF

1. Crie a conta do Asaas como pessoa física, no CPF do Jefferson.
2. Comece pelo ambiente **sandbox** para testar sem dinheiro real.
3. Gere a chave de API e coloque em `ASAAS_API_KEY`.
4. Mantenha `ASAAS_BASE_URL=https://api-sandbox.asaas.com` nos testes.
   Para produção, troque para a URL de produção indicada pelo Asaas.
5. Depois do deploy, cadastre o webhook apontando para:
   `https://SEU-DOMINIO/api/asaas/webhook`
6. Defina um token forte em `ASAAS_WEBHOOK_TOKEN` e use o mesmo valor no painel do Asaas.
7. Teste: gerar cobrança Pix, pagar no sandbox, confirmar que o webhook marca como pago
   e muda `profiles.access_status` para `active`.

> Como o recebimento é no CPF, o fluxo usa uma **cobrança Pix nova todo mês**.
> O Pix Automático com débito recorrente fica para uma fase futura, se houver CNPJ elegível.

### 3. WhatsApp — avisos oficiais

1. Crie/configure o WhatsApp Business na Meta, com um número da YesPlay Runners.
2. Crie e aprove templates em pt-BR, por exemplo:
   - `lembrete_mensalidade`
   - `treino_publicado`
3. Preencha `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID`.
4. Sem essas variáveis, o app abre um link `wa.me` com a mensagem pronta para envio manual.

### 4. IA — opcional

- Sem `OPENAI_API_KEY`, o gerador usa as regras determinísticas do método YesPlay.
- Com a chave, a rota `/api/ai` pede uma revisão do rascunho, mas continua sem publicar:
  o Jefferson aprova manualmente.
- Ajuste `OPENAI_MODEL` se quiser outro modelo disponível na conta.

### 5. Vercel e domínio — publicação

1. Crie a conta na Vercel no nome do Jefferson.
2. Importe esta pasta como projeto Next.js.
3. Cadastre todas as variáveis de `.env.example` em **Settings > Environment Variables**,
   com os valores reais somente lá.
4. Faça o primeiro deploy e teste com 5–10 alunos antes de liberar para os 50.
5. Conecte o domínio escolhido e atualize `NEXT_PUBLIC_APP_URL`.
6. Agende a rota `/api/cron/billing` uma vez por dia na Vercel Cron e defina `CRON_SECRET`.
   Ela aplica a régua dos dias 5, 10, 13, 17, 24 e o bloqueio do dia 25.

## Variáveis de ambiente

Veja `.env.example`. Resumo:

| Variável | Para quê |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL pública do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Chave pública protegida por RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | Webhook/cron no servidor; segredo |
| `ASAAS_API_KEY` | Criar cobranças Pix; segredo |
| `ASAAS_BASE_URL` | Sandbox ou produção do Asaas |
| `ASAAS_WEBHOOK_TOKEN` | Validar webhook de pagamento; segredo |
| `WHATSAPP_ACCESS_TOKEN` | API oficial do WhatsApp; segredo |
| `WHATSAPP_PHONE_NUMBER_ID` | Número comercial na Meta |
| `OPENAI_API_KEY` | Revisão opcional por IA; segredo |
| `CRON_SECRET` | Proteger a régua diária; segredo |

## Estrutura principal

```text
src/app/page.tsx                         Interface completa (treinador, aluno, ranking, pagamento)
src/lib/domain.ts                        Regras, modelos 3/4/5, ranking, cobrança e dados demo
src/lib/domain.test.ts                   Testes unitários
src/lib/csv.ts                           Leitura/validação da importação de alunos
scripts/setup-check.mjs                  Confere variáveis sem exibir valores
scripts/seed.mjs                         Cria/vincula o treinador
scripts/import-students.mjs              Importa CSV e gera convites
docs/CHECKLIST_PUBLICACAO.md             Passo a passo até mandar aos alunos
src/app/api/asaas/charge/route.ts        Cria cobrança Pix no Asaas
src/app/api/asaas/webhook/route.ts       Confirma pagamento e libera acesso
src/app/api/whatsapp/route.ts            Template oficial ou fallback wa.me
src/app/api/ai/route.ts                  Revisão por IA ou fallback por regras
src/app/api/cron/billing/route.ts        Régua diária e bloqueio no dia 25
supabase/migrations/0001_init.sql        Tabelas, índices, view de ranking e RLS
public/logo-yesplay.svg                  Logo enviada pelo Jefferson
public/manifest.webmanifest + sw.js      Base PWA instalável
```

## Próximos passos recomendados

1. Jefferson navegar na demonstração e aprovar telas/textos.
2. Criar Supabase e Asaas sandbox no nome dele e testar login + Pix sem dinheiro real.
3. Cadastrar 5–10 alunos piloto, publicar um ciclo e coletar feedback.
4. Configurar WhatsApp oficial e domínio.
5. Publicar na Vercel, testar webhook/cron e só então migrar os 50 alunos.

Conta do aluno: além do convite (aluno cria a própria conta), o treinador pode criar/resetar a conta com senha provisória; o aluno troca a senha no app.
