// Household discovery, first-run initialization and invitation RPCs.
// RLS limits reads to households the signed-in user belongs to; the app still passes the
// explicit active household UUID to every household-scoped operation.

import { DataError, fromRemoteError, invalidResponse } from './errors.ts';
import { type DataClient, rpcOrThrow } from './supabase-client.ts';

export interface Household {
  id: string;
  name: string;
  role: 'owner' | 'member';
}

export interface HouseholdService {
  list(): Promise<Household[]>;
  create(name: string): Promise<string>;
  ensure(name?: string): Promise<Household>;
  createInvite(householdId: string, email: string): Promise<string>;
  acceptInvite(inviteId: string): Promise<string>;
  revokeInvite(householdId: string, inviteId: string): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw invalidResponse(label, new Error('expected a UUID'));
  }
  return value;
}

export function createHouseholdService(client: DataClient, actorId: string): HouseholdService {
  async function list(): Promise<Household[]> {
    const households = await client
      .from('households')
      .select('id, name, created_at')
      .order('created_at', { ascending: true });
    if (households?.error) throw fromRemoteError(households.error, 'Could not load households.');
    if (!Array.isArray(households?.data)) throw invalidResponse('household list', new Error('expected an array'));

    const memberships = await client
      .from('household_members')
      .select('household_id, role')
      .eq('user_id', actorId);
    if (memberships?.error) throw fromRemoteError(memberships.error, 'Could not load household memberships.');
    const roles = new Map<string, 'owner' | 'member'>();
    if (Array.isArray(memberships?.data)) {
      for (const row of memberships.data) {
        if (row && typeof row.household_id === 'string') {
          roles.set(row.household_id, row.role === 'owner' ? 'owner' : 'member');
        }
      }
    }

    const out: Household[] = [];
    for (const row of households.data) {
      if (!row || typeof row.id !== 'string' || typeof row.name !== 'string') {
        throw invalidResponse('household', new Error('missing id or name'));
      }
      const role = roles.get(row.id);
      if (!role) continue; // should not happen under RLS; never expose a non-member household
      out.push({ id: row.id, name: row.name, role });
    }
    return out;
  }

  async function create(name: string): Promise<string> {
    const clean = name.trim();
    if (clean === '') throw new DataError('invalid_input', 'Give the household a name.');
    const id = await rpcOrThrow<unknown>(client, 'create_household', { household_name: clean });
    return requireUuid(id, 'create_household reply');
  }

  return {
    list,
    create,

    async ensure(name = 'Home') {
      const existing = await list();
      if (existing.length > 0) {
        return existing.find((household) => household.role === 'owner') ?? existing[0]!;
      }
      const clean = name.trim() === '' ? 'Home' : name.trim();
      const id = await create(clean);
      return { id, name: clean, role: 'owner' };
    },

    async createInvite(householdId, email) {
      const clean = email.trim().toLowerCase();
      if (clean === '' || !clean.includes('@')) {
        throw new DataError('invalid_input', 'Enter the email address to invite.');
      }
      const id = await rpcOrThrow<unknown>(client, 'create_household_invite', {
        household: requireUuid(householdId, 'household id'),
        invite_email: clean,
      });
      return requireUuid(id, 'create_household_invite reply');
    },

    async acceptInvite(inviteId) {
      const id = await rpcOrThrow<unknown>(client, 'accept_household_invite', {
        invite: requireUuid(inviteId, 'invite id'),
      });
      return requireUuid(id, 'accept_household_invite reply');
    },

    async revokeInvite(householdId, inviteId) {
      await rpcOrThrow<unknown>(client, 'revoke_household_invite', {
        household: requireUuid(householdId, 'household id'),
        invite: requireUuid(inviteId, 'invite id'),
      });
    },
  };
}
