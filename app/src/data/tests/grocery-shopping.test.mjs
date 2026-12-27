import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  clearAccountLocalData,
  offlineData,
  sqliteJournalStore,
  SyncFailure,
} from '../offline.ts';
import { listRemote } from '../list-remote.ts';
import { createDataServiceGroceryPort } from '../grocery/runtime-bridge.ts';
import { resolveCatalogueItem } from '../grocery/catalogue.ts';
import { normalizeAisle, classifyAisle } from '../grocery/aisles.ts';

async function setup() {
  const db = new DatabaseSync(':memory:');
  const store = await sqliteJournalStore({
    execAsync: async (sql) => db.exec(sql),
    getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
  });
  let next = 0;
  let connected = true;
  let time = 1000;
  let revisionCounter = 0;
  const server = new Map();
  const calls = { addItem: [], undoAdd: [], setAmount: [], tick: [], list: [] };
  const pendingAdds = new Map();

  function cloneRow(row) {
    return row ? { item: { ...row.item }, revision: row.revision } : null;
  }
  function nextRevision() {
    revisionCounter += 1;
    return String(revisionCounter);
  }
  function findByName(name) {
    const normalized = name.trim().toLowerCase().replace(/s$/, '');
    for (const row of server.values()) {
      if (row.item.name.trim().toLowerCase().replace(/s$/, '') === normalized) return row;
    }
    return null;
  }
  const remote = {
    async saveCook(_cook, id) { return 'server-' + id; },
    async list() {
      calls.list.push(1);
      return [...server.values()].map(cloneRow);
    },
    async tick(itemId, ticked, expectedRevision) {
      calls.tick.push({ itemId, ticked, expectedRevision });
      const row = server.get(itemId);
      if (!row) throw new SyncFailure('rejected', 'Missing item');
      if (expectedRevision && expectedRevision !== row.revision) {
        throw new SyncFailure('conflict', 'Revision changed');
      }
      const updated = {
        item: { ...row.item, ticked },
        revision: nextRevision(),
      };
      server.set(itemId, updated);
      return cloneRow(updated);
    },
    async addItem(input, mutationId) {
      calls.addItem.push({ input, mutationId });
      if (remote.failAddOnce) {
        remote.failAddOnce = false;
        throw new SyncFailure('retry', 'Lost connection');
      }
      if (remote.rejectAdd) {
        remote.rejectAdd = false;
        throw new SyncFailure('rejected', 'Invalid item');
      }
      const existing = input.matchNames
        ? [...server.values()].find((row) => input.matchNames
          .map((name) => name.trim().toLowerCase())
          .includes(row.item.name.trim().toLowerCase()))
        : undefined;
      const prior = cloneRow(existing ?? findByName(input.name));
      const id = existing?.item.id ?? prior?.item.id ?? `server-${++next}`;
      const amount = input.quantity !== null
        ? `${prior?.item.amount ? prior.item.amount + ' + ' : ''}${input.quantity} ${input.unit}`
        : 'a bit';
      const updated = {
        item: {
          id,
          name: existing?.item.name ?? input.name,
          amount,
          aisle: input.aisle ?? 'Other',
          forDishes: [],
          probablyHave: input.probablyHave,
          ticked: false,
        },
        revision: nextRevision(),
      };
      server.set(id, updated);
      pendingAdds.set(mutationId, { itemId: id, previous: prior });
      return cloneRow(updated);
    },
    async undoAdd(itemId, mutationId, restoreTicked) {
      calls.undoAdd.push({ itemId, mutationId, restoreTicked });
      const record = pendingAdds.get(mutationId);
      if (!record) {
        const current = server.get(itemId);
        return cloneRow(current);
      }
      if (record.previous && restoreTicked) {
        const restored = {
          item: { ...record.previous.item, ticked: true },
          revision: nextRevision(),
        };
        server.set(itemId, restored);
        return cloneRow(restored);
      }
      if (record.previous) {
        server.set(itemId, record.previous);
        return cloneRow(record.previous);
      }
      server.delete(itemId);
      return null;
    },
    async setAmount(itemId, quantity, unit, estimated, mutationId) {
      calls.setAmount.push({ itemId, quantity, unit, estimated, mutationId });
      const row = server.get(itemId);
      if (!row) throw new SyncFailure('rejected', 'Missing item');
      const updated = {
        item: { ...row.item, amount: quantity === null ? 'a bit' : `${quantity} ${unit}` },
        revision: nextRevision(),
      };
      server.set(itemId, updated);
      return cloneRow(updated);
    },
  };
  const options = {
    actor: 'alice',
    household: 'home-a',
    store,
    online: () => connected,
    now: () => time,
    newId: () => 'mutation-' + ++next,
    api: { cooks: async () => [], propose: async (input) => input },
    remote,
  };
  return {
    db,
    store,
    options,
    server,
    calls,
    remote,
    offline: () => { connected = false; },
    online: () => { connected = true; },
    advance: (ms = 2000) => { time += ms; },
  };
}

const tomatoDraft = {
  name: 'Tomatoes',
  amount: '2 kg',
  aisle: 'Veg & herbs',
  forDishes: [],
  probablyHave: false,
  ticked: false,
};

test('smart add works offline, persists across restarts and syncs idempotently', async () => {
  const env = await setup();
  let data = offlineData(env.options);
  await data.api.list();
  env.offline();
  const optimistic = await data.api.addItem({
    input: {
      name: 'Tomatoes', quantity: 2000, unit: 'g', estimated: false, probablyHave: false,
      aisle: 'Veg & herbs', matchNames: ['tomatoes', 'tomato'],
    },
    optimistic: tomatoDraft,
  });
  assert.match(optimistic.id, /^pending:/);
  assert.equal(env.calls.addItem.length, 0);
  let list = await data.api.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Tomatoes');
  assert.equal(list[0].amount, '2 kg');

  // Restart the app (new runtime, same SQLite journal) while still offline.
  data = offlineData(env.options);
  list = await data.api.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, optimistic.id);
  assert.equal((await data.pending()).length, 1);

  env.online();
  env.remote.failAddOnce = true;
  await data.flush();
  assert.equal(env.calls.addItem.length, 1);
  const firstMutationId = env.calls.addItem[0].mutationId;
  let pending = await data.pending();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].attempts, 1);

  env.advance();
  await data.flush();
  assert.equal(env.calls.addItem.length, 2);
  assert.equal(env.calls.addItem[1].mutationId, firstMutationId, 'retry reuses the durable mutation id');
  assert.deepEqual(env.calls.addItem[0].input.matchNames, ['tomatoes', 'tomato']);
  assert.equal(env.calls.addItem[0].input.aisle, 'Veg & herbs');
  assert.equal(env.calls.addItem[0].input.quantity, 2000);
  assert.deepEqual(await data.pending(), []);
  const synced = await data.api.list();
  assert.equal(synced.length, 1);
  assert.ok(synced[0].id.startsWith('server-'));
  assert.equal(env.server.size, 1);
  env.db.close();
});

test('undo cancels a pending offline add and replays add-then-undo in order', async () => {
  const env = await setup();
  const data = offlineData(env.options);
  await data.api.list();
  env.offline();
  const optimistic = await data.api.addItem({
    input: { name: 'Tomatoes', quantity: 2000, unit: 'g', estimated: false, probablyHave: false, aisle: 'Veg & herbs' },
    optimistic: tomatoDraft,
  });
  const [addEntry] = await data.pending();
  await data.api.undoItemAdd({
    itemId: optimistic.id,
    addMutationId: addEntry.id,
    restoreTicked: false,
    optimistic: null,
  });
  const listAfterUndo = await data.api.list();
  assert.equal(listAfterUndo.some((item) => item.id === optimistic.id), false, 'undo hides the pending row immediately');
  env.online();
  await data.flush();
  assert.equal(env.calls.addItem.length, 1);
  assert.equal(env.calls.undoAdd.length, 1);
  assert.equal(env.calls.undoAdd[0].addMutationId, addEntry.id);
  assert.equal(env.server.size, 0, 'the added item is removed on the server');
  assert.deepEqual(await data.pending(), []);
  env.db.close();
});

test('undo of a merged add restores the previous row and ticked state', async () => {
  const env = await setup();
  const data = offlineData(env.options);
  // Seed an existing ticked row on the server and cache it.
  env.server.set('item-eggs', {
    item: { id: 'item-eggs', name: 'Eggs', amount: '6', aisle: 'Dairy', forDishes: [], probablyHave: false, ticked: true },
    revision: 'r0',
  });
  const cached = await data.api.list();
  assert.equal(cached[0].ticked, true);
  const previous = cached[0];
  env.offline();
  const optimistic = await data.api.addItem({
    input: {
      name: '6 eggs', quantity: 6, unit: 'piece', estimated: false, probablyHave: false,
      aisle: 'Dairy', matchNames: ['eggs', 'egg'],
    },
    targetId: previous.id,
    optimistic: { ...previous, amount: '12', ticked: false },
  });
  assert.equal(optimistic.id, 'item-eggs');
  const [entry] = await data.pending();
  assert.equal(entry.kind, 'list-add');
  env.online();
  await data.flush();
  assert.equal(env.calls.addItem.length, 1);
  assert.equal(env.calls.addItem[0].input.quantity, 6);
  assert.equal(env.server.get('item-eggs').item.ticked, false, 'adding revives a ticked item');
  assert.deepEqual(await data.pending(), []);

  env.offline();
  await data.api.undoItemAdd({
    itemId: 'item-eggs',
    addMutationId: entry.id,
    restoreTicked: true,
    optimistic: previous,
  });
  const optimisticList = await data.api.list();
  assert.equal(optimisticList[0].amount, '6');
  assert.equal(optimisticList[0].ticked, true);
  env.online();
  await data.flush();
  assert.equal(env.calls.undoAdd[0].restoreTicked, true);
  const finalList = await data.api.list();
  assert.equal(finalList[0].amount, '6');
  assert.equal(finalList[0].ticked, true);
  assert.deepEqual(await data.pending(), []);
  env.db.close();
});

test('offline quantity edits overlay the list and sync with a durable mutation id', async () => {
  const env = await setup();
  const data = offlineData(env.options);
  env.server.set('item-milk', {
    item: { id: 'item-milk', name: 'Milk', amount: '2 L', aisle: 'Dairy', forDishes: [], probablyHave: false, ticked: false },
    revision: 'r0',
  });
  const [milk] = await data.api.list();
  env.offline();
  await data.api.setItemAmount({
    itemId: milk.id,
    quantity: 3,
    unit: 'bottle',
    optimistic: { ...milk, amount: '3 bottles' },
  });
  const overlaid = await data.api.list();
  assert.equal(overlaid[0].amount, '3 bottles');
  // Restart offline and confirm the edit survives.
  const restarted = offlineData(env.options);
  assert.equal((await restarted.api.list())[0].amount, '3 bottles');
  env.online();
  await restarted.flush();
  assert.equal(env.calls.setAmount.length, 1);
  assert.equal(env.calls.setAmount[0].quantity, 3);
  assert.equal(env.calls.setAmount[0].unit, 'bottle');
  assert.match(String(env.calls.setAmount[0].mutationId), /^mutation-/);
  assert.equal(env.server.get('item-milk').item.amount, '3 bottle');
  assert.deepEqual(await restarted.pending(), []);
  env.db.close();
});

test('ticking a pending offline addition waits for the add and targets the real row', async () => {
  const env = await setup();
  const data = offlineData(env.options);
  await data.api.list();
  env.offline();
  const optimistic = await data.api.addItem({
    input: { name: 'Tomatoes', quantity: 2000, unit: 'g', estimated: false, probablyHave: false, aisle: 'Veg & herbs' },
    optimistic: tomatoDraft,
  });
  await data.api.tickItem(optimistic.id, true);
  assert.equal((await data.api.list())[0].ticked, true);
  env.online();
  await data.flush();
  assert.equal(env.calls.addItem.length, 1);
  assert.equal(env.calls.tick.length, 1);
  assert.ok(env.calls.tick[0].itemId.startsWith('server-'));
  assert.equal(env.calls.tick[0].ticked, true);
  const final = await data.api.list();
  assert.equal(final[0].ticked, true);
  assert.deepEqual(await data.pending(), []);
  env.db.close();
});

test('household and account scopes stay isolated and account clearing removes journals', async () => {
  const env = await setup();
  const homeA = offlineData(env.options);
  const homeB = offlineData({ ...env.options, household: 'home-b' });
  await homeA.api.list();
  await homeB.api.list();
  env.offline();
  await homeA.api.addItem({
    input: { name: 'Tomatoes', quantity: 2000, unit: 'g', estimated: false, probablyHave: false, aisle: 'Veg & herbs' },
    optimistic: tomatoDraft,
  });
  assert.equal((await homeA.api.list()).length, 1);
  assert.equal((await homeB.api.list()).length, 0, 'another household sees nothing from home-a');
  assert.equal((await homeB.pending()).length, 0);
  await clearAccountLocalData({ actor: 'alice', store: env.store });
  const afterClear = offlineData(env.options);
  await assert.rejects(() => afterClear.api.list(), /saved for offline use/);
  assert.deepEqual(await afterClear.pending(), []);
  env.db.close();
});

test('rejected mutations stay visible in the queue rather than being silently lost', async () => {
  const env = await setup();
  const data = offlineData(env.options);
  await data.api.list();
  env.offline();
  await data.api.addItem({
    input: { name: 'Tomatoes', quantity: 2000, unit: 'g', estimated: false, probablyHave: false, aisle: 'Veg & herbs' },
    optimistic: tomatoDraft,
  });
  env.online();
  env.remote.rejectAdd = true;
  await data.flush();
  const pending = await data.pending();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].blocked, 'rejected');
  const list = await data.api.list();
  assert.equal(list.length, 0, 'blocked overlay is not shown as confirmed');
  env.db.close();
});

test('listRemote sends the new C8 RPC arguments and parses snapshots', async () => {
  const calls = [];
  let row = null;
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'add_shopping_list_item') return { data: 'item-9', error: null };
    if (name === 'set_shopping_list_item_amount') return { data: 'item-9', error: null };
    if (name === 'undo_shopping_list_add') return { data: null, error: null };
    if (name === 'get_shopping_list_snapshot') {
      if (!row && args.target_item === 'item-deleted') return { data: [], error: null };
      return { data: row ? [row] : [], error: null };
    }
    return { data: null, error: { message: 'unexpected ' + name } };
  };
  const transport = listRemote({ household: 'home-1', rpc, versions: async () => ({ data: [], error: null }), snapshot: true });
  row = {
    id: 'item-9', name: 'Tomatoes', amount: '2 kg', aisle: 'Veg & herbs', forDishes: [],
    probablyHave: false, ticked: false, version: 4,
  };
  const added = await transport.addItem({
    name: 'Tomatoes', quantity: 2000, unit: 'g', estimated: false, probablyHave: false,
    aisle: 'Veg & herbs', matchNames: ['tomatoes', 'tomato'],
  }, '11111111-1111-4111-8111-111111111111');
  assert.equal(added.item.id, 'item-9');
  assert.equal(added.revision, '4');
  const addCall = calls.find((call) => call.name === 'add_shopping_list_item');
  assert.equal(addCall.args.household, 'home-1');
  assert.equal(addCall.args.item_name, 'Tomatoes');
  assert.equal(addCall.args.quantity, 2000);
  assert.equal(addCall.args.unit, 'g');
  assert.equal(addCall.args.item_aisle, 'Veg & herbs');
  assert.deepEqual(addCall.args.match_names, ['tomatoes', 'tomato']);
  assert.equal(addCall.args.mutation_id, '11111111-1111-4111-8111-111111111111');

  const edited = await transport.setAmount('item-9', 3, 'can', true, '22222222-2222-4222-8222-222222222222');
  assert.equal(edited.item.id, 'item-9');
  const editCall = calls.find((call) => call.name === 'set_shopping_list_item_amount');
  assert.equal(editCall.args.item, 'item-9');
  assert.equal(editCall.args.quantity, 3);
  assert.equal(editCall.args.unit, 'can');
  assert.equal(editCall.args.estimated, true);

  row = null;
  const undone = await transport.undoAdd('item-deleted', '11111111-1111-4111-8111-111111111111', true);
  assert.equal(undone, null);
  const undoCall = calls.find((call) => call.name === 'undo_shopping_list_add');
  assert.equal(undoCall.args.restore_ticked, true);
  assert.equal(undoCall.args.mutation_id, '11111111-1111-4111-8111-111111111111');
});

test('the DataService grocery port merges optimistically and forwards household actions', async () => {
  const calls = [];
  const existing = {
    id: 'item-eggs', name: 'Eggs', amount: '6', aisle: 'Dairy', forDishes: [], probablyHave: false, ticked: true,
  };
  const item = { ...existing, amount: '12', ticked: false };
  let listener = null;
  const fakeData = {
    api: {
      async list() { return [item]; },
      async tickItem(id, ticked) { calls.push({ name: 'tick', id, ticked }); },
      async addDishToList(dishId) { calls.push({ name: 'addDish', dishId }); },
    },
    subscribeList(callback) {
      listener = callback;
      return () => { listener = null; };
    },
    async addGroceryItem(input) {
      calls.push({ name: 'add', input });
      return { item, mutationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
    },
    async undoGroceryItemAdd(input) {
      calls.push({ name: 'undo', input });
    },
    async setGroceryItemAmount(input) {
      calls.push({ name: 'edit', input });
    },
  };
  const port = createDataServiceGroceryPort(fakeData);
  assert.equal(port.kind, 'data-service');
  assert.equal((await port.list())[0].id, 'item-eggs');
  const unsubscribe = port.subscribe(() => {});
  assert.equal(typeof listener, 'function');
  unsubscribe();
  assert.equal(listener, null);

  const result = await port.addItem({
    name: '6 eggs', quantity: 6, unit: 'piece', aisle: 'Dairy', matchNames: ['eggs', 'egg'],
    existing, estimated: false,
  });
  assert.equal(result.mutationId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(result.optimistic.amount, '12');
  assert.equal(result.previous.ticked, true);
  const addCall = calls.find((call) => call.name === 'add');
  assert.equal(addCall.input.targetId, 'item-eggs');
  assert.equal(addCall.input.name, 'Eggs');
  assert.equal(addCall.input.quantity, 6);
  assert.equal(addCall.input.aisle, 'Dairy');
  assert.deepEqual(addCall.input.matchNames, ['eggs', 'egg']);
  assert.equal(addCall.input.optimistic.id, 'item-eggs');

  await port.undoItemAdd({
    itemId: 'item-eggs',
    addMutationId: result.mutationId,
    restoreTicked: true,
    optimistic: existing,
  });
  const undoCall = calls.find((call) => call.name === 'undo');
  assert.equal(undoCall.input.itemId, 'item-eggs');
  assert.equal(undoCall.input.restoreTicked, true);
  assert.equal(undoCall.input.optimistic.ticked, true);

  await port.tickItem('item-eggs', true);
  assert.deepEqual(calls.at(-1), { name: 'tick', id: 'item-eggs', ticked: true });
  await port.addDishToList('dish-1');
  assert.deepEqual(calls.at(-1), { name: 'addDish', dishId: 'dish-1' });
});

test('automatic categorisation uses Butterthumb aisle conventions', () => {
  assert.equal(resolveCatalogueItem('tomatoes')?.aisle, 'Veg & herbs');
  assert.equal(resolveCatalogueItem('chicken breast')?.aisle, 'Fish & meat');
  assert.equal(resolveCatalogueItem('milk')?.aisle, 'Dairy');
  assert.equal(resolveCatalogueItem('pasta')?.aisle, 'Cupboard');
  assert.equal(resolveCatalogueItem('frozen peas')?.aisle, 'Frozen');
  assert.equal(resolveCatalogueItem('washing-up liquid')?.aisle, 'Household');

  assert.equal(normalizeAisle('Produce', 'Tomatoes'), 'Veg & herbs');
  assert.equal(normalizeAisle('Meat', 'Chicken breast'), 'Fish & meat');
  assert.equal(normalizeAisle('Fish', 'Salmon fillet'), 'Fish & meat');
  assert.equal(normalizeAisle('Dry goods', 'Pasta'), 'Cupboard');
  assert.equal(normalizeAisle('Frozen', 'Frozen peas'), 'Frozen');
  assert.equal(normalizeAisle('Other', 'Washing-up liquid'), 'Household');
  assert.equal(normalizeAisle('Other', 'Mystery sauce'), 'Cupboard');
  assert.equal(normalizeAisle('Other', 'Unknown thing'), 'Other');
  assert.equal(classifyAisle('dragon sauce'), 'Cupboard');
  assert.equal(classifyAisle('dragon sauce', { customCategories: { 'dragon sauce': 'Household' } }), 'Household');
});
