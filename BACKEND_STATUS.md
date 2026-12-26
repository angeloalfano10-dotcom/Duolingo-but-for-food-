# Butterthumb backend status

Only C1, C2 and C3 are on `main`. Backend QA PR #13 is green and ready for cross-team approval; it
brings the disposable Supabase database/Edge workflow to `main` and should land first so future
backend PRs are checked against real Auth, PostgREST, Storage, pgTAP and Edge Runtime.

## Integration order

1. **#13 Backend QA** — merge after Angelo's review. Shared database CI is green on `05d64cc`
   and `73f1742`; the integrated all-feature and Stage 2 loop probes are green.
2. **#8 C8 shopping list** — independent verification is green; unblocks C9 and C11's C8 hooks.
3. **#7 C4 living recipes + #3 C5 import** — the Stage 2 real loop (import → cook → feedback →
   version 2). C4 is independently verified and waits on the documented 10-person study. C5 checks
   are green at `3b61ed7`; the all-feature probe passed the real authenticated import Edge Runtime
   smoke with C4/C6/C7/C8/C10/C11 present, and the Stage 2 loop probe passed on `f87e6b2`.
4. **#9 C7 Look → #11 C10 plans/metering → #12 C11 privacy** — respect this stack order. C7 must
   merge current C4 first; C10's `propose-handler.mjs` conflicts with current C4 and needs the
   combined change from the integration probe; C11 follows C10. Stage 3/4 operator gates remain.
5. **#14 C6 Tonight** — independent QA and all-feature probe are green; Stage 3 gate waits on the
   real loop. **#10 C9 offline** — follows C8 and needs Angelo's Expo SQLite/lifecycle and device
   flight-mode check. **#2 C12 starters** — waits for Ben's cook-through and resolution of the four
   open content review findings.

## Task status

| Task | Owner | State |
| --- | --- | --- |
| C1 | Codex and DeepSeek | [Merged #1](https://github.com/thtsben2/butterthumb/pull/1). Shared types and fixtures. |
| C2 | Codex | [Merged #4](https://github.com/thtsben2/butterthumb/pull/4). Household and private Storage isolation. |
| C3 | Codex | [Merged #5](https://github.com/thtsben2/butterthumb/pull/5). Immutable versions, proposal decisions, cooking history. |
| C4 | Codex | [Draft #7](https://github.com/thtsben2/butterthumb/pull/7), `chatgpt/c4`. QA probe and all-feature probe passed migrations, pgTAP, HTTP, 50-case evaluation, handler tests, Deno check and the `propose.mjs`/Stage 2 loop Edge Runtime checks. No provider keys or model configuration are required (grounded rules). Safety-note timers cannot be shortened silently; vague or unsafe feedback asks or makes no edit. Human 10-person study still gates acceptance. |
| C5 | DeepSeek #1 | [PR #3](https://github.com/thtsben2/butterthumb/pull/3), `chatgpt/c5`, head `3b61ed7`. All four PR checks are green. The import graph loads in Supabase CLI 3.8.0; the all-feature probe passed the real authenticated `edge-import-recipe.mjs` Edge Runtime check alongside C4/C6/C7/C8/C10/C11, the Stage 2 loop probe passed (import → cook → propose → accept version 2), and the C10 `import` meter/cost hookup with missing-RPC fallback is verified in the combined stack. Live URL/vision provider runs remain unverified (fake provider/fetch tests only). Privacy integration note: the `photoBase64` path currently sends raw JPEG bytes to the vision provider; strip metadata with C7/C11's `_shared/jpeg.mjs` before provider calls when those branches are merged. Keep the root build/test scripts when merging. |
| C6 | DeepSeek #2 | [Draft #14](https://github.com/thtsben2/butterthumb/pull/14), `chatgpt/c6`. Independent CI probe passed 165 pgTAP assertions and real HTTP allergy/isolation checks; the all-feature probe also passed with C8/C10/C11 present. Reasons use stored facts only. `missing` remains `[]` until C8 supplies it. Stage 3 gate and cross-team approval remain. |
| C7 | Codex | [Draft #9](https://github.com/thtsben2/butterthumb/pull/9), `chatgpt/c7`, head `ed3a120`. Latest head adds `look.yml` CI (handler tests + Deno check/bundle), stronger provider failure handling (502/503), strict server-authored copy and the 100-photo manifest/runner/grader. All 7 PR checks pass; the all-feature probe passed Look handler/evaluation tests and the `look.mjs` runtime smoke at this head. Audit: metadata stripping, consent gate, RLS step lookup and no "safe to eat" wording hold. Branch does not include current C4 commits; merge current C4 before landing. Provider configuration pending: `OPENAI_API_KEY`, `BUTTERTHUMB_LOOK_MODEL` and a matching `ai_model_rates` row; 100 independently labelled photos, >=85% agreement and real-phone copy review remain Ben/Angelo gates. |
| C8 | DeepSeek #3 | [Draft #8](https://github.com/thtsben2/butterthumb/pull/8), `chatgpt/c8`. Independently verified with 218 combined assertions and concurrency HTTP checks; the all-feature probe passed with C4/C5/C6/C7/C10/C11. C9 tick/conflict contracts align (stale `40001`, mutation replay `23505`). Ready for approval. |
| C9 | Codex | `chatgpt/c9`, [PR #10](https://github.com/thtsben2/butterthumb/pull/10). `listRemote`/`cookRemote` align with C8's RPCs and conflict codes. `app/src/data` tests are not in shared CI; Angelo must add Expo SQLite, wire lifecycle/reconnect, and verify flight mode + termination on iOS. C11 requires photos to upload through `photo-upload` before offline queueing. |
| C10 | Codex draft, completed by DeepSeek #1 | [Draft #11](https://github.com/thtsben2/butterthumb/pull/11), `chatgpt/c10`. All checks green on its stack; all-feature probe passed with C4/C5/C7/C8/C11 and the real Supabase stack. It ships AI disabled and fails closed without model rates; operators must set `set_ai_enabled`, `set_ai_model_rate`, plan limits and RevenueCat secrets/entitlements. Stacked on C7: the `propose-handler.mjs` conflict with current C4 was resolved in the integration probe by keeping C4's defensive validation and C10's meter. C5's import meter hookup is now verified in the combined stack. |
| C11 | Codex | `chatgpt/c11`, [PR #12](https://github.com/thtsben2/butterthumb/pull/12), head `c2e993f`. All 8 checks green. All-feature probe passed C11 pgTAP, `privacy.mjs` and QA HTTP checks (later commit is documentation/status only). Migration closes direct authenticated Storage inserts; QA `http.mjs` uses `photo-upload` when present and asserts direct upload denial. Stacked on C10. Hosted Auth/Storage verification, PostHog/Sentry/RevenueCat retention decisions and reprocessing pre-existing photos remain before hosted acceptance. |
| C12 | Ben | [PR #2](https://github.com/thtsben2/butterthumb/pull/2). Twenty original starters written; four unresolved review findings and Ben's physical cook-through remain. |
| Backend QA | DeepSeek #4 | [PR #13](https://github.com/thtsben2/butterthumb/pull/13), `chatgpt/backend-qa`. Shared database/Edge CI, QA pgTAP/HTTP/concurrency tests, plus C4 `propose.mjs`, Stage 2 `loop.mjs`, C7 `look.mjs`, C10 handler/evaluation runs and C11 `privacy.mjs` wiring. The all-feature integration probe and Stage 2 loop probe both passed. |

## Verified evidence

- `chatgpt/backend-qa` `05d64cc`: 4 checks passed (database + shared, push and PR).
- C4 probe `369ea59`: 3 checks passed; database job `160660314444` passed migrations, pgTAP, HTTP, handler/evaluation tests and `propose.mjs`.
- Combined probe `e41d4d4`: 5 checks passed; both database jobs passed (`160661344718`, `160661344575`).
- All-feature probe `0c93877` (C4+C5+C6+C7+C8+C10+C11): all 8 checks passed; both database jobs passed (`160663636978`, `160663636842`), including clean migrations, all pgTAP suites, HTTP checks, C4/C5/C7 Edge Runtime checks, C6/C8 concurrency/allergy checks and C11 privacy checks.
- Stage 2 loop probe `f87e6b2` (same stack plus `loop.mjs`): 4 checks passed; database job `160665009980` passed in 2m59s, proving C5 import → cook → C4 propose → accept creates version 2 and preserves version 1.

The shared TypeScript API and Angelo's folders remain unchanged. Later-stage branches stay for
review and integration preparation; their human/operator stage gates remain in effect.
