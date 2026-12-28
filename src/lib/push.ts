import { stravaConnectedCountLabel } from "./strava";
import { garminConnectedAlertMessage } from "./garmin";
import { polarConnectedAlertMessage } from "./polar";

/**
 * Notificações push (Web Push) da YesPlay Runners — lógica pura,
 * compartilhada entre a tela (botão de ativar) e o servidor (montagem
 * do aviso). O disparo de verdade acontece só no servidor
 * (src/lib/pushServer.ts), depois de conferir o evento no banco.
 *
 * Privacidade: o aviso que aparece na tela bloqueada nunca leva dor,
 * comentário do feedback nem dado de saúde — só nome, tipo do treino
 * e distância, ou a prévia curta do recado que o próprio treinador
 * escreveu para o aluno.
 */

export type PushEventKind =
  | "feedback"
  | "mensagem-treinador"
  | "mensagem-aluno"
  | "treino-atualizado"
  | "pagamento"
  | "novo-aluno"
  | "aniversario"
  | "strava-conectado"
  | "mensalidade-aviso";

export interface PushPayload {
  title: string;
  body: string;
  /** Tela que abre ao tocar no aviso (ex.: "/?view=alertas"). */
  url: string;
  view: string;
  /** Mesma tag substitui o aviso anterior em vez de empilhar. */
  tag: string;
}

function kmLabel(km: number | null | undefined): string {
  if (!km || !Number.isFinite(km) || km <= 0) return "";
  const text = Number.isInteger(km) ? String(km) : km.toFixed(1).replace(".", ",");
  return ` · ${text} km`;
}

export function previewText(body: string, max = 90): string {
  const clean = String(body ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Aluno enviou feedback novo → aviso para o treinador abrir Alertas. */
export function feedbackPushPayload(input: {
  studentName: string;
  status: string; // done | adapted | missed (banco) ou feito/adaptado/nao-feito
  actualKm?: number | null;
  workoutId: string;
}): PushPayload {
  const label =
    input.status === "done" || input.status === "feito"
      ? "Treino concluído"
      : input.status === "adapted" || input.status === "adaptado"
        ? "Treino adaptado"
        : "Treino não feito";
  return {
    title: input.studentName,
    body: `${label}${kmLabel(input.actualKm)}`,
    url: "/?view=alertas",
    view: "alertas",
    tag: `feedback-${input.workoutId}`,
  };
}

/** Treinador mandou recado → aviso para o aluno abrir Mensagens. */
export function coachMessagePushPayload(input: { body: string; messageId: string }): PushPayload {
  return {
    title: "Recado do treinador",
    body: previewText(input.body),
    url: "/?view=mensagens",
    view: "mensagens",
    tag: `mensagem-${input.messageId}`,
  };
}

/** Aluno mandou mensagem → aviso para o treinador abrir Mensagens. */
export function studentMessagePushPayload(input: {
  studentName: string;
  body: string;
  messageId: string;
}): PushPayload {
  return {
    title: input.studentName,
    body: `Mensagem: ${previewText(input.body, 80)}`,
    url: "/?view=mensagens",
    view: "mensagens",
    tag: `mensagem-${input.messageId}`,
  };
}

/** Treinador atualizou treino de hoje em diante → aviso para o aluno. */
export function workoutUpdatedPushPayload(input: { body: string; messageId: string }): PushPayload {
  return {
    title: "Treino atualizado",
    body: previewText(input.body),
    url: "/?view=semana",
    view: "semana",
    tag: `treino-atualizado-${input.messageId}`,
  };
}

/** Aluno tocou em "Já paguei" → aviso para o treinador conferir. */
export function paymentNoticePushPayload(input: {
  studentName: string;
  notificationId: string;
}): PushPayload {
  return {
    title: input.studentName,
    body: "Informou que pagou a mensalidade pelo Pix. Confira na sua conta.",
    url: "/?view=alertas",
    view: "alertas",
    tag: `pagamento-${input.notificationId}`,
  };
}

/** Aluno novo criou a conta pelo convite → aviso para o treinador. */
export function newStudentPushPayload(input: {
  studentName: string;
  notificationId: string;
}): PushPayload {
  return {
    title: "🎉 Novo aluno no app",
    body: `${input.studentName} se cadastrou agora.`,
    url: "/?view=alertas",
    view: "alertas",
    tag: `novo-aluno-${input.notificationId}`,
  };
}

/** Aniversário do aluno hoje → lembrete só para o treinador. */
export function birthdayPushPayload(input: {
  studentName: string;
  age: number;
  notificationId: string;
}): PushPayload {
  return {
    title: "🎂 Aniversário hoje",
    body: `${input.studentName} faz ${input.age} ${input.age === 1 ? "ano" : "anos"} hoje.`,
    url: "/?view=alertas",
    view: "alertas",
    tag: `aniversario-${input.notificationId}`,
  };
}

/** Aluno conectou o Strava → aviso para o treinador acompanhar o piloto. */
export function stravaConnectedPushPayload(input: {
  studentName: string;
  connectedCount: number;
  notificationId: string;
}): PushPayload {
  return {
    title: "🏃 Strava conectado",
    body: `${input.studentName} conectou o Strava. Agora são ${stravaConnectedCountLabel(input.connectedCount)}.`,
    url: "/?view=alertas",
    view: "alertas",
    tag: `strava-conectado-${input.notificationId}`,
  };
}

/** Aluno conectou o Polar → aviso para o treinador acompanhar. */
export function polarConnectedPushPayload(input: {
  studentName: string;
  connectedCount: number;
  notificationId: string;
}): PushPayload {
  return {
    title: "❤️ Polar conectado",
    body: polarConnectedAlertMessage(input.studentName, input.connectedCount),
    url: "/?view=alertas",
    view: "alertas",
    tag: `polar-conectado-${input.notificationId}`,
  };
}

/** Aluno conectou o Garmin → aviso para o treinador acompanhar. */
export function garminConnectedPushPayload(input: {
  studentName: string;
  connectedCount: number;
  notificationId: string;
}): PushPayload {
  return {
    title: "⌚ Garmin conectado",
    body: garminConnectedAlertMessage(input.studentName, input.connectedCount),
    url: "/?view=alertas",
    view: "alertas",
    tag: `garmin-conectado-${input.notificationId}`,
  };
}

/**
 * Aviso automático de mensalidade → push para o aluno abrir a aba
 * Mensalidade. Sem valor na tela bloqueada: o detalhe fica no app.
 */
export function billingNoticePushPayload(input: {
  kind: "vencimento" | "atraso-10";
  dedupeKey: string;
}): PushPayload {
  return {
    title: "YesPlay Runners",
    body:
      input.kind === "vencimento"
        ? "Sua mensalidade vence hoje. Abra o app para pagar pelo Pix."
        : "Sua mensalidade está em atraso e o acesso pode ser bloqueado. Abra o app para pagar pelo Pix.",
    url: "/?view=pagamento",
    view: "pagamento",
    tag: input.dedupeKey,
  };
}

/** Chave pública VAPID (base64url) no formato que o PushManager pede. */
export function vapidPublicKeyToBytes(base64Url: string): Uint8Array {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export type PushButtonState =
  | "ativar"
  | "ativado"
  | "negado"
  | "ios-instalar"
  | "sem-suporte";

/**
 * Estado do botão de notificações neste aparelho.
 * iPhone só recebe push com o app na Tela de Início (iOS 16.4+),
 * aberto pelo atalho; no Safari comum não há PushManager utilizável.
 */
export function pushButtonState(input: {
  supported: boolean;
  permission: string; // default | granted | denied | unsupported
  subscribed: boolean;
  isIOS: boolean;
  standalone: boolean;
}): PushButtonState {
  if (input.isIOS && !input.standalone) return "ios-instalar";
  if (!input.supported || input.permission === "unsupported") return "sem-suporte";
  if (input.permission === "denied") return "negado";
  if (input.permission === "granted" && input.subscribed) return "ativado";
  return "ativar";
}

export function isIOSDevice(userAgent: string, maxTouchPoints = 0): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

/** Tabela/função de push ainda não existe no banco (SQL não executado). */
export function isPushTableMissing(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  const message = String(error.message || "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (message.includes("does not exist") && message.includes("push")) ||
    (message.includes("could not find") && message.includes("push"))
  );
}

/** Telas que um aviso pode abrir; qualquer outra coisa cai na inicial. */
export const PUSH_VIEWS = ["alertas", "mensagens", "semana", "painel", "pagamento"] as const;

export function pushViewFromUrl(search: string): string | null {
  try {
    const view = new URLSearchParams(search).get("view");
    return view && (PUSH_VIEWS as readonly string[]).includes(view) ? view : null;
  } catch {
    return null;
  }
}
