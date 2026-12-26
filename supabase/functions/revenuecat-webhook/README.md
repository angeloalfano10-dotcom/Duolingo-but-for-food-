# C10 billing operations

Configure RevenueCat with the Supabase user UUID as its App User ID. Set the plus and household entitlement identifiers, the secret API key, and an exact webhook Authorization header value in server secrets. Deploy only the webhook with `--no-verify-jwt`, which lets RevenueCat send that header. The function authenticates the header and then fetches current entitlements from RevenueCat. Events never grant access on their own.

Enable AI in `butterthumb_private.ai_settings` after setting the paid daily Look limit. Populate `ai_model_rates` with the configured model's current input and output USD rates per million tokens. Unknown provider usage stays null. Local recipe rules log zero provider cost. A failed or unclear Look result releases its reservation, and its provider cost is still accounted for when usage was returned. Turn off `ai_settings.enabled` to stop new requests without affecting reads or exports.

Call `link_household_subscription` to link an active Household purchaser to one household they own. Plus and Household access are verified from the server snapshot and expiration. Free accounts have five successful Look checks in total and can use living recipes on the first three dishes in a household.

Angelo must configure the RevenueCat entitlement IDs, App Store products and sandbox, choose a paid Look daily limit, and verify purchase, cancellation, expiration and restore. No external credentials are required for the local handler tests.

Production accepts only non-sandbox store subscriptions. Set `REVENUECAT_ACCEPT_SANDBOX=true` in an isolated test deployment to accept only sandbox subscriptions there. Promotional or non-subscription entitlements are outside this integration.
