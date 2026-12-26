import { supabaseRequest } from '../_shared/backend.mjs';
import { revenueCatHandler } from '../_shared/revenuecat.mjs';

Deno.serve(revenueCatHandler({
  db: supabaseRequest({
    url: Deno.env.get('SUPABASE_URL'), publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
    serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  }),
  bearer: Deno.env.get('REVENUECAT_WEBHOOK_AUTHORIZATION'),
  apiKey: Deno.env.get('REVENUECAT_SECRET_API_KEY'),
  plusId: Deno.env.get('REVENUECAT_PLUS_ENTITLEMENT'),
  householdId: Deno.env.get('REVENUECAT_HOUSEHOLD_ENTITLEMENT'),
  sandbox: Deno.env.get('REVENUECAT_ACCEPT_SANDBOX') === 'true',
}));
