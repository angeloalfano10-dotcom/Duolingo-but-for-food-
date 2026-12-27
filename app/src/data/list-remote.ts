import type { ListItem } from '../../../packages/shared/src/types.ts';
import { SyncFailure } from './offline.ts';
import { normalizeListItemInput, parseListItemAmount, type AddListItemInput } from './list-input.ts';
import type { VersionedItem } from './offline.ts';
import { remoteFailure, remoteRequest } from './transport.ts';
import type { RemoteResponse } from './transport.ts';

interface ListTransport {
  household: string;
  rpc(name: string, args: Record<string, unknown>): Promise<RemoteResponse>;
  /** Reads `id` and `version` from `shopping_list_items` for this household. */
  snapshot?: boolean;
  versions(household: string): Promise<RemoteResponse>;
}

function parseVersion(value: unknown): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1) {
    return String(value);
  }
  if (typeof value === 'string' && /^[1-9][0-9]*$/.test(value)) return value;
  return null;
}

function parseRevision(revision: string): number {
  const version = parseVersion(revision);
  if (version === null) {
    throw new SyncFailure('rejected', 'This list item has no valid revision.');
  }
  return Number(version);
}

function asListItem(raw: unknown): ListItem {
  if (!raw || typeof raw !== 'object') {
    throw new SyncFailure('retry', 'The shopping list could not be read.');
  }
  const value = raw as Record<string, unknown>;
  if (
    typeof value.id !== 'string' || value.id.length === 0
    || typeof value.name !== 'string' || value.name.trim().length === 0
    || typeof value.amount !== 'string'
    || typeof value.aisle !== 'string'
    || !Array.isArray(value.forDishes)
    || !value.forDishes.every((dish) => typeof dish === 'string')
    || typeof value.probablyHave !== 'boolean'
    || typeof value.ticked !== 'boolean'
    || (value.tickedByName !== undefined && value.tickedByName !== null
      && (typeof value.tickedByName !== 'string' || value.tickedByName.trim().length === 0))
  ) {
    throw new SyncFailure('retry', 'The shopping list could not be read.');
  }
  const item: ListItem = {
    id: value.id,
    name: value.name,
    amount: value.amount,
    aisle: value.aisle,
    forDishes: [...value.forDishes] as string[],
    probablyHave: value.probablyHave,
    ticked: value.ticked,
  };
  if (typeof value.tickedByName === 'string') item.tickedByName = value.tickedByName;
  return item;
}

function readRevisions(data: unknown[]): Map<string, string> {
  const revisions = new Map<string, string>();
  for (const row of data) {
    if (!row || typeof row !== 'object') {
      throw new SyncFailure('retry', 'The shopping list revisions could not be read.');
    }
    const value = row as Record<string, unknown>;
    const revision = parseVersion(value.version);
    if (typeof value.id !== 'string' || value.id.length === 0 || revision === null) {
      throw new SyncFailure('retry', 'The shopping list revisions could not be read.');
    }
    revisions.set(value.id, revision);
  }
  return revisions;
}

/**
 * C8 shopping-list transport: reads the shared ListItem rows plus their item revisions from
 * `shopping_list_items`, and sends ticks through `tick_shopping_item` with the revision and
 * durable mutation ID. Implements the `list`/`tick` half of `offlineData`'s remote contract.
 * Smart grocery additions, undos and manual amount edits use the same household lock and
 * mutation-id idempotency.
 */
export function listRemote({ household, rpc, versions, snapshot }: ListTransport) {
  async function list(targetItem?: string): Promise<VersionedItem[]> {
    if (snapshot) {
      const response = await remoteRequest(() => rpc('get_shopping_list_snapshot', {
        household, ...(targetItem ? { target_item: targetItem } : {}),
      }));
      if (response.error) throw remoteFailure(response.error);
      if (!Array.isArray(response.data)) throw new SyncFailure('retry', 'The shopping list could not be read.');
      const revisions = readRevisions(response.data);
      return response.data.map((raw) => {
        const item = asListItem(raw);
        return { item, revision: revisions.get(item.id)! };
      });
    }

    const listResponse = await remoteRequest(() => rpc('get_shopping_list', { household }));
    if (listResponse.error) throw remoteFailure(listResponse.error);
    if (!Array.isArray(listResponse.data)) {
      throw new SyncFailure('retry', 'The shopping list could not be read.');
    }
    if (listResponse.data.length === 0) return [];

    const versionResponse = await remoteRequest(() => versions(household));
    if (versionResponse.error) throw remoteFailure(versionResponse.error);
    if (!Array.isArray(versionResponse.data)) {
      throw new SyncFailure('retry', 'The shopping list revisions could not be read.');
    }
    const revisions = readRevisions(versionResponse.data);

    return listResponse.data.map((raw) => {
      const item = asListItem(raw);
      const revision = revisions.get(item.id);
      if (!revision) {
        throw new SyncFailure('retry', 'The shopping list revisions could not be read.');
      }
      return { item, revision };
    });
  }

  async function tick(
    item: string,
    ticked: boolean,
    expectedRevision: string,
    mutationId: string,
  ): Promise<VersionedItem> {
    const expected = parseRevision(expectedRevision);
    if (typeof item !== 'string' || item.length === 0) {
      throw new SyncFailure('rejected', 'This list item is unavailable.');
    }
    const response = await remoteRequest(() => rpc('tick_shopping_item', {
      item,
      ticked,
      expected_version: expected,
      mutation_id: mutationId,
    }));
    if (response.error) throw remoteFailure(response.error);
    if (parseVersion(response.data) === null) {
      throw new SyncFailure('retry', 'The shopping item update could not be confirmed.');
    }

    const updated = (await list(item)).find((entry) => entry.item.id === item);
    if (!updated) {
      throw new SyncFailure('retry', 'The updated shopping item could not be confirmed.');
    }
    return updated;
  }

  async function add(input: AddListItemInput, mutationId: string): Promise<VersionedItem> {
    const clean = normalizeListItemInput(input);
    const amount = parseListItemAmount(clean.amount);
    const response = await remoteRequest(() => rpc('add_shopping_list_item', {
      household,
      item_name: clean.name,
      quantity: amount.quantity,
      unit: amount.unit,
      estimated: amount.estimated,
      probably_have: clean.probablyHave === true,
      mutation_id: mutationId,
    }));
    if (response.error) throw remoteFailure(response.error);
    if (typeof response.data !== 'string' || response.data === '') {
      throw new SyncFailure('retry', 'The added item could not be confirmed.');
    }
    const added = (await list(response.data)).find(({ item }) => item.id === response.data);
    if (!added) throw new SyncFailure('retry', 'The added item could not be confirmed.');
    return added;
  }

  async function readItem(item: string): Promise<VersionedItem | null> {
    const entries = await list(item);
    return entries.find((entry) => entry.item.id === item) ?? null;
  }

  async function addItem(
    input: {
      name: string;
      quantity: number | null;
      unit: string;
      estimated: boolean;
      probablyHave: boolean;
      aisle?: string;
      matchNames?: string[];
    },
    mutationId: string,
  ): Promise<VersionedItem> {
    if (typeof input?.name !== 'string' || input.name.trim() === '') {
      throw new SyncFailure('rejected', 'Item name cannot be empty.');
    }
    const response = await remoteRequest(() => rpc('add_shopping_list_item', {
      household,
      item_name: input.name.trim(),
      quantity: input.quantity,
      unit: input.unit,
      estimated: input.estimated === true,
      probably_have: input.probablyHave === true,
      mutation_id: mutationId,
      item_aisle: input.aisle ?? null,
      match_names: input.matchNames && input.matchNames.length > 0 ? input.matchNames : null,
    }));
    if (response.error) throw remoteFailure(response.error);
    const itemId = typeof response.data === 'string' && response.data.trim() !== ''
      ? response.data
      : null;
    if (!itemId) {
      throw new SyncFailure('retry', 'The shopping item could not be confirmed.');
    }
    const updated = await readItem(itemId);
    if (!updated) {
      throw new SyncFailure('retry', 'The shopping item could not be confirmed.');
    }
    return updated;
  }

  async function undoAdd(
    itemId: string,
    mutationId: string,
    restoreTicked: boolean,
  ): Promise<VersionedItem | null> {
    if (typeof itemId !== 'string' || itemId.length === 0) {
      throw new SyncFailure('rejected', 'This list item is unavailable.');
    }
    const response = await remoteRequest(() => rpc('undo_shopping_list_add', {
      household,
      item: itemId,
      mutation_id: mutationId,
      restore_ticked: restoreTicked === true,
    }));
    if (response.error) throw remoteFailure(response.error);
    return await readItem(itemId);
  }

  async function setAmount(
    itemId: string,
    quantity: number | null,
    unit: string,
    estimated: boolean,
    mutationId: string,
  ): Promise<VersionedItem> {
    if (typeof itemId !== 'string' || itemId.length === 0) {
      throw new SyncFailure('rejected', 'This list item is unavailable.');
    }
    const response = await remoteRequest(() => rpc('set_shopping_list_item_amount', {
      household,
      item: itemId,
      quantity,
      unit,
      estimated: estimated === true,
      mutation_id: mutationId,
    }));
    if (response.error) throw remoteFailure(response.error);
    const updated = await readItem(itemId);
    if (!updated) {
      throw new SyncFailure('retry', 'The shopping item update could not be confirmed.');
    }
    return updated;
  }

  return { list, tick, add, addItem, undoAdd, setAmount };
}
