#!/usr/bin/env node
const crypto = require('node:crypto');
const { createHash, randomBytes } = crypto;
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const frontendRequire = createRequire(path.resolve(__dirname, '../frontend/package.json'));

function required(value, name) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(name + ' is required');
  return value;
}
function apiKeyHash(apiKey) { return createHash('sha256').update(apiKey).digest('hex'); }
function inviteTokenHash(token) { return createHash('sha256').update(token).digest('hex'); }
function createInviteToken(random = randomBytes) { return 'ci_' + random(32).toString('base64url'); }
function inviteUrl(token, baseUrl = process.env.PAYALERT_URL) {
  const base = required(baseUrl, 'PAYALERT_URL').replace(/\/$/, '');
  return `${base}/connect/${encodeURIComponent(token)}`;
}
function parseHours(value) {
  const hours = Number(value);
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) throw new Error('--hours must be an integer from 1 to 720');
  return hours;
}
function validateConfig(config) {
  required(config.slug, 'slug');
  if (config.business_id !== undefined) required(config.business_id, 'business_id');
  if (config.connection_id !== undefined) required(config.connection_id, 'connection_id');
  if (!Array.isArray(config.allowed_origins) || config.allowed_origins.some((origin) => typeof origin !== 'string' || origin.trim() === '')) throw new Error('allowed_origins must be an array of non-empty strings');
  if (config.deposit_default !== undefined && (!Number.isInteger(config.deposit_default) || config.deposit_default < 1 || config.deposit_default > 1_000_000)) throw new Error('deposit_default must be an integer from 1 to 1000000');
  if (config.connect_return_url !== undefined) validateReturnUrl(config.connect_return_url, config.allowed_origins);
}
function validateReturnUrl(value, origins) {
  let url;
  try { url = new URL(required(value, 'connect_return_url')); } catch { throw new Error('connect_return_url must be an absolute URL'); }
  if (url.protocol !== 'https:') throw new Error('connect_return_url must use https');
  if (!origins.includes(url.origin)) throw new Error('connect_return_url origin must be listed in allowed_origins');
  return url.toString();
}
function parseFlags(args) {
  const flags = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (!['--slug', '--hours', '--dry-run'].includes(key)) throw new Error(`Unknown option: ${key}`);
    if (key === '--dry-run') { flags.dryRun = true; continue; }
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${key} requires a value`);
    flags[key.slice(2)] = value;
  }
  return flags;
}
async function withDatabase(action) {
  const connectionString = required(process.env.DATABASE_URL, 'DATABASE_URL');
  const { Client } = frontendRequire('pg');
  const db = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  await db.connect();
  try {
    await db.query('BEGIN');
    const result = await action(db);
    await db.query('COMMIT');
    return result;
  } finally {
    // Cerrar sin COMMIT descarta la transacción: no quedan altas a medias.
    await db.end();
  }
}
async function createInvite(db, slug, hours, options = {}) {
  const token = options.token ?? createInviteToken(options.randomBytes);
  const now = options.now ?? new Date();
  const { rows: [app] } = await db.query('SELECT id FROM client_apps WHERE slug = $1 AND active', [slug]);
  if (!app) throw new Error(`Active client app not found: ${slug}`);
  await db.query('INSERT INTO connect_invites (client_app_id, token_hash, expires_at) VALUES ($1, $2, $3)', [app.id, inviteTokenHash(token), new Date(now.getTime() + hours * 3_600_000).toISOString()]);
  return inviteUrl(token, options.baseUrl);
}
async function getOrCreateBusiness(db, slug, businessId) {
  if (businessId) return businessId;
  const name = `app:${slug}`;
  const { rows } = await db.query('SELECT id FROM businesses WHERE name = $1 LIMIT 2', [name]);
  if (rows.length > 1) throw new Error(`More than one hidden business is named ${name}`);
  if (rows[0]) return rows[0].id;
  const { rows: [created] } = await db.query('INSERT INTO businesses (name) VALUES ($1) RETURNING id', [name]);
  return created.id;
}
async function registerApp(db, config) {
  const businessId = await getOrCreateBusiness(db, config.slug, config.business_id);
  if (config.connection_id) {
    const { rows } = await db.query('SELECT id FROM payment_connections WHERE id = $1 AND business_id = $2', [config.connection_id, businessId]);
    if (!rows[0]) throw new Error('Payment connection ' + config.connection_id + ' does not belong to business ' + businessId);
  }
  const apiKey = 'pa_' + randomBytes(32).toString('base64url');
  await db.query(
    'INSERT INTO client_apps (slug, business_id, api_key_hash, allowed_origins, connection_id, connect_return_url, deposit_default, active) VALUES ($1, $2, $3, $4, $5, $6, $7, true)',
    [config.slug, businessId, apiKeyHash(apiKey), config.allowed_origins, config.connection_id ?? null, config.connect_return_url ?? null, config.deposit_default ?? 5000],
  );
  const invite = config.connection_id ? null : await createInvite(db, config.slug, config.invite_hours === undefined ? 24 : parseHours(String(config.invite_hours)));
  return { apiKey, invite };
}
async function main() {
  const args = process.argv.slice(2);
  const command = args[0] === 'invite' ? args.shift() : null;
  if (command) {
    const flags = parseFlags(args);
    const slug = required(flags.slug, '--slug');
    const hours = parseHours(flags.hours ?? '24');
    if (flags.dryRun) {
      const token = createInviteToken();
      console.log(JSON.stringify({ valid: true, slug, hours, token_hash: inviteTokenHash(token), url: inviteUrl(token) }));
      return;
    }
    console.log(await withDatabase((db) => createInvite(db, slug, hours)));
    return;
  }

  const dryRun = args.includes('--dry-run');
  const positional = args.filter((arg) => arg !== '--dry-run');
  const filename = positional[0];
  if (!filename || positional.length !== 1) throw new Error('Usage: node scripts/register-client-app.js [--dry-run] <local-config.json> | invite --slug <slug> [--hours 24] [--dry-run]');
  const config = JSON.parse(fs.readFileSync(path.resolve(filename), 'utf8'));
  validateConfig(config);
  if (dryRun) {
    console.log(JSON.stringify({ valid: true, slug: config.slug, business_id: config.business_id, connection_id: config.connection_id ?? null, allowed_origins: config.allowed_origins, deposit_default: config.deposit_default ?? 5000, connect_return_url: config.connect_return_url ?? null }));
    return;
  }
  const { apiKey, invite } = await withDatabase((db) => registerApp(db, config));
  console.log(apiKey);
  if (invite) console.log(invite);
}
module.exports = { apiKeyHash, createInvite, createInviteToken, getOrCreateBusiness, inviteTokenHash, inviteUrl, parseHours, registerApp, validateConfig, validateReturnUrl };

if (require.main === module) main().catch((error) => { console.error('Registration failed: ' + (error instanceof Error ? error.message : 'unknown error')); process.exitCode = 1; });
