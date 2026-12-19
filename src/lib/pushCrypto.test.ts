import { describe, expect, it } from "vitest";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  decryptPushPayload,
  decryptVapidPrivateKey,
  encryptPushPayload,
  encryptVapidPrivateKey,
  generateVapidKeys,
  vapidAuthorizationHeader,
} from "./pushCrypto";

describe("criptografia Web Push (WebCrypto, igual no Workers)", () => {
  it("gera par VAPID P-256 com chave pública de 65 bytes", async () => {
    const keys = await generateVapidKeys();
    const publicRaw = base64UrlToBytes(keys.publicKey);
    expect(publicRaw.length).toBe(65);
    expect(publicRaw[0]).toBe(0x04);
    expect(base64UrlToBytes(keys.privateKey).length).toBe(32);
  });

  it("assina o JWT VAPID ES256 com audiência do endpoint", async () => {
    const keys = await generateVapidKeys();
    const header = await vapidAuthorizationHeader(
      keys,
      "https://fcm.googleapis.com/fcm/send/abc123",
      "https://yesplay-runners-app.personaljeffersonlopes.workers.dev",
      1_700_000_000,
    );
    expect(header.startsWith("vapid t=")).toBe(true);
    expect(header).toContain(`, k=${keys.publicKey}`);
    const jwt = header.slice("vapid t=".length).split(",")[0];
    const [head, claims, signature] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(base64UrlToBytes(head)))).toEqual({
      typ: "JWT",
      alg: "ES256",
    });
    const parsedClaims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(claims)));
    expect(parsedClaims.aud).toBe("https://fcm.googleapis.com");
    expect(parsedClaims.exp).toBeGreaterThan(1_700_000_000);
    expect(base64UrlToBytes(signature).length).toBe(64);

    // A assinatura confere com a chave pública, como o serviço de push faz.
    const publicRaw = base64UrlToBytes(keys.publicKey);
    const verifyKey = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: bytesToBase64Url(publicRaw.slice(1, 33)),
        y: bytesToBase64Url(publicRaw.slice(33, 65)),
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      base64UrlToBytes(signature) as BufferSource,
      new TextEncoder().encode(`${head}.${claims}`),
    );
    expect(ok).toBe(true);
  });

  it("cifra o payload aes128gcm e o aparelho consegue decifrar", async () => {
    // Aparelho do aluno: par ECDH + auth secret, como o PushManager gera.
    const device = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
    const devicePublic = new Uint8Array(await crypto.subtle.exportKey("raw", device.publicKey));
    const devicePrivateJwk = await crypto.subtle.exportKey("jwk", device.privateKey);
    const authSecret = crypto.getRandomValues(new Uint8Array(16));

    const plaintext = JSON.stringify({
      title: "Ana Paula",
      body: "Treino concluído · 10 km",
      url: "/?view=alertas",
      view: "alertas",
      tag: "feedback-w1",
    });
    const body = await encryptPushPayload(
      { p256dh: bytesToBase64Url(devicePublic), auth: bytesToBase64Url(authSecret) },
      plaintext,
    );
    // Cabeçalho aes128gcm: salt 16 + rs 4 + idlen 1 + chave efêmera 65.
    expect(body[20]).toBe(65);
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16, false)).toBe(4096);
    expect(body.length).toBeGreaterThan(86 + plaintext.length);

    const opened = await decryptPushPayload(
      devicePrivateJwk,
      bytesToBase64Url(authSecret),
      body,
    );
    expect(opened).toBe(plaintext);

    // Auth secret errado não abre o aviso.
    await expect(
      decryptPushPayload(
        devicePrivateJwk,
        bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16))),
        body,
      ),
    ).rejects.toThrow();
  });

  it("decifra o exemplo oficial da RFC 8291 (vetor publicado)", async () => {
    const uaPublic = base64UrlToBytes(
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    );
    const body = base64UrlToBytes(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
    const opened = await decryptPushPayload(
      {
        kty: "EC",
        crv: "P-256",
        x: bytesToBase64Url(uaPublic.slice(1, 33)),
        y: bytesToBase64Url(uaPublic.slice(33, 65)),
        d: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
      },
      "BTBZMqHH6r4Tts7J_aSIgg",
      body,
    );
    expect(opened).toBe("When I grow up, I want to be a watermelon");
  });

  it("guarda a chave privada VAPID cifrada com o segredo do servidor", async () => {
    const keys = await generateVapidKeys();
    const sealed = await encryptVapidPrivateKey(keys.privateKey, "segredo-de-runtime");
    expect(sealed.ciphertext).not.toContain(keys.privateKey);
    await expect(decryptVapidPrivateKey(sealed.ciphertext, sealed.iv, "segredo-de-runtime"))
      .resolves.toBe(keys.privateKey);
    await expect(decryptVapidPrivateKey(sealed.ciphertext, sealed.iv, "outro-segredo"))
      .rejects.toThrow();
  });
});
