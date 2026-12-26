# C11 privacy endpoints

## Sanitized photo uploads

`photo-upload` accepts an authenticated POST with `{ "householdId", "uploadId", "jpeg" }`. `householdId` and `uploadId` are UUIDs, and `jpeg` is a base64 JPEG of at most 10 MiB after cleaning. The handler strips EXIF/GPS, XMP, comments and trailing bytes before storing the cleaned bytes under `<householdId>/<uploadId>.jpg` through the service role. It calculates a SHA-256 digest so retrying the same upload key and bytes is safe; reusing a key with different bytes or another user returns 409. Non-members receive 403.

The `household-photos` bucket no longer accepts direct authenticated inserts. Mobile uploads must call this endpoint before saving a recipe or cook photo. The mobile client must convert HEIC/PNG and other formats to JPEG first and bake the intended upright orientation into the pixels, because all EXIF orientation metadata is removed. Photos uploaded before this migration keep their original metadata unless they are re-uploaded or reprocessed.

## Account export

`account-export` requires an authenticated POST (empty JSON object is fine) and returns a private JSON attachment. It includes the account's Auth profile fields, household memberships, household-visible people, dishes, recipe versions, proposals, the user's authored cooks, invitations addressed to their email or for households they own, household photo keys, and 15-minute signed photo download URLs. When the C8 shopping-list tables and C10 entitlement/usage tables exist, it also includes household shopping items, the user's manual list contributions and tick requests, their AI request records, entitlement snapshots and sponsored household subscriptions. The response is `cache-control: no-store` and includes `exportedAt` and `photoDownloadExpiresInSeconds`.

Signed photo URLs use the caller's own Storage session and expire after 15 minutes; preserve the attachment and download desired photos before they expire. Direct authenticated calls to `export_account_data` are denied; the endpoint passes the verified user ID to the service-only RPC.

## Account deletion

`account-delete` requires an authenticated session and `{ "confirm": true }`. It is idempotent and resumable:

1. `prepare_account_deletion` locks the user's households, selects replacement ownership, marks sole-member households for retirement, queues the user's photos and removes household memberships. A recent unfinished photo upload returns 409 until it completes.
2. `account_deletion_photos` returns up to 100 remaining photo keys per batch. The endpoint deletes up to ten batches from private Storage; leftover photos return `202 { "status": "processing" }`. Retry the same request after a 202.
3. `remove_account_data` runs only after Storage reports no queued photos remain. It clears references to deleted photos on surviving dishes and cooks, deletes the user's authored cooks and their proposals, removes invitations addressed to their email, removes their personal C10 usage/subscription records, clears C8 attribution and tick requests while preserving shared list data, and deletes sole-member households that are still empty. It returns `true` when complete.
4. Auth deletion happens last. A missing Auth user (404) counts as deleted. If an earlier step fails, Auth stays available for retries; if Auth deletion itself fails, retrying the same request finishes it. After Auth deletion succeeds a retry receives 401 because the session is gone, which means deletion completed.

Shared households keep their recipes, other members' cooks and photos, people and shopping items. Ownership transfers to an existing owner if one remains, otherwise to the earliest remaining member. Only photos uploaded by the departing user (or in a household being retired) are removed, and references to them are cleared. People records are household-scoped and remain in a surviving household.

## Outstanding before hosted acceptance

- Confirm which PostHog, Sentry and RevenueCat records need separate deletion through their APIs; this repository can only delete Supabase Auth, PostgREST and Storage records.
- Decide whether C10 AI cost records may be deleted with the account or need anonymized retention for billing/audit; this implementation deletes them with the account.
- Reprocess any pre-existing uploaded photos that were stored before the sanitized upload boundary.
- Verify the endpoints against a hosted Supabase project with real Auth and Storage credentials, including a deleted-upload retry and a multi-photo (>100) account. Local CI covers the same handlers through the disposable Supabase stack.
