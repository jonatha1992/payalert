#!/usr/bin/env node
import { createRequire } from 'node:module';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const { DATABASE_URL: connectionString, PAYMENTS_ENCRYPTION_KEY: activeKey, PAYMENTS_ENCRYPTION_KEY_ID: activeId = 'default', PAYMENTS_ENCRYPTION_KEYS: keyJson } = process.env;
if (!connectionString || !activeKey) {
  console.error('Missing DATABASE_URL or PAYMENTS_ENCRYPTION_KEY');
  process.exit(1);
}
const dryRun = process.argv.includes('--dry-run');
const keys = new Map([[activeId, activeKey], ['legacy', activeKey]]);
try {
  if (keyJson) for (const [id, key] of Object.entries(JSON.parse(keyJson))) keys.set(id, key);
} catch { console.error('PAYMENTS_ENCRYPTION_KEYS must be a JSON object'); process.exit(1); }
const decodeKey = (base64, name) => {
  const key = Buffer.from(base64, 'base64');
  if (key.length !== 32) throw new Error(`${name} must be 32 bytes encoded as base64`);
  return key;
};
function decrypt(value) {
  const parts = value.split(':');
  if (parts[0] !== 'enc') throw new Error('Refusing to rewrite a plaintext secret');
  let id, iv, tag, ciphertext;
  if (parts[1] === 'v1' && parts.length === 5) [id, , iv, tag, ciphertext] = ['legacy', ...parts];
  else if (parts[1] === 'v2' && parts.length === 6) [, , id, iv, tag, ciphertext] = parts;
  else throw new Error('Unsupported or malformed encrypted secret');
  const keyB64 = keys.get(id);
  if (!keyB64) throw new Error(`Missing decryption key id ${id}`);
  const decipher = createDecipheriv('aes-256-gcm', decodeKey(keyB64, id), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
function encrypt(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', decodeKey(activeKey, 'PAYMENTS_ENCRYPTION_KEY'), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['enc', 'v2', activeId, iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join(':');
}
const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const { Client } = require('pg');
const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
let scanned = 0;
let changed = 0;
await client.connect();
try {
  await client.query('BEGIN');
  const { rows } = await client.query('SELECT id, credentials_encrypted, webhook_secret_encrypted FROM payment_connections FOR UPDATE');
  for (const row of rows) {
    const next = [row.credentials_encrypted, row.webhook_secret_encrypted].map((sealed) => {
      if (sealed === null) return null;
      scanned += 1;
      if (sealed.startsWith(`enc:v2:${activeId}:`)) return sealed;
      changed += 1;
      return encrypt(decrypt(sealed));
    });
    if (!dryRun && (next[0] !== row.credentials_encrypted || next[1] !== row.webhook_secret_encrypted)) {
      await client.query('UPDATE payment_connections SET credentials_encrypted = $1, webhook_secret_encrypted = $2 WHERE id = $3', [...next, row.id]);
    }
  }
  await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
} finally {
  // Cerrar sin COMMIT descarta la transacción: nunca queda una rotación a medias.
  await client.end();
}
console.log(JSON.stringify({ dryRun, scanned, wouldReencrypt: changed, reencrypted: dryRun ? 0 : changed }));
