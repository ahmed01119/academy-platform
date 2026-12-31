import { createECDH, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encryptPayload, readVapidKeys, vapidAuthorization } from './web-push';

const bytes = (v: string) => Buffer.from(v, 'base64url');

function pair() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString('base64url'),
    VAPID_PRIVATE_KEY: Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()])
      .subarray(-32)
      .toString('base64url'),
  };
}

describe('web push', () => {
  it('encrypts exactly like the example of RFC 8291 (appendix A)', () => {
    const out = encryptPayload(
      'When I grow up, I want to be a watermelon',
      {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      {
        salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'),
        privateKey: bytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
      },
    );
    expect(out.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('signs a token for the push service that its public key confirms', () => {
    const env = { ...pair(), APP_PUBLIC_URL: 'https://academy.example' };
    const keys = readVapidKeys(env)!;
    const now = new Date('2026-12-31T10:00:00Z');
    const value = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, now);
    const [, header, claims, signature, key] = /^vapid t=(.+)\.(.+)\.(.+), k=(.+)$/.exec(value)!;
    expect(key).toBe(env.VAPID_PUBLIC_KEY);
    expect(JSON.parse(bytes(claims!).toString())).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: now.getTime() / 1000 + 12 * 60 * 60,
      sub: 'https://academy.example',
    });
    const point = bytes(env.VAPID_PUBLIC_KEY);
    const publicKey = createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
      },
    });
    const signed = Buffer.from(`${header}.${claims}`);
    expect(
      verify('sha256', signed, { key: publicKey, dsaEncoding: 'ieee-p1363' }, bytes(signature!)),
    ).toBe(true);
  });

  it('is off without keys and refuses keys that do not belong together or have no contact', () => {
    expect(readVapidKeys({})).toBeNull();
    const a = pair();
    const contact = { VAPID_SUBJECT: 'mailto:a@example.com' };
    expect(() =>
      readVapidKeys({ ...a, ...contact, VAPID_PUBLIC_KEY: pair().VAPID_PUBLIC_KEY }),
    ).toThrow(/does not belong/);
    expect(() => readVapidKeys({ ...a, APP_PUBLIC_URL: 'http://localhost:3000' })).toThrow(
      /VAPID_SUBJECT/,
    );
  });
});
