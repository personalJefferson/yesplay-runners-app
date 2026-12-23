-- YesPlay Runners — correção do nome da fisioterapeuta parceira
-- Jefferson confirmou em 2026-12-23: é Cristine Rodrigues (sem o "a"),
-- não Cristiane. Renomeia só a parceria de fisioterapia semeada com o
-- nome errado, preservando desconto e qualquer edição do treinador.
-- Idempotente: rodar de novo não muda nada (não há mais nome errado),
-- e nunca reverte edição futura — só atinge a linha com o nome antigo
-- exato, especialidade e WhatsApp da semente.

update public.partner_consultations
set name = 'Cristine Rodrigues'
where name = 'Cristiane Rodrigues'
  and specialty = 'Fisioterapia'
  and whatsapp = '51995372743';
