import { describe, expect, it } from "vitest";
import {
  birthdayPushPayload,
  coachMessagePushPayload,
  feedbackPushPayload,
  isIOSDevice,
  isPushTableMissing,
  newStudentPushPayload,
  paymentNoticePushPayload,
  pushButtonState,
  pushViewFromUrl,
  stravaConnectedPushPayload,
  studentMessagePushPayload,
  vapidPublicKeyToBytes,
  workoutUpdatedPushPayload,
} from "./push";

describe("avisos push por evento", () => {
  it("feedback feito leva nome, distância e abre Alertas, sem dor nem comentário", () => {
    const payload = feedbackPushPayload({
      studentName: "Ana Paula",
      status: "done",
      actualKm: 10,
      workoutId: "w1",
    });
    expect(payload.title).toBe("Ana Paula");
    expect(payload.body).toBe("Treino concluído · 10 km");
    expect(payload.url).toBe("/?view=alertas");
    expect(payload.tag).toBe("feedback-w1");
    expect(JSON.stringify(payload)).not.toMatch(/dor|comentário|saúde/i);
  });

  it("feedback adaptado e não feito têm rótulo próprio", () => {
    expect(feedbackPushPayload({ studentName: "Bia", status: "adapted", actualKm: 5.5, workoutId: "w2" }).body)
      .toBe("Treino adaptado · 5,5 km");
    expect(feedbackPushPayload({ studentName: "Bia", status: "missed", workoutId: "w3" }).body)
      .toBe("Treino não feito");
  });

  it("recado do treinador abre Mensagens com prévia curta", () => {
    const payload = coachMessagePushPayload({ body: "Amanhã reduz o longo para 12 km, tá?", messageId: "m1" });
    expect(payload.title).toBe("Recado do treinador");
    expect(payload.body).toContain("reduz o longo");
    expect(payload.view).toBe("mensagens");
    const long = coachMessagePushPayload({ body: "x".repeat(300), messageId: "m2" });
    expect(long.body.length).toBeLessThanOrEqual(90);
    expect(long.body.endsWith("…")).toBe(true);
  });

  it("mensagem do aluno avisa o treinador com o nome dele", () => {
    const payload = studentMessagePushPayload({ studentName: "Carlos", body: "Posso trocar o sábado?", messageId: "m3" });
    expect(payload.title).toBe("Carlos");
    expect(payload.body).toBe("Mensagem: Posso trocar o sábado?");
    expect(payload.view).toBe("mensagens");
  });

  it("treino atualizado abre Minha semana", () => {
    const payload = workoutUpdatedPushPayload({
      body: "Atualizei seu treino de 20/12: Longo · 14 km. Confere em Minha semana.",
      messageId: "m4",
    });
    expect(payload.title).toBe("Treino atualizado");
    expect(payload.view).toBe("semana");
    expect(payload.tag).toBe("treino-atualizado-m4");
  });

  it("aniversário avisa só o treinador e abre Alertas", () => {
    const payload = birthdayPushPayload({ studentName: "Ana Paula", age: 36, notificationId: "n3" });
    expect(payload.title).toBe("🎂 Aniversário hoje");
    expect(payload.body).toBe("Ana Paula faz 36 anos hoje.");
    expect(payload.url).toBe("/?view=alertas");
    expect(payload.tag).toBe("aniversario-n3");
  });

  it("aluno conectou o Strava avisa o treinador com a contagem do piloto", () => {
    const payload = stravaConnectedPushPayload({
      studentName: "Ana Paula", connectedCount: 4, notificationId: "n4",
    });
    expect(payload.title).toBe("🏃 Strava conectado");
    expect(payload.body).toBe("Ana Paula conectou o Strava. Agora são 4 de 10 atletas conectados.");
    expect(payload.url).toBe("/?view=alertas");
    expect(payload.tag).toBe("strava-conectado-n4");
  });

  it("já paguei e novo aluno abrem Alertas sem dado sensível", () => {
    expect(paymentNoticePushPayload({ studentName: "Dani", notificationId: "n1" }).body)
      .toContain("pagou a mensalidade");
    expect(newStudentPushPayload({ studentName: "Eva", notificationId: "n2" }).title)
      .toContain("Novo aluno");
  });
});

describe("botão de ativar notificações", () => {
  const base = { supported: true, permission: "default", subscribed: false, isIOS: false, standalone: false };

  it("Android/Chrome sem ativar mostra o botão de ativar", () => {
    expect(pushButtonState(base)).toBe("ativar");
  });

  it("permissão concedida e assinatura ativa mostra ativado", () => {
    expect(pushButtonState({ ...base, permission: "granted", subscribed: true })).toBe("ativado");
  });

  it("permissão negada explica como liberar, sem insistir", () => {
    expect(pushButtonState({ ...base, permission: "denied" })).toBe("negado");
  });

  it("iPhone fora da Tela de Início pede o atalho primeiro", () => {
    expect(pushButtonState({ ...base, isIOS: true, standalone: false, supported: false })).toBe("ios-instalar");
    expect(pushButtonState({ ...base, isIOS: true, standalone: true })).toBe("ativar");
  });

  it("navegador sem suporte não promete push", () => {
    expect(pushButtonState({ ...base, supported: false, permission: "unsupported" })).toBe("sem-suporte");
  });

  it("detecta iPhone e iPad disfarçado de Mac", () => {
    expect(isIOSDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(true);
    expect(isIOSDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 5)).toBe(true);
    expect(isIOSDevice("Mozilla/5.0 (Linux; Android 14)")).toBe(false);
  });
});

describe("utilidades do push", () => {
  it("converte a chave pública VAPID para bytes do PushManager", () => {
    const bytes = vapidPublicKeyToBytes("BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U");
    expect(bytes.length).toBe(65);
    expect(bytes[0]).toBe(0x04);
  });

  it("reconhece SQL de push ainda não executado", () => {
    expect(isPushTableMissing({ message: 'relation "public.push_subscriptions" does not exist' })).toBe(true);
    expect(isPushTableMissing({ code: "PGRST205", message: "Could not find the table 'public.push_config'" })).toBe(true);
    expect(isPushTableMissing({ message: "permission denied for table push_config" })).toBe(false);
    expect(isPushTableMissing(null)).toBe(false);
  });

  it("só abre telas conhecidas a partir do aviso", () => {
    expect(pushViewFromUrl("?view=alertas")).toBe("alertas");
    expect(pushViewFromUrl("?view=mensagens")).toBe("mensagens");
    expect(pushViewFromUrl("?view=semana")).toBe("semana");
    expect(pushViewFromUrl("?view=https://exemplo.com")).toBeNull();
    expect(pushViewFromUrl("")).toBeNull();
  });
});
