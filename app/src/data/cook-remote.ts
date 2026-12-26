import type { SaveCookInput } from '../../../packages/shared/src/types.ts';
import { SyncFailure } from './offline.ts';

interface CookTransport {
  household: string;
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error?: { code?: string; message: string; status?: number } }>;
  photoKey(uri: string, mutationId: string): Promise<string>;
}

export function cookRemote({ household, rpc, photoKey }: CookTransport) {
  return async (cook: SaveCookInput, mutationId: string): Promise<string> => {
    const photo = cook.photoUrl ? await photoKey(cook.photoUrl, mutationId) : null;
    const { data, error } = await rpc('save_recipe_cook', {
      household,
      cook_title: cook.title,
      cook_time: cook.cookedAt,
      dish: cook.dishId ?? null,
      version: cook.versionId ?? null,
      photo,
      notes: cook.feedback ?? null,
      eaters: cook.eaterIds,
      mutation_id: mutationId,
    });
    if (error) {
      const conflict = error.code === '23505' || error.code === '40001';
      const retry = !error.code || error.status === 429 || (error.status ?? 0) >= 500;
      throw new SyncFailure(conflict ? 'conflict' : retry ? 'retry' : 'rejected', error.message);
    }
    if (typeof data !== 'string') throw new SyncFailure('retry', 'This cook could not be confirmed.');
    return data;
  };
}
