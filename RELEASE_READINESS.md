
# Butterthumb release readiness

Release integration branch: integration/release-readiness (draft PR #15 into integration/backend-consolidation).
Integration base: 6db606ff494ac42082f87a472865a466dc4efdd3 (integration/backend-consolidation).
Integrated source branches and exact source SHAs:

- PR #8 feature/backend-integration-readiness — c5669216e2f65f709af16721bb0a03bb2dccb00e
- PR #9 feature/frontend-integration — 7a06593ff79197f99cffd6953d954eec2298dfdc
- PR #10 feature/grocery-autocomplete — 52e2d244201bb57ef49874ae55a4c74e0ea2aabc (migration 20261226186000_grocery_autocomplete.sql)
- Integrated baseline before release feature work — 411f3eba9cc28b3c90df04268122c520d817099e

The original PR #8, #9 and #10 branches were not modified, merged, closed or deployed. PR #12 and PR #13 were temporary integration PRs merged into integration/release-readiness; PR #14 is a superseded temporary grocery PR; PR #15 is the final draft release PR and remains unmerged against integration/backend-consolidation pending approval. No merge into main and no production deployment was performed.

## 1. Status by category

### 1.1 Completed and verified (automated)

- Branch consolidation: PR #8 and #9 integrated cleanly; six grocery conflicts resolved on integration/grocery-resolution and integrated as commit 411f3eba9cc28b3c90df04268122c520d817099e (data-service.ts, list-remote.ts, offline.ts, supabase-api.ts, store.tsx, ShoppingScreen.tsx). The grocery autocomplete UI now uses the production DataService-backed GroceryListPort.
- Grocery bridge: app/src/core/session.tsx binds setGroceryDataService(built) after household bootstrap and clears it on household change, sign-out and account deletion; shopping personalisation is scoped to the active actor and household instead of a shared local scope.
- After-dinner feedback regression fixed: cooks saved by Cook mode can receive typed or chip feedback and request recipe improvements; the existing cook id is reused so retries do not log duplicate cooks.
- Recipe editing: new save_recipe_version RPC appends an immutable version with optimistic base-version conflict handling (40001), validates recipe shape, and preserves food-safety steps, notes and timer guards (cannot remove safety-sensitive steps, cannot erase safety notes, cannot shorten safety timers, cannot add a timer to a safety step without one). EditRecipeScreen and dish/[id]/edit route expose name, servings, minutes, ingredient names/amounts/units, method steps, timers, look-for, safety notes, why notes and an edit reason; DishScreen links to it.
- Recipe deletion: new delete_recipe RPC soft-deletes (deleted_at/deleted_by), requires household owner or recipe creator (created_by), preserves all recipe_versions, recipe_proposals, cooks, shopping contributions and history, hides deleted recipes from search, ingredient search, Tonight and Dishlists, and exposes deletedAt on get_recipe for history views; UI requires explicit confirmation and preserves version history.
- Clear checked shopping items: new clear_checked_shopping_items RPC removes only ticked items under the household list lock and lets contribution/tick-request foreign keys cascade; UI asks for confirmation and reports count/error honestly. Clearing is disabled while pending offline list operations exist.
- Scaled recipe-to-shopping-list additions: new add_scaled_recipe_to_list RPC validates scale 0 < scale <= 20, scales current-version ingredient quantities once per recipe ingredient (re-adding at another scale replaces that recipe contribution rather than stacking), preserves estimated flags and refreshes amounts set-wise; DishScreen now passes the selected Serving scale instead of refusing scale != 1; repeat-shop continues to use 1x.
- Ingredient-based Cookbook search: recipe_search_rows matches dish name or current-version ingredient names case-insensitively with the same escaped LIKE semantics, cursor ordering and page limits; deleted recipes are excluded. CookbookScreen queries searchCookbook for plain terms, combines server matches with local grammar filters (allergen-free, under N min, quick, easy) and still falls back to local name/loaded-ingredient matching offline.
- Older cooking history pagination: new recipe_cook_history RPC provides keyset pagination ordered by cooked_at DESC, id DESC with paired cursor validation and membership check; existing two-month cooks stay loaded initially and Cookbook Calendar shows all loaded dinners with a Load earlier dinners action and no 30-day cutoff.
- C12 starter-recipe provisioning: content/starter-recipes.json is embedded into private starter_recipes by the generated migration; new provision_starter_recipes RPC idempotently creates all 20 starter recipes (version 1) for missing slugs under a household advisory lock, member-checked and rate-limited. Empty Cookbook and Onboarding step 3 offer an explicit Add starter recipes action; no starter content is uploaded by the client.
- Persistent Dishlists: new dishlists and dishlist_dishes tables with member RLS reads, unique household/name index, cascade behaviour and security-definer get/create/delete/set-dish RPCs. Store refreshes shared Dishlists when connected, persists remote lists and caches them per actor/household, and updates create/delete/toggle through the backend. Existing local preference cache remains for offline display; edits while offline report that a connection is required rather than diverging silently.
- Account export: export_account_data now includes household dishlists and dishlistDishes alongside all prior account/household fields; account deletion cleans local data, clears personalisation scopes and relies on FK set-null/cascade behaviour for Dishlists while shared household data survives.
- Database regression coverage: supabase/tests/database/release_completion.test.sql (68 pgTAP assertions, plan 68) covers edit/delete permissions and safety guards, version/cook preservation, soft-delete visibility, ingredient search and cursor paging, scaled additions and clear-checked cascades, history pagination and isolation, starter provisioning/idempotency, Dishlist sharing/RLS/export and deleted-recipe protections.
- Node regression coverage: app/src/data/tests/release-completion.test.mjs adds targeted fake-Supabase tests for saveRecipeVersion, deleteRecipe, scaled addDishToList routing, clearCheckedShopping, cookHistoryPage, provisionStarterRecipes and Dishlist RPCs/mapping/validation; app/src/data/tests/local-stack.test.mjs adds a real-stack journey covering starters, ingredient search, edit conflicts and permissions, deletion/history, scaled list adds, clear-checked, shared Dishlists and history pagination.
- Final integrated verification: all 23 triggered GitHub Actions check runs on the integrated release branch (unique jobs: app, shared, edge, tests, handlers, database, c4, node-benchmarks, sql-benchmarks, audit) passed, including clean migrations from scratch, all pgTAP suites (including the 68-assertion release suite), real local-stack journeys and benchmarks. Final job results are visible under PR #15 Checks.
- Work-branch preflight passed on commit be21911c (GitHub Actions run 52133779354, job 161206517675): app npm ci + TypeScript typecheck, all app/src/data Node tests, and migration generation succeeded; the generated migrations 20261226187000_release_recipe_lifecycle.sql, 20261226187100_release_shopping_dishlists.sql and 20261226187200_starter_recipes.sql were committed as 94dfcca3.
- Baseline PR #15 checks on 411f3eba: shared, tests/c9-offline, edge (2), handlers (2), c4, database (2), node-benchmarks and sql-benchmarks passed; the only reported failure was the missing clearCheckedShopping store method, fixed in this branch (the work-branch preflight above confirms app typecheck now passes).
- Prior backend guarantees are retained: RLS/security-definer isolation, private photo bucket/upload/deletion, export/deletion, AI allowance/idempotency/spend caps, transactional spend counters, lifetime free allowances, offline journal and bounded caches, shared filtered Realtime shopping channel, compact photo transport, query-scale indexes and grocery autocomplete performance work. Existing benchmark jobs (node-benchmarks, sql-benchmarks) passed on the baseline release branch; PR #10 grocery autocomplete report recorded p95 0.040 ms for the synthetic in-process catalogue benchmark (not a device measurement).

### 1.2 Implemented, awaiting hosted verification

- Hosted Supabase migrations from a clean project plus upgrade from integration/backend-consolidation; verify all 31 migrations in lexical order and the new RPCs/RLS policies.
- Hosted Edge Functions import-recipe, propose, look, photo-upload, account-export, account-delete and revenuecat-webhook (only revenuecat-webhook with --no-verify-jwt) with production/staging secrets.
- Hosted Auth: Anonymous Sign-Ins, Manual Linking, Apple provider (bundle app.butterthumb.ios, service ID/team/key/p8), email magic-link/OTP, redirect URL butterthumb://auth, site URL and email templates (including OTP token template for guest email upgrade).
- Hosted Storage (private household-photos bucket policies, signed URL expiry, photo-upload limits), Realtime publication and RLS for shopping_list_items, and the optional best-effort storage.objects index.
- Hosted AI provider calls (OPENAI_API_KEY, BUTTERTHUMB_LOOK_MODEL, IMPORT_VISION_MODEL), configured model rates, request bounds, daily/monthly spend caps and operator AI switch.
- Hosted RevenueCat/App Store products, entitlements plus/household, sandbox and production webhook, purchase/restore/cancel/expire acceptance.
- External retention policy for PostHog/Sentry/RevenueCat and legal retention of the anonymised ai_spend_ledger; log drain and alerts; scheduled retention cleanup.

### 1.3 Awaiting physical-device testing

- Anonymous onboarding, email magic link, Apple sign-in and guest-to-Apple/email in-place linking on a real iPhone with butterthumb://auth; session restore after app kill; sign-out behaviour online/offline.
- Household create/switch/invite/join flows across two real accounts; shared shopping Realtime across two phones; conflict resolution and pending-item states.
- Offline flight-mode/termination/reconnect journeys: cached cookbook/Tonight/list, queued cook with photo, manual addition, tick/conflict, grocery smart add/undo and reconnect flush.
- Camera/photo library permissions, JPEG conversion, private photo upload, signed photo display, export share sheet and account deletion cleanup.
- New release flows on device: recipe edit form with keyboard and long recipes, food-safety validation errors, delete confirmation/history retention, scaled list adds from DishScreen, clear-checked confirmation, shared Dishlists between two phones, starter provisioning, Load earlier dinners and ingredient search.
- RevenueCat sandbox purchase, restore, renewal, cancellation (active until expiry), expiration, cross-account switch and Household subscription linking on a physical device.
- TestFlight/App Store build install and launch; accessibility, dynamic type, dark/light visual acceptance of Angelo design; performance on real Hermes/SQLite/network.

### 1.4 Awaiting human or product decisions

- Define deletion policy explicitly: current implementation allows household owner or original creator (created_by) to delete; soft-deleted recipes have no in-app restore/undelete. Product may want to confirm owner-only or add restore later.
- Confirm recipe-edit food-safety policy: safety-sensitive steps cannot be removed and safety notes/cues cannot be erased; safety timers cannot be shortened or newly added to a no-timer safety step. Product/human food-safety reviewer should approve this UX and wording.
- Confirm scaled-add replacement semantics: re-adding a recipe at a different scale updates that recipe contribution to the new scale instead of summing multiple scales; users cannot currently add two different scales of the same recipe as separate contributions.
- Confirm clear-checked semantics: clearing is permanent (no undo bar for server clear), requires confirmation, and removes contributions and tick requests attached to cleared items. Product may want an undo or archive.
- Confirm starter provisioning is explicit (one-tap in empty Cookbook/Onboarding) and member-triggerable rather than automatic on household creation.
- Decide whether Dishlists need rename/delete UI (store/API support delete and backend supports delete; current Cookbook UI exposes create/toggle/filter only), and whether Dishlist updates should use Realtime or foreground refresh only. Current implementation refreshes on app foreground, reconnect, mount and after mutations, with no dedicated Dishlist channel.
- Decide offline support policy for newer features: recipe edit/delete, scaled adds, clear-checked, starter provisioning, older history, Cookbook server ingredient search and Dishlist edits currently require connectivity; Dishlists are cached for read-only offline display. Offline queued list additions/ticks remain supported.
- Decide recipe editing units/fields scope: editor supports the 8 backend recipe units (g, ml, tsp, tbsp, piece, clove, pinch, to_taste), derives estimated from blank amount, does not edit photos/source URL/tags/appliance alternates, and keeps recipe versions immutable.
- Product approval of subscription copy/free-forever promise, RevenueCat offering/products/prices, and App Store/legal/privacy policy documents.

### 1.5 Genuine missing functionality and known limitations

- Native iOS build, EAS project linking and TestFlight have not been executed or verified in this environment. eas.json has production/staging/preview/development profiles, but app config lacks extra.eas.projectId (run eas init with the Expo account), submit.production.ios.ascAppId is a placeholder, and no Apple/EAS credentials were available. The development EAS profile uses developmentClient true while expo-dev-client is not in app/package.json; staging/production builds do not need it.
- No hosted deployment, migration push, Edge deploy, hosted secrets, RevenueCat products, App Store Connect products or production configuration changes were made. Production deployment remains an explicit operator action.
- Native speech-to-text is not implemented; after-dinner mic currently switches to text entry. AI Look/import require hosted provider keys and operator enablement.
- Paywall purchase/restore/plan UI is implemented with RevenueCat SDK bridge (billing.ts/PaywallScreen.tsx), but store products and EXPO_PUBLIC_REVENUECAT_* keys must be configured; with no keys the paywall shows the honest free-forever/waitlist state.
- Offline queue does not cover the new recipe edit/delete, scaled add, clear-checked, starter provisioning, Dishlist mutations or older history pages; those operations surface clear connection errors. Shopping clear is refused while local pending list operations exist to avoid racing queued ticks.
- Deleted recipes leave existing shopping-list quantities/contributions in place until the user changes the list; deletion does not silently edit the shared shopping list. Cook history titles remain as logged; version history remains readable via get_recipe/versions.
- Cookbook ingredient search falls back offline to names and currently loaded ingredient versions; server ingredient matching needs connectivity. Recipe summary search still drains cursor pages sequentially (existing limitation).
- Dishlist UI has no rename or explicit delete affordance even though the data layer and backend support deletion; any member can create/delete/update a shared Dishlist (owner-or-member policy).
- No in-app undelete/restore for a deleted recipe; soft-deleted rows remain in Postgres and export/history. Restoring a deleted dish via RPC is not exposed.
- Retention cleanup RPC is not scheduled automatically; operator must schedule run_retention_cleanup(...). AI spend state is a single global transactional counter row (brief serialization for priced AI reservations; recompute helper exists). AI idempotency leases/edge cache/rate limits/log sink limitations documented in BACKEND_STATUS.md and PRODUCTION_READINESS_REPORT.md remain.
- Existing docs app/src/data/FRONTEND_BACKEND_CONTRACT_MATRIX.md and app/src/data/INTEGRATION_AUDIT.md describe the pre-release baseline and are superseded for release status by this file.

## 2. Architecture and feature status

- Mobile app: Expo SDK 58 / React Native 0.89 / Expo Router app under app/. SessionProvider creates a per-actor, per-household DataService with Supabase PKCE auth, AsyncStorage session persistence, AppState auto-refresh, expo-network reconnect and offline SQLite journal/photo cache. ButterthumbProvider exposes household data; screens read/write through the data layer rather than preview fixtures. Production screens use live data; preview/sample modules remain for design-system/test fixtures only.
- Authentication: anonymous guest, Apple Sign In, email magic link/OTP, guest-to-Apple/email linking, account switching via session recreation, household selection persisted per actor, invite create/accept/revoke, sign-out with offline local fallback and account deletion with processing retry. Async data mutations are guarded by DataService session/household disposal and actor checks; store/provider hydrate is keyed by actor and household so late results cannot update a previous account/household.
- Cookbook/Tonight/cooking: server-driven recipe import via import-recipe Edge Function, versions/proposals/accept/restore, Tonight allergy-screened pick with missing ingredients, cook logging with photos and Living Recipes proposals, Look step checks with consent, feedback parser fallback. New recipe editing/deletion uses immutable versions and soft delete.
- Shopping: shared household list with get_shopping_list_snapshot revisions, optimistic ticks, offline queue/conflict resolution, manual/offline adds and amount edits, grocery autocomplete catalogue/aliases/aisles/quantity merging, provider-gated Realtime subscription, scaled recipe additions, clear checked. The grocery runtime bridge now receives the real DataService from SessionProvider and clears it on session/household teardown.
- Starter recipes: content/starter-recipes.json is backend-owned seed data in private starter_recipes; provision_starter_recipes creates version-1 dishes with starter_slug idempotency; the app offers explicit one-tap provisioning when the cookbook is empty.
- Dishlists: household-persisted dishlists/dishlist_dishes with RLS read isolation and security-definer writes; app caches per actor/household for offline reading and refreshes shared lists when connected.
- Privacy/export: private household-photos bucket, metadata-stripped JPEG upload, signed URLs, export_account_data (including dishlists), account deletion with local wipe and shared-household survival; AI spend ledger survives account deletion by design.
- Entitlements/AI: plan_limits, entitlement snapshots, RevenueCat webhook, link_household_subscription, bounded AI spend ledger, transactional spend counters, idempotency for Look/proposals, preflight/disable paths; AI ships disabled until operator enables and rates/bounds/caps are set.
- Security/RLS: direct table writes are revoked; client reads use household-member RLS or security-definer RPCs with membership checks and per-RPC rate limits; private helper schema holds validation/refresh logic; dishlist writes are RPC-only.

## 3. Exact deployment migration sequence

Apply in lexical order with supabase db push (after backup and supabase link). Do not edit an applied migration. The final three are new release migrations generated from supabase/release_templates by supabase/scripts/build-release-migrations.mjs.

~~~
supabase/migrations/20261226130000_households.sql
supabase/migrations/20261226131000_recipes.sql
supabase/migrations/20261226132000_shopping_list.sql
supabase/migrations/20261226133000_tonight.sql
supabase/migrations/20261226141000_entitlements.sql
supabase/migrations/20261226142000_privacy.sql
supabase/migrations/20261226143000_privacy_hardening.sql
supabase/migrations/20261226150000_plan_limits.sql
supabase/migrations/20261226151000_photo_upload_hardening.sql
supabase/migrations/20261226152000_ai_metering_hardening.sql
supabase/migrations/20261226153000_ai_reservation_bounds.sql
supabase/migrations/20261226154000_ai_spend_ledger_and_limits.sql
supabase/migrations/20261226160000_safety_timers.sql
supabase/migrations/20261226161000_allergen_aliases.sql
supabase/migrations/20261226163000_performance_indexes.sql
supabase/migrations/20261226164000_allergen_dictionary.sql
supabase/migrations/20261226165000_safety_step_guards.sql
supabase/migrations/20261226166000_tonight_missing_ingredients.sql
supabase/migrations/20261226170000_remove_household_person.sql
supabase/migrations/20261226172000_rpc_rate_limits.sql
supabase/migrations/20261226174000_import_idempotency.sql
supabase/migrations/20261226180000_recipe_query_scale.sql
supabase/migrations/20261226181000_shopping_set_operations.sql
supabase/migrations/20261226182000_tonight_and_shopping_scale_compatibility.sql
supabase/migrations/20261226183000_ai_request_idempotency.sql
supabase/migrations/20261226184000_retention_cleanup.sql
supabase/migrations/20261226185000_ai_spend_counters.sql
supabase/migrations/20261226186000_grocery_autocomplete.sql
supabase/migrations/20261226187000_release_recipe_lifecycle.sql
supabase/migrations/20261226187100_release_shopping_dishlists.sql
supabase/migrations/20261226187200_starter_recipes.sql
~~~

Notes: 20261226185000 contains explicit transaction boundaries and briefly locks the AI spend ledger; apply in a low-traffic window. The new migrations add deleted_at/deleted_by/created_by on dishes, release RPCs, dishlists tables/RLS and private starter_recipes; they do not alter earlier migrations. Rollback strategy: take a backup before 185000/new migrations; applying the new migrations is additive except function replacements (dish_json, create_recipe, recipe_search_rows, tonight_pick, export_account_data), which preserve signatures and grants. To regenerate the new SQL from templates after a content change, run node supabase/scripts/build-release-migrations.mjs (workflow .github/workflows/build-release-migration.yml does this with preflight checks).

## 4. Supabase and Edge deployment setup

1. Create separate staging and production Supabase projects; supabase link --project-ref <ref>; take a backup; supabase db push; confirm migration list.
2. Verify critical objects:

~~~sql
select count(*) from public.households;
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public';
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'household-photos';
select wtc.table_name, wtc.privilege_type from information_schema.role_table_grants wtc where wtc.grantee = 'authenticated' and wtc.table_schema = 'public' and wtc.table_name in ('dishes','recipe_versions','shopping_list_items','dishlists','dishlist_dishes') order by 1,2;
~~~

3. Deploy Edge Functions from repository root:

~~~sh
supabase functions deploy import-recipe
supabase functions deploy propose
supabase functions deploy look
supabase functions deploy photo-upload
supabase functions deploy account-export
supabase functions deploy account-delete
supabase functions deploy revenuecat-webhook --no-verify-jwt
~~~

Only revenuecat-webhook skips JWT verification and validates its own exact Authorization header. The other six require user bearer tokens.

4. Set Edge secrets (never commit): OPENAI_API_KEY, BUTTERTHUMB_LOOK_MODEL, IMPORT_VISION_MODEL, REVENUECAT_WEBHOOK_AUTHORIZATION, REVENUECAT_SECRET_API_KEY, REVENUECAT_PLUS_ENTITLEMENT, REVENUECAT_HOUSEHOLD_ENTITLEMENT. Supabase supplies SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY. Set REVENUECAT_ACCEPT_SANDBOX=true only in isolated staging; leave unset/false in production.
5. App build-time env (public, never secrets): EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY; optional store billing: EXPO_PUBLIC_REVENUECAT_IOS_API_KEY, EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY, EXPO_PUBLIC_REVENUECAT_PLUS_ENTITLEMENT (default plus), EXPO_PUBLIC_REVENUECAT_HOUSEHOLD_ENTITLEMENT (default household). Never expose OPENAI_API_KEY, service-role key or RevenueCat secret keys in EXPO_PUBLIC_* variables.

## 5. Auth, Storage and Realtime

- Auth: enable Email (magic link/OTP), Anonymous Sign-Ins and Manual Linking; configure Apple provider with Service ID, Team ID, Key ID, .p8 key and bundle app.butterthumb.ios; add redirect URL butterthumb://auth (and staging dev redirects only in staging); set Site URL and email templates. Anonymous sign-in CAPTCHA/hosted Auth rate limits should be tuned for launch. Hosted Auth/Apple/email flows are unverified until a real device/test build.
- Profile: hosted blank EXPO_PUBLIC_SUPABASE_URL/KEY intentionally shows the setup blocker, not mock data.
- Storage: bucket household-photos is private with 10 MiB limit and JPEG/PNG/WebP/HEIC/HEIF types; uploads go through photo-upload Edge Function (service role) with metadata stripping/client JPEG conversion; clients receive short-lived signed URLs; RLS read/delete policies are household-scoped and owner-or-uploader deletion applies. Verify storage.objects index (best effort in 163000) and hosted Edge CPU/memory/body limits.
- Realtime: shopping_list_items has replica identity full and is in supabase_realtime publication; app uses one filtered channel household_id=eq.<uuid>, reloads via get_shopping_list_snapshot and disposes on sign-out/household switch. Dishlists use foreground/reconnect/mutation refresh, not a Realtime channel. Verify hosted Realtime publication and two-phone reconnect.

## 6. AI rates, limits, caps and operator controls

- Seeded plan_limits (20261226150000): free look lifetime 5; free living_recipe lifetime 3 version-1 dishes; free import month 5; plus look day 10; plus living_recipe lifetime unlimited; plus import month 100. Lifetime free allowances are preserved and transactional spend counters are in 185000.
- AI ships disabled (ai_settings.enabled=false) and fails closed (PT503) if model rates or bounds/caps are missing. Service-role operator setup: public.set_ai_enabled(true); public.set_ai_model_rate(model, input_usd_per_million, output_usd_per_million) for configured Look/import models; public.set_ai_spend_caps(daily, monthly, min_hold) (seeded defaults in docs: 5 USD/day, 50 USD/month, 0.01 USD hold; choose launch values explicitly); public.set_ai_request_bounds(look max in/out, import max in/out, max attempts) (Look input >=4096, import input >=8192); optional public.set_plan_limit(...). Inspect household_plan, ai_cost_summary, ai_spend_cap_usage, ai_request_limits; recompute_ai_spend_state is a recovery helper only.
- Living Recipes uses local-rules model with zero provider cost; Look and photo import call the configured provider. Retries are idempotent by mutation/idempotency key; unfinished claims hold budget until expiry/finish. RPC rate limits exist across exposed client RPCs; Edge Functions enforce their own per-user limits.

## 7. Subscription plans, RevenueCat and App Store

- Create App Store Connect products for Plus and Household in a subscription group with pricing/localisation/review screenshots and paid-apps agreements; create sandbox test user.
- Create RevenueCat project and iOS app (bundle app.butterthumb.ios), import products, create entitlements matching REVENUECAT_PLUS_ENTITLEMENT and REVENUECAT_HOUSEHOLD_ENTITLEMENT, configure current offering/packages. Use the Supabase Auth user UUID as RevenueCat App User ID (app billing.ts binds/logs in with actorId). Set server secret key and webhook Authorization header matching REVENUECAT_WEBHOOK_AUTHORIZATION; webhook URL https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook (deploy --no-verify-jwt).
- Purchase/restore UI is implemented in PaywallScreen/billing.ts and refreshes server plan after store actions; Household link is idempotent and limited to one household per sponsor. Without EXPO_PUBLIC_REVENUECAT_IOS_API_KEY the paywall honestly shows supporter waitlist/free-forever copy. Sandbox purchase/renewal/cancel/expire/restore/link/sponsor-deletion acceptance is still required on device.

## 8. Retention, logging and privacy

- Retention: public.run_retention_cleanup(p_tick_request_days, p_invite_days, p_photo_grace_minutes, p_rate_bucket_minutes, p_idempotency_days, p_batch_limit) is service-role only and unscheduled. Recommended starting call: select public.run_retention_cleanup(90, 30, 60, 1440, 30, 5000); schedule small frequent batches externally (Supabase Cron/pg_cron or operator job). It deletes old tick idempotency rows, expired/decided invites, abandoned incomplete uploads with no object, stale rate-limit buckets and old AI idempotency rows; it intentionally does not prune ai_requests (lifetime allowance counts) or anonymised ai_spend_ledger.
- Privacy: export_account_data includes account, households, people, dishes, versions, proposals, cooks, invites, photo keys/uploads, AI requests/entitlements, shopping list/contributions/ticks and now Dishlists/dishlistDishes. Account deletion clears local SQLite/photos/preferences and server personal data while shared households survive; RevenueCat/PostHog/Sentry external retention requires separate operator decisions. No secrets are committed.
- Logging/alerts: Edge functions emit structured logs with request ids; configure a log drain and alerts for error rates, PT402/PT503 spikes, webhook 502s and AI spend thresholds. No in-repo metrics sink exists.

## 9. Expo, EAS and TestFlight configuration status

- app/app.json: name Butterthumb, slug butterthumb, scheme butterthumb, orientation portrait, iOS bundleIdentifier app.butterthumb.ios, buildNumber 1, usesAppleSignIn true, version 0.1.0, ios.config.usesNonExemptEncryption false, infoPlist camera/photo usage strings and ITSAppUsesNonExemptEncryption false, expo-router/expo-font/expo-apple-authentication/expo-sqlite/expo-image-picker plugins (photos/camera permissions, microphonePermission false), typedRoutes enabled, Android package app.butterthumb.android. Native iOS dependencies in package.json include react-native-purchases 12.5.1, expo-apple-authentication, expo-image-picker/manipulator, expo-sqlite, expo-image, expo-network, expo-crypto, expo-file-system, @supabase/supabase-js, AsyncStorage. The RevenueCat package has no Expo config plugin file in 12.5.1; autolinking is used. No ios/ native project is committed (Expo prebuild/EAS manages it).
- app/eas.json: cli >=14.0.0 with appVersionSource remote; development (developmentClient true, simulator internal), preview (internal, m-medium), staging (extends production, internal, m-medium), production (autoIncrement true, m-medium); submit.production.ios.ascAppId is placeholder REPLACE_WITH_APP_STORE_CONNECT_APP_ID.
- Not verified / not attempted: native build, EAS login/init, Apple certificates/provisioning, TestFlight upload. Required before building: add Expo owner/projectId with eas init; set EAS environment variables/secrets for staging and production; replace ascAppId; configure Apple Developer app id/capabilities (Sign in with Apple, In-App Purchase), App Store Connect products; ensure development profile has expo-dev-client installed if using device dev builds; set app version/build strategy.
- Exact operator commands (after credentials exist):

~~~sh
cd app
npm ci
npx expo config --type public
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value <url> --visibility plaintext
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon-key> --visibility sensitive
npx eas-cli@latest build --platform ios --profile staging
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios --profile production --latest
~~~

## 10. Physical iPhone acceptance checklist

- Fresh install: cook without an account (anonymous) → household opens → empty cookbook offers starter recipes → provision 20 starters → open a dish → scale → add to list → cook/complete cook → after-dinner feedback and proposal. Repeat on a second account via email magic link and Apple sign-in; link a guest to Apple/email and verify same user UUID/data.
- Session restore after kill/relaunch; offline cold start with cached data; sign-out offline local fallback; delete account and confirm shared household data survives for the second member; switch/create households and invite/join using confirmed email.
- Two phones: shared shopping list Realtime add/tick/conflict resolution; simultaneous grocery additions; offline add/undo/tick then reconnect; clear-checked confirmation and result; scaled add from DishScreen and repeat-shop.
- Recipe edit: change amount/step/timer/note, verify new version appended and old version restore/history works; attempt to shorten/remove safety step/timer/note and confirm clear validation; delete as creator/owner, confirm member forbidden, confirm history/cooks preserved and recipe disappears from search/Tonight/Dishlists.
- Cookbook: ingredient search for an ingredient not in the title; allergen-free/under-N/quick filters; Load earlier dinners pagination across older months; create/list/filter shared Dishlists on both phones; starter provisioning idempotent.
- Settings/account: export JSON includes dishes/versions/cooks/list/Dishlists; photo upload from library/camera permissions; private signed photos; plan/paywall displays server plan/allowances and honest no-billing state; RevenueCat sandbox purchase/restore/cancel/expire and Household link.
- AI Look/import with live provider keys: answers, limits, caps, retries and disable path; no food-safety certainty claims.
- Visual/UX acceptance of Angelo design system, dark/light, accessibility labels, dynamic type, tablet? (supportsTablet false), and no crashes/performance regressions on device.

## 11. Human food-safety and approval gates

- C4 recipe feedback study: 10 participants, >=7/10 give unprompted useful feedback, >=6 prefer v3; living-recipe edit wording and safety guard UX reviewed.
- C7 Look pan/photos: 100 independently labelled photos, >=85% agreement, zero food-safety certainty wording, provider/model configured; human label review.
- C12: Ben physical cook-through of all 20 starter dishes, including ingredient/step accuracy, cross-contamination guidance, temperature checks and corrections; record results.
- Allergen and food-safety copy review: labels, hidden allergens, cross-contamination reminder, safety notes/timers; confirm no claim that food is safe; generated allergen dictionary sync check passes.
- Privacy/legal: App Store privacy nutrition labels, retention wording for anonymised AI spend ledger and external stores (PostHog/Sentry/RevenueCat), deletion wording for shared households, terms/support URLs.
- Angelo final visual/design and product approval; Ben approval of release scope, AI spend limits and recipe content.

## 12. Ranked blockers and exact next steps

Ranked blockers:

1. Human/Apple/EAS credentials and product setup are absent: no TestFlight/native build has been produced; EAS projectId/ascAppId placeholder and App Store Connect products are not configured.
2. Hosted Supabase/Edge deployment and secrets are not configured: migrations not pushed, functions not deployed, Auth/Apple/email/Storage/Realtime/AI/RevenueCat live flows unverified.
3. Human gates not completed: C4 study, C7 100-photo evaluation, C12 Ben cook-through, food-safety/allergen copy and legal/privacy approval.
4. Product decisions above (delete policy, safety-edit policy, scaled replacement, clear-checked permanence, starter auto vs explicit, Dishlist offline/Realtime/delete/rename, offline support for new features).
5. Operational hardening before public launch: schedule retention cleanup, set AI rates/bounds/caps/enable switch, configure log drain/alerts and external-store retention.
6. Remaining known limitations (native speech-to-text, offline new features, no undelete/rename UI, sequential search paging, single AI spend counter serialization).

Exact next steps for Ben:

1. Review and decide the product questions in section 1.4, especially deletion permission and food-safety editing policy.
2. Cook through all 20 starter recipes (C12), record corrections/temperatures/cross-contamination notes; approve starter recipe wording after any fixes.
3. With ops, choose AI models, per-request bounds, USD rates, daily/monthly spend caps and enable AI only after hosted staging checks; verify real Look/import costs and limits.
4. Run C4 10-person feedback study and review Living Recipes proposals/output wording; complete C7 labelled-photo evaluation if launching Look.
5. Sign off App Store copy, free-forever promise, privacy wording and AI spend policy on a physical TestFlight build.

Exact next steps for Angelo:

1. Review and approve PR #15 (draft, unmerged) and its final check run; merge only after approval. Do not merge original PR #8/#9/#10 directly; they remain untouched references.
2. In staging/production Supabase: link project, backup, supabase db push all migrations through 20261226187200_starter_recipes.sql, deploy all 7 Edge Functions with correct flags, set Edge secrets and Auth Apple/email/anonymous/manual-linking/redirect settings, verify Storage/Realtime and RLS.
3. Configure AI operator settings (set_ai_enabled, set_ai_model_rate, set_ai_spend_caps, set_ai_request_bounds, plan limits) and schedule run_retention_cleanup as service role; set up log drain/alerts and external-store retention decisions.
4. Configure RevenueCat project/entitlements/offerings/webhook and App Store Connect products, Apple Developer capabilities, EAS projectId, EAS staging/production EXPO_PUBLIC_* env vars and ascAppId.
5. Build and upload staging and production iOS builds with EAS, install on physical iPhones, execute the section 10 acceptance checklist (including two-phone Realtime/offline and RevenueCat sandbox purchase/restore/cancel/expire), address any device issues, then submit for TestFlight/App Store only after Ben and your approvals.

## 13. Verification record and commands

- Local/CI command set used by workflows: npm install && npm run build && npm test (shared); app npm ci && npm run typecheck; node --experimental-strip-types --test app/src/core/tests/*.test.mjs; node --test app/src/data/tests/*.test.mjs plus strict tsc app/src/data/*.ts (c9-offline); supabase start -x studio,postgres-meta,vector,logflare; supabase db reset --no-seed; supabase test db; Node handler/evaluation tests; supabase/tests/integration HTTP/propose/loop/look/privacy/shopping-list/tonight/import-edge checks; local-stack real-stack tests; deno check/bundle/tests for Edge; perf-audit node-benchmarks and sql-benchmarks.
- New targeted coverage: 68 pgTAP assertions in supabase/tests/database/release_completion.test.sql (release recipe lifecycle, safety, deletion/history, ingredient search, scaled list, clear checked, history pagination, starter provisioning, Dishlists, export/RLS) and work-branch preflight verified app typecheck + all app/src/data tests pass; final PR #15 check results on the integrated release commit are the authoritative CI record (see PR #15 Checks).
- No hosted Supabase, live OpenAI, RevenueCat sandbox, App Store Connect, EAS build or physical iPhone check was run by this pass; those remain sections 1.2-1.4. Native/TestFlight builds are not claimed verified.
