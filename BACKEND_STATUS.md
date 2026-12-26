# Butterthumb backend status

C2 and C3 are on `main` after Angelo approved both current heads. DeepSeek can start the C5 importer and C8 shopping list. DeepSeek #2 can build C6 against the merged data contracts, with its Stage 3 acceptance still gated on the real import–cook–feedback–revision loop. Keep the C5 root test command when its PR merges.

| Task | Owner | State |
| --- | --- | --- |
| C1 | Codex and DeepSeek | [Merged #1](https://github.com/thtsben2/butterthumb/pull/1). Shared types and fixtures. |
| C2 | Codex | [Merged #4](https://github.com/thtsben2/butterthumb/pull/4). Household and private Storage isolation. 26 database assertions and local Supabase HTTP checks passed. |
| C3 | Codex | [Merged #5](https://github.com/thtsben2/butterthumb/pull/5). Immutable recipe versions, proposal decisions, cooking history and idempotent cook saves. 30 database assertions and local Supabase HTTP checks passed. |
| C4 | Codex | [Draft #7](https://github.com/thtsben2/butterthumb/pull/7), `chatgpt/c4`. Server-side grounded rules pass all 50 scenarios. Review and the documented 10-person study still gate acceptance. |
| C5 | DeepSeek #1 | [PR #3](https://github.com/thtsben2/butterthumb/pull/3), `chatgpt/c5`. Importer against C3's service-only `create_recipe`: parser, SSRF-hardened link fetch (mapped IPv6/NAT64/6to4, pinned DNS, streamed 2 MB cap, fail-closed resolution), vision-provider OCR with token usage, 30 fixtures passing, authenticated `import-recipe` Edge Function checking session then household membership and saving with source/estimate flags kept. Import graph uses `.ts` specifiers with TS emit rewriting so Supabase CLI 3.8.0 local start resolves it; probe run https://github.com/thtsben2/butterthumb/actions/runs/51963394182/job/160661558478 passed `supabase start`, all migrations, pgTAP 128 assertions, HTTP checks and the real authenticated Edge Runtime smoke. C10 `import` metering and cost records wired with provider usage and a fail-closed default; only explicit `IMPORT_ALLOW_UNMETERED=true` opt-in skips a missing RPC on pre-C10 local stacks, with `deno test` metering regressions in edge CI. Real vision provider and live URL network import remain unverified (fake provider/fetch tests only). |
| C6 | DeepSeek #2 | `chatgpt/c6`. Use household recipe and people inputs. Ingredient-incomplete imports need exclusion from allergy-safe picks. |
| C7 | Codex | `chatgpt/c7`. Vision provider adapter, consent, photo cleaning and server-authored answers. Local handler and grader tests passed. Ben supplies 100 labelled photos. Validate at least 85% agreement after Stage 2 and configure the provider. |
| C8 | DeepSeek #3 | `chatgpt/c8`. Coordinate the list tick RPC with C9. Each item needs a revision and replay-safe mutation UUID. A stale revision returns a conflict and must leave the current tick intact. |
| C9 | Codex | `chatgpt/c9`. SQLite outbox, cache, retry and conflict resolution passed local tests. Needs Angelo's Expo SQLite and lifecycle wiring, C8's list RPC, and a flight-mode and reconnect check on iOS. |
| C10 | Codex | `chatgpt/c10`. Server entitlements, cost records and kill switch. Eight SQL assertions and three handler tests passed locally. Angelo configures RevenueCat sandbox, entitlement IDs and store products. Model pricing and paid fair-use limits require operator configuration. |
| C11 | Codex | `chatgpt/c11`. User-scoped export, resumable deletion and private JPEG sanitization. Ten SQL assertions and four handler tests passed locally. Review shared ownership and integrate C8 and any external data stores before hosted acceptance. |
| C12 | Ben | [Recipes written in #2](https://github.com/thtsben2/butterthumb/pull/2). Ben owns the physical cook-through. |
| Backend QA | DeepSeek #4 | `chatgpt/backend-qa`. Owns shared database and Edge Function CI. Codex provides targeted local verification. |

The shared TypeScript API and Angelo's folders are unchanged. Later-stage branches are for review and integration preparation. Their stage gates remain in effect.
