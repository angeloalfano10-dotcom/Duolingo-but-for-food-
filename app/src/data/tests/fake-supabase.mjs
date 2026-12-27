// In-memory Supabase test double matching the structural DataClient contract and the real
// RPC/table/function shapes used by app/src/data. Tests assert exact backend arguments.

export function functionError(status, body) {
  return {
    name: 'FunctionsHttpError',
    message: 'Edge Function returned a non-2xx status code',
    status,
    context: {
      status,
      json: async () => body,
    },
  };
}

function project(row, columns) {
  if (!columns || columns.trim() === '*' || columns.trim() === '') return { ...row };
  const result = {};
  for (const column of columns.split(',').map((part) => part.trim()).filter(Boolean)) {
    if (column in row) result[column] = row[column];
  }
  return result;
}

function createQuery(state, table) {
  const filters = [];
  let columns = '*';
  let orders = [];
  let operation = 'select';
  let single = null;

  function matches(row) {
    return filters.every((filter) => {
      if (filter.kind === 'eq') return row[filter.column] === filter.value;
      if (filter.kind === 'in') return Array.isArray(filter.values) && filter.values.includes(row[filter.column]);
      return true;
    });
  }

  async function run() {
    if (state.tableErrors[table]) return { data: null, error: { ...state.tableErrors[table] } };
    const rows = state.tables[table] ?? [];
    const selected = rows.filter(matches);
    if (operation === 'delete') {
      const remaining = rows.filter((row) => !matches(row));
      state.tables[table] = remaining;
      return { data: selected.map((row) => project(row, columns === '*' ? '*' : 'id')), error: null };
    }
    const sorted = [...selected];
    for (const [column, options] of [...orders].reverse()) {
      const ascending = options?.ascending !== false;
      sorted.sort((a, b) => {
        const av = a[column];
        const bv = b[column];
        if (av === bv) return 0;
        return (av < bv ? -1 : 1) * (ascending ? 1 : -1);
      });
    }
    const projected = sorted.map((row) => project(row, columns));
    if (single === 'maybe') return { data: projected[0] ?? null, error: null };
    if (single === 'single') {
      if (projected.length !== 1) {
        return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', status: 406 } };
      }
      return { data: projected[0], error: null };
    }
    return { data: projected, error: null };
  }

  const builder = {
    select(value) {
      columns = value ?? '*';
      return builder;
    },
    eq(column, value) {
      filters.push({ kind: 'eq', column, value });
      return builder;
    },
    in(column, values) {
      filters.push({ kind: 'in', column, values: [...values] });
      return builder;
    },
    order(column, options) {
      orders.push([column, options]);
      return builder;
    },
    maybeSingle() {
      single = 'maybe';
      return run();
    },
    single() {
      single = 'single';
      return run();
    },
    delete() {
      operation = 'delete';
      return builder;
    },
    then(resolve, reject) {
      return run().then(resolve, reject);
    },
  };
  return builder;
}

export function createFakeSupabase(options = {}) {
  const calls = { rpc: [], functions: [], queries: [], storage: [], auth: [], channels: [] };
  const state = {
    tables: {
      households: options.households ?? [],
      household_members: options.householdMembers ?? [],
      people: options.people ?? [],
      dishes: options.dishes ?? [],
      recipe_versions: options.recipeVersions ?? [],
      cooks: options.cooks ?? [],
      shopping_list_items: options.shoppingListItems ?? [],
      ...(options.tables ?? {}),
    },
    rpcHandlers: { ...(options.rpc ?? {}) },
    functionHandlers: { ...(options.functions ?? {}) },
    tableErrors: { ...(options.tableErrors ?? {}) },
    photoUrls: new Map(Object.entries(options.photoUrls ?? {})),
    session: options.session ?? null,
    authHandlers: { ...(options.auth ?? {}) },
    channelCallback: null,
    channelUnsubscribed: false,
  };

  const client = {
    async rpc(name, args) {
      calls.rpc.push({ name, args });
      const handler = state.rpcHandlers[name];
      if (!handler) {
        return {
          data: null,
          error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache`, status: 404 },
        };
      }
      return await handler(args ?? {}, state);
    },
    from(table) {
      const builder = createQuery(state, table);
      const original = builder.select;
      builder.select = (columns) => {
        calls.queries.push({ table, columns });
        return original(columns);
      };
      return builder;
    },
    storage: {
      from(bucket) {
        return {
          async createSignedUrl(path, expiresIn) {
            calls.storage.push({ bucket, action: 'createSignedUrl', path, expiresIn });
            const url = state.photoUrls.get(path);
            if (!url) return { data: null, error: { message: 'Object not found', status: 404 } };
            return { data: { signedUrl: url }, error: null };
          },
          async createSignedUrls(paths, expiresIn) {
            calls.storage.push({ bucket, action: 'createSignedUrls', paths: [...paths], expiresIn });
            return {
              data: paths.map((path) => ({
                path,
                signedUrl: state.photoUrls.get(path) ?? null,
                error: state.photoUrls.has(path) ? null : 'Object not found',
              })),
              error: null,
            };
          },
        };
      },
    },
    functions: {
      async invoke(name, options = {}) {
        const { body, headers } = options;
        calls.functions.push(headers ? { name, body, headers } : { name, body });
        const handler = state.functionHandlers[name];
        if (!handler) {
          return { data: null, error: functionError(404, { error: 'not_found', message: 'Function not found.' }) };
        }
        try {
          const result = await handler(body, state);
          if (result && result.__error) return { data: null, error: result.__error };
          return { data: result, error: null };
        } catch (error) {
          if (error && error.__functionsError) {
            return { data: null, error: error.__functionsError };
          }
          throw error;
        }
      },
    },
    auth: {
      async getSession() {
        calls.auth.push({ action: 'getSession' });
        return { data: { session: state.session }, error: null };
      },
      async signInWithIdToken(credentials) {
        calls.auth.push({ action: 'signInWithIdToken', credentials });
        if (state.authHandlers.signInWithIdToken) return await state.authHandlers.signInWithIdToken(credentials);
        state.session = { access_token: 'token', user: { id: 'user-1', email: 'owner@example.test' } };
        return { data: { session: state.session, user: state.session.user }, error: null };
      },
      async signInAnonymously() {
        calls.auth.push({ action: 'signInAnonymously' });
        if (state.authHandlers.signInAnonymously) return await state.authHandlers.signInAnonymously();
        state.session = { access_token: 'anon-token', user: { id: 'user-anon', is_anonymous: true } };
        return { data: { session: state.session, user: state.session.user }, error: null };
      },
      async signInWithOtp(credentials) {
        calls.auth.push({ action: 'signInWithOtp', credentials });
        if (state.authHandlers.signInWithOtp) return await state.authHandlers.signInWithOtp(credentials);
        return { data: {}, error: null };
      },
      async exchangeCodeForSession(code) {
        calls.auth.push({ action: 'exchangeCodeForSession', code });
        if (state.authHandlers.exchangeCodeForSession) return await state.authHandlers.exchangeCodeForSession(code);
        state.session = { access_token: 'exchanged', user: { id: 'user-1', email: 'owner@example.test' } };
        return { data: { session: state.session }, error: null };
      },
      async setSession(tokens) {
        calls.auth.push({ action: 'setSession', tokens });
        if (state.authHandlers.setSession) return await state.authHandlers.setSession(tokens);
        return { data: { session: state.session }, error: null };
      },
      async refreshSession() {
        calls.auth.push({ action: 'refreshSession' });
        if (state.authHandlers.refreshSession) return await state.authHandlers.refreshSession();
        return { data: { session: state.session, user: state.session?.user ?? null }, error: null };
      },
      async linkIdentity(credentials) {
        calls.auth.push({ action: 'linkIdentity', credentials });
        if (state.authHandlers.linkIdentity) return await state.authHandlers.linkIdentity(credentials);
        if (state.session?.user) state.session = {
          ...state.session,
          user: { ...state.session.user, is_anonymous: false },
        };
        return { data: { session: state.session, user: state.session?.user ?? null }, error: null };
      },
      async updateUser(attributes, options) {
        calls.auth.push({ action: 'updateUser', attributes, options });
        if (state.authHandlers.updateUser) return await state.authHandlers.updateUser(attributes, options);
        if (state.session?.user) state.session = {
          ...state.session,
          user: { ...state.session.user, ...attributes, is_anonymous: false, email_confirmed_at: new Date().toISOString() },
        };
        return { data: { user: state.session?.user ?? null }, error: null };
      },
      async verifyOtp(params) {
        calls.auth.push({ action: 'verifyOtp', params });
        if (state.authHandlers.verifyOtp) return await state.authHandlers.verifyOtp(params);
        if (state.session?.user) state.session = {
          ...state.session,
          user: { ...state.session.user, email: params.email ?? state.session.user.email, is_anonymous: false },
        };
        return { data: { session: state.session, user: state.session?.user ?? null }, error: null };
      },
      async signOut(options) {
        calls.auth.push({ action: 'signOut', options });
        if (state.authHandlers.signOut) {
          const result = await state.authHandlers.signOut(options, state);
          if (!result?.error) state.session = null;
          return result;
        }
        state.session = null;
        return { error: null };
      },
      startAutoRefresh() {
        calls.auth.push({ action: 'startAutoRefresh' });
      },
      stopAutoRefresh() {
        calls.auth.push({ action: 'stopAutoRefresh' });
      },
      onAuthStateChange(callback) {
        state.authCallback = callback;
        return { data: { subscription: { unsubscribe() { state.authUnsubscribed = true; } } } };
      },
    },
    channel(name) {
      const entry = { name, calls: [], subscribed: false };
      calls.channels.push(entry);
      const builder = {
        on(type, filter, callback) {
          entry.calls.push({ type, filter });
          state.channelCallback = callback;
          return builder;
        },
        subscribe() {
          entry.subscribed = true;
          return {
            unsubscribe: async () => {
              state.channelUnsubscribed = true;
            },
          };
        },
      };
      return builder;
    },
  };

  return {
    client,
    state,
    calls,
    triggerRealtime() {
      state.channelCallback?.();
    },
  };
}
