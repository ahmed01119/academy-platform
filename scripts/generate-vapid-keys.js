/**
 * Makes the pair of keys that phone notifications need. Run once per environment and put the two lines in the API
 * service's variables. Changing them later turns notifications off on every phone until its owner allows them again.
 *
 *   node scripts/generate-vapid-keys.js
 */
const { createECDH } = require('node:crypto');

function vapidKeyLines() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  // The number may come out shorter than 32 bytes; the key format needs all of them.
  const secret = Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32);
  return [
    `VAPID_PUBLIC_KEY=${ecdh.getPublicKey().toString('base64url')}`,
    `VAPID_PRIVATE_KEY=${secret.toString('base64url')}`,
  ].join('\n');
}

if (require.main === module) console.log(vapidKeyLines());

module.exports = { vapidKeyLines };
