// Concurrent idempotency, cap-counter strictness and measured load checks against local Supabase.
// Run by the entitlements database workflow when SUPABASE_STATUS_ENV points at a disposable stack.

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

function serviceRpc(name, body = {}) {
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
  const email = `stress-${label}-${randomUUID()}@example.test`;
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
  const household = expectOk(await rpc('create_household', {
    token, body: { household_name: `Stress ${label}` },
  }), `create ${label} household`);
  return { id, household, token };
}

function reserve(actor, household, model = 'stress-model') {
  return serviceRpc('reserve_ai_request', {
    actor, household, operation: 'look', model_name: model,
  });
}

function finish(id, result = 'answered', tokensIn = 0, tokensOut = 0) {
  return serviceRpc('finish_ai_request', {
    request_id: id, result, tokens_in: tokensIn, tokens_out: tokensOut,
  });
}

async function usage() {
  const data = expectOk(await serviceRpc('ai_spend_cap_usage'), 'read spend counter usage');
  expect(data && typeof data === 'object', 'spend counter usage returned no object');
  return data;
}

function summaryEntry(summary, model) {
  return Array.isArray(summary)
    ? summary.find((entry) => entry.feature === 'look' && entry.model === model)
    : undefined;
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1);
  return sorted[index];
}

function sameAnswer(value, expected) {
  return value !== null && typeof value === 'object'
    && value.verdict === expected.verdict
    && value.headline === expected.headline
    && value.detail === expected.detail;
}

const round6 = (value) => Math.round(value * 1_000_000) / 1_000_000;

expectOk(await serviceRpc('set_ai_enabled', { p_enabled: true }), 'enable AI');
expectOk(await serviceRpc('set_plan_limit', {
  p_plan: 'free', p_feature: 'look', p_period: 'lifetime', p_allowance: null,
}), 'make free look unlimited for stress checks');
expectOk(await serviceRpc('set_ai_model_rate', {
  p_model: 'stress-model', p_input_usd_per_million: 1, p_output_usd_per_million: 2,
}), 'seed stress model rate');
expectOk(await serviceRpc('set_ai_request_bounds', {
  p_look_max_input_tokens: 4096, p_look_max_output_tokens: 256,
  p_import_max_input_tokens: 8192, p_import_max_output_tokens: 16384,
  p_max_provider_attempts: 2,
}), 'seed request bounds');
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 1000, p_monthly_usd: 10000, p_request_hold_usd: 0.01,
}), 'set high spending caps');

// 1. Concurrent identical idempotent claims: exactly one reservation; later calls replay.
const idemUser = await createUser('idem');
const idemModel = `idem-${randomUUID().slice(0, 8)}`;
const idemMutation = randomUUID();
expectOk(await serviceRpc('set_ai_model_rate', {
  p_model: idemModel, p_input_usd_per_million: 1, p_output_usd_per_million: 2,
}), 'seed idempotency model rate');
const beginBody = {
  p_actor: idemUser.id, p_household: idemUser.household, p_operation: 'look',
  p_model_name: idemModel, p_dish: null, p_mutation_id: idemMutation,
};
const claimRace = await Promise.all(Array.from({ length: 24 }, async () => {
  const response = await serviceRpc('begin_ai_request_idempotent', beginBody);
  expectOk(response, 'concurrent begin_ai_request_idempotent');
  return response.json;
}));
const winners = claimRace.filter((entry) => entry?.replay === false && typeof entry.requestId === 'string');
const pendingClaims = claimRace.filter((entry) => entry?.pending === true);
expect(winners.length === 1 && pendingClaims.length === 23,
  `concurrent idempotency claims: expected 1 winner and 23 pending, got ${winners.length} winners, ${pendingClaims.length} pending (${JSON.stringify(claimRace)})`);
const idemRequestId = winners[0].requestId;
const fromIso = new Date(Date.now() - 60_000).toISOString();
const toIso = new Date(Date.now() + 60_000).toISOString();
let costSummary = expectOk(await serviceRpc('ai_cost_summary', { from_ts: fromIso, to_ts: toIso }), 'cost summary during claim');
expect(Number(summaryEntry(costSummary, idemModel)?.requests ?? 0) === 1,
  'concurrent idempotency claims must reserve exactly one AI request');
const storedAnswer = { verdict: 'ready', headline: 'Stored headline.', detail: 'Stored detail.' };
expectOk(await serviceRpc('complete_ai_request_idempotent', {
  p_request_id: idemRequestId, p_result: 'answered', p_tokens_in: 0, p_tokens_out: 0,
  p_actor: idemUser.id, p_feature: 'look', p_mutation_id: idemMutation, p_response: storedAnswer,
}), 'complete idempotent reservation');
const replayRace = await Promise.all(Array.from({ length: 24 }, async () => {
  const response = await serviceRpc('begin_ai_request_idempotent', beginBody);
  expectOk(response, 'replay begin_ai_request_idempotent');
  return response.json;
}));
expect(replayRace.every((entry) => entry?.replay === true
  && sameAnswer(entry.response, storedAnswer)),
  `completed idempotent replay mismatch: ${JSON.stringify(replayRace[0])}`);
const lookupReplay = expectOk(await serviceRpc('lookup_ai_idempotency', {
  p_actor: idemUser.id, p_feature: 'look', p_mutation_id: idemMutation,
}), 'lookup idempotency replay');
expect(lookupReplay?.replay === true && sameAnswer(lookupReplay.response, storedAnswer),
  'lookup_ai_idempotency must return the stored response');
costSummary = expectOk(await serviceRpc('ai_cost_summary', { from_ts: fromIso, to_ts: toIso }), 'cost summary after replay');
expect(Number(summaryEntry(costSummary, idemModel)?.requests ?? 0) === 1,
  'idempotent replays must not insert another AI request');
const secondHousehold = expectOk(await rpc('create_household', {
  token: idemUser.token, body: { household_name: 'Stress second home' },
}), 'create second household for mutation scope');
const crossHousehold = await serviceRpc('begin_ai_request_idempotent', {
  ...beginBody, p_household: secondHousehold,
});
expect(!crossHousehold.ok && crossHousehold.json?.code === '22023',
  `mutation id must remain household-scoped: ${crossHousehold.text}`);
console.log('PASS concurrent idempotent claims/replays and household scope');

// 2. Failed completion / metering failure keeps the claim retryable and does not erase exposure.
const failedMutation = randomUUID();
const failedBegin = expectOk(await serviceRpc('begin_ai_request_idempotent', {
  p_actor: idemUser.id, p_household: idemUser.household, p_operation: 'look',
  p_model_name: idemModel, p_dish: null, p_mutation_id: failedMutation,
}), 'begin failed-completion mutation');
expectOk(await serviceRpc('complete_ai_request_idempotent', {
  p_request_id: failedBegin.requestId, p_result: 'failed', p_tokens_in: null, p_tokens_out: null,
  p_actor: idemUser.id, p_feature: 'look', p_mutation_id: failedMutation, p_response: null,
}), 'complete failed idempotent reservation');
expect((await serviceRpc('lookup_ai_idempotency', {
  p_actor: idemUser.id, p_feature: 'look', p_mutation_id: failedMutation,
})).json === null, 'a failed mutation has no stored response to replay');
const retryBegin = expectOk(await serviceRpc('begin_ai_request_idempotent', {
  p_actor: idemUser.id, p_household: idemUser.household, p_operation: 'look',
  p_model_name: idemModel, p_dish: null, p_mutation_id: failedMutation,
}), 'retry failed mutation');
expect(retryBegin.replay === false && retryBegin.requestId !== failedBegin.requestId,
  'a failed mutation retry must reserve a new AI request');
expectOk(await serviceRpc('complete_ai_request_idempotent', {
  p_request_id: retryBegin.requestId, p_result: 'answered', p_tokens_in: 0, p_tokens_out: 0,
  p_actor: idemUser.id, p_feature: 'look', p_mutation_id: failedMutation, p_response: storedAnswer,
}), 'complete retried mutation');
costSummary = expectOk(await serviceRpc('ai_cost_summary', { from_ts: fromIso, to_ts: toIso }), 'cost summary after failed retry');
const failedModelSummary = summaryEntry(costSummary, idemModel);
expect(Number(failedModelSummary?.requests ?? 0) === 3
  && Number(failedModelSummary?.failed ?? 0) === 1
  && Number(failedModelSummary?.answered ?? 0) === 2
  && Number(failedModelSummary?.held_usd ?? 0) >= 0.01,
  `failed-completion metering summary mismatch: ${JSON.stringify(failedModelSummary)}`);
console.log('PASS failed completion retry and conservative unknown-usage exposure');

// 3. Concurrent daily cap across multiple accounts with the transactional counter row.
const capUsers = [];
for (let index = 0; index < 8; index++) capUsers.push(await createUser(`cap-${index}`));
const beforeCap = await usage();
const dailyCap = round6(Number(beforeCap.dailySpentUsd) + 12 * 0.01);
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: dailyCap, p_monthly_usd: 10000, p_request_hold_usd: 0.01,
}), 'set daily cap for concurrent counter race');
const capRace = await Promise.all(capUsers.flatMap((account) => Array.from({ length: 8 }, async () => {
  const response = await reserve(account.id, account.household);
  return response.ok
    ? { id: response.json }
    : { code: response.json?.code, message: response.json?.message };
})));
const capOk = capRace.filter((entry) => entry.id);
const capDenied = capRace.filter((entry) => entry.code === 'PT402'
  && /daily spending cap/i.test(entry.message ?? ''));
expect(capOk.length === 12 && capDenied.length === 52,
  `concurrent counter cap: expected 12 ok and 52 daily-cap PT402, got ${capOk.length} and ${capDenied.length} (${JSON.stringify(capRace)})`);
for (const entry of capOk) {
  expectOk(await finish(entry.id, 'answered', 0, 0), 'finish cap race reservation');
}
const afterCap = await usage();
expect(Math.abs(Number(afterCap.dailySpentUsd) - Number(beforeCap.dailySpentUsd)) < 1e-9,
  `zero-cost finishes must restore daily spent: before ${beforeCap.dailySpentUsd}, after ${afterCap.dailySpentUsd}`);
const freedReserve = await reserve(capUsers[0].id, capUsers[0].household);
expect(freedReserve.ok, `hold must be freed after finishes: ${freedReserve.text}`);
expectOk(await finish(freedReserve.json, 'answered', 0, 0), 'finish freed reservation');
console.log('PASS concurrent daily cap exactness and hold release with aggregate counters');

// 4. Concurrent monthly cap exactness.
const beforeMonth = await usage();
const monthlyCap = round6(Number(beforeMonth.monthlySpentUsd) + 3 * 0.01);
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 1000, p_monthly_usd: monthlyCap, p_request_hold_usd: 0.01,
}), 'set monthly cap for concurrent counter race');
const monthRace = await Promise.all(Array.from({ length: 20 }, async () => {
  const response = await reserve(capUsers[1].id, capUsers[1].household);
  return response.ok
    ? { id: response.json }
    : { code: response.json?.code, message: response.json?.message };
}));
const monthOk = monthRace.filter((entry) => entry.id);
const monthDenied = monthRace.filter((entry) => entry.code === 'PT402'
  && /monthly spending cap/i.test(entry.message ?? ''));
expect(monthOk.length === 3 && monthDenied.length === 17,
  `concurrent monthly counter cap: expected 3 ok and 17 monthly-cap PT402, got ${monthOk.length} and ${monthDenied.length}`);
for (const entry of monthOk) expectOk(await finish(entry.id, 'answered', 0, 0), 'finish monthly race reservation');
const afterMonth = await usage();
expect(Math.abs(Number(afterMonth.monthlySpentUsd) - Number(beforeMonth.monthlySpentUsd)) < 1e-9,
  'zero-cost monthly finishes must restore monthly spent');
console.log('PASS concurrent monthly cap exactness with aggregate counters');

// 5. Actual concurrent reserve/finish load benchmark through the local HTTP stack.
expectOk(await serviceRpc('set_ai_spend_caps', {
  p_daily_usd: 1000, p_monthly_usd: 10000, p_request_hold_usd: 0.01,
}), 'restore high caps for load benchmark');
const workers = capUsers.slice(0, 8);
const iterations = 12;
const reserveLatencies = [];
const finishLatencies = [];
const started = performance.now();
await Promise.all(workers.map(async (account) => {
  for (let i = 0; i < iterations; i++) {
    const reserveStarted = performance.now();
    const reserved = await reserve(account.id, account.household);
    reserveLatencies.push(performance.now() - reserveStarted);
    expect(reserved.ok, `load benchmark reserve failed: ${reserved.text}`);
    const finishStarted = performance.now();
    expectOk(await finish(reserved.json, 'answered', 0, 0), 'load benchmark finish');
    finishLatencies.push(performance.now() - finishStarted);
  }
}));
const elapsedMs = performance.now() - started;
const reservations = workers.length * iterations;
const loadUsage = await usage();
expect(Number(loadUsage.openHoldsUsd) === 0, `no open holds should remain after load: ${JSON.stringify(loadUsage)}`);
const format = (value) => Number(value.toFixed(2));
console.log(JSON.stringify({
  benchmark: 'spend_counter_concurrent_load',
  workers: workers.length,
  reservations,
  elapsed_ms: format(elapsedMs),
  reservation_pairs_per_second: format(reservations / (elapsedMs / 1000)),
  reserve_median_ms: format(percentile(reserveLatencies, 0.5)),
  reserve_p95_ms: format(percentile(reserveLatencies, 0.95)),
  finish_median_ms: format(percentile(finishLatencies, 0.5)),
  finish_p95_ms: format(percentile(finishLatencies, 0.95)),
  open_holds_usd: loadUsage.openHoldsUsd,
  daily_spent_usd: loadUsage.dailySpentUsd,
  monthly_spent_usd: loadUsage.monthlySpentUsd,
}));
console.log('Production hardening concurrent checks passed');
