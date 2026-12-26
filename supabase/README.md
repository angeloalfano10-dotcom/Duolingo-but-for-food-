# Butterthumb database

Run `supabase start`, `supabase db reset --local`, and `supabase test db` from the repository root against a disposable local Supabase project. Only use `db reset` locally.

## Households and photos

Use the authenticated client's Supabase session. Query `households` to choose the active household. Pass the chosen household UUID to every household-scoped operation, even when a user belongs to only one household. The database checks membership independently of the app's selection.

- `create_household(household_name)` returns the new household UUID and creates its owner membership atomically.
- Owners use `create_household_invite(household, invite_email)` and share the returned invite UUID with the intended recipient. The invite can be accepted once, expires in seven days, and requires a signed-in account with the same confirmed email. `revoke_household_invite(household, invite)` revokes a pending invite. This integration returns a token for the app to share.
- Read `people` filtered by `household_id`. Write using `save_household_person` with the household, display name, and the three preference arrays. Omit `person` to create and pass the person's UUID to update. Map only `id`, `name`, `allergies`, `dislikes`, and `loves` to the shared `Person` shape.
- Upload photos through the authenticated `photo-upload` Edge Function: send the active household UUID, a stable per-upload UUID and a base64 JPEG. It strips GPS/EXIF metadata and trailing bytes before storing the cleaned object under `<household UUID>/<upload UUID>.jpg` in the private `household-photos` bucket through the trusted server session. Direct authenticated inserts are disabled so every new photo passes through metadata removal. Convert HEIC/PNG to JPEG on the device and bake orientation into the pixels first. Store the returned object key separately from the view URL and use an authenticated download or a short-lived signed URL. A signed URL can be used by anyone who has it until it expires. Owners and uploading members can delete their permitted photos via the Storage API.

## Look (C7)

- Call `POST /functions/v1/look` with the signed-in bearer token and `{ versionId, stepId, jpeg, consent: true }`, where `jpeg` is base64 of a JPEG the app has already resized. The function removes JPEG metadata and trailing bytes before calling the vision provider with only the cleaned photo, the step text and its visual cue. It does not store the photo.
- The recipe version is read through the caller's session, so steps outside the caller's households return 404. Responses use the shared `LookAnswer` shape with server-authored `headline` and `detail`; provider text is never shown. Unknown or unreadable provider output becomes `unclear`; missing provider configuration returns 503 and provider failures 502 so the app can retry. Invalid or truncated photos return `unclear` for a retake.
- `ready` only means a visible cue looks present. No server answer claims food is safe to eat, and a thermometer or tasting still decides safety. The 100-photo, 85% evaluation lives in `packages/ai/evaluations/look/`.

## Dishes, cooking history and proposals

- C5 should call the service-only `create_recipe` RPC with the user's ID from verified authentication, the active household UUID, and the parsed recipe. The database checks membership, creates version 1 atomically and keeps the source URL. Pass a Storage object key as `photo` only when it already exists in that household.
- Use the signed-in session for `get_recipe`, `search_recipes`, `save_recipe_cook`, and `recipe_cooks`. The JSON payloads use the shared field names. To add a `photoUrl`, resolve the scoped `photo_key` on the corresponding `dishes` or `cooks` row through private Storage. The calendar query uses UTC months in `YYYY-MM` format. For offline retries, keep the same client-generated UUID in `mutation_id` and resend the same data. Leave `dish` and `version` empty for an unlinked cook. When logging a known recipe, pass the version that was cooked.
- C4 should load the verified user's cook and current recipe before generating edits. Call the service-only `create_recipe_proposal` RPC with the authenticated actor ID, cook ID, and the exact version UUID used to draft the proposal in `expected_base`. Each edit identifies a field on that version and supplies its current value in `from`. A stale version returns SQLSTATE `40001`; refresh the recipe before drafting again.
- Members can call `accept_recipe_proposal` or `reject_recipe_proposal`. To edit on acceptance, pass the full replacement change list. To show history, read `recipe_versions` filtered by dish and ordered by `number`. `restore_recipe_version` copies a selected version into a new version and advances the active pointer. These database operations do not alter the shared TypeScript interface.

## Plans, AI limits and cost (C10)

- The app reads its plan with `household_plan(household)` using the signed-in session. It shows the plan, whether AI is on, entitlement end dates, and per feature the allowance window and how much the caller has used. It cannot change anything.
- Every AI request is reserved server side before the provider is called: `reserve_ai_request(actor, household, feature, model, dish?)` returns a request id, and `finish_ai_request(request_id, outcome, tokens_in, tokens_out)` records the outcome and token counts. Both are service-role only; allowance, the off switch and model rates are enforced inside the database, so a client cannot raise its own limits. Features are `look`, `living_recipe` and `import`.
- Limits are rows in `plan_limits` (plan, feature, period, allowance) and rates are rows in `ai_model_rates`. Operators change them with `set_plan_limit`, `set_ai_model_rate` and `set_ai_enabled`; `ai_cost_summary(from, to)` reports requests, tokens and USD cost per feature and model. Details are in `supabase/functions/revenuecat-webhook/README.md`.
- RevenueCat purchases arrive at the `revenuecat-webhook` function, which authenticates the shared header and then records the current subscriber snapshot with `record_revenuecat_entitlements`. A Household purchase is attached to one owned household with `link_household_subscription`.

## Privacy, export and account deletion (C11)

- `photo-upload`, `account-export` and `account-delete` are authenticated Edge Functions documented in `supabase/functions/account-delete/README.md`.
- `prepare_account_deletion(actor)`, `account_deletion_photos(actor)`, `remove_account_data(actor)` and `export_account_data(actor)` are service-role-only RPCs. The Edge Functions pass the verified user ID from `auth.uid()` equivalent authentication.
- Deletion removes the user's private Storage photos, authored cooks, invitations addressed to their email, personal C8/C10 records, memberships and sole-member households, then deletes the Auth user last. Shared households survive with ownership transferred to an existing owner or the earliest remaining member, and other members' recipes, cooks and photos remain. Retrying after a partial failure or 202 resumes without duplicating work.
- Export returns the caller's account profile, memberships, household-visible data, authored cooks, invites, photos with short-lived signed URLs, and (when those migrations are present) C8 shopping-list and C10 usage/entitlement records.

## Shopping list

- Use the authenticated client with the active household UUID. `get_shopping_list(household)` returns the shared list as JSON rows with the shared `ListItem` fields (`id`, `name`, `amount`, `aisle`, `forDishes`, `probablyHave`, `ticked`), ordered by store aisle and then name. Only household members can call it; other households get SQLSTATE `42501`.
- `add_recipe_to_list(household, dish)` reads the dish's current recipe version and adds one contribution per ingredient, keyed by `(dish, ingredient)`. Calling it again for the same dish refreshes rather than duplicates the contribution, and a later recipe version replaces the old amounts instead of stacking. The caller and dish must both belong to the household.
- `add_shopping_list_item(household, item_name, quantity, unit, estimated, probably_have, mutation_id)` adds a manual item or merges it with the same normalized name. Keep a stable `mutation_id` across offline retries; replaying the same payload returns the original item id, while reusing it with different data raises SQLSTATE `23505`. Quantity is positive or null; `to_taste` takes no quantity.
- `tick_shopping_item(item, ticked, expected_version, mutation_id)` completes or unticks an item. Without `expected_version`, the latest write wins under the household list lock. Pass the item's `version` from `shopping_list_items` (or from the Realtime payload) in `expected_version` to reject a stale edit with SQLSTATE `40001`. Keep a stable `mutation_id` for retries: replaying a completed mutation returns its original resulting version without overwriting a newer change from another phone; reusing it with different data raises `23505`.
- Compatible units merge deterministically: `tsp` and `tbsp` convert to `ml` (5 ml and 15 ml), while grams, millilitres, pieces, cloves, pinches, and `to_taste` remain separate. Amount strings combine incompatible groups with ` + `, mark estimated numeric amounts with `about `, and show unknown amounts as `a bit` or `to taste`. Names match case-insensitively with simple plural folding; the first display name is kept.
- Aisles are assigned by ingredient keywords (`Produce`, `Meat`, `Fish`, `Dairy`, `Bakery`, `Dry goods`, `Frozen`, `Drinks`, otherwise `Other`) and returned in store-route order.
- Realtime is enabled for `shopping_list_items` with full row identity and household-scoped select RLS. Subscribe to changes on that table filtered by `household_id=eq.<household UUID>` and reload through `get_shopping_list`; every actual amount, completion, or link change updates the item row and advances its `version`. Direct table writes are disabled; all edits go through the RPCs.

## Tonight

- Use the signed-in session to call `tonight_pick(household, eater_ids, mode, exclude_dishes)`. `mode` is `normal`, `quick` (dishes of 30 minutes or less) or `cant_be_bothered`. `exclude_dishes` defaults to empty.
- The function checks household membership and rejects null or non-household eaters. An empty or null eater list returns SQL null because allergies cannot be screened.
- Allergy screening runs before ranking. It checks ingredient names, dish names and step text against typed allergies, including common food names such as butter for dairy, prawns for shellfish or nuts for peanuts and tree nuts. A dish with missing ingredient data is excluded when any selected eater has an allergy. An allergy that cannot be turned into food words also returns no recommendation.
- Ranking uses cooking history, recipe minutes, selected eaters' loves and dislikes, servings and the chosen mode. Reasons quote only stored facts: minutes, steps, a matched love or the last-made date.
- The result uses the shared `TonightPick` JSON shape and is SQL null when no dish fits. `missing` is an empty array until a shopping-list source exists; C8 can supply it later.
