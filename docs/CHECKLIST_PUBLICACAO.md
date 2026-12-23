# Checklist de publicação — YesPlay Runners

Objetivo: deixar o app pronto para o Jefferson mandar o link aos 50 alunos.
Nenhuma conta foi criada automaticamente e nenhuma chave real está neste repositório.

## Contas/chaves que só o Jefferson pode criar no nome dele

| Ordem | Conta/serviço | O que ele cria | Variáveis geradas |
|---:|---|---|---|
| 1 | Supabase | Conta, projeto, usuário do treinador | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| 2 | Asaas | Conta pessoa física no CPF, chave API sandbox e depois produção, webhook | `ASAAS_API_KEY`, `ASAAS_BASE_URL`, `ASAAS_WEBHOOK_TOKEN` |
| 3 | Meta/WhatsApp Business | Número comercial, app, templates aprovados | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` |
| 4 | GitHub | Conta e repositório privado com o código (a Vercel não importa pasta/zip pelo painel) | — |
| 5 | Vercel | Conta/projeto para publicar o Next.js. Hobby é só uso pessoal/não comercial; para operar com alunos pagantes, assinar o Pro (US$ 20/mês) antes de liberar e cobrar pelo app | variáveis cadastradas no painel da Vercel |
| 6 | Domínio | Domínio próprio, se quiser link profissional | `NEXT_PUBLIC_APP_URL` |
| 7 | OpenAI (opcional) | Chave para revisão de rascunhos por IA | `OPENAI_API_KEY`, `OPENAI_MODEL` |

Segredos que **nunca** vão por chat, print ou commit:
`SUPABASE_SERVICE_ROLE_KEY`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`,
`WHATSAPP_ACCESS_TOKEN`, `OPENAI_API_KEY`, `CRON_SECRET` e senhas.

## Passo a passo

### A. Preparar o computador

```bash
cd ~/workspace/yesplay-runners-app
npm install
cp .env.example .env.local
npm run setup:check
npm test
npm run build
```

### B. Criar o banco no Supabase

1. Criar conta e projeto no Supabase.
2. Abrir **SQL Editor**.
3. Executar `supabase/migrations/0001_init.sql`.
4. Executar `supabase/migrations/0002_auth_invites.sql`.
5. Em **Authentication > Providers**, habilitar e-mail/senha.
6. Copiar URL, anon key e service role key para `.env.local`.
7. Preencher no `.env.local`:
   - `COACH_NAME=Jefferson`
   - `COACH_EMAIL=` e-mail do treinador
   - `COACH_PASSWORD=` senha forte escolhida pelo Jefferson
8. Rodar:

```bash
npm run seed
```

Isso cria/vincula o treinador. A senha fica só no `.env.local` dele; depois do seed,
ele pode apagar `COACH_PASSWORD` do arquivo se quiser.

Alternativa local com Supabase CLI:

```bash
supabase start
supabase db reset
supabase status
```

Depois copie as chaves locais exibidas para `.env.local` e rode `npm run seed`.

### C. Importar os 50 alunos

1. Baixar/abrir `public/modelo-importacao-alunos.csv`.
2. Preencher uma linha por aluno:
   nome, e-mail, WhatsApp com DDI/DDD, CPF opcional, frequência 3/4/5,
   nível, objetivo, zonas Z1–Z5 e metas de 5/10/21 km.
3. Importar pela tela do treinador em **Alunos > Importar CSV** ou pelo terminal:

```bash
npm run import:students -- caminho/alunos.csv
```

4. O script cria um convite individual por aluno e imprime links no formato:
   `https://SEU-DOMINIO/?convite=CODIGO`
5. Enviar cada link somente ao aluno correspondente, de preferência pelo WhatsApp.
6. O aluno abre o link, cria e-mail/senha e o cadastro é vinculado automaticamente.
7. Se um convite expirar, gerar outro:

```bash
npm run invite:create -- aluno@email.com
```

### D. Testar cobrança no Asaas sandbox

1. Criar conta Asaas pessoa física no CPF do Jefferson.
2. Gerar chave API de sandbox.
3. Preencher `ASAAS_API_KEY` e manter
   `ASAAS_BASE_URL=https://api-sandbox.asaas.com`.
4. Criar um `ASAAS_WEBHOOK_TOKEN` forte.
5. Depois do primeiro deploy, cadastrar webhook:
   `https://SEU-DOMINIO/api/asaas/webhook`
6. Testar com aluno piloto:
   - gerar Pix de R$ 85;
   - pagar no sandbox;
   - conferir `payments.status = paid`;
   - conferir `profiles.access_status = active`;
   - simular atraso e bloqueio no dia 25 pela régua.
7. Só depois trocar para a chave/URL de produção do Asaas.

### E. WhatsApp oficial (avisos automáticos de mensalidade)

A régua de avisos já funciona pelo app (Mensagens + push): aviso no
vencimento e outro aos 10 dias de atraso, só para quem não pagou e não
tocou "Já paguei". Com o WhatsApp oficial conectado, o mesmo aviso sai
pelo WhatsApp como canal principal, sem duplicar. Para conectar:

1. Criar a conta comercial da YesPlay no Meta Business e um app com o
   produto WhatsApp; registrar um número comercial (não pode ser o
   número pessoal em uso no WhatsApp comum).
2. Criar e aguardar aprovação dos modelos de utilidade em português,
   com os parâmetros nesta ordem ({{1}} nome, {{2}} valor, {{3}} data):
   - `yesplay_mensalidade_vencimento`:
     "Bom dia, {{1}}! Sua mensalidade com a YesPlay Runners ({{2}}) tem
     vencimento em {{3}}. Não fique sem conseguir acessar seus treinos:
     entre no app, na aba Mensalidade, efetue o pagamento pelo Pix e
     clique em Já paguei. Se já pagou, desconsidere esta mensagem."
   - `yesplay_mensalidade_atraso`:
     "Olá, {{1}}! Sua mensalidade com a YesPlay Runners ({{2}}) está em
     atraso. Seu acesso ao app vai ser bloqueado em {{3}}. Pague pelo
     Pix na aba Mensalidade do app e clique em Já paguei para continuar
     acessando e olhando sua planilha de treinos. Se já pagou,
     desconsidere esta mensagem."
3. Cadastrar a forma de pagamento da conta do WhatsApp na Meta
   (modelo de utilidade no Brasil: referência de R$ 0,035 por
   mensagem entregue em 2026-12-23; 50 alunos × 2 avisos ≈ R$ 3,50/mês
   no máximo, menos conforme pagam antes). Conferir na Meta as formas
   aceitas sem cartão de crédito antes de prometer.
4. Guardar `WHATSAPP_ACCESS_TOKEN` (segredo) e
   `WHATSAPP_PHONE_NUMBER_ID` na Cloudflare, em tempo de execução.
   Se os modelos aprovados tiverem outro nome, ajustar
   `WHATSAPP_TEMPLATE_BILLING_DUE` e `WHATSAPP_TEMPLATE_BILLING_OVERDUE`.
5. Conferir em Pagamentos: "WhatsApp automático: conectado". Testar
   com um aluno piloto antes do vencimento seguinte.
6. Sem API oficial, os avisos automáticos saem pelo app e o botão
   manual continua abrindo links `wa.me` com mensagem pronta.

### F. Publicar na Vercel

1. Criar conta/projeto na Vercel no nome do Jefferson (conta gratuita por enquanto;
   assinar o Pro, US$ 20/mês, antes de liberar para alunos pagantes e cobrar pelo
   app, porque o Hobby é restrito a uso pessoal/não comercial).
2. Subir o código para um repositório privado no GitHub e importar esse
   repositório na Vercel como projeto Next.js. A Vercel não importa a pasta/zip
   direto pelo painel; a alternativa é publicar com a Vercel CLI num computador.
3. Em **Settings > Environment Variables**, cadastrar todas as variáveis de `.env.example`.
4. Definir `NEXT_PUBLIC_APP_URL` com a URL final.
5. Definir `CRON_SECRET` forte. O `vercel.json` já agenda `/api/cron/billing`
   diariamente às 12:00 UTC, equivalente a 09:00 em Brasília.
6. Fazer deploy.
7. Conectar domínio, se houver, e atualizar `NEXT_PUBLIC_APP_URL`.
8. Atualizar webhook do Asaas e links de convite para o domínio final.

### G. Piloto antes dos 50

- [ ] Jefferson entra como treinador.
- [ ] 5–10 alunos aceitam convite e criam senha.
- [ ] Um ciclo de cada modelo é gerado, editado e aprovado.
- [ ] Aluno marca treino feito/adaptado/não feito e envia feedback.
- [ ] Alerta de dor chega ao treinador.
- [ ] Ranking ordena por adesão.
- [ ] Pix sandbox libera aluno bloqueado pelo webhook.
- [ ] WhatsApp de cobrança chega ou fallback `wa.me` abre corretamente.
- [ ] App é adicionado à tela inicial do celular como PWA.
- [ ] Backup/exportação do Supabase foi conferido.

### H. Liberar para todos

1. Importar os alunos restantes.
2. Enviar convites individuais pelo WhatsApp.
3. Publicar o primeiro ciclo de cada aluno somente após revisão do Jefferson.
4. Acompanhar os primeiros vencimentos do dia 10 e bloqueios do dia 25.
5. Manter sandbox desligado e chaves de produção somente na Vercel.
