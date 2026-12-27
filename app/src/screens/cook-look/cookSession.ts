import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Appliance } from '@/core';
import type { CookTimer } from './types';
import { parseCookSession, type SavedCookSession } from './cookSessionData';

export { cookSessionKey, type SavedCookSession } from './cookSessionData';

export interface CookSessionSnapshot {
  versionId: string;
  stepIndex: number;
  checkedIngredientIds: Record<string, boolean>;
  usingAltByStep: Record<string, Appliance | null>;
  timers: CookTimer[];
  activeTimerId: string;
}

export async function loadCookSession(key: string, versionId: string): Promise<SavedCookSession | null> {
  try {
    return parseCookSession(await AsyncStorage.getItem(key), Date.now(), versionId);
  } catch {
    return null;
  }
}

export async function saveCookSession(key: string, snapshot: CookSessionSnapshot): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify({ ...snapshot, savedAt: Date.now() }));
  } catch {
    // A full or read-only device must never interrupt cooking.
  }
}

export async function clearCookSession(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // Clearing a finished session is best effort.
  }
}
