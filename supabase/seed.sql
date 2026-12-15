-- Seed local seguro.
-- Não cria usuários com senha conhecida e não usa dados reais.
-- Depois de `supabase start`, rode no computador do Jefferson:
--   npm run setup:check
--   npm run seed
-- O script de seed lê COACH_EMAIL/COACH_PASSWORD/COACH_NAME do .env.local
-- e cria/vincula o treinador usando a service role local ou do projeto dele.
select 'YesPlay Runners: schema pronto. Use npm run seed para criar o treinador.' as message;
