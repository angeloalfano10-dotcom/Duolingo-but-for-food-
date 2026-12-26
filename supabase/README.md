# Butterthumb database

Run `supabase start`, `supabase db reset --local`, and `supabase test db` from the repository root against a disposable local Supabase project. Only use `db reset` locally.

## Households and photos

Use the authenticated client's Supabase session. Query `households` to choose the active household. Pass the chosen household UUID to every household-scoped operation, even when a user belongs to only one household. The database checks membership independently of the app's selection.

- `create_household(household_name)` returns the new household UUID and creates its owner membership atomically.
- Owners use `create_household_invite(household, invite_email)` and share the returned invite UUID with the intended recipient. The invite can be accepted once, expires in seven days, and requires a signed-in account with the same confirmed email. `revoke_household_invite(household, invite)` revokes a pending invite. This integration returns a token for the app to share.
- Read `people` filtered by `household_id`. Write using `save_household_person` with the household, display name, and the three preference arrays. Omit `person` to create and pass the person's UUID to update. Map only `id`, `name`, `allergies`, `dislikes`, and `loves` to the shared `Person` shape.
- Upload to the private `household-photos` bucket with `upsert: false` and a key such as `<household UUID>/<photo UUID>.jpg`. The limit is 10 MiB. Store the object key separately from the view URL and use an authenticated download or a short-lived signed URL. A signed URL can be used by anyone who has it until it expires. Owners and uploading members can delete their permitted photos via the Storage API.

## Look (C7)

- Call `POST /functions/v1/look` with the signed-in bearer token and `{ versionId, stepId, jpeg, consent: true }`, where `jpeg` is base64 of a JPEG the app has already resized. The function removes JPEG metadata and trailing bytes before calling the vision provider with only the cleaned photo, the step text and its visual cue. It does not store the photo.
- The recipe version is read through the caller's session, so steps outside the caller's households return 404. Responses use the shared `LookAnswer` shape with server-authored `headline` and `detail`; provider text is never shown. Unknown or unreadable provider output becomes `unclear`; missing provider configuration returns 503 and provider failures 502 so the app can retry. Invalid or truncated photos return `unclear` for a retake.
- `ready` only means a visible cue looks present. No server answer claims food is safe to eat, and a thermometer or tasting still decides safety. The 100-photo, 85% evaluation lives in `packages/ai/evaluations/look/`.

## Dishes, cooking history and proposals

- C5 should call the service-only `create_recipe` RPC with the user's ID from verified authentication, the active household UUID, and the parsed recipe. The database checks membership, creates version 1 atomically and keeps the source URL. Pass a Storage object key as `photo` only when it already exists in that household.
- Use the signed-in session for `get_recipe`, `search_recipes`, `save_recipe_cook`, and `recipe_cooks`. The JSON payloads use the shared field names. To add a `photoUrl`, resolve the scoped `photo_key` on the corresponding `dishes` or `cooks` row through private Storage. The calendar query uses UTC months in `YYYY-MM` format. For offline retries, keep the same client-generated UUID in `mutation_id` and resend the same data. Leave `dish` and `version` empty for an unlinked cook. When logging a known recipe, pass the version that was cooked.
- C4 should load the verified user's cook and current recipe before generating edits. Call the service-only `create_recipe_proposal` RPC with the authenticated actor ID, cook ID, and the exact version UUID used to draft the proposal in `expected_base`. Each edit identifies a field on that version and supplies its current value in `from`. A stale version returns SQLSTATE `40001`; refresh the recipe before drafting again.
- Members can call `accept_recipe_proposal` or `reject_recipe_proposal`. To edit on acceptance, pass the full replacement change list. A step that carries a `safetyNote` cannot have its `timerSeconds` shortened below the recorded time, either when a proposal is created or when a member edits the changes on acceptance; extending it, editing its wording, and shortening steps without a safety note remain allowed. To show history, read `recipe_versions` filtered by dish and ordered by `number`. `restore_recipe_version` copies a selected version into a new version and advances the active pointer. These database operations do not alter the shared TypeScript interface.

## Plans, AI limits and cost (C10)

- The app reads its plan with `household_plan(household)` using the signed-in session. It shows the plan, whether AI is on, entitlement end dates, and per feature the allowance window and how much the caller has used. It cannot change anything.
- Every AI request is reserved server side before the provider is called: `reserve_ai_request(actor, household, feature, model, dish?)` returns a request id, and `finish_ai_request(request_id, outcome, tokens_in, tokens_out)` records the outcome and token counts. Both are service-role only; allowance, the off switch, model rates and global spending caps are enforced inside the database, so a client cannot raise its own limits. Features are `look`, `living_recipe` and `import`.
- Limits are rows in `plan_limits` (plan, feature, period, allowance) and rates are rows in `ai_model_rates`. Operators change them with `set_plan_limit`, `set_ai_model_rate`, `set_ai_spend_caps` and `set_ai_enabled`; `ai_cost_summary(from, to)` reports requests, tokens and USD cost per feature and model. Details are in `supabase/functions/revenuecat-webhook/README.md`.
- Every reservation counts as one attempt once it is made, including `unanswered` and `failed` provider outcomes. A free plan therefore cannot make unlimited billable Look/import calls by submitting unclear photos or forcing provider errors. Stale reservations are never silently refunded. The housekeeping plan view reports the same count.
- RevenueCat purchases arrive at the `revenuecat-webhook` function, which authenticates the shared header and then records the current subscriber snapshot with `record_revenuecat_entitlements`. A Household purchase is attached to one owned household with `link_household_subscription`.
