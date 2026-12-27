// Public RevenueCat bridge. Only the SDK public keys belong in the app bundle; the backend
// remains the source of truth for plans, entitlements and allowances, so screens refresh
// `data.plan()` after every purchase or restore.
import { Platform } from 'react-native';
import Purchases, {
  type CustomerInfo,
  type PurchasesPackage,
} from 'react-native-purchases';

const IOS_KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY?.trim();
const ANDROID_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY?.trim();
const PLUS_ENTITLEMENT = process.env.EXPO_PUBLIC_REVENUECAT_PLUS_ENTITLEMENT?.trim() || 'plus';
const HOUSEHOLD_ENTITLEMENT = process.env.EXPO_PUBLIC_REVENUECAT_HOUSEHOLD_ENTITLEMENT?.trim() || 'household';
const PURCHASE_CANCELLED_CODE = '1';
const PAYMENT_PENDING_CODE = '20';
const NETWORK_REQUEST_FAILED_CODE = '10';
const OFFLINE_CODE = '35';

function storeApiKey(): string | undefined {
  if (Platform.OS === 'ios') return IOS_KEY;
  if (Platform.OS === 'android') return ANDROID_KEY;
  return undefined;
}

export interface BillingPackage {
  identifier: string;
  title: string;
  price: string;
}

export interface BillingEntitlements {
  plus: boolean;
  household: boolean;
  expiresAt?: string;
  managementUrl?: string;
}

let configuredFor: string | null = null;
let activeActor: string | null = null;
const loadedPackages = new Map<string, PurchasesPackage>();

/** True when a public RevenueCat SDK key is present for this platform. */
export function billingConfigured(): boolean {
  return storeApiKey() !== undefined;
}

/**
 * Binds the RevenueCat App User ID to the Supabase user UUID so the RevenueCat webhook and the
 * backend entitlement snapshot identify the same account. Safe to call repeatedly.
 */
export async function bindBillingActor(actorId: string): Promise<boolean> {
  const apiKey = storeApiKey();
  if (!apiKey) return false;
  try {
    if (configuredFor === null) {
      Purchases.configure({ apiKey, appUserID: actorId });
      configuredFor = actorId;
      activeActor = actorId;
      return true;
    }
    if (activeActor !== actorId) {
      await Purchases.logIn(actorId);
      activeActor = actorId;
    }
    return true;
  } catch {
    return false;
  }
}

/** Clears the RevenueCat identity on sign-out or account deletion (best effort). */
export async function unbindBillingActor(): Promise<void> {
  if (configuredFor === null) return;
  try {
    await Purchases.logOut();
    activeActor = null;
  } catch {
    // Anonymous RevenueCat users and unconfigured stores reject logOut; nothing to clear.
  }
}

function entitlementsFrom(info: CustomerInfo): BillingEntitlements {
  const active = info.entitlements.active;
  const plus = active[PLUS_ENTITLEMENT];
  const household = active[HOUSEHOLD_ENTITLEMENT];
  const result: BillingEntitlements = { plus: Boolean(plus), household: Boolean(household) };
  const expiresAt = household?.expirationDate ?? plus?.expirationDate ?? null;
  if (expiresAt) result.expiresAt = expiresAt;
  if (info.managementURL) result.managementUrl = info.managementURL;
  return result;
}

/** Loads the current offering's packages using localized store prices. */
export async function loadBillingPackages(): Promise<BillingPackage[]> {
  if (configuredFor === null) throw new Error('Billing is not available on this device.');
  const offerings = await Purchases.getOfferings();
  const offering = offerings.current ?? Object.values(offerings.all)[0] ?? null;
  loadedPackages.clear();
  if (!offering) return [];
  return offering.availablePackages.map((pkg) => {
    loadedPackages.set(pkg.identifier, pkg);
    return { identifier: pkg.identifier, title: pkg.product.title, price: pkg.product.priceString };
  });
}

export async function purchaseBillingPackage(identifier: string): Promise<BillingEntitlements> {
  const pkg = loadedPackages.get(identifier);
  if (!pkg) throw new Error('That support option is no longer available.');
  const result = await Purchases.purchasePackage(pkg);
  return entitlementsFrom(result.customerInfo);
}

export async function restoreBilling(): Promise<BillingEntitlements> {
  if (configuredFor === null) throw new Error('Billing is not available on this device.');
  return entitlementsFrom(await Purchases.restorePurchases());
}

export type BillingFailure = 'cancelled' | 'pending' | 'unavailable' | 'failed';

export function classifyBillingError(error: unknown): BillingFailure {
  if (!error || typeof error !== 'object') return 'failed';
  const value = error as { userCancelled?: unknown; code?: unknown };
  if (value.userCancelled === true || value.code === PURCHASE_CANCELLED_CODE) return 'cancelled';
  if (value.code === PAYMENT_PENDING_CODE) return 'pending';
  if (value.code === NETWORK_REQUEST_FAILED_CODE || value.code === OFFLINE_CODE) return 'unavailable';
  return 'failed';
}
