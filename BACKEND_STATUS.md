# Butterthumb backend status

C2 and C3 are on `main` after Angelo approved both current heads. DeepSeek can start the C5 importer and C8 shopping list. DeepSeek #2 can build C6 against the merged data contracts, with its Stage 3 acceptance still gated on the real import–cook–feedback–revision loop. Keep the C5 root test command when its PR merges.

| Task | Owner | State |
| --- | --- | --- |
| C1 | Codex and DeepSeek | [Merged #1](https://github.com/thtsben2/butterthumb/pull/1). Shared types and fixtures. |
| C2 | Codex | [Merged #4](https://github.com/thtsben2/butterthumb/pull/4). Household and private Storage isolation. 26 database assertions and local Supabase HTTP checks passed. |
| C3 | Codex | [Merged #5](https://github.com/thtsben2/butterthumb/pull/5). Immutable recipe versions, proposal decisions, cooking history and idempotent cook saves. 30 database assertions and local Supabase HTTP checks passed. |
| C4 | Codex | [Draft #7](https://github.com/thtsben2/butterthumb/pull/7), `chatgpt/c4`. Server-side grounded rules pass all 50 scenarios. Review and the documented 10-person study still gate acceptance. |
| C5 | DeepSeek #1 | `chatgpt/c5`. Implement the importer against C3's service-only `create_recipe` RPC. Preserve source and estimate flags. |
| C6 | DeepSeek #2 | `chatgpt/c6`. Use household recipe and people inputs. Ingredient-incomplete imports need exclusion from allergy-safe picks. |
| C7 | Codex | `chatgpt/c7`. Vision provider adapter, consent, photo cleaning and server-authored answers. Local handler and grader tests passed. Ben supplies 100 labelled photos. Validate at least 85% agreement after Stage 2 and configure the provider. |
| C8 | DeepSeek #3 | `chatgpt/c8`. Coordinate the list tick RPC with C9. Each item needs a revision and replay-safe mutation UUID. A stale revision returns a conflict and must leave the current tick intact. |
| C9 | Codex | `chatgpt/c9`. SQLite outbox, cache, retry and conflict resolution passed local tests. Needs Angelo's Expo SQLite and lifecycle wiring, C8's list RPC, and a flight-mode and reconnect check on iOS. |
| C10 | Codex draft, completed by DeepSeek #1 | `chatgpt/c10`, [PR #11](https://github.com/thtsben2/butterthumb/pull/11). Plan limits as data (`plan_limits`), server-side reservation and cost logging per request, price table (`ai_model_rates`), AI off switch that fails closed, service-role-only ops RPCs (`set_ai_enabled`, `set_plan_limit`, `set_ai_model_rate`, `ai_cost_summary`), read-only `household_plan` for the app, and `propose` wired through the meter too. Handler tests and the pgTAP suite `supabase/tests/database/entitlements.test.sql` run in CI (`.github/workflows/entitlements.yml`). Still needs RevenueCat sandbox/credentials, store products, product prices, model rates and paid allowances chosen by Angelo. |
| C11 | Codex draft, completed by backend #3 | `chatgpt/c11`, [PR #12](https://github.com/thtsben2/butterthumb/pull/12). Account deletion (private Storage, then database, then Auth last), idempotent household ownership transfer, private JPEG metadata stripping, and export with C8/C10 data and the upload ledger. CI on `55fd157`: 5 pgTAP files / 197 assertions, disposable-stack Auth/PostgREST/Storage integration, handler and shared tests all pass. Before hosted acceptance: deploy the three functions with hosted Auth/Storage secrets (Agent #4), re-run against the merged C8 shopping-list migration, and decide RevenueCat/PostHog/Sentry deletion and sponsored Household access (Agent #6). |
| C12 | Ben | [Recipes written in #2](https://github.com/thtsben2/butterthumb/pull/2). Ben owns the physical cook-through. |
| Backend QA | DeepSeek #4 | `chatgpt/backend-qa`. Owns shared database and Edge Function CI. Codex provides targeted local verification. |

The shared TypeScript API and Angelo's folders are unchanged. Later-stage branches are for review and integration preparation. Their stage gates remain in effect.
