import {
  type RpcAdmin,
  type RpcError,
} from './metering.ts';
import {
  findImportReplay,
  parseImportMutationId,
  saveImportedRecipe,
} from './idempotency.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  }
}

function fakeAdmin(result: { data: unknown; error: RpcError | null }) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin: RpcAdmin = {
    rpc(name, args) {
      calls.push({ name, args });
      return Promise.resolve(result);
    },
  };
  return { admin, calls };
}

const MUTATION = '10000000-0000-4000-8000-000000000001';
const ARGS = {
  dish_name: 'Tomato soup',
  serving_count: 4,
  total_minutes: 30,
  ingredient_list: [{ id: 'i1', name: 'Tomato', quantity: 2, unit: 'piece', estimated: false }],
  step_list: [{ id: 's1', text: 'Simmer the soup.' }],
  source: 'https://example.test/soup',
  photo: null,
};
const DRAFT = { name: 'Tomato soup', servings: 4, minutes: 30 };

Deno.test('mutationId parsing accepts an absent key or a UUID and rejects malformed values', () => {
  assertEquals(parseImportMutationId(undefined), { ok: true, mutationId: null }, 'absent');
  assertEquals(parseImportMutationId(null), { ok: true, mutationId: null }, 'null');
  assertEquals(parseImportMutationId(''), { ok: true, mutationId: null }, 'blank absent');
  assertEquals(
    parseImportMutationId(' 10000000-0000-4000-8000-00000000000A '),
    { ok: true, mutationId: '10000000-0000-4000-8000-00000000000a' },
    'trimmed and lower-cased UUID',
  );
  assertEquals(parseImportMutationId('not-a-uuid').ok, false, 'non-UUID string rejected');
  assertEquals(parseImportMutationId(42).ok, false, 'non-string rejected');
});

Deno.test('replay lookup uses the service-only RPC only when a mutation is present', async () => {
  const untouched = fakeAdmin({ data: null, error: null });
  const none = await findImportReplay(untouched.admin, 'actor', 'home', null);
  assertEquals(none, { replay: null, error: null }, 'no mutation skips lookup');
  assertEquals(untouched.calls, [], 'no RPC without mutation');

  const replay = fakeAdmin({
    data: { dishId: 'dish-1', draft: DRAFT },
    error: null,
  });
  const found = await findImportReplay(replay.admin, 'actor', 'home', MUTATION);
  assertEquals(found, { replay: { dishId: 'dish-1', draft: DRAFT }, error: null }, 'replay');
  assertEquals(replay.calls, [{
    name: 'find_recipe_import',
    args: { actor: 'actor', household: 'home', mutation_id: MUTATION },
  }], 'lookup args');

  const missing = fakeAdmin({ data: null, error: null });
  assertEquals(
    await findImportReplay(missing.admin, 'actor', 'home', MUTATION),
    { replay: null, error: null },
    'unknown mutation has no replay',
  );

  const failure = { code: 'XX000', message: 'lookup failed' };
  const failed = fakeAdmin({ data: null, error: failure });
  assertEquals(
    await findImportReplay(failed.admin, 'actor', 'home', MUTATION),
    { replay: null, error: failure },
    'lookup error propagates',
  );

  const malformed = fakeAdmin({ data: { draft: DRAFT }, error: null });
  const invalid = await findImportReplay(malformed.admin, 'actor', 'home', MUTATION);
  assertEquals(invalid.replay, null, 'no replay on invalid response');
  assertEquals(invalid.error?.code, 'invalid_response', 'invalid lookup response error');
});

Deno.test('saving imports uses create_recipe without a mutation and create_recipe_import with one', async () => {
  const plain = fakeAdmin({ data: 'dish-plain', error: null });
  const savedPlain = await saveImportedRecipe(plain.admin, {
    actor: 'actor',
    household: 'home',
    mutationId: null,
    args: ARGS,
    draft: DRAFT,
  });
  assertEquals(savedPlain, { dishId: 'dish-plain', error: null }, 'plain saved');
  assertEquals(plain.calls, [{
    name: 'create_recipe',
    args: { actor: 'actor', household: 'home', ...ARGS },
  }], 'plain import args unchanged');

  const idempotent = fakeAdmin({ data: 'dish-once', error: null });
  const savedOnce = await saveImportedRecipe(idempotent.admin, {
    actor: 'actor',
    household: 'home',
    mutationId: MUTATION,
    args: ARGS,
    draft: DRAFT,
  });
  assertEquals(savedOnce, { dishId: 'dish-once', error: null }, 'idempotent saved');
  assertEquals(idempotent.calls, [{
    name: 'create_recipe_import',
    args: {
      actor: 'actor',
      household: 'home',
      ...ARGS,
      mutation_id: MUTATION,
      draft: DRAFT,
    },
  }], 'idempotent import carries mutation and draft');

  const error = { code: '22023', message: 'Invalid recipe ingredients.' };
  const failed = fakeAdmin({ data: null, error });
  assertEquals(
    await saveImportedRecipe(failed.admin, {
      actor: 'actor',
      household: 'home',
      mutationId: MUTATION,
      args: ARGS,
      draft: DRAFT,
    }),
    { dishId: null, error },
    'save error propagates',
  );

  const malformed = fakeAdmin({ data: null, error: null });
  const invalid = await saveImportedRecipe(malformed.admin, {
    actor: 'actor',
    household: 'home',
    mutationId: null,
    args: ARGS,
    draft: DRAFT,
  });
  assert(invalid.dishId === null && invalid.error?.code === 'invalid_response', 'no dish id fails');
});
