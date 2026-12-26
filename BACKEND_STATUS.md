# Butterthumb backend status

`main` contains only C1, C2 and C3. Every feature PR is still open and gated on its TASKS.md
acceptance gate, Angelo's approval, and the technical items below. No gated feature has been merged
prematurely. PR #13 (backend QA CI) is the first merge once approved because it brings the shared
disposable Supabase database/Edge workflow to `main`.

## Merge sequence

Merge in this order after the listed gates are satisfied; keep the branch a draft/do not merge if a
gate is still open. C8, C5 and C12 can be reviewed in parallel with the Stage 2 work once C3 is on
`main`, but C7/C10/C11 form a stack and must land in that order.

1. **PR #13 Backend QA** — `chatgpt/backend-qa`; shared database/Edge CI + QA tests. Green on
   `60bad10`; merge after Angelo's approval.
2. **PR #8 C8 shopping list** — independent of the other backend migrations; needs the C8 security
   oracle fix and approval. Unblocks C9 and C11's C8 cleanup/export hooks.
3. **PR #3 C5 import** — independent; needs Agent #1's photo-metadata stripping and source-URL
   validation fixes, green PR checks, and approval. Do not merge the older discussed fallback
   unless the explicit pre-C10 `IMPORT_ALLOW_UNMETERED` opt-in is confirmed for local development
   only and unset in production.
4. **PR #7 C4 living recipes** — needs the C4 manual-acceptance safety-timer migration (`2299eb0`),
   green combined verification, the documented 10-person feedback study, and approval. Keep draft
   until the study is confirmed.
5. **PR #9 C7 Look** — depends on current C4; merge C4 into C7, keep provider configuration and
   the 100-photo/85% acceptance gate, then approval. Stage 3 gate waits for the Stage 2 loop.
6. **PR #11 C10 plans/metering** — depends on C7; merge current C4 and C7, resolve the
   `propose-handler.mjs` conflict (keep C4 defensive validation + C10 `trackAi`), apply Agent #6
   fail-closed metering/allowance fixes, then approval. AI switch and model rates are deployment
   configuration, not defaults.
7. **PR #12 C11 privacy** — depends on C10; merge current C10; keep hosted Auth/Storage,
   subscription-transfer/retention and pre-existing-photo checks as gates before acceptance.
8. **PR #14 C6 Tonight** — Stage 3 gate after the real Stage 2 loop; needs the C6
   `seafood`/`shell fish` allergy-expansion security fix and approval.
9. **PR #10 C9 offline** — depends on C8 and the C11 sanitized `photo-upload` path; needs Agent #5's
   Expo SQLite/lifecycle/lifecycle wiring, iOS flight-mode/termination verification, and the
   on-device SQLite journal wipe for account deletion/logout. Stage 4 gate applies.
10. **PR #2 C12 starters** — content audit findings are fixed in `e44348e`; merge only after Ben
    physically cooks and checks all 20 dishes.

**Security-audit findings (Agent #3)** must be closed before launch and their CONFIRMED assertions
flipped to the safe behaviour: C5 photo metadata stripping (#3), C5 source-URL validation (#3), C6
seafood/shellfish expansion (#14), C10 unanswered/failed allowance accounting (#11), C8 item
existence oracle (#8), and C9/C11 device SQLite journal wipe (#10/#12). Potential risks in the audit
report (C5 unlimited public URL fetches, C10 lost provider usage on malformed/error responses, C11
huge-dimension JPEGs and >10-minute upload race) need an explicit operator decision or mitigation
before launch.

## Launch-readiness checklist

### 1. Automated verification

- [x] Shared backend QA workflow (PR #13) is green: clean migrations from scratch, pgTAP suites,
      Node handler/evaluation tests, Auth/PostgREST/Storage HTTP checks, and conditional Edge
      Runtime checks for the features present.
- [x] Combined integration verification on latest feature heads before this checklist:
      all-feature probe `0c93877` (C4+C5+C6+C7+C8+C10+C11) passed all 8 checks; Stage 2 loop
      `f87e6b2` passed (C5 import → cook → C4 propose → accept version 2, version 1 preserved);
      latest C4 safety-timer probe `68a2560` passed all 6 checks including
      `recipe_safety.test.sql` and the C4/C5/C12 combined stack.
- [x] C4 engine and manual-acceptance safety tests: `recipe_safety.test.sql` exercises rejecting a
      shortened safety-note timer on both proposal creation and manual acceptance, while allowing
      extensions, wording edits, non-safety shortening, and leaving the old version intact.
- [x] C4 50-case evaluation, C5 30-fixture/SSRF/metering tests, C6 pgTAP + HTTP allergy checks, C7
      Look handler/evaluation/Deno checks, C8 90 pgTAP + concurrent HTTP checks, C10 57 pgTAP +
      handler tests, C11 pgTAP + `privacy.mjs`, and C12 content/regression tests pass in their
      branches or the combined probe.
- [ ] C5: metadata stripped before provider, and `text/photoText + url` source URL validated/capped;
      security-audit CONFIRMED assertions flipped and tests added (Agent #1).
- [ ] C6: `seafood`/`shell fish` allergy expansion fixed with pgTAP + HTTP cases and audit assertion
      flipped (Agent #3/C6 owner).
- [ ] C8: item-existence oracle fixed to one indistinguishable error for outsiders/unknown items and
      audit assertion flipped (Agent #3/C8 owner).
- [ ] C10: missing-model guard before reservation and unanswered/failed provider calls consume the
      allowance; audit assertion flipped (Agent #6). C5's fail-closed import metering contract
      confirmed in combined tests.
- [ ] C9: `app/src/data/tests/*.test.mjs` run in CI (Node 24), and the on-device SQLite journal
      clear/wipe API has a test (Agent #5).
- [ ] Security-audit branch re-run after all fixes: 0 CONFIRMED findings, all flipped assertions
      pass, workflow green (Agent #3).
- [ ] Hosted smoke checks (section 2) passed; local disposable-stack results do not replace them.

### 2. Deployment configuration

- [ ] Apply all migrations in order to the hosted Supabase project; verify a clean migration run,
      `household-photos` private bucket, Storage policies, Realtime publication for
      `shopping_list_items`, and the C8/C10/C11/C4 safety-timer migrations.
- [ ] Build workspace packages before deploying Edge Functions (`npm install && npm run build`);
      deploy `import-recipe`, `propose`, `look`, `photo-upload`, `account-export`, `account-delete`
      and `revenuecat-webhook`. Deploy `revenuecat-webhook` with `--no-verify-jwt`; the other
      functions use Supabase auth. Never commit keys.
- [ ] Set Edge secrets: `OPENAI_API_KEY`, `IMPORT_VISION_MODEL` (or confirm default `gpt-4o-mini`),
      `BUTTERTHUMB_LOOK_MODEL`; RevenueCat `REVENUECAT_WEBHOOK_AUTHORIZATION`,
      `REVENUECAT_SECRET_API_KEY`, `REVENUECAT_PLUS_ENTITLEMENT`,
      `REVENUECAT_HOUSEHOLD_ENTITLEMENT`, and `REVENUECAT_ACCEPT_SANDBOX` (test deployment only).
      Leave `IMPORT_ALLOW_UNMETERED` unset in production (fail closed).
- [ ] Database operations: call `set_ai_enabled(true)`, set `set_ai_model_rate` for the configured
      Look and import models (and any other provider model), choose `plan_limits`/paid fair-use
      allowances, and configure RevenueCat entitlement IDs, store products, prices and sandbox.
- [ ] Run one real Look call, one real photo import and one real URL import against the hosted
      project; confirm usage/cost rows in `ai_cost_summary` and that the off switch blocks new
      calls while in-flight cost is recorded.
- [ ] C11 hosted storage/Auth checks: deployed photo/export/delete functions with hosted secrets;
      deleted-photo/404 retry, unfinished-upload 409, >100-photo deletion resume, export signed
      URLs and account deletion last. Decide/configure PostHog/Sentry/RevenueCat deletion,
      RevenueCat subscriber cancellation prompt, sponsored-household transfer vs loss on sponsor
      deletion, and AI cost-row retention. Reprocess any pre-existing photos if present.
- [ ] App configuration: Supabase URL/anon key, RevenueCat SDK key/offerings, PostHog/Sentry keys
      as applicable; confirm no secret is in the repo or client bundle.
- [ ] Record the final seed/plan/model-rate values and deploy/rollback procedure for production.

### 3. Human testing

- [ ] **Ben C12:** physically cook and check all 20 starter dishes; tick every row in
      `content/README.md`, record amounts/times/thermometer results and recipe corrections. Until
      then all amounts remain untested guesses.
- [ ] **C4 10-person study (Stage 2 gate):** 10 people cook one dish three times with hand updates;
      at least 7 give feedback without chasing after the first time and at least 6 prefer version 3.
      Record results; stop/rethink if the gate fails.
- [ ] **Stage 2 loop:** real import → cook → feedback → version 2 works with Ben/Angelo on a phone/
      hosted environment; Ben then cooks 5 real dinners before Stage 3.
- [ ] **C7 acceptance:** Ben/Angelo provide 100 consented cooking photos with independent labels;
      run the 100-photo evaluator, require ≥85% agreement and zero safety wording; review the
      `LookAnswer` copy on a real phone, including retake/unclear flows.
- [ ] **C6/C8 real-household checks:** use real people/allergy preferences in Tonight and confirm no
      allergy clash and factual reasons; verify a shared shopping list stays in sync across two
      phones, including undo/tick conflicts.
- [ ] **C9 iOS:** with Expo SQLite wired, test offline cook/log/tick in flight mode, app
      termination and reconnect with no lost writes; verify logout/account deletion wipes the
      local journal. **C10:** RevenueCat sandbox purchase, trial end, renewal, cancellation,
      expiration, restore and Household sharing; confirm paywall price/trial/cancel copy (S12).
- [ ] **C11:** hosted account export/delete with real Auth/Storage, including another household
      member surviving and photos actually removed.
- [ ] **C5/C7 live providers:** photo import and Look on a real device with real photos, including
      one GPS-containing photo to confirm metadata is not sent.
- [ ] **Stage 5/TestFlight:** install beta on both phones, run the 20–50-person TestFlight test,
      confirm no major crashes and that people cook a second time; complete the BRAND.md
      accessibility/real-iPhone checklist (S13).

### 4. Cross-team approvals and gates

- [ ] **Angelo approval** for PR #13 and every backend PR before merge; cross-team review recorded
      on the PR. Do not self-merge or bypass review.
- [ ] TASKS.md gate records: C4 10-person study, C7 100-photo/85% result, C12 Ben cook-through,
      Stage 2 real-loop result before Stage 3, and Ben's 5 real dinners before Stage 4.
- [ ] Written agreement between Ben and Angelo on product name, launch country, ownership and
      launch scope; keys/passwords are shared only through approved secret storage, never AI chats
      or the repo.
- [ ] Angelo-owned services complete: Apple account, App Store/TestFlight setup, paid services
      (Supabase, RevenueCat, OpenAI billing), RevenueCat sandbox/products/prices and production
      entitlement IDs.
- [ ] Ben-owned content complete: 20 starter dishes cooked, food/pan photos and videos provided
      for C7 and launch assets.
- [ ] Final launch sign-off by Ben and Angelo after all automated, deployment and human checks are
      recorded, with no open security-audit blocker.

## Task status

| Task | Owner | State |
| --- | --- | --- |
| C1 | Codex and DeepSeek | [Merged #1](https://github.com/thtsben2/butterthumb/pull/1). Shared types and fixtures. |
| C2 | Codex | [Merged #4](https://github.com/thtsben2/butterthumb/pull/4). Household and private Storage isolation. |
| C3 | Codex | [Merged #5](https://github.com/thtsben2/butterthumb/pull/5). Immutable versions, proposal decisions, cooking history. |
| C4 | Codex / Agent #2 | [Draft #7](https://github.com/thtsben2/butterthumb/pull/7), `chatgpt/c4`, head `2299eb0`. 50-case grounded engine + QA probes pass. Manual acceptance now enforces the safety-note timer minimum through `20261226160000_safety_timers.sql` and 16 `recipe_safety.test.sql` assertions; integrated probe `68a2560` passed. Human 10-person study still gates acceptance. |
| C5 | DeepSeek #1 / Agent #1 | [PR #3](https://github.com/thtsben2/butterthumb/pull/3), `chatgpt/c5`, head `80635f4`. CI 4/4 green; import graph/Edge Runtime/30 fixtures/SSRF/metering verified in combined probe and Stage 2 loop. Remaining: photo EXIF/GPS stripping before provider, `text+url` source URL validation/cap, audit assertion flip; live URL/provider runs unverified. |
| C6 | DeepSeek #2 / Agent #3 | [Draft #14](https://github.com/thtsben2/butterthumb/pull/14), `chatgpt/c6`, head `4450aed`. 165 pgTAP + HTTP checks passed; combined probe passed. Remaining security finding: `seafood`/`shell fish` allergen expansion (high safety); Stage 3 gate after real Stage 2 loop and approval. |
| C7 | Codex | [Draft #9](https://github.com/thtsben2/butterthumb/pull/9), `chatgpt/c7`, head `ed3a120`. Look CI green; metadata/consent/RLS/no-safe-copy audit passed; all-feature probe passed runtime. Needs current C4 merge; provider env + `ai_model_rates`; 100 labelled photos ≥85% + real-phone copy review; Stage 3 gate. |
| C8 | DeepSeek #3 / Agent #3 | [Draft #8](https://github.com/thtsben2/butterthumb/pull/8), `chatgpt/c8`, head `7ebfbaf`. 90 pgTAP + concurrency HTTP verified in combined probe. Remaining security finding: item-existence oracle; approval. |
| C9 | Codex / Agent #5 | [Draft #10](https://github.com/thtsben2/butterthumb/pull/10), `chatgpt/c9`, head `1b5cacb`. C8 transport/conflict contract aligned. Needs Expo SQLite/lifecycle wiring, tests in CI, C11 sanitized photo-upload path, device flight-mode test, and on-device journal wipe (security finding #6). |
| C10 | Codex / Agent #6 | [Draft #11](https://github.com/thtsben2/butterthumb/pull/11), `chatgpt/c10`, head `14d794d`. CI green on its stack; combined probe passed. Needs current C4/C7 merge + `propose-handler.mjs` conflict resolution, missing-model guard, unanswered/failed allowance fix (security finding #4), C5 contract confirmation, RevenueCat/AI operator config; Stage 4 gate. |
| C11 | Codex / Agent #3? | [Draft #12](https://github.com/thtsben2/butterthumb/pull/12), `chatgpt/c11`, head `c2e993f`. CI 8/8 green; combined probe passed pgTAP/privacy/HTTP. Stacked on C10. Hosted Auth/Storage/delete/export checks, sponsored-household/retention decisions and pre-existing photo reprocessing remain; C9 journal wipe belongs with C9/Agent #5. |
| C12 | Ben / DeepSeek #1 | [PR #2](https://github.com/thtsben2/butterthumb/pull/2), `chatgpt/c12`, head `e44348e`. Content audit findings fixed and shared tests green; only Ben's physical cook-through remains. |
| Backend QA | Agent #4 | [PR #13](https://github.com/thtsben2/butterthumb/pull/13), `chatgpt/backend-qa`, head `60bad10`. Shared database/Edge CI + QA tests; all-feature, Stage 2 loop and C4 safety probes passed. Owns merge/integration coordination; does not bypass approvals. |

## Verified evidence

- `chatgpt/backend-qa` `60bad10`: 4 checks passed (database + shared, push and PR); `05d64cc` and `73f1742` also green.
- C4 probe `369ea59`: 3 checks passed; database job `160660314444`.
- Combined probe `e41d4d4`: 5 checks passed; database jobs `160661344718`, `160661344575`.
- All-feature probe `0c93877` (C4+C5+C6+C7+C8+C10+C11): 8/8 checks passed; database jobs `160663636978`, `160663636842`.
- Stage 2 loop probe `f87e6b2`: 4/4 checks passed; database job `160665009980` proved import → cook → propose → accept version 2 with version 1 preserved.
- Latest integration probe `68a2560` (C4 `2299eb0` safety migration + C5 `80635f4` + C12 `e44348e` + C6/C7/C8/C10/C11): 6/6 checks passed, database jobs `160673984298` and `160673984288`.
- Security audit branch `chatgpt/security-audit` (`36d0622`/`0bf7830`): audit workflow green with 8 pgTAP files/342 assertions and Node probes, but assertions still document six CONFIRMED findings (listed above) until owners push fixes.

The shared TypeScript API and Angelo's folders remain unchanged. Later-stage branches stay for
review and integration preparation; their human/operator stage gates and cross-team approvals
remain in effect.
