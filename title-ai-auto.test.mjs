import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const TitleAIAuto = require('./title-ai-auto.js');
function memoryStorage(seed) { let data = Object.assign(Object.create(null), seed); return { getItem: k => Object.hasOwn(data, k) ? data[k] : null, setItem: (k, v) => { data[k] = String(v); }, raw: () => data }; }
function clock(ms = Date.parse('2026-01-01T00:00:00.000Z')) { return { ms, now() { return new Date(this.ms); } }; }
function config(enabled = true, routineId = 'routine-title-queue') { return { enabled, intervalMinutes: 10, routineId }; }

test('exports the isolated key and has a disabled zero/default status', () => {
  const api = TitleAIAuto.create({ storage: memoryStorage() });
  assert.equal(TitleAIAuto.KEY, 'hyorang-title-ai-automation-v1');
  assert.deepEqual(api.status(), { enabled: false, intervalMinutes: 10, routineId: null, lastCheckedAt: null, lastState: null, lastProcessedCount: null, message: null, fresh: false });
});
test('configure stores only automation metadata and preserves heartbeat fields', () => {
  const c = clock(), storage = memoryStorage(), api = TitleAIAuto.create({ storage, now: () => c.now() });
  api.configure(config());
  c.ms += 1000;
  api.heartbeat({ state: 'processing', processedCount: 0, message: 'queue check' });
  const before = api.status();
  api.configure(config(false, null));
  const after = api.status();
  assert.equal(after.enabled, false); assert.equal(after.lastCheckedAt, before.lastCheckedAt); assert.equal(after.lastProcessedCount, 0);
  assert.deepEqual(Object.keys(JSON.parse(storage.raw()[TitleAIAuto.KEY])).sort(), ['enabled', 'intervalMinutes', 'lastCheckedAt', 'lastProcessedCount', 'lastState', 'message', 'routineId'].sort());
});
test('heartbeat records time but never enables a disabled configuration', () => {
  const c = clock(), api = TitleAIAuto.create({ storage: memoryStorage(), now: () => c.now() });
  const s = api.heartbeat({ state: 'idle', processedCount: 0 });
  assert.equal(s.enabled, false); assert.equal(s.lastState, 'idle'); assert.equal(s.fresh, true);
});
test('freshness lasts fifteen minutes exactly and then expires', () => {
  const c = clock(), api = TitleAIAuto.create({ storage: memoryStorage(), now: () => c.now() });
  api.heartbeat({ state: 'checking' });
  c.ms += 15 * 60 * 1000; assert.equal(api.status().fresh, true);
  c.ms += 1; assert.equal(api.status().fresh, false);
});
test('validation requires the configured ten-minute existing routine and caps metadata', () => {
  const api = TitleAIAuto.create({ storage: memoryStorage() });
  assert.throws(() => api.configure({ enabled: true, intervalMinutes: 5, routineId: 'x' }), /10-minute/);
  assert.throws(() => api.configure(config(true, null)), /routineId/);
  assert.throws(() => api.heartbeat({ state: 'bogus' }), /Invalid/);
  assert.throws(() => api.heartbeat({ state: 'idle', processedCount: -1 }), /processedCount/);
  assert.throws(() => api.heartbeat({ state: 'idle', message: 'x'.repeat(501) }), /message/);
});
test('corrupt or unsafe storage is read-only and projects no credential fields', () => {
  for (const raw of ['{bad', JSON.stringify({ enabled: true, intervalMinutes: 10, routineId: 'r', apiKey: 'secret', lastCheckedAt: null, lastState: null, lastProcessedCount: null, message: null }), '{"enabled":true,"intervalMinutes":10,"routineId":"r","__proto__":{"polluted":true},"lastCheckedAt":null,"lastState":null,"lastProcessedCount":null,"message":null}']) {
    let writes = 0; const storage = { getItem: () => raw, setItem: () => { writes++; } }, api = TitleAIAuto.create({ storage });
    assert.equal(api.status().enabled, false); assert.throws(() => api.heartbeat({ state: 'error' }), /read-only/); assert.equal(writes, 0);
  }
});
test('never makes network or model calls', () => {
  const oldFetch = globalThis.fetch; globalThis.fetch = () => { throw Error('network'); };
  try { const api = TitleAIAuto.create({ storage: memoryStorage() }); api.configure(config()); assert.equal(api.heartbeat({ state: 'checking' }).lastState, 'checking'); } finally { globalThis.fetch = oldFetch; }
});
