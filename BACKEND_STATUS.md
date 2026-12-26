# Butterthumb backend status

| Task | Owner | Status and integration |
| --- | --- | --- |
| C1 | DeepSeek, Codex audit | Merged in [PR #1](https://github.com/thtsben2/butterthumb/pull/1). TypeScript build and 40 shared tests passed. Angelo can use the fixtures from `main`. |
| C2 | Codex | `chatgpt/c2`, [PR #4](https://github.com/thtsben2/butterthumb/pull/4). Household and people isolation, one-use email-bound invitations, private Storage. 26 pgTAP assertions passed. Awaiting Angelo's approval. |
| C3 | Codex | `chatgpt/c3`, [PR #5](https://github.com/thtsben2/butterthumb/pull/5), stacked on C2. Immutable recipe versions, proposals and cooking history. 30 pgTAP assertions passed, including retries after photo deletion. Awaiting Angelo's approval and C2 merge. |
| C4 | Codex | Requires C3 and the 10-person feedback gate. |
| C5 | DeepSeek | [PR #3](https://github.com/thtsben2/butterthumb/pull/3) has 30 fixture inputs and 7 passing fixture checks. Importer starts after C3 merges. Preserve the root test script's `packages/ai` command. |
| C6 | DeepSeek | C3 provides the recipe and people inputs. Stage 3 follows the working import, cook, feedback and revision loop. |
| C7 | Codex | Stage 3. Needs 100 labelled photos and human evaluation at 85% agreement. |
| C8 | DeepSeek | Can start after C3 merges. C9 will integrate offline list edits. |
| C9, C10, C11 | Codex | Stage 4. C10 needs RevenueCat test configuration. |
| C12 | DeepSeek and Ben | [PR #2](https://github.com/thtsben2/butterthumb/pull/2) has 20 starters and 46 passing shared and content tests. All 20 loaded through C3 in a disposable household. Cooking and recipe corrections remain open. |

The C2 and C3 SQL tests ran on PostgreSQL 17 with local Auth and Storage schema fixtures. Full Supabase service verification remains pending. The review summaries on both PRs cover RLS, versioning, tests and frontend integration. The shared TypeScript API and frontend folders are unchanged. `CONCEPT.md`, `BRAND.md`, `PLAN.md`, and the design mockup files were absent during C1 review. The swarm has since supplied concept, brand and plan documents in PR #6.

## Preparation for later stages

- **C4** — Use the exact C3 version that supplied the prompt and pass it back as `expected_base`. The 50 cases should cover specific corrections, vague feedback, invented IDs, conflicting edits, stale versions and unsafe edits. Validate each result against the base recipe before persistence.
- **C7** — Record the recipe step, photo, agreed verdict, and whether the image is interpretable for each labelled case. Score model verdict agreement separately from food safety wording so any claim that food is safe to eat fails independently of the 85% target.
- **C9** — Keep a stable `mutation_id` across retries. Exercise app termination offline, reconnect, replay and household changes. C8 needs to supply the server-side conflict rules for shared list ticks.
- **C10** — Verify the server's entitlement check and kill switch before provider calls. Test expired access, repeated RevenueCat events and failed provider requests. Cost logging needs the provider's usage units and pricing plus RevenueCat sandbox setup.
- **C11** — Inventory Auth identities, household membership and invites, dish and cook photo keys, cook authorship and retained AI or service records. Verify export scope, metadata removal and both database and Storage deletion, including retried cleanup. Shared household retention needs an agreed policy before implementing deletion.
