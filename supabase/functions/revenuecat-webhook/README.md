# C10 billing operations

Configure RevenueCat with the Supabase user UUID as its App User ID. Set the plus and household entitlement identifiers, the secret API key, and an exact webhook Authorization header value in server secrets. Deploy only the webhook with `--no-verify-jwt`, which lets RevenueCat send that header. The function compares that header in constant time, then fetches the current subscriber snapshot from RevenueCat for every UUID alias on the event. Events never grant access on their own; the snapshot decides, and older snapshots cannot overwrite newer ones. Provider failures return 502 so RevenueCat retries.

## Turning AI on and pricing it (service role only)

`ai_settings.enabled` is the AI off switch. It ships switched off, so every AI request fails closed until an operator turns it on. No client can flip it: `set_ai_enabled`, `set_plan_limit`, `set_ai_model_rate` and `ai_cost_summary` are granted to `service_role` only, and the tables live in the private schema with no grants to `authenticated`.

- `set_ai_enabled(true|false)` — turns new AI reservations on or off. Requests already reserved can still be finished and recorded while it is off; no new reservation is accepted.
- `set_ai_model_rate(model, usd_per_million_in, usd_per_million_out)` — records the provider's published rates. A model without a rate fails closed (`PT503`). Local living recipe rules use `local-rules` at zero.
- `set_plan_limit(plan, feature, period, allowance)` — changes a plan allowance without an app release. `plan` is `free` or `plus`, `feature` is `look`, `living_recipe` or `import`, `period` is `lifetime`, `day` (UTC) or `month` (UTC), and `allowance` is a positive whole number or null for unlimited. `living_recipe` is always `lifetime`: its free limit is counted in dishes, not requests.
- `ai_cost_summary(from, to)` — per feature and model: requests, answered/unanswered/failed/in-flight counts, tokens and summed USD cost for the period.

Seeded defaults: free look 5 in total, free living recipes on the first 3 dishes, free photo import 5 per UTC month; plus look 10 per UTC day, plus living recipes unlimited, plus photo import 100 per UTC month. Every reservation is a row in `ai_requests` with the rate in force at the time, and the cost per request is a stored column: `(input_tokens * input_rate + output_tokens * output_rate) / 1,000,000`. Unknown provider usage stays null.

## How requests are gated

Every server function that calls an AI provider reserves before calling it: `reserve_ai_request(actor, household, feature, model, dish?)` checks household membership, the off switch, the plan's allowance (serialized per user with an advisory lock) and the model rate, and inserts the reservation. The provider call then finishes it with `finish_ai_request(request_id, outcome, tokens_in, tokens_out)`. `look` and `propose` do this through `_shared/meter.mjs` (`trackAi`). `import-recipe`'s photo transcription is metered on `feature = 'import'` when the C5 branch is merged (its fixtures do not call the provider). A failed or unclear Look answer releases its allowance but still logs its provider cost when usage came back.

## Plan view for the app

Call `household_plan(household)` with the signed-in session: it returns `plan`, `aiEnabled`, `plusUntil`, `householdUntil` and, per feature, the current allowance window and how much the caller has used. It is read-only.

## Household sharing

Call `link_household_subscription` to link an active Household purchaser to one household they own. Plus and Household access are verified from the server snapshot and expiration.

Angelo must configure the RevenueCat entitlement IDs, App Store products and sandbox, choose product prices and allowances, populate model rates, and verify purchase, cancellation, expiration and restore. No external credentials are required for the local handler tests.

Production accepts only non-sandbox store subscriptions. Set `REVENUECAT_ACCEPT_SANDBOX=true` in an isolated test deployment to accept only sandbox subscriptions there. Promotional or non-subscription entitlements are outside this integration.
