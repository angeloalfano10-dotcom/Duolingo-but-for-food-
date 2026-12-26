# Butterthumb database

Run `supabase start`, `supabase db reset --local`, and `supabase test db` from the repository root against a disposable local Supabase project. Only use `db reset` locally.

## Households and photos

Use the authenticated client's Supabase session. Query `households` to choose the active household. Pass the chosen household UUID to every household-scoped operation, even when a user belongs to only one household. The database checks membership independently of the app's selection.

- `create_household(household_name)` returns the new household UUID and creates its owner membership atomically.
- Owners use `create_household_invite(household, invite_email)` and share the returned invite UUID with the intended recipient. The invite can be accepted once, expires in seven days, and requires a signed-in account with the same confirmed email. `revoke_household_invite(household, invite)` revokes a pending invite. This integration returns a token for the app to share.
- Read `people` filtered by `household_id`. Write using `save_household_person` with the household, display name, and the three preference arrays. Omit `person` to create and pass the person's UUID to update. Map only `id`, `name`, `allergies`, `dislikes`, and `loves` to the shared `Person` shape.
- Upload to the private `household-photos` bucket with `upsert: false` and a key such as `<household UUID>/<photo UUID>.jpg`. The limit is 10 MiB. Store the object key separately from the view URL and use an authenticated download or a short-lived signed URL. A signed URL can be used by anyone who has it until it expires. Owners and uploading members can delete their permitted photos via the Storage API.

## Dishes, cooking history and proposals

- C5 should call the service-only `create_recipe` RPC with the user's ID from verified authentication, the active household UUID, and the parsed recipe. The database checks membership, creates version 1 atomically and keeps the source URL. Pass a Storage object key as `photo` only when it already exists in that household.
- Use the signed-in session for `get_recipe`, `search_recipes`, `save_recipe_cook`, and `recipe_cooks`. The JSON payloads use the shared field names. To add a `photoUrl`, resolve the scoped `photo_key` on the corresponding `dishes` or `cooks` row through private Storage. The calendar query uses UTC months in `YYYY-MM` format. For offline retries, keep the same client-generated UUID in `mutation_id` and resend the same data. Leave `dish` and `version` empty for an unlinked cook. When logging a known recipe, pass the version that was cooked.
- C4 should load the verified user's cook and current recipe before generating edits. Call the service-only `create_recipe_proposal` RPC with the authenticated actor ID, cook ID, and the exact version UUID used to draft the proposal in `expected_base`. Each edit identifies a field on that version and supplies its current value in `from`. A stale version returns SQLSTATE `40001`; refresh the recipe before drafting again.
- Members can call `accept_recipe_proposal` or `reject_recipe_proposal`. To edit on acceptance, pass the full replacement change list. To show history, read `recipe_versions` filtered by dish and ordered by `number`. `restore_recipe_version` copies a selected version into a new version and advances the active pointer. These database operations do not alter the shared TypeScript interface.

## Tonight

- Use the signed-in session to call `tonight_pick(household, eater_ids, mode, exclude_dishes)`. `mode` is `normal`, `quick` (dishes of 30 minutes or less) or `cant_be_bothered`. `exclude_dishes` defaults to empty.
- The function checks household membership and rejects null or non-household eaters. An empty or null eater list returns SQL null because allergies cannot be screened.
- Allergy screening runs before ranking. It checks ingredient names, dish names and step text against typed allergies, including common food names and aliases such as butter for dairy, prawns for shellfish, seafood and sea food for both shellfish and fish, shell fish and shell-fish for shellfish, or nuts for peanuts and tree nuts. A dish with missing ingredient data is excluded when any selected eater has an allergy. An allergy that cannot be turned into food words also returns no recommendation.
- Ranking uses cooking history, recipe minutes, selected eaters' loves and dislikes, servings and the chosen mode. Reasons quote only stored facts: minutes, steps, a matched love or the last-made date.
- The result uses the shared `TonightPick` JSON shape and is SQL null when no dish fits. `missing` is an empty array until a shopping-list source exists; C8 can supply it later.
