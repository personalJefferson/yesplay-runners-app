import {
  billingStartLabel,
  DEFAULT_BILLING_SETTINGS,
  isBillingActive,
  type BillingSettings,
} from "./billing";
import { todayInSaoPaulo } from "./studentWeek";

/**
 * Mensagem do botão "Enviar convite no WhatsApp": link do convite, e-mail
 * que o aluno deve usar e os primeiros passos no app, numa mensagem só.
 * Sem chave Pix nem dados sensíveis — o Pix é gerado dentro do app.
 *
 * O passo da mensalidade acompanha a configuração da cobrança (início em
 * janeiro de 2027 e dia do vencimento, editáveis em Pagamentos), para a
 * mensagem não mandar o aluno pagar antes da cobrança ficar ativa.
 */
export function buildInviteWhatsAppMessage(
  firstName: string,
  email: string,
  inviteLink: string,
  billing: BillingSettings = DEFAULT_BILLING_SETTINGS,
  todayISO: string = todayInSaoPaulo(),
): string {
  const billingStep = isBillingActive(billing, todayISO)
    ? `4. Mensalidade vence dia ${billing.dueDay}: toca em *Gerar Pix do mês*, paga pelo seu banco e depois em *Já paguei, avisar o treinador*.`
    : `4. Mensalidade começa em ${billingStartLabel(billing)} e vence dia ${billing.dueDay}: quando chegar, toca em *Gerar Pix do mês*, paga pelo seu banco e depois em *Já paguei, avisar o treinador*. Até lá, nada a pagar.`;
  return [
    `Oi, ${firstName}! Aqui é o Jefferson, da YesPlay Runners. 🏃 Seu acesso ao app está pronto:`,
    inviteLink,
    "",
    `Abre o link e cria sua senha usando este e-mail: ${email}. O convite vale por 14 dias.`,
    "",
    "Primeiros passos no app:",
    "1. Preenche *Minha ficha de saúde* (lesão, doenças, peso, altura e % de gordura; o IMC o app calcula sozinho).",
    "2. Olha seu treino da semana: cada treino mostra zona, pace e velocidade. Treino leve é leve mesmo!",
    "3. Depois de treinar, registra como foi (feito, adaptado ou não feito, distância, pace, esforço, dor e comentário) ou importa o arquivo do relógio (GPX, TCX ou FIT). Garmin e Strava exportam pelo site, não pelo app do celular.",
    billingStep,
    "",
    "Qualquer dúvida, me chama por aqui. Bora treinar! 💪",
  ].join("\n");
}
