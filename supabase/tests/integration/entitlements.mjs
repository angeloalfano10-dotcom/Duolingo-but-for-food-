// C10 regression and concurrency checks against the real local Supabase stack.
// Proves the confirmed allowance bypass is closed and concurrent reservations cannot overspend
// the per-user allowance or the global USD spending caps.

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

function loadStatus() {
  const file = process.env.SUPABASE_STATUS_ENV;
  if (!file) throw new Error('Set SUPABASE_STATUS_ENV to the file written by `supabase status -o env`.');
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    values[match[1]] = value;
  }
  const apiUrl = values.API_URL ?? values.SUPABASE_URL ?? values.API_EXTERNAL_URL;
  const anonKey = values.ANON_KEY ?? values.SUPABASE_ANON_KEY ?? values.PUBLISHABLE_KEY ?? values.SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = values.SERVICE_ROLE_KEY ?? values.SUPABASE_SERVICE_ROLE_KEY ?? values.SECRET_KEY ?? values.SUPABASE_SECRET_KEY;
  if (!apiUrl || !anonKey || !serviceKey) throw new Error('Could not read local Supabase status values.');
  return { apiUrl: apiUrl.replace(/\/+$/, ''), anonKey, serviceKey };
}

const status = loadStatus();

async function request(path, { method = 'GET', token, key = status.anonKey, body } = {}) {
  const headers = { apikey: key };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(status.apiUrl + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try { json = text === '' ? null : JSON.parse(text); } catch { json = null; }
  return { status: response.status, ok: response.ok, text, json };
}

function rpc(name, { token, key = status.anonKey, body } = {}) {
  return request(`/rest/v1/rpc/${name}`, { method: 'POST', token, key, body });
}

function serviceRpc(name, body) {
  return rpc(name, { token: status.serviceKey, key: status.serviceKey, body });
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function expectOk(response, label) {
  expect(response.ok, `${label}: HTTP ${response.status}: ${response.text.slice(0, 400)}`);
  return response.json;
}

async function createUser(label) {
  const email = `c10-${label}-${randomUUID()}@example.test`;
  const password = `pw-${randomUUID()}`;
  const created = await request('/auth/v1/admin/users', {
    method: 'POST', key: status.serviceKey, token: status.serviceKey,
    body: { email, password, email_confirm: true },
  });
  expectOk(created, `create ${label} auth user`);
  const id = created.json?.user?.id ?? created.json?.id;
  expect(typeof id === 'string', `create ${label} auth user returned no id`);
  const signedIn = await request('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email, password },
  });
  expectOk(signedIn, `sign in ${label}`);
  const token = signedIn.json?.access_token;
  expect(typeof token === 'string' && token !== '', `sign in ${label} returned no token`);
  const household = expectOk(await rpc('create_household', { token, body: { household_name: `C10 ${label}` } }), `create ${label} household`);
  expect(typeof household === 'string', `create ${label} household returned no id`);
  return { id, household, token };
}

async function reserve(actor, household, model = 'concurrency-test') {
  return serviceRpc('reserve_ai_request', {
    actor, household, operation: 'look', model_name: model,
  });
}

async function finish(id, result = 'unanswered', tokensIn = 0, tokensOut = 0) {
  const response = await serviceRpc('finish_ai_request', {
    request_id: id, result, tokens_in: tokensIn, tokens_out: tokensOut,
  });
  expectOk(response, `finish_ai_request ${id} as ${result}`);
}

async function plan(user) {
  return expectOk(await rpc('household_plan', { token: user.token, body: { target: user.household } }), 'read household plan');
}

expectOk(await serviceRpc('set_ai_enabled', { p_enabled: true }), 'enable AI');
expectOk(await serviceRpc('set_ai_model_rate', {
  p_model: 'concurrency-test', p_input_usd_per_million: 1, p_output_usd_per_million: 2,
}), 'seed model rate');
expectOk(await serviceRpc('set_plan_limit', {
  p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: 5,
}), 'seed free look allowance');
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 100, p_monthly_usd: 1000, p_request_hold_usd: 0.01,
}), 'set high spending caps');
expectOk(await serviceRpc('set_ai_request_bounds', {
  p_look_max_input_tokens: 4096, p_look_max_output_tokens: 256,
  p_import_max_input_tokens: 8192, p_import_max_output_tokens: 16384,
  p_max_provider_attempts: 2,
}), 'seed request bounds');

// 1. Confirmed audit bypass: twenty unanswered provider calls used to consume no allowance.
const sequential = await createUser('sequential');
let successes = 0;
let lastError = null;
for (let i = 0; i < 20; i++) {
  const reserved = await reserve(sequential.id, sequential.household);
  if (reserved.ok) {
    successes++;
    await finish(reserved.json, 'unanswered');
  } else {
    lastError = reserved.json?.code ?? `HTTP ${reserved.status}`;
  }
}
expect(successes === 5, `sequential unanswered attempts: expected 5 reservations, got ${successes}`);
expect(lastError === 'PT402', `sequential unanswered attempts: expected PT402 after the fifth, got ${lastError}`);
expect(Number((await plan(sequential)).limits.look.used) === 5, 'plan view must report five used Look attempts');
console.log('PASS sequential unanswered allowance regression: 5/20 reserved, sixth denied PT402');

// 2. Concurrent unanswered requests cannot exceed the free allowance.
const concurrent = await createUser('concurrent');
const race = await Promise.all(Array.from({ length: 20 }, async () => {
  const reserved = await reserve(concurrent.id, concurrent.household);
  if (reserved.ok) {
    await finish(reserved.json, 'unanswered');
    return 'ok';
  }
  return reserved.json?.code ?? `HTTP ${reserved.status}`;
}));
const raceOk = race.filter((value) => value === 'ok').length;
const raceDenied = race.filter((value) => value === 'PT402').length;
expect(raceOk === 5 && raceDenied === 15,
  `concurrent allowance: expected 5 ok and 15 PT402, got ${raceOk} ok and ${raceDenied} PT402 (${race.join(',')})`);
console.log('PASS concurrent allowance: 5/20 reservations succeeded, 15 denied PT402');

// 3. Concurrent spending cap: all holds count under the global lock, then zero actual cost frees them.
expectOk(await serviceRpc('set_plan_limit', {
  p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: null,
}), 'temporarily make free look unlimited for cap race');
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 0.05, p_monthly_usd: 1, p_request_hold_usd: 0.01,
}), 'set daily cap for cap race');
const capUser = await createUser('cap');
const capRace = await Promise.all(Array.from({ length: 20 }, async () => {
  const reserved = await reserve(capUser.id, capUser.household);
  return reserved.ok ? { id: reserved.json } : { code: reserved.json?.code, message: reserved.json?.message };
}));
const capOk = capRace.filter((entry) => entry.id);
const capDenied = capRace.filter((entry) => entry.code === 'PT402' && /daily spending cap/i.test(entry.message ?? ''));
expect(capOk.length === 5 && capDenied.length === 15,
  `concurrent daily cap: expected 5 ok and 15 daily-cap PT402, got ${capOk.length} ok and ${capDenied.length} daily-cap denials (${JSON.stringify(capRace)})`);
for (const entry of capOk) await finish(entry.id, 'answered', 0, 0);
const afterFreed = await reserve(capUser.id, capUser.household);
expect(afterFreed.ok, `after zero-cost finishes the hold must be freed: ${afterFreed.text}`);
await finish(afterFreed.json, 'answered', 0, 0);
console.log('PASS concurrent spending cap: 5/20 held within 0.05 daily cap, hold freed after finish');

// 4. Concurrent monthly cap.
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 100, p_monthly_usd: 0.01, p_request_hold_usd: 0.01,
}), 'set monthly cap for cap race');
const monthUser = await createUser('monthcap');
const monthRace = await Promise.all(Array.from({ length: 20 }, async () => {
  const reserved = await reserve(monthUser.id, monthUser.household);
  return reserved.ok ? { id: reserved.json } : { code: reserved.json?.code, message: reserved.json?.message };
}));
const monthOk = monthRace.filter((entry) => entry.id);
const monthDenied = monthRace.filter((entry) => entry.code === 'PT402' && /monthly spending cap/i.test(entry.message ?? ''));
expect(monthOk.length === 1 && monthDenied.length === 19,
  `concurrent monthly cap: expected 1 ok and 19 monthly-cap PT402, got ${monthOk.length} ok and ${monthDenied.length} denials (${JSON.stringify(monthRace)})`);
await finish(monthOk[0].id, 'answered', 0, 0);
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 100, p_monthly_usd: 1000, p_request_hold_usd: 0.01,
}), 'restore high spending caps');
expectOk(await serviceRpc('set_plan_limit', {
  p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: 5,
}), 'restore free look allowance');
console.log('PASS concurrent monthly spending cap: 1/20 within 0.01 monthly cap');

// 4b. Global cap across multiple accounts: separate accounts cannot each spend the cap.
expectOk(await serviceRpc('set_plan_limit', {
  p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: null,
}), 'temporarily make free look unlimited for multi-account cap race');
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 0.05, p_monthly_usd: 1, p_request_hold_usd: 0.01,
}), 'set daily cap for multi-account race');
const accounts = [];
for (let i = 0; i < 5; i++) accounts.push(await createUser(`multi-${i}`));
const multiRace = await Promise.all(accounts.flatMap((account) =>
  Array.from({ length: 4 }, async () => {
    const reserved = await reserve(account.id, account.household);
    return reserved.ok ? { id: reserved.json } : { code: reserved.json?.code, message: reserved.json?.message };
  })));
const multiOk = multiRace.filter((entry) => entry.id);
const multiDenied = multiRace.filter((entry) => entry.code === 'PT402' && /daily spending cap/i.test(entry.message ?? ''));
expect(multiOk.length === 5 && multiDenied.length === 15,
  `multi-account cap: expected 5 ok and 15 daily-cap PT402 globally, got ${multiOk.length} ok and ${multiDenied.length} denials (${JSON.stringify(multiRace)})`);
for (const entry of multiOk) await finish(entry.id, 'answered', 0, 0);
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 100, p_monthly_usd: 1000, p_request_hold_usd: 0.01,
}), 'restore high spending caps after multi-account race');
expectOk(await serviceRpc('set_plan_limit', {
  p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: 5,
}), 'restore free look allowance after multi-account race');
console.log('PASS multi-account spending cap: 5/20 across five accounts, global cap shared');

// 4c. Provider calls can read the exact token and retry bounds stored with the reservation.
expectOk(await serviceRpc('set_ai_request_bounds', {
  p_look_max_input_tokens: 4096, p_look_max_output_tokens: 128,
  p_import_max_input_tokens: 8192, p_import_max_output_tokens: 16384,
  p_max_provider_attempts: 3,
}), 'set custom request bounds');
const limitsUser = await createUser('limits');
const limited = await reserve(limitsUser.id, limitsUser.household);
expect(limited.ok, `limits reservation failed: ${limited.text}`);
const limits = expectOk(await serviceRpc('ai_request_limits', {
  p_request_id: limited.json,
}), 'read request limits');
expect(limits.maxInputTokens === 4096 && limits.maxOutputTokens === 128 && limits.maxAttempts === 3,
  `stored request bounds mismatch: ${JSON.stringify(limits)}`);
await finish(limited.json, 'answered', 0, 0);
expectOk(await serviceRpc('set_ai_request_bounds', {
  p_look_max_input_tokens: 4096, p_look_max_output_tokens: 256,
  p_import_max_input_tokens: 8192, p_import_max_output_tokens: 16384,
  p_max_provider_attempts: 2,
}), 'restore default request bounds');
console.log('PASS stored request bounds are exposed to provider calls');

// 5. RevenueCat snapshot idempotency and lifecycle via the service RPC.
const subscriber = await createUser('revenuecat');
const observed = new Date();
const plusEnd = new Date(observed.getTime() + 86_400_000).toISOString();
expectOk(await serviceRpc('record_revenuecat_entitlements', {
  actor: subscriber.id, has_plus: true, plus_end: plusEnd,
  has_household: false, household_end: null, observed: observed.toISOString(),
}), 'record active RevenueCat snapshot');
expect((await plan(subscriber)).plan === 'plus', 'active RevenueCat snapshot must grant plus');
expectOk(await serviceRpc('record_revenuecat_entitlements', {
  actor: subscriber.id, has_plus: false, plus_end: null,
  has_household: false, household_end: null,
  observed: new Date(observed.getTime() - 60_000).toISOString(),
}), 'record older RevenueCat snapshot');
expect((await plan(subscriber)).plan === 'plus', 'older RevenueCat snapshot must not overwrite newer');
expectOk(await serviceRpc('record_revenuecat_entitlements', {
  actor: subscriber.id, has_plus: false, plus_end: null,
  has_household: false, household_end: null, observed: observed.toISOString(),
}), 'record duplicate RevenueCat snapshot');
expect((await plan(subscriber)).plan === 'plus', 'duplicate RevenueCat snapshot must be ignored');
expectOk(await serviceRpc('record_revenuecat_entitlements', {
  actor: subscriber.id, has_plus: false, plus_end: null,
  has_household: false, household_end: null,
  observed: new Date(observed.getTime() + 60_000).toISOString(),
}), 'record newer expired RevenueCat snapshot');
expect((await plan(subscriber)).plan === 'free', 'newer expired RevenueCat snapshot must return free');

// 6. Global off switch fails closed for new reservations.
expectOk(await serviceRpc('set_ai_enabled', { p_enabled: false }), 'disable AI');
const disabled = await reserve(subscriber.id, subscriber.household);
expect(!disabled.ok && disabled.json?.code === 'PT503', `off switch: expected PT503, got ${disabled.text}`);
expectOk(await serviceRpc('set_ai_enabled', { p_enabled: true }), 're-enable AI');
console.log('PASS RevenueCat idempotency/lifecycle and global off switch');
console.log('C10 entitlements integration checks passed');
