import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
  type KeyObject,
} from 'node:crypto';

/*
 * The two standards behind phone notifications, on Node's own crypto (no dependency): the message is encrypted for one
 * browser (RFC 8291, aes128gcm of RFC 8188), so the push service cannot read it, and the server identifies itself with
 * a signed token (VAPID, RFC 8292). Checked against the example of RFC 8291 in web-push.test.ts.
 */

export interface VapidKeys {
  publicKey: string;
  privateKey: KeyObject;
  /** A contact address for the push services: `mailto:` or https. */
  subject: string;
}

const RECORD_SIZE = 4096;
const TOKEN_LIFETIME_S = 12 * 60 * 60;
const b64 = (data: Buffer | string) => Buffer.from(data).toString('base64url');
const hkdf = (secret: Buffer, salt: Buffer, info: Buffer | string, length: number) =>
  Buffer.from(hkdfSync('sha256', secret, salt, info, length));

/** Encrypts `payload` for the browser whose keys these are. `fixed` is for the test vector only. */
export function encryptPayload(
  payload: string,
  keys: { p256dh: string; auth: string },
  fixed?: { salt: Buffer; privateKey: Buffer },
): Buffer {
  const browserKey = Buffer.from(keys.p256dh, 'base64url');
  const ecdh = createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const serverKey = ecdh.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);

  const secret = hkdf(
    ecdh.computeSecret(browserKey),
    Buffer.from(keys.auth, 'base64url'),
    Buffer.concat([Buffer.from('WebPush: info\0'), browserKey, serverKey]),
    32,
  );
  const key = hkdf(secret, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = hkdf(secret, salt, 'Content-Encoding: nonce\0', 12);

  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  // 0x02 ends the only record.
  const body = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([salt, size, Buffer.from([serverKey.length]), serverKey, body]);
}

/** The keys of the environment, or null when one is missing. Throws when they do not belong together. */
export function readVapidKeys(env: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  APP_PUBLIC_URL?: string;
  NEXT_PUBLIC_APP_URL?: string;
}): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const secret = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !secret) return null;
  // The push services ask for a way to reach us; the site's own address is one.
  const subject = [env.VAPID_SUBJECT, env.APP_PUBLIC_URL, env.NEXT_PUBLIC_APP_URL]
    .map((v) => v?.trim() ?? '')
    .find((v) => /^(mailto:|https:\/\/)/.test(v));
  if (!subject) throw new Error('set VAPID_SUBJECT to a mailto: or https:// address');
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(secret, 'base64url'));
  const point = ecdh.getPublicKey();
  if (b64(point) !== publicKey) {
    throw new Error('VAPID_PUBLIC_KEY does not belong to VAPID_PRIVATE_KEY');
  }
  const privateKey = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: secret,
      x: b64(point.subarray(1, 33)),
      y: b64(point.subarray(33, 65)),
    },
  });
  return { publicKey, privateKey, subject };
}

/** The Authorization header that identifies this server to the push service of `endpoint`. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now = new Date()): string {
  const header = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64(
    JSON.stringify({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now.getTime() / 1000) + TOKEN_LIFETIME_S,
      sub: keys.subject,
    }),
  );
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {
    key: keys.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${header}.${claims}.${b64(signature)}, k=${keys.publicKey}`;
}
