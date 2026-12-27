import type * as Shared from '../../../packages/shared/src/types.ts';
import type { Dish, Person, Proposal, ShoppingItem, Version } from './types.ts';

export function toDish(dish: Shared.Dish, minutes: number, lists: string[] = []): Dish {
  return { ...dish, minutes, tags: [], dishlistIds: lists,
    effort: minutes <= 25 ? 'easy' : minutes <= 45 ? 'medium' : 'project' };
}
export function toVersion(version: Shared.Version): Version { return version; }
export function toPerson(person: Shared.Person, active: boolean): Person {
  return { ...person, isActiveTonight: active };
}
export function toListItem(item: Shared.ListItem, dishes: Dish[]): ShoppingItem {
  const linked = dishes.find(dish => item.forDishes.includes(dish.id));
  return { id: item.id, name: item.name, quantity: null, unit: 'piece',
    amount: item.amount, amountText: item.amount, aisle: item.aisle, checked: item.ticked,
    probablyHave: item.probablyHave, fromDishId: linked?.id, fromDishName: linked?.name,
    tickedByName: item.ticked ? item.tickedByName : undefined };
}
export function toProposal(proposal: Shared.Proposal): Proposal {
  return { ...proposal, changes: proposal.changes.map(change => ({
    ...change, label: change.field === 'text' ? String(change.to) : `${change.from ?? '—'} → ${change.to}`,
  })) };
}
export function toSharedPerson({ name, allergies, dislikes, loves }: Omit<Person, 'id'>): Shared.SavePersonInput {
  return { name, allergies, dislikes, loves };
}
export function recentCalendarMonths(now = new Date()): string[] {
  const month = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2, '0')}`;
  return [month(now), month(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()-1, 1)))];
}
