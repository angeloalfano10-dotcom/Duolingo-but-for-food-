# Butterthumb database

Run `supabase start`, `supabase db reset --local`, and `supabase test db` from the repository root against a disposable local Supabase project. Only use `db reset` locally.

## Households and photos

Use the authenticated client's Supabase session. Query `households` to choose the active household. Pass the chosen household UUID to every household-scoped operation, even when a user belongs to only one household. The database checks membership independently of the app's selection.

- `create_household(household_name)` returns the new household UUID and creates its owner membership atomically.
- Owners use `create_household_invite(household, invite_email)` and share the returned invite UUID with the intended recipient. The invite can be accepted once, expires in seven days, and requires a signed-in account with the same confirmed email. `revoke_household_invite(household, invite)` revokes a pending invite. This integration returns a token for the app to share.
- Read `people` filtered by `household_id`. Write using `save_household_person` with the household, display name, and the three preference arrays. Omit `person` to create and pass the person's UUID to update. Map only `id`, `name`, `allergies`, `dislikes`, and `loves` to the shared `Person` shape.
- Upload to the private `household-photos` bucket with `upsert: false` and a key such as `<household UUID>/<photo UUID>.jpg`. The limit is 10 MiB. Store the object key separately from the view URL and use an authenticated download or a short-lived signed URL. A signed URL can be used by anyone who has it until it expires. Owners and uploading members can delete their permitted photos via the Storage API.
