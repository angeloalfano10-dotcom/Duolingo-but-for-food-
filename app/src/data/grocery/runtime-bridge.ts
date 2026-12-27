// Narrow production integration path for Angelo's frontend wiring.
//
// The current revamped screens use the local ButterthumbProvider store. Once the app creates a
// DataService (app/src/data/README.md), call `setGroceryDataService(data)` once after sign-in
// (and pass its GroceryListPort into ShoppingScreen, or read it with getGroceryListPort()).
// The shopping screen then reads/writes the real C8 backend list through DataService, including
// optimistic/offline queueing from C9's journal and the shared Realtime channel.

import type { ListItem } from '../../../../packages/shared/src/types.ts';
import type { DataService } from '../data-service.ts';
import { combineAmountText, formatShoppingQuantity } from './quantity.ts';
import type { Aisle, ShoppingUnit } from './types.ts';

export interface GroceryPortAddRequest {
  name: string;
  quantity: number | null;
  unit: ShoppingUnit;
  aisle: Aisle;
  matchNames: string[];
  existing: ListItem | null;
  estimated?: boolean;
}

export interface GroceryPortAddResult {
  itemId: string;
  mutationId: string;
  item: ListItem;
  optimistic: ListItem;
  previous: ListItem | null;
}

export interface SmartGroceryListPort {
  kind: 'data-service';
  list(): Promise<ListItem[]>;
  subscribe(listener: () => void): () => void;
  addItem(request: GroceryPortAddRequest): Promise<GroceryPortAddResult>;
  undoItemAdd(input: {
    itemId: string;
    addMutationId: string;
    restoreTicked: boolean;
    optimistic: ListItem | null;
  }): Promise<void>;
  setItemAmount(input: {
    itemId: string;
    quantity: number | null;
    unit: ShoppingUnit;
    optimistic: ListItem;
  }): Promise<void>;
  tickItem(itemId: string, ticked: boolean): Promise<void>;
  addDishToList(dishId: string): Promise<void>;
}

export function createDataServiceGroceryPort(data: DataService): SmartGroceryListPort {
  return {
    kind: 'data-service',
    async list() {
      return await data.api.list();
    },
    subscribe(listener) {
      return data.subscribeList(listener);
    },
    async addItem(request) {
      const existing = request.existing;
      const previous = existing ? { ...existing } : null;
      let optimistic: ListItem;
      if (existing) {
        const merged = request.quantity !== null
          ? combineAmountText(existing.amount, request.quantity, request.unit)
          : undefined;
        optimistic = {
          ...existing,
          amount: merged ?? existing.amount,
          ticked: false,
        };
        delete optimistic.tickedByName;
      } else {
        optimistic = {
          id: '',
          name: request.name,
          amount: request.quantity !== null
            ? formatShoppingQuantity(request.quantity, request.unit)
            : '',
          aisle: request.aisle,
          forDishes: [],
          probablyHave: false,
          ticked: false,
        };
      }
      const { item, mutationId } = await data.addGroceryItem({
        name: existing?.name ?? request.name,
        quantity: request.quantity,
        unit: request.unit,
        estimated: request.estimated === true || request.quantity === null,
        probablyHave: false,
        aisle: request.aisle,
        matchNames: request.matchNames,
        optimistic: optimistic.id
          ? optimistic
          : {
            name: optimistic.name,
            amount: optimistic.amount,
            aisle: optimistic.aisle,
            forDishes: optimistic.forDishes,
            probablyHave: optimistic.probablyHave,
            ticked: optimistic.ticked,
          },
        ...(existing ? { targetId: existing.id } : {}),
      });
      return {
        itemId: item.id,
        mutationId,
        item,
        optimistic: { ...optimistic, id: item.id },
        previous,
      };
    },
    async undoItemAdd(input) {
      await data.undoGroceryItemAdd({
        itemId: input.itemId,
        addMutationId: input.addMutationId,
        restoreTicked: input.restoreTicked,
        optimistic: input.optimistic,
      });
    },
    async setItemAmount(input) {
      await data.setGroceryItemAmount({
        itemId: input.itemId,
        quantity: input.quantity,
        unit: input.unit,
        estimated: false,
        optimistic: input.optimistic,
      });
    },
    async tickItem(itemId, ticked) {
      await data.api.tickItem(itemId, ticked);
    },
    async addDishToList(dishId) {
      await data.api.addDishToList(dishId);
    },
  };
}

let activePort: SmartGroceryListPort | null = null;
let activeDataService: DataService | null = null;

/** Call after createDataService (and after household/account switches); null clears the port. */
export function setGroceryDataService(data: DataService | null): SmartGroceryListPort | null {
  activeDataService = data;
  activePort = data ? createDataServiceGroceryPort(data) : null;
  return activePort;
}

export function getGroceryListPort(): SmartGroceryListPort | null {
  return activePort;
}

export function getGroceryDataService(): DataService | null {
  return activeDataService;
}
