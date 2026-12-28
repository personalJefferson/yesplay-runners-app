import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppActor } from "./apiAuth";
import {
  billingNoticePushPayload,
  birthdayPushPayload,
  coachMessagePushPayload,
  feedbackPushPayload,
  garminConnectedPushPayload,
  polarConnectedPushPayload,
  isPushTableMissing,
  newStudentPushPayload,
  paymentNoticePushPayload,
  stravaConnectedPushPayload,
  studentMessagePushPayload,
  workoutUpdatedPushPayload,
  type PushPayload,
} from "./push";
import {
  decryptVapidPrivateKey,
  encryptPushPayload,
  encryptVapidPrivateKey,
  generateVapidKeys,
  vapidAuthorizationHeader,
  type VapidKeys,
} from "./pushCrypto";
import { getSupabaseAdminClient, normalizeServerSecret } from "./supabase";

/**
 * Disparo de push no servidor. Regras que não podem falhar:
 * - Só sai aviso de evento real e recente, conferido no banco, e só
 *   para o destinatário certo daquela conversa/feedback. Ninguém
 *   forja push para outro aluno chamando a rota na mão.
 * - Professor visitante nunca dispara nem recebe.
 * - Falha de push nunca desfaz feedback, mensagem ou edição já
 *   salvos: quem chama ignora o resultado, e aqui tudo é best-effort.
 * - Mesmo evento não avisa duas vezes (push_dispatch_log + tag).
 */

export type PushDispatchType =
  | "feedback"
  | "mensagem"
  | "treino-atualizado"
  | "pagamento"
  | "novo-aluno"
  | "aniversario"
  | "strava-conectado"
  | "garmin-conectado"
  | "polar-conectado"
  | "mensalidade-aviso";

export interface PushDispatchEvent {
  type: PushDispatchType;
  /** workoutId, messageId ou notificationId, conforme o tipo. */
  id?: string;
}

export interface PushOutcome {
  status: number;
  configured: boolean;
  sent: number;
  recipients: number;
  skipped?: string;
  message?: string;
}

const RECENT_MINUTES = 15;
const NEW_STUDENT_MINUTES = 60;

export function isRecentEvent(createdAt: string, nowMs: number, minutes = RECENT_MINUTES): boolean {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return false;
  return nowMs - created <= minutes * 60_000 && created - nowMs <= 5 * 60_000;
}

/** Feedback novo avisa; corrigir o mesmo feedback depois, não. */
export function feedbackIsNew(createdAt: string, updatedAt: string): boolean {
  const created = Date.parse(createdAt);
  const updated = Date.parse(updatedAt);
  if (!Number.isFinite(created) || !Number.isFinite(updated)) return false;
  return updated - created <= 2 * 60_000;
}

function serverSecret(): string | null {
  return normalizeServerSecret(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function vapidSubject(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://yesplay-runners-app.personaljeffersonlopes.workers.dev"
  );
}

export type PushConfigState =
  | { configured: true; publicKey: string }
  | { configured: false; reason: "segredo" | "sql" | "chave" | "conexao"; message: string };

const SECRET_MESSAGE =
  "Notificações ainda não configuradas no servidor: falta cadastrar o segredo SUPABASE_SERVICE_ROLE_KEY na Cloudflare (copiado direto do Supabase, sem passar pelo chat).";
const SQL_MESSAGE =
  "Notificações ainda não ativadas no banco: execute uma vez o SQL yesplay-notificacoes-push.sql no editor SQL do Supabase e confirme o Success.";
const KEY_MESSAGE =
  "O servidor não conseguiu usar a chave secreta das notificações. Na Cloudflare, confira se SUPABASE_SERVICE_ROLE_KEY está como Segredo, com a chave Secret/service_role do Supabase (não a pública), e se foi implantado. Não precisa executar o SQL de novo por este aviso.";
const CONNECTION_MESSAGE =
  "Não consegui conferir as notificações no banco agora. Recarregue o app daqui a pouco; se o aviso continuar, confira se a implantação mais recente da Cloudflare terminou.";

type PushDbError = { message?: string; code?: string; status?: number } | null | undefined;

/**
 * Separa as causas que antes caíam todas no aviso de SQL: tabela que
 * ainda não existe, chave secreta recusada/sem permissão e falha
 * temporária de conexão. Sem isso, Jefferson reexecutava o SQL mesmo
 * quando o problema era a chave, e vice-versa.
 */
export function pushConfigFailure(error: PushDbError): Extract<PushConfigState, { configured: false }> {
  if (isPushTableMissing(error)) {
    return { configured: false, reason: "sql", message: SQL_MESSAGE };
  }
  const message = String(error?.message || "").toLowerCase();
  const code = String(error?.code || "");
  if (
    error?.status === 401 ||
    error?.status === 403 ||
    code === "42501" ||
    code === "PGRST301" ||
    message.includes("invalid api key") ||
    message.includes("no api key") ||
    message.includes("unauthorized") ||
    message.includes("forbidden use of secret") ||
    message.includes("permission denied") ||
    message.includes("jwt") ||
    message.includes("row-level security")
  ) {
    return { configured: false, reason: "chave", message: KEY_MESSAGE };
  }
  return { configured: false, reason: "conexao", message: CONNECTION_MESSAGE };
}

/**
 * Estado da configuração e chave pública VAPID. Na primeira vez, gera
 * o par de chaves no servidor e guarda a privada cifrada no banco.
 */
export async function pushConfigState(
  admin: SupabaseClient | null = getSupabaseAdminClient(),
): Promise<PushConfigState> {
  const secret = serverSecret();
  if (!admin || !secret) {
    return { configured: false, reason: "segredo", message: SECRET_MESSAGE };
  }
  const { data, error } = await admin
    .from("push_config")
    .select("vapid_public_key")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    return pushConfigFailure(error);
  }
  if (data?.vapid_public_key) return { configured: true, publicKey: data.vapid_public_key };

  const keys = await generateVapidKeys();
  const sealed = await encryptVapidPrivateKey(keys.privateKey, secret);
  const { error: insertError } = await admin.from("push_config").insert({
    id: 1,
    vapid_public_key: keys.publicKey,
    vapid_private_encrypted: sealed.ciphertext,
    vapid_private_iv: sealed.iv,
  });
  if (insertError) {
    // Outra chamada gerou primeiro: usa a que ficou gravada.
    const { data: existing } = await admin
      .from("push_config")
      .select("vapid_public_key")
      .eq("id", 1)
      .maybeSingle();
    if (existing?.vapid_public_key) {
      return { configured: true, publicKey: existing.vapid_public_key };
    }
    return pushConfigFailure(insertError);
  }
  return { configured: true, publicKey: keys.publicKey };
}

async function loadVapidKeys(admin: SupabaseClient): Promise<VapidKeys | null> {
  const secret = serverSecret();
  if (!secret) return null;
  const state = await pushConfigState(admin);
  if (!state.configured) return null;
  const { data } = await admin
    .from("push_config")
    .select("vapid_public_key, vapid_private_encrypted, vapid_private_iv")
    .eq("id", 1)
    .maybeSingle();
  if (!data) return null;
  try {
    const privateKey = await decryptVapidPrivateKey(
      data.vapid_private_encrypted,
      data.vapid_private_iv,
      secret,
    );
    return { publicKey: data.vapid_public_key, privateKey };
  } catch {
    return null;
  }
}

export interface IncomingSubscription {
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
}

export function validateSubscription(input: IncomingSubscription): string | null {
  if (!input.endpoint || !input.keys?.p256dh || !input.keys?.auth) {
    return "Assinatura de notificação incompleta neste aparelho.";
  }
  try {
    const url = new URL(input.endpoint);
    if (url.protocol !== "https:") return "Assinatura de notificação inválida neste aparelho.";
  } catch {
    return "Assinatura de notificação inválida neste aparelho.";
  }
  return null;
}

export async function savePushSubscription(
  actor: AppActor,
  subscription: IncomingSubscription,
  userAgent: string | null,
  admin: SupabaseClient | null = getSupabaseAdminClient(),
): Promise<PushOutcome> {
  if (actor.role !== "coach" && actor.role !== "student") {
    return { status: 403, configured: true, sent: 0, recipients: 0, message: "Este acesso não recebe notificações." };
  }
  const invalid = validateSubscription(subscription);
  if (invalid) return { status: 400, configured: true, sent: 0, recipients: 0, message: invalid };
  const state = await pushConfigState(admin);
  if (!state.configured || !admin) {
    return { status: 503, configured: false, sent: 0, recipients: 0, message: state.configured ? SECRET_MESSAGE : state.message };
  }
  const { error } = await admin.from("push_subscriptions").upsert(
    {
      profile_id: actor.userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys!.p256dh,
      auth: subscription.keys!.auth,
      user_agent: userAgent?.slice(0, 300) || null,
      updated_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );
  if (error) {
    return {
      status: 503,
      configured: false,
      sent: 0,
      recipients: 0,
      message: pushConfigFailure(error).message,
    };
  }
  return { status: 200, configured: true, sent: 0, recipients: 1 };
}

export async function deletePushSubscription(
  actor: AppActor,
  endpoint: string,
  admin: SupabaseClient | null = getSupabaseAdminClient(),
): Promise<PushOutcome> {
  if (!admin) return { status: 503, configured: false, sent: 0, recipients: 0, message: SECRET_MESSAGE };
  const { error } = await admin
    .from("push_subscriptions")
    .delete()
    .eq("profile_id", actor.userId)
    .eq("endpoint", endpoint);
  if (error) {
    return { status: 503, configured: false, sent: 0, recipients: 0, message: pushConfigFailure(error).message };
  }
  return { status: 200, configured: true, sent: 0, recipients: 0 };
}

interface StoredSubscription {
  id: string;
  profile_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Envia para todos os aparelhos dos destinatários. Assinatura que o
 * serviço de push diz que morreu (404/410) é removida na hora.
 */
export async function sendPushToProfiles(
  admin: SupabaseClient,
  keys: VapidKeys,
  profileIds: string[],
  payload: PushPayload,
  fetchFn: typeof fetch = fetch,
): Promise<{ sent: number; recipients: number; removed: number }> {
  const uniqueIds = [...new Set(profileIds.filter(Boolean))];
  if (!uniqueIds.length) return { sent: 0, recipients: 0, removed: 0 };
  const { data } = await admin
    .from("push_subscriptions")
    .select("id, profile_id, endpoint, p256dh, auth")
    .in("profile_id", uniqueIds);
  const subscriptions = (data || []) as StoredSubscription[];
  let sent = 0;
  let removed = 0;
  for (const subscription of subscriptions) {
    try {
      const body = await encryptPushPayload(
        { p256dh: subscription.p256dh, auth: subscription.auth },
        JSON.stringify(payload),
      );
      const response = await fetchFn(subscription.endpoint, {
        method: "POST",
        headers: {
          Authorization: await vapidAuthorizationHeader(keys, subscription.endpoint, vapidSubject()),
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: "86400",
          Urgency: "normal",
        },
        body: body as BodyInit,
      });
      if (response.status === 404 || response.status === 410) {
        await admin.from("push_subscriptions").delete().eq("id", subscription.id);
        removed += 1;
      } else if (response.ok || response.status === 201 || response.status === 202) {
        sent += 1;
      }
    } catch {
      // Um aparelho falhar não impede os outros nem desfaz o evento.
    }
  }
  return { sent, recipients: subscriptions.length, removed };
}

interface ResolvedEvent {
  eventKey: string;
  recipientProfileIds: string[];
  payload: PushPayload;
}

async function resolveEvent(
  admin: SupabaseClient,
  actor: AppActor,
  event: PushDispatchEvent,
  nowMs: number,
): Promise<ResolvedEvent | { status: number; skipped: string }> {
  if (event.type === "feedback") {
    if (actor.role !== "student" || !event.id) return { status: 403, skipped: "sem-permissao" };
    const { data: feedback } = await admin
      .from("workout_feedback")
      .select("workout_id, student_id, status, actual_km, created_at, updated_at")
      .eq("workout_id", event.id)
      .maybeSingle();
    if (!feedback) return { status: 403, skipped: "evento-nao-confere" };
    const { data: student } = await admin
      .from("students")
      .select("id, full_name, coach_id, profile_id")
      .eq("id", feedback.student_id)
      .maybeSingle();
    if (!student || student.profile_id !== actor.userId) {
      return { status: 403, skipped: "evento-nao-confere" };
    }
    if (!isRecentEvent(feedback.created_at, nowMs)) return { status: 200, skipped: "antigo" };
    if (!feedbackIsNew(feedback.created_at, feedback.updated_at)) {
      return { status: 200, skipped: "atualizacao" };
    }
    return {
      eventKey: `feedback:${feedback.workout_id}`,
      recipientProfileIds: [student.coach_id],
      payload: feedbackPushPayload({
        studentName: student.full_name,
        status: feedback.status,
        actualKm: feedback.actual_km ? Number(feedback.actual_km) : null,
        workoutId: feedback.workout_id,
      }),
    };
  }

  if (event.type === "mensagem" || event.type === "treino-atualizado") {
    if (!event.id) return { status: 403, skipped: "sem-permissao" };
    const { data: message } = await admin
      .from("messages")
      .select("id, student_id, coach_id, sender_role, sender_profile_id, body, created_at")
      .eq("id", event.id)
      .maybeSingle();
    if (!message || message.sender_profile_id !== actor.userId) {
      return { status: 403, skipped: "evento-nao-confere" };
    }
    if (!isRecentEvent(message.created_at, nowMs)) return { status: 200, skipped: "antigo" };
    const { data: student } = await admin
      .from("students")
      .select("*")
      .eq("id", message.student_id)
      .maybeSingle();
    if (!student) return { status: 403, skipped: "evento-nao-confere" };

    if (event.type === "treino-atualizado") {
      // Aluno pausado não recebe aviso de treino atualizado; recado do
      // treinador (tipo mensagem) continua chegando normalmente.
      if (student.paused_at) return { status: 200, skipped: "aluno-pausado" };
      if (message.sender_role !== "coach" || actor.role !== "coach" || !message.body.startsWith("Atualizei seu treino")) {
        return { status: 403, skipped: "evento-nao-confere" };
      }
      if (!student.profile_id) return { status: 200, skipped: "aluno-sem-conta" };
      return {
        eventKey: `treino-atualizado:${message.id}`,
        recipientProfileIds: [student.profile_id],
        payload: workoutUpdatedPushPayload({ body: message.body, messageId: message.id }),
      };
    }

    if (message.sender_role === "coach") {
      if (!student.profile_id) return { status: 200, skipped: "aluno-sem-conta" };
      return {
        eventKey: `mensagem:${message.id}`,
        recipientProfileIds: [student.profile_id],
        payload: coachMessagePushPayload({ body: message.body, messageId: message.id }),
      };
    }
    return {
      eventKey: `mensagem:${message.id}`,
      recipientProfileIds: [message.coach_id],
      payload: studentMessagePushPayload({
        studentName: student.full_name,
        body: message.body,
        messageId: message.id,
      }),
    };
  }

  if (event.type === "pagamento") {
    if (actor.role !== "student" || !event.id) return { status: 403, skipped: "sem-permissao" };
    const { data: notification } = await admin
      .from("coach_notifications")
      .select("id, coach_id, student_id, kind, created_at")
      .eq("id", event.id)
      .maybeSingle();
    if (!notification || notification.kind !== "pagamento" || !notification.student_id) {
      return { status: 403, skipped: "evento-nao-confere" };
    }
    const { data: student } = await admin
      .from("students")
      .select("id, full_name, profile_id")
      .eq("id", notification.student_id)
      .maybeSingle();
    if (!student || student.profile_id !== actor.userId) {
      return { status: 403, skipped: "evento-nao-confere" };
    }
    if (!isRecentEvent(notification.created_at, nowMs)) return { status: 200, skipped: "antigo" };
    return {
      eventKey: `pagamento:${notification.id}`,
      recipientProfileIds: [notification.coach_id],
      payload: paymentNoticePushPayload({
        studentName: student.full_name,
        notificationId: notification.id,
      }),
    };
  }

  if (event.type === "novo-aluno") {
    if (actor.role !== "student") return { status: 403, skipped: "sem-permissao" };
    const { data: student } = await admin
      .from("students")
      .select("id, full_name, coach_id, profile_id")
      .eq("profile_id", actor.userId)
      .maybeSingle();
    if (!student) return { status: 403, skipped: "evento-nao-confere" };
    const { data: notification } = await admin
      .from("coach_notifications")
      .select("id, coach_id, kind, created_at")
      .eq("student_id", student.id)
      .eq("kind", "novo-aluno")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!notification) return { status: 200, skipped: "sem-alerta" };
    if (!isRecentEvent(notification.created_at, nowMs, NEW_STUDENT_MINUTES)) {
      return { status: 200, skipped: "antigo" };
    }
    return {
      eventKey: `novo-aluno:${notification.id}`,
      recipientProfileIds: [notification.coach_id],
      payload: newStudentPushPayload({
        studentName: student.full_name,
        notificationId: notification.id,
      }),
    };
  }

  return { status: 400, skipped: "tipo-desconhecido" };
}

/**
 * Confere o evento, marca no registro anti-duplicação e envia.
 * Nunca lança: push é aviso, não pode travar o fluxo principal.
 */
export async function dispatchPushEvent(
  actor: AppActor,
  event: PushDispatchEvent,
  admin: SupabaseClient | null = getSupabaseAdminClient(),
  fetchFn: typeof fetch = fetch,
  nowMs = Date.now(),
): Promise<PushOutcome> {
  try {
    if (actor.role !== "coach" && actor.role !== "student") {
      return { status: 403, configured: true, sent: 0, recipients: 0, skipped: "sem-permissao" };
    }
    const state = await pushConfigState(admin);
    if (!state.configured || !admin) {
      return {
        status: 200,
        configured: false,
        sent: 0,
        recipients: 0,
        skipped: state.configured ? "segredo" : state.reason,
        message: state.configured ? SECRET_MESSAGE : state.message,
      };
    }
    const resolved = await resolveEvent(admin, actor, event, nowMs);
    if ("skipped" in resolved) {
      return { status: resolved.status, configured: true, sent: 0, recipients: 0, skipped: resolved.skipped };
    }
    return sendClaimedPush(admin, event.type, resolved, fetchFn);
  } catch {
    return { status: 200, configured: true, sent: 0, recipients: 0, skipped: "falha-envio" };
  }
}

/**
 * Marca o evento no registro anti-duplicação e envia. Quem chama já
 * conferiu o evento no banco; aqui só sai uma vez por eventKey.
 */
async function sendClaimedPush(
  admin: SupabaseClient,
  kind: PushDispatchType,
  resolved: ResolvedEvent,
  fetchFn: typeof fetch,
): Promise<PushOutcome> {
  const { error: claimError } = await admin.from("push_dispatch_log").insert({
    event_key: resolved.eventKey,
    kind,
    recipient_count: resolved.recipientProfileIds.length,
  });
  if (claimError) {
    // Já avisado (ou SQL parcial): não duplica.
    return { status: 200, configured: true, sent: 0, recipients: 0, skipped: "duplicado" };
  }
  const keys = await loadVapidKeys(admin);
  if (!keys) {
    return { status: 200, configured: false, sent: 0, recipients: 0, skipped: "segredo", message: SECRET_MESSAGE };
  }
  const result = await sendPushToProfiles(
    admin,
    keys,
    resolved.recipientProfileIds,
    resolved.payload,
    fetchFn,
  );
  await admin
    .from("push_dispatch_log")
    .update({ sent_count: result.sent, recipient_count: result.recipients })
    .eq("event_key", resolved.eventKey);
  return { status: 200, configured: true, sent: result.sent, recipients: result.recipients };
}

/**
 * Push do aniversário: só para o treinador, uma vez por aluno por ano
 * (a chave é a mesma do alerta). Chamado pela régua diária e pela
 * abertura do painel, depois que o alerta foi criado no banco.
 * Nunca lança e nunca avisa o aluno.
 */
export async function dispatchBirthdayPush(
  input: {
    coachId: string;
    studentName: string;
    age: number;
    notificationId: string;
    dedupeKey: string;
  },
  admin: SupabaseClient | null = getSupabaseAdminClient(),
  fetchFn: typeof fetch = fetch,
): Promise<PushOutcome> {
  try {
    const state = await pushConfigState(admin);
    if (!state.configured || !admin) {
      return {
        status: 200,
        configured: false,
        sent: 0,
        recipients: 0,
        skipped: state.configured ? "segredo" : state.reason,
        message: state.configured ? SECRET_MESSAGE : state.message,
      };
    }
    return sendClaimedPush(
      admin,
      "aniversario",
      {
        eventKey: input.dedupeKey,
        recipientProfileIds: [input.coachId],
        payload: birthdayPushPayload({
          studentName: input.studentName,
          age: input.age,
          notificationId: input.notificationId,
        }),
      },
      fetchFn,
    );
  } catch {
    return { status: 200, configured: true, sent: 0, recipients: 0, skipped: "falha-envio" };
  }
}

/**
 * Push de aluno que conectou o Strava: só para o treinador, uma vez
 * por conexão nova (a chave é a mesma do alerta em Alertas). Chamado
 * pelo callback do Strava depois que o alerta foi criado no banco.
 * Nunca lança: se o push falhar, o alerta continua valendo.
 */
export async function dispatchStravaConnectedPush(
  input: {
    coachId: string;
    studentName: string;
    connectedCount: number;
    notificationId: string;
    dedupeKey: string;
  },
  admin: SupabaseClient | null = getSupabaseAdminClient(),
  fetchFn: typeof fetch = fetch,
): Promise<PushOutcome> {
  try {
    const state = await pushConfigState(admin);
    if (!state.configured || !admin) {
      return {
        status: 200,
        configured: false,
        sent: 0,
        recipients: 0,
        skipped: state.configured ? "segredo" : state.reason,
        message: state.configured ? SECRET_MESSAGE : state.message,
      };
    }
    return sendClaimedPush(
      admin,
      "strava-conectado",
      {
        eventKey: input.dedupeKey,
        recipientProfileIds: [input.coachId],
        payload: stravaConnectedPushPayload({
          studentName: input.studentName,
          connectedCount: input.connectedCount,
          notificationId: input.notificationId,
        }),
      },
      fetchFn,
    );
  } catch {
    return { status: 200, configured: true, sent: 0, recipients: 0, skipped: "falha-envio" };
  }
}

export async function dispatchGarminConnectedPush(
  input: {
    coachId: string;
    studentName: string;
    connectedCount: number;
    notificationId: string;
    dedupeKey: string;
  },
  admin: SupabaseClient | null = getSupabaseAdminClient(),
  fetchFn: typeof fetch = fetch,
): Promise<PushOutcome> {
  try {
    const state = await pushConfigState(admin);
    if (!state.configured || !admin) {
      return {
        status: 200,
        configured: false,
        sent: 0,
        recipients: 0,
        skipped: state.configured ? "segredo" : state.reason,
        message: state.configured ? SECRET_MESSAGE : state.message,
      };
    }
    return sendClaimedPush(
      admin,
      "garmin-conectado",
      {
        eventKey: input.dedupeKey,
        recipientProfileIds: [input.coachId],
        payload: garminConnectedPushPayload({
          studentName: input.studentName,
          connectedCount: input.connectedCount,
          notificationId: input.notificationId,
        }),
      },
      fetchFn,
    );
  } catch {
    return { status: 200, configured: true, sent: 0, recipients: 0, skipped: "falha-envio" };
  }
}

export async function dispatchPolarConnectedPush(
  input: {
    coachId: string;
    studentName: string;
    connectedCount: number;
    notificationId: string;
    dedupeKey: string;
  },
  admin: SupabaseClient | null = getSupabaseAdminClient(),
  fetchFn: typeof fetch = fetch,
): Promise<PushOutcome> {
  try {
    const state = await pushConfigState(admin);
    if (!state.configured || !admin) {
      return {
        status: 200,
        configured: false,
        sent: 0,
        recipients: 0,
        skipped: state.configured ? "segredo" : state.reason,
        message: state.configured ? SECRET_MESSAGE : state.message,
      };
    }
    return sendClaimedPush(
      admin,
      "polar-conectado",
      {
        eventKey: input.dedupeKey,
        recipientProfileIds: [input.coachId],
        payload: polarConnectedPushPayload({
          studentName: input.studentName,
          connectedCount: input.connectedCount,
          notificationId: input.notificationId,
        }),
      },
      fetchFn,
    );
  } catch {
    return { status: 200, configured: true, sent: 0, recipients: 0, skipped: "falha-envio" };
  }
}

/**
 * Push do aviso automático de mensalidade: só para o aluno, uma vez
 * por aviso (a chave é a mesma do registro em billing_notices).
 * Chamado pela régua diária depois que a mensagem caiu em Mensagens.
 * Nunca lança: se o push falhar, a mensagem no app continua valendo.
 */
export async function dispatchBillingNoticePush(
  input: {
    studentProfileId: string;
    kind: "vencimento" | "atraso-10";
    dedupeKey: string;
  },
  admin: SupabaseClient | null = getSupabaseAdminClient(),
  fetchFn: typeof fetch = fetch,
): Promise<PushOutcome> {
  try {
    const state = await pushConfigState(admin);
    if (!state.configured || !admin) {
      return {
        status: 200,
        configured: false,
        sent: 0,
        recipients: 0,
        skipped: state.configured ? "segredo" : state.reason,
        message: state.configured ? SECRET_MESSAGE : state.message,
      };
    }
    return sendClaimedPush(
      admin,
      "mensalidade-aviso",
      {
        eventKey: input.dedupeKey,
        recipientProfileIds: [input.studentProfileId],
        payload: billingNoticePushPayload({ kind: input.kind, dedupeKey: input.dedupeKey }),
      },
      fetchFn,
    );
  } catch {
    return { status: 200, configured: true, sent: 0, recipients: 0, skipped: "falha-envio" };
  }
}
