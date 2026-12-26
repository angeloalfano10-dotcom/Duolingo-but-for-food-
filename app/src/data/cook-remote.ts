import type { SaveCookInput } from '../../../packages/shared/src/types.ts';
import { SyncFailure } from './offline.ts';
import { remoteFailure, remoteRequest } from './transport.ts';
import type { RemoteError } from './transport.ts';

interface CookTransport {
  household: string;
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error?: RemoteError }>;
  photoKey(uri: string, mutationId: string): Promise<string>;
}

export function cookRemote({ household, rpc, photoKey }: CookTransport) {
  return async (cook: SaveCookInput, mutationId: string): Promise<string> => {
    return remoteRequest(async () => {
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
      if (error) throw remoteFailure(error);
      if (typeof data !== 'string') throw new SyncFailure('retry', 'This cook could not be confirmed.');
      return data;
    });
  };
}
