/**
 * Criptografia Web Push com WebCrypto puro (funciona no Cloudflare
 * Workers/OpenNext e no Node dos testes, sem biblioteca nativa):
 *
 * - Par de chaves VAPID (ECDSA P-256) gerado no servidor na primeira
 *   ativação. A chave privada nunca vai para o repositório nem para o
 *   navegador: fica no banco cifrada com uma chave derivada do segredo
 *   de runtime do servidor (SUPABASE_SERVICE_ROLE_KEY), numa tabela
 *   que só o servidor lê.
 * - Assinatura VAPID (JWT ES256) para o serviço de push aceitar o envio.
 * - Payload cifrado no padrão aes128gcm (RFC 8291), que é o que
 *   Chrome/Android e Safari/iPhone esperam.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(text: string): Uint8Array {
  const padding = "=".repeat((4 - (text.length % 4)) % 4);
  const base64 = (text + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export interface VapidKeys {
  /** Chave pública (ponto EC sem compressão, 65 bytes) em base64url. */
  publicKey: string;
  /** Chave privada (escalar d) em base64url — nunca sai do servidor. */
  privateKey: string;
}

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!privateJwk.d) throw new Error("Não consegui gerar a chave de notificações.");
  return { publicKey: bytesToBase64Url(publicRaw), privateKey: privateJwk.d };
}

async function importVapidPrivateKey(keys: VapidKeys): Promise<CryptoKey> {
  const publicRaw = base64UrlToBytes(keys.publicKey);
  if (publicRaw.length !== 65 || publicRaw[0] !== 0x04) {
    throw new Error("Chave pública de notificações inválida.");
  }
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: bytesToBase64Url(publicRaw.slice(1, 33)),
      y: bytesToBase64Url(publicRaw.slice(33, 65)),
      d: keys.privateKey,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/** JWT VAPID (ES256) para o endpoint do serviço de push. */
export async function vapidAuthorizationHeader(
  keys: VapidKeys,
  endpoint: string,
  subject: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const audience = new URL(endpoint).origin;
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToBase64Url(
    encoder.encode(JSON.stringify({ aud: audience, exp: nowSeconds + 12 * 60 * 60, sub: subject })),
  );
  const signingInput = `${header}.${claims}`;
  const privateKey = await importVapidPrivateKey(keys);
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      encoder.encode(signingInput),
    ),
  );
  // WebCrypto já devolve a assinatura ECDSA no formato cru r||s (64
  // bytes), que é o formato do JWS — sem conversão DER.
  return `vapid t=${signingInput}.${bytesToBase64Url(signature)}, k=${keys.publicKey}`;
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  // HKDF-Expand (RFC 5869) na mão, com HMAC: o deriveBits do WebCrypto
  // faria Extract de novo sobre o PRK, o que não é o Expand puro que a
  // RFC 8291 pede depois da extração.
  const key = await crypto.subtle.importKey(
    "raw",
    prk as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const blocks: Uint8Array[] = [];
  let previous = new Uint8Array(0);
  let produced = 0;
  for (let counter = 1; produced < length; counter += 1) {
    previous = new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        key,
        concatBytes(previous, info, new Uint8Array([counter])) as BufferSource,
      ),
    );
    blocks.push(previous);
    produced += previous.length;
  }
  return concatBytes(...blocks).slice(0, length);
}

async function hkdfExtract(salt: Uint8Array, ikm: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    salt as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, ikm as BufferSource));
}

async function derivePushKeys(input: {
  ecdhSecret: Uint8Array;
  authSecret: Uint8Array;
  receiverPublic: Uint8Array;
  senderPublic: Uint8Array;
  salt: Uint8Array;
}): Promise<{ cek: Uint8Array; nonce: Uint8Array }> {
  const prkKey = await hkdfExtract(input.authSecret, input.ecdhSecret);
  const keyInfo = concatBytes(
    encoder.encode("WebPush: info"),
    new Uint8Array([0]),
    input.receiverPublic,
    input.senderPublic,
  );
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const prk = await hkdfExtract(input.salt, ikm);
  const cek = await hkdfExpand(
    prk,
    concatBytes(encoder.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])),
    16,
  );
  const nonce = await hkdfExpand(
    prk,
    concatBytes(encoder.encode("Content-Encoding: nonce"), new Uint8Array([0])),
    12,
  );
  return { cek, nonce };
}

export interface PushSubscriptionKeys {
  /** p256dh da assinatura do aparelho (base64url). */
  p256dh: string;
  /** auth secret da assinatura do aparelho (base64url). */
  auth: string;
}

/**
 * Cifra o payload para um aparelho (RFC 8291, aes128gcm).
 * Devolve o corpo binário pronto para POST no endpoint da assinatura.
 */
export async function encryptPushPayload(
  subscription: PushSubscriptionKeys,
  plaintext: string,
): Promise<Uint8Array> {
  const receiverPublic = base64UrlToBytes(subscription.p256dh);
  const authSecret = base64UrlToBytes(subscription.auth);
  if (receiverPublic.length !== 65 || receiverPublic[0] !== 0x04) {
    throw new Error("Assinatura de notificação inválida neste aparelho.");
  }
  const receiverKey = await crypto.subtle.importKey(
    "raw",
    receiverPublic as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const senderPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey),
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: receiverKey },
      ephemeral.privateKey,
      256,
    ),
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { cek, nonce } = await derivePushKeys({
    ecdhSecret,
    authSecret,
    receiverPublic,
    senderPublic,
    salt,
  });
  const cekKey = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, [
    "encrypt",
  ]);
  // Último (e único) registro: texto + delimitador 0x02.
  const padded = concatBytes(encoder.encode(plaintext), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 },
      cekKey,
      padded as BufferSource,
    ),
  );
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, recordSize, new Uint8Array([senderPublic.length]), senderPublic);
  return concatBytes(header, ciphertext);
}

/**
 * Decifra um payload aes128gcm com a chave privada do aparelho.
 * Usado nos testes para provar que o navegador consegue abrir o aviso;
 * em produção quem decifra é o próprio navegador do aluno/treinador.
 */
export async function decryptPushPayload(
  receiverPrivateJwk: JsonWebKey,
  authSecretBase64Url: string,
  body: Uint8Array,
): Promise<string> {
  const salt = body.slice(0, 16);
  const idLength = body[20];
  const senderPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);
  const receiverPrivate = await crypto.subtle.importKey(
    "jwk",
    receiverPrivateJwk,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const receiverPublic = new Uint8Array(
    await crypto.subtle.exportKey(
      "raw",
      await crypto.subtle.importKey(
        "jwk",
        { kty: "EC", crv: "P-256", x: receiverPrivateJwk.x, y: receiverPrivateJwk.y },
        { name: "ECDH", namedCurve: "P-256" },
        true,
        [],
      ),
    ),
  );
  const senderKey = await crypto.subtle.importKey(
    "raw",
    senderPublic as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: senderKey },
      receiverPrivate,
      256,
    ),
  );
  const { cek, nonce } = await derivePushKeys({
    ecdhSecret,
    authSecret: base64UrlToBytes(authSecretBase64Url),
    receiverPublic,
    senderPublic,
    salt,
  });
  const cekKey = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, [
    "decrypt",
  ]);
  const padded = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 },
      cekKey,
      ciphertext as BufferSource,
    ),
  );
  // Remove o delimitador final (0x02) e qualquer enchimento zero.
  let end = padded.length;
  while (end > 0 && padded[end - 1] === 0) end -= 1;
  if (end > 0 && padded[end - 1] === 2) end -= 1;
  return decoder.decode(padded.slice(0, end));
}

/**
 * Guarda a chave privada VAPID cifrada no banco: a chave de cifra é
 * derivada do segredo de runtime do servidor, então quem só lê o
 * banco não consegue assinar push, e quem só tem o segredo não tem
 * as assinaturas dos aparelhos.
 */
async function wrappingKey(serverSecret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`yesplay-vapid:${serverSecret}`),
  );
  return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptVapidPrivateKey(
  privateKey: string,
  serverSecret: string,
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await wrappingKey(serverSecret);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      encoder.encode(privateKey),
    ),
  );
  return { ciphertext: bytesToBase64Url(ciphertext), iv: bytesToBase64Url(iv) };
}

export async function decryptVapidPrivateKey(
  ciphertext: string,
  iv: string,
  serverSecret: string,
): Promise<string> {
  const key = await wrappingKey(serverSecret);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64UrlToBytes(iv) as BufferSource },
    key,
    base64UrlToBytes(ciphertext) as BufferSource,
  );
  return decoder.decode(plain);
}
