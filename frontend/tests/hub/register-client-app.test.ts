import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import registerClientApp from '../../../scripts/register-client-app.js';

const { apiKeyHash, createInviteToken, getOrCreateBusiness, inviteTokenHash, inviteUrl, parseHours, registerApp, validateConfig } = registerClientApp;
const config = { slug: 'shop', business_id: 'business-1', connection_id: 'connection-1', allowed_origins: ['https://shop.test'], deposit_default: 2500 };

describe('register-client-app generic mode', () => {
  it('uses the same SHA-256 hex digest as hub authentication', () => { expect(apiKeyHash('pa_test-key')).toBe(createHash('sha256').update('pa_test-key').digest('hex')); });
  it('accepts generic app config without Firebase or admin fields', () => { expect(() => validateConfig(config)).not.toThrow(); });
  it('generates a prefixed 32-byte base64url key and stores only its digest', async () => {
    const queries: Array<{ sql: string; values: unknown[] }> = [];
    const db = { query: async (sql: string, values: unknown[]) => { queries.push({ sql, values }); return { rows: [{ id: 'connection-1' }] }; } };
    const { apiKey, invite } = await registerApp(db, config);
    expect(apiKey).toMatch(/^pa_[A-Za-z0-9_-]{43}$/);
    expect(invite).toBeNull();
    const insert = queries.find(({ sql }) => sql.startsWith('INSERT INTO client_apps'));
    expect(insert?.values).toContain(apiKeyHash(apiKey));
    expect(JSON.stringify(queries)).not.toContain(apiKey);
  });
  it('rejects a connection that belongs to another business', async () => {
    const queries: string[] = [];
    const db = { query: async (sql: string) => { queries.push(sql); return { rows: [] }; } };
    await expect(registerApp(db, config)).rejects.toThrow('does not belong');
    expect(queries.some((sql) => sql.startsWith('INSERT'))).toBe(false);
  });
  it('creates a random invite token, hashes the token and builds its complete URL', () => {
    const token = createInviteToken((bytes: number) => Buffer.alloc(bytes, 7));
    expect(token).toBe(`ci_${Buffer.alloc(32, 7).toString('base64url')}`);
    expect(inviteTokenHash(token)).toBe(createHash('sha256').update(token).digest('hex'));
    expect(inviteUrl(token, 'https://payalert.test/')).toBe(`https://payalert.test/connect/${token}`);
  });
  it('validates invite lifetime and safe client return origins', () => {
    expect(parseHours('24')).toBe(24);
    expect(() => parseHours('0')).toThrow('--hours');
    expect(() => validateConfig({ ...config, connect_return_url: 'https://attacker.test/return' })).toThrow('allowed_origins');
  });
  it('allows connection-free configs and rejects invalid optional identifiers and deposits', () => {
    expect(() => validateConfig({ slug: 'shop', allowed_origins: ['https://shop.test'] })).not.toThrow();
    expect(() => validateConfig({ ...config, connection_id: '' })).toThrow('connection_id is required');
    expect(() => validateConfig({ ...config, deposit_default: 0 })).toThrow('deposit_default');
    expect(() => validateConfig({ ...config, connect_return_url: 'http://shop.test/return' })).toThrow('https');
  });
  it('creates or reuses the hidden business keyed by app slug', async () => {
    const queries: Array<{ sql: string; values: unknown[] }> = [];
    const db = { query: async (sql: string, values: unknown[]) => { queries.push({ sql, values }); return { rows: sql.startsWith('INSERT') ? [{ id: 'new-business' }] : [] }; } };
    await expect(getOrCreateBusiness(db, 'shop')).resolves.toBe('new-business');
    expect(queries.at(-1)?.values).toEqual(['app:shop']);
    const existing = { query: async () => ({ rows: [{ id: 'existing' }] }) };
    await expect(getOrCreateBusiness(existing, 'shop')).resolves.toBe('existing');
    await expect(getOrCreateBusiness({}, 'shop', 'provided')).resolves.toBe('provided');
  });
});
