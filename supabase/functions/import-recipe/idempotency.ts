// C5 import idempotency helpers for the import-recipe Edge Function.
// Kept dependency-free so the request parsing, replay lookup and save RPC boundary can be
// tested with `deno test` without a database.

import type { RpcAdmin, RpcError } from './metering.ts';

export const IMPORT_MUTATION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MutationIdResult =
  | { ok: true; mutationId: string | null }
  | { ok: false; message: string };

export function parseImportMutationId(value: unknown): MutationIdResult {
  if (value === undefined || value === null || value === '') {
    return { ok: true, mutationId: null };
  }
  if (typeof value !== 'string' || !IMPORT_MUTATION_ID.test(value.trim())) {
    return { ok: false, message: 'mutationId must be a UUID.' };
  }
  return { ok: true, mutationId: value.trim().toLowerCase() };
}

export interface ImportReplay {
  dishId: string;
  draft: unknown;
}

export interface ReplayResult {
  replay: ImportReplay | null;
  error: RpcError | null;
}

export async function findImportReplay(
  admin: RpcAdmin,
  actor: string,
  household: string,
  mutationId: string | null,
): Promise<ReplayResult> {
  if (mutationId === null) return { replay: null, error: null };
  const { data, error } = await admin.rpc('find_recipe_import', {
    actor,
    household,
    mutation_id: mutationId,
  });
  if (error) return { replay: null, error };
  if (data === null || data === undefined) return { replay: null, error: null };
  if (typeof data !== 'object' || Array.isArray(data)) {
    return {
      replay: null,
      error: { code: 'invalid_response', message: 'Import lookup returned an unexpected reply.' },
    };
  }
  const record = data as { dishId?: unknown; draft?: unknown };
  if (typeof record.dishId !== 'string' || record.dishId === '') {
    return {
      replay: null,
      error: { code: 'invalid_response', message: 'Import lookup returned no dish id.' },
    };
  }
  return { replay: { dishId: record.dishId, draft: record.draft ?? null }, error: null };
}

export interface ImportRecipeArgs {
  dish_name: string;
  serving_count: number;
  total_minutes: number;
  ingredient_list: unknown;
  step_list: unknown;
  source: string | null;
  photo: string | null;
}

export interface SaveImportInput {
  actor: string;
  household: string;
  mutationId: string | null;
  args: ImportRecipeArgs;
  draft: unknown;
}

export interface SaveImportResult {
  dishId: string | null;
  error: RpcError | null;
}

export async function saveImportedRecipe(
  admin: RpcAdmin,
  input: SaveImportInput,
): Promise<SaveImportResult> {
  const args: Record<string, unknown> = {
    actor: input.actor,
    household: input.household,
    ...input.args,
  };
  if (input.mutationId !== null) {
    args.mutation_id = input.mutationId;
    args.draft = input.draft;
  }
  const { data, error } = await admin.rpc(
    input.mutationId === null ? 'create_recipe' : 'create_recipe_import',
    args,
  );
  if (error) return { dishId: null, error };
  if (typeof data !== 'string' || data === '') {
    return {
      dishId: null,
      error: { code: 'invalid_response', message: 'Import save returned no dish id.' },
    };
  }
  return { dishId: data, error: null };
}
