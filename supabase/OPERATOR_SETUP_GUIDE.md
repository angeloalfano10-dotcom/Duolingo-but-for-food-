# Butterthumb operator setup and deployment guide

Scope: hosted Supabase, Edge Functions, Auth, Storage, Realtime, AI metering and RevenueCat.
This guide describes what an operator with dashboard/CLI access must configure after this branch
is approved and before TestFlight or a public launch. Nothing in this repository contains secrets;
the repository's local-stack CI does not prove a hosted deployment or a physical device.

## 0. Environments and ownership

Use separate Supabase projects and RevenueCat projects for **staging** and **production**.

| Environment | Supabase | RevenueCat | App build | AI |
|---|---|---|---|---|
| Local/dev | disposable `supabase start` stack | webhook handler tests with fake provider | Expo dev build | disabled or fake provider |
| Staging | dedicated project `butterthumb-staging` | RevenueCat sandbox + `REVENUECAT_ACCEPT_SANDBOX=true` | TestFlight/internal build | model rates + caps chosen, provider key in staging only |
| Production | dedicated project `butterthumb-prod` | RevenueCat production (sandbox `false`) | App Store build | enabled only after all operator checks pass |

Responsible operator: **Angelo/ops** for Apple Developer, App Store Connect, RevenueCat and
hosted Supabase settings; **Ben** for AI provider account/model spend and C12 cook-through. The
repository owner should not place secrets in git; use `supabase secrets set` or the hosting
dashboard.

## 1. Supabase project and database migrations

1. Create the hosting project and note its project ref. Keep the database password in the
   operator's password manager.
2. Link the checkout with the Supabase CLI (CI pins CLI `3.8.0`):

   ```sh
   supabase login
   supabase link --project-ref <project-ref>
   supabase migration list
   ```

3. Take a database backup before the first hosted migration and before upgrades. Apply **all**
   migrations in `supabase/migrations/` in lexical order, from `20261226130000_households.sql`
   through `20261226185000_ai_spend_counters.sql`:

   ```sh
   supabase db push
   ```

   The final migration (`20261226185000_ai_spend_counters.sql`) contains explicit
   `BEGIN`/`COMMIT`, creates the transactional AI spend-counter row and briefly locks the AI spend
   ledger. Apply it in a low-traffic window. Never edit an applied migration; add a new one.
   Do not deploy the app or AI functions against a partially migrated database.

4. Verify the migration state and critical objects:

   ```sql
   select count(*) from public.households; -- schema is reachable
   select pubname, schemaname, tablename from pg_publication_tables
    where pubname = 'supabase_realtime';
   select id, name, public, file_size_limit, allowed_mime_types
     from storage.buckets where id = 'household-photos';
   ```

   The database must expose `households`, `household_members`, `people`, `dishes`,
   `recipe_versions`, `cooks`, `recipe_proposals`, `shopping_list_items` and the RPCs listed in
   [BACKEND_INTEGRATION.md](../BACKEND_INTEGRATION.md). The `butterthumb_private` schema is
   private to security-definer functions and service-role operator RPCs.

5. Confirm RLS is enabled on `public.dishes`, `recipe_versions`, `cooks`, `recipe_proposals`,
   `households`, `household_members`, `household_invites`, `people` and `shopping_list_items`.
   Do not disable RLS or grant direct table writes to clients; all mutations go through RPCs.

## 2. Edge Function deployment and secrets

Deploy all functions from the repository root after the migrations are applied:

```sh
supabase functions deploy import-recipe
supabase functions deploy propose
supabase functions deploy look
supabase functions deploy photo-upload
supabase functions deploy account-export
supabase functions deploy account-delete
supabase functions deploy revenuecat-webhook --no-verify-jwt
```

`revenuecat-webhook` is the only function that must skip Supabase JWT verification; it validates
its own exact `Authorization` header. The other functions require the user bearer token.
Never deploy `import-recipe`, `look`, `propose`, `photo-upload`, `account-export` or
`account-delete` with JWT verification disabled.

Set secrets in the hosted project (never commit them):

```sh
supabase secrets set \
  OPENAI_API_KEY='...' \
  BUTTERTHUMB_LOOK_MODEL='...' \
  IMPORT_VISION_MODEL='...' \
  REVENUECAT_WEBHOOK_AUTHORIZATION='...' \
  REVENUECAT_SECRET_API_KEY='...' \
  REVENUECAT_PLUS_ENTITLEMENT='...' \
  REVENUECAT_HOUSEHOLD_ENTITLEMENT='...'
```

Supabase injects `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`. Keep
`REVENUECAT_ACCEPT_SANDBOX` unset/false in production; set it to `true` only in an isolated
staging project that uses RevenueCat sandbox purchases.

`OPENAI_API_KEY` is only called from Edge Functions. Never put it, the service-role key or
RevenueCat secrets in an Expo `EXPO_PUBLIC_*` variable or the app bundle.

## 3. Authentication providers, anonymous sign-ins and deep links

In Supabase Dashboard → Authentication:

1. **Providers**
   - Enable **Anonymous Sign-Ins** (the guest "Cook without an account" path). Local
     `supabase/config.toml` has this enabled; hosted settings are manual.
   - Enable **Manual Linking** for in-place guest upgrades through `linkIdentity` (Apple) and
     email change (`updateUser` + confirmation).
   - Enable Email (magic-link/OTP; do not require a password if the app does not ask for one).
   - Configure **Apple**: Service ID, Team ID, Key ID, private key `.p8`, iOS bundle identifier
     `app.butterthumb.ios`, and the Sign in with Apple capability in the native app. The app sends
     the Apple identity token and nonce to `signInWithIdToken` or `linkIdentity`; Supabase must
     have Apple enabled for that bundle ID.
2. **URL Configuration**
   - Site URL: a stable staging/production web URL or the app's support URL.
   - Redirect URLs: add `butterthumb://auth` for the deep-link handler in `app/src/core/session.tsx`;
     add development redirect URLs for Expo Go/dev builds only in staging. Exact-host wildcard
     rules must not be looser than needed.
   - Email templates must include the confirmation link/token used by `butterthumb://auth`; if
     using the 6-digit OTP flow for guest email upgrade, configure the email template to show
     `{{ .Token }}` as documented in the app data README.
3. **Rate limits and abuse controls**: set hosted Auth rate limits appropriate for launch; the
   database additionally rate-limits RPCs (`PT429` + `Retry-After`), and Edge functions enforce
   per-user import/photo/Look/account limits. Anonymous sign-ins should have a CAPTCHA or
   equivalent abuse decision before public launch (product decision; not configured in repo).
4. **Session/PKCE requirements for the app**: one Supabase client with `flowType: 'pkce'`,
   AsyncStorage persistence, `persistSession: true`, `autoRefreshToken: true`,
   `detectSessionInUrl: false`; keep the deep-link listener on `butterthumb://auth`. The app must
   configure `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` at build time; blank
   values show the setup blocker, not mock data.
5. **Email/Apple acceptance**: test anonymous → email confirmation → signed-in; anonymous → Apple
   link with same user UUID; existing-account link conflict; account switch; sign-out and
   delete-account on a physical iPhone/TestFlight build. Hosted CI cannot prove Apple or email
   delivery.

## 4. Storage buckets and private photo permissions

The first migration creates the private `household-photos` bucket (10 MiB file limit, JPEG/PNG/
WebP/HEIC/HEIF MIME list). C11 privacy hardening drops direct authenticated uploads and requires
uploads through `photo-upload`; the bucket remains private and clients only receive short-lived
signed URLs.

Verify in SQL:

```sql
select id, name, public, file_size_limit, allowed_mime_types
  from storage.buckets where id = 'household-photos';
select policyname, cmd from pg_policies
 where schemaname = 'storage' and tablename = 'objects'
   and policyname like 'household_photo%';
```

Expected: `public = false`, no `household_photo_upload` policy (the Edge Function uses service
role), read/delete policies scoped by household membership. If hosted migration ownership skips
the best-effort `storage.objects` index creation in `20261226163000_performance_indexes.sql`,
create the equivalent index as the storage owner during a low-traffic window (contact Supabase
support if ownership blocks it). Pre-existing photos stored before the sanitized boundary retain
metadata; plan reprocessing/backfill before launch (privacy decision).

Signed URL lifetime is 15 minutes on the client; export photo download URLs expire after 15
minutes too. Photo objects are household-scoped (not user-private), but deletion removes only the
departing user's uploads and clears references on surviving dishes/cooks. Verify account deletion
with more than 100 photos (the endpoint batches up to 1,000 per call and can return 202).

## 5. Realtime configuration

`20261226132000_shopping_list.sql` sets `shopping_list_items replica identity full` and adds the
table to the `supabase_realtime` publication. Verify:

```sql
select schemaname, tablename from pg_publication_tables
 where pubname = 'supabase_realtime' and schemaname = 'public';
select relreplident from pg_class where oid = 'public.shopping_list_items'::regclass;
```

Expected: `shopping_list_items` is in the publication and `relreplident = 'f'`. Clients subscribe
to one filtered channel (`household_id=eq.<uuid>`), reload via `get_shopping_list_snapshot`, and
dispose on sign-out/account change. Hosted Realtime must allow the table and RLS must remain
enabled. Do not add polling channels or extra publications; verify two-phone reconnect and
subscription disposal on TestFlight.

## 6. AI provider, model rates, request bounds and spending caps

**AI ships disabled and unset rates/bounds/caps fail closed with `PT503`.** Do all of the
following with the service-role key (SQL editor/service role RPC) in this order, then enable AI.
Pick actual provider model IDs and current published per-million-token prices; do not copy
placeholder rates into production blindly.

1. Set Edge secrets `OPENAI_API_KEY`, `BUTTERTHUMB_LOOK_MODEL` and `IMPORT_VISION_MODEL` to the
   chosen models in that environment. Photo import and Look call the provider; text/URL imports
   and `local-rules` living recipes make no provider call.
2. Record the exact model rates used by both configured models (service role only):

   ```sql
   -- Use the provider's current published USD per million tokens for each configured model.
   select public.set_ai_model_rate('<BUTTERTHUMB_LOOK_MODEL>', <look_input_usd_per_million>, <look_output_usd_per_million>);
   select public.set_ai_model_rate('<IMPORT_VISION_MODEL>', <import_input_usd_per_million>, <import_output_usd_per_million>);
   ```

   A priced request without a rate fails closed (`PT503`). `local-rules` is zero-cost and needs no
   rate row.
3. Set conservative worst-case request bounds covering image input, maximum output tokens and
   provider retries/attempts (defaults: Look 4096 in / 256 out, import 8192 in / 16384 out,
   max 2 attempts; input bounds are lower-bounded to cover the fixed request shapes):

   ```sql
   select public.set_ai_request_bounds(4096, 256, 8192, 16384, 2);
   ```

   Raise them whenever adding images, changing model limits or increasing retries. The hold is
   computed from these bounds; too-small bounds under-reserve spend.
4. Set the global daily/monthly USD spending caps and the minimum per-request hold. These are
   **global across all accounts**, not per household; zero pauses priced calls. Choose launch
   values with Ben/ops and record them:

   ```sql
   select public.set_ai_spend_caps(<daily_usd>, <monthly_usd>, <minimum_hold_usd>);
   ```

   Seeded defaults are 5 USD/day, 50 USD/month and 0.01 USD minimum hold; the 185000 migration
   enforces serialized transactional counters. Do not rely on defaults without an explicit
   operator choice.
5. Confirm plan allowances (`free`/`plus`): seeded values are free Look 5 lifetime, free Living
   Recipe 3 lifetime dishes, free import 5 per UTC month; plus Look 10 per UTC day, plus Living
   Recipe unlimited, plus import 100 per UTC month. Adjust only deliberately with
   `set_plan_limit(plan, feature, period, allowance)`; `living_recipe` is always `lifetime` and
   counts distinct dishes, not requests.
6. Enable AI last:

   ```sql
   select public.set_ai_enabled(true);
   ```

7. Verify operations state and spend:

   ```sql
   select public.ai_spend_cap_usage(); -- service role
   select public.ai_cost_summary(now() - interval '30 days', now()); -- service role
   select public.ai_request_limits('<request-uuid>'); -- service role, after a reservation
   select public.household_plan('<household-uuid>'); -- as an authenticated member via app/RPC
   select butterthumb_private.recompute_ai_spend_state(now()); -- drift recovery helper, service/postgres
   ```

   Every reservation counts as one attempt (including unanswered/failed calls); the anonymized
   ledger survives account deletion by design and is never pruned by retention cleanup. Decide
   legal retention for that ledger before launch. Confirm AI remains disabled until steps 1–5 are
   complete in both staging and production.

## 7. Subscription plans, RevenueCat and App Store Connect

All of this requires human access to Apple Developer, App Store Connect and RevenueCat:

1. **App Store Connect**: create the Plus and Household subscriptions/products with prices,
   localized display names/descriptions, review screenshots and subscription group; complete
   paid-apps agreements/tax/banking. Create a sandbox tester account.
2. **RevenueCat**: create the project, add the iOS app with bundle ID `app.butterthumb.ios`,
   import App Store products, create entitlements (IDs must match
   `REVENUECAT_PLUS_ENTITLEMENT` and `REVENUECAT_HOUSEHOLD_ENTITLEMENT`), offerings/paywall and
   products, and generate a secret API key (`REVENUECAT_SECRET_API_KEY`, server-only).
3. **App User ID**: use the Supabase Auth user UUID as RevenueCat App User ID. The app must call
   `Purchases.configure`/`Purchases.logIn` with `data.user.actorId`; do not use RevenueCat
   anonymous IDs as the durable identity. Restore must map back to the same Supabase UUID.
4. **Webhook**: in RevenueCat → Integrations → Webhooks set URL
   `https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook`, and set the exact
   Authorization header value that matches `REVENUECAT_WEBHOOK_AUTHORIZATION`. Deploy the function
   `--no-verify-jwt` (see section 2). The webhook authenticates the header, fetches each UUID
   alias's current subscriber snapshot with bounded concurrency/timeouts, and records only
   strictly newer snapshots (`record_revenuecat_entitlements`); provider failures return 502 so
   RevenueCat retries.
5. **Entitlement/link behavior**: purchase → webhook → `household_plan` shows `plus`; Plus is per
   user, Household must be linked by an owner via `link_household_subscription(household)` and
   then applies to household members. One Household purchase supports one household; a second
   link returns conflict (`23505`). Cancellation leaves access until expiry; a newer expired
   snapshot returns the user/household to free immediately. App deletion removes the user's
   `entitlement_snapshots` and sponsored `household_subscriptions`; decide whether the app must
   warn the sponsor to cancel in the App Store and whether RevenueCat subscriber records need
   API deletion. A late webhook for a deleted user inserts nothing.
6. **Sandbox acceptance**: in staging with `REVENUECAT_ACCEPT_SANDBOX=true`, verify purchase,
   active plan, renewal, cancellation (still active until expiry), expiration (free), restore,
   cross-account user switch, Household link covering one household and blocking a second, and
   idempotent retry of a duplicate webhook delivery (200 twice). In production set sandbox flag
   false and use store signing.

## 8. Retention cleanup, logging and monitoring

- **Retention**: `run_retention_cleanup(p_tick_request_days, p_invite_days,
  p_photo_grace_minutes, p_rate_bucket_minutes, p_idempotency_days, p_batch_limit)` is
  service-role only and not scheduled automatically. Choose windows with privacy/ops and schedule
  it externally (Supabase Cron/pg_cron or an authenticated job) to run small batches frequently:

  ```sql
  select public.run_retention_cleanup(90, 30, 60, 1440, 30, 5000);
  ```

  It deletes old tick idempotency rows, expired/decided invites, abandoned incomplete photo-uploads
  with no object, stale rate-limit buckets and old AI idempotency rows. It intentionally does
  **not** prune `ai_requests` (needed for lifetime allowance counts) or the anonymized
  `ai_spend_ledger` (financial/cap history survives deletion). Monitor the returned counters and
  schedule more batches if deletions hit `batch_limit`.
- **Logging**: Edge Functions emit one structured JSON request log per call with request id, route,
  method, status, duration and safe error fields; `x-request-id` is echoed. No bodies, emails,
  tokens, photos or user/household ids are logged. Route Supabase logs/Edge logs to the operator's
  log drain and create alerts for error rates, `PT503`/`PT402` spikes, webhook 502s and AI spend
  thresholds. There is no in-repo metrics/alerts sink.
- **Auth cache**: non-privacy Edge endpoints cache token verification for 30 seconds / 128 entries
  per isolate; privacy endpoints (`photo-upload`, `account-export`, `account-delete`) bypass it so
  account deletion revocation is immediate. Do not add sensitive new endpoints without considering
  this bypass. RLS and membership checks always run in the database.
- **Database operations**: enable backups/PITR per plan; monitor connection limits, locks around
  AI spend state and retention; keep `ai_spend_cap_usage()`/`ai_cost_summary()` checked against
  provider billing; run `recompute_ai_spend_state(now())` only as a service-role recovery tool if
  drift is suspected.
- **Compliance decisions**: define retention/deletion for PostHog, Sentry and RevenueCat outside
  Supabase; the app's account deletion only covers Supabase Auth/PostgREST/Storage. Decide
  whether pre-existing unsanitized photos need reprocessing and document the anonymized ledger.

## 9. Post-deployment smoke checks

Run these against staging before TestFlight, then against production with test accounts:

1. Anonymous guest creates a household, adds a person with an allergy, imports a pasted recipe,
   sees a Tonight pick, exports account JSON, signs out, signs back in, and deletes a disposable
   account (shared household survives for a second member).
2. Email magic link and Apple sign-in/link complete on a real iPhone with `butterthumb://auth`;
   session restores after app kill; sign-out offline falls back to local removal.
3. Shopping list: two devices see adds/ticks via Realtime; offline tick queues and resolves a
   concurrent conflict; pending manual add becomes non-tickable until acknowledged.
4. Photo upload, stored-photo import, Look: metadata stripped, private signed URLs expire,
   invalid JPEG returns `photo_unreadable`, missing provider returns stable `ai_unavailable`/503,
   and free allowance exhaustion returns `limit_reached`/429; check `household_plan`,
   `ai_cost_summary`, `ai_spend_cap_usage`.
5. RevenueCat sandbox purchase/restore/cancel/expire; household link; duplicate webhook idempotency;
   deletion of sponsor account removes subscription access for surviving household as designed.
6. Retention cleanup runs as service role and returns expected counters; logs show request ids
   and no sensitive data.

Human/device acceptance items that cannot be replaced by CI are listed in
[BACKEND_STATUS.md](../BACKEND_STATUS.md) and
[BACKEND_INTEGRATION_READINESS.md](../app/src/data/BACKEND_INTEGRATION_READINESS.md).
