# Butterthumb backend status

`main` contains only C1, C2 and C3. Every feature PR is still open and gated on its TASKS.md
acceptance gate, Angelo's approval, and the technical items below. No gated feature has been merged
prematurely. PR #13 (backend QA CI) is the first merge once approved because it brings the shared
disposable Supabase database/Edge workflow to `main`.

## Merge sequence

Merge in this order after the listed gates are satisfied; keep the branch a draft/do not merge if a
gate is still open. C8, C5 and C12 can be reviewed in parallel once C3 is on `main`, but
C7/C10/C11 form a stack and must land in that order.

1. **PR #13 Backend QA** — `chatgpt/backend-qa`; shared database/Edge CI + QA tests. Green on
   `60bad10`; latest QA fix adds a valid JPEG frame header to the QA upload fixture (`2d7a0e7`).
   Merge after Angelo's approval.
2. **PR #8 C8 shopping list** — independent of the other backend migrations; needs the C8
   security oracle fix (Agent #3) and approval. Unblocks C9 and C11's C8 cleanup/export hooks.
3. **PR #3 C5 import** — independent; Agent #1's photo-metadata stripping (`68390de`), source-URL
   validation/length cap (`f229b83`) and failed-transcription usage recording (`014769b`) fixes are
   in, PR checks are green, and combined probes pass the real import Edge Runtime and Stage 2 loop.
   Merge after approval and after the food-safety audit C5 findings are resolved/accepted. Keep
   fresh checks green after any rebase; `IMPORT_ALLOW_UNMETERED` must stay unset in production.
4. **PR #7 C4 living recipes** — manual-acceptance safety-timer migration (`2299eb0`), allergen
   alias expansion (`d3c8af5`), green combined verification, the documented 10-person feedback
   study, and approval. Keep draft until the study is confirmed.
5. **PR #9 C7 Look** — depends on current C4; merge current C4 into C7 (its branch predates C4's
   latest commits), keep provider configuration and the 100-photo/85% acceptance gate, then
   approval. Stage 3 gate waits for the Stage 2 loop.
6. **PR #11 C10 plans/metering** — depends on C7; C10 now includes the current C4/C7 merge,
   `propose-handler.mjs` conflict resolution, every-attempt allowance accounting, daily/monthly
   USD spend caps, missing-model preflight and fail-closed metering (`aa4bd9b`/`ea583ae`/`a8d98ce`).
   Merge after C7 and approval; AI switch, model rates, spend caps, plan limits and RevenueCat
   remain deployment configuration.
7. **PR #12 C11 privacy** — depends on C10; merge current C10 into C11 first. The combined
   `_shared/backend.mjs` conflict was resolved in integration probe `2e584a7`: keep C11's raw-body/
   content-type support and Storage duplicate handling, plus C10's PT402→429, PT503→503,
   42501→403, metering-missing→503 and generic PT-code mappings. Keep hosted Auth/Storage,
   subscription-transfer/retention and pre-existing-photo checks as gates before acceptance.
8. **PR #14 C6 Tonight** — Stage 3 gate after the real Stage 2 loop; C6 seafood/shellfish aliases
   are fixed in `8a1121d` and verified in probe `8c82288`. Merge after the Stage 3 gate and approval.
9. **PR #10 C9 offline** — depends on C8 and C11's sanitized `photo-upload` path. C9 now includes
   secure local clearing, photo cache/upload, runtime lifecycle/reconnect and account isolation
   (`a9de43b`, CI 4/4 green); the app still needs Expo package/lifecycle wiring and the real-iPhone
   flight-mode/termination check by Angelo. Stage 4 gate applies.
10. **PR #2 C12 starters** — content audit findings are fixed in `e44348e`; merge only after Ben
    physically cooks and checks all 20 dishes.

**Security-audit findings (Agent #3)** — before launch all CONFIRMED assertions must be flipped
and the audit branch re-run against the merged fixes:

- C5 photo EXIF/GPS stripping — **fixed** in `68390de` (verified in `8c82288`).
- C5 `text/photoText + url` unvalidated source URL — **fixed** in `f229b83` (verified in `8c82288`).
- C6 `seafood`/`shell fish` allergy expansion — **fixed** in `8a1121d`; audit assertion flipped in
  `6a503b6`, needs final branch sync/run.
- C10 unanswered/failed provider calls bypassing allowance — **fixed** in `aa4bd9b` (every
  reservation counts; USD caps with holds; 77 pgTAP + local concurrency/RevenueCat integration pass
  in probe `8c82288`); audit assertion still needs flipping.
- C8 item-existence oracle — **open** (PR #8 unchanged); fix to one indistinguishable error and
  flip the audit assertion.
- C9/C11 device SQLite journal wipe — **fixed in C9** (`a9de43b`: `clearAccountLocalData`,
  `secure_delete`, actor-scoped journal/photo cleanup, runtime sign-out/accountDeleted hooks, CI
  tests); app lifecycle wiring and real-device check remain with Angelo.

Potential risks to record or mitigate before launch: C5 public URL/text imports remain unmetered
(no outbound-fetch rate limit), device-transcribed `photoText` imports skip the C10 `import`
allowance, and C10 provider responses without usage remain visible only as `unknown_usage` /
`held_usd`. C11's image-dimension guard and stale-upload deletion race are fixed in `4517ee1`.
Sponsor-deletion Household access, RevenueCat subscriber deletion, PostHog/Sentry retention and
AI cost-row retention still need product decisions.

**Additional food-safety audit (independent branch `chatgpt/food-safety-audit`, report
`supabase/tests/food-safety/README.md`, probes `food-safety.test.mjs` + `food_safety_audit.test.sql`)**
— findings are confirmed by probes and still open on the responsible PRs as of this checklist:

- **H1 (C4/C6/C12): hidden/compound allergens not matched.** `orzo` vs gluten/wheat, `soy sauce` vs
  wheat, `vegetable/beef stock` vs celery, `Worcestershire sauce` vs fish, `hummus` vs sesame,
  `pesto` vs tree nuts/dairy, `satay` vs peanut; C4 garnish suggestions allow parmesan/orzo/pesto/
  hummus/satay for the corresponding allergies; Tonight reasons carry no compound/label warning.
- **H2 (C5): last duration becomes the step timer.** “roast 45 minutes, then rest 10” stores 600s
  for the roast; “simmer 20 minutes, stirring first 2” stores 120s; can display dangerously short
  timers.
- **M1 (C5): `Tip:`/`Note:` lines are dropped**, including cross-contamination and “thickest part
  must reach 74°C” guidance.
- **M2 (C4+C5): imported temperature/thermometer instructions get no `safetyNote`**, so C4 can
  confidently shorten their timers.
- **M3 (C7): Look never sends `safetyNote` to the provider/assessment context**; a visual `ready`
  can conflict with a required thermometer check (server copy still says to use a thermometer and
  never claims “safe”).
- **M4 (C12/C6): 8 of 9 raw-protein starter recipes lack cross-contamination guidance**; Tonight
  reasons carry no residual-risk/label reminder for allergic eaters.
- **M5 (C4/C6): additional aliases missed** (`albumen`, `whey`/casein, `marzipan`, `malt vinegar`,
  cheese names, small pasta shapes/grains).
- **L1 (C4): safety-note step without a stored timer accepts a 1-minute timer at high confidence.**
- **L2 (C12): starter README allergen note omits mustard/celery and compound ingredients.**

Coordination notes with repro details were posted on PRs #2, #3, #7, #9 and #14. Owners should
fix or explicitly accept each finding and update the food-safety audit probes from CONFIRMED to
the safe behaviour; Ben's physical cook-through remains a separate human gate. The existing
`8c82288`/`f6c5ecf` automated probes stay green while these findings remain open.

## Launch-readiness checklist

### 1. Automated verification

- [x] Shared backend QA workflow (PR #13) is green on `60bad10` (database + shared, push and PR):
      clean migrations from scratch, pgTAP suites, Node handler/evaluation tests, Auth/PostgREST/
      Storage HTTP checks and conditional Edge Runtime checks.
- [x] Latest combined probe `8c82288` (C4 `d3c8af5` + C5 `f229b83` + C6 `8a1121d` + C7 `ed3a120` +
      C8 `7ebfbaf` + C10 `ea583ae` + C11 `4517ee1` + C12 `e44348e`) passed all 6 checks:
      database jobs `160701434311` and `160701433845`, shared, handlers, c4, edge. It includes
      clean migrations, all pgTAP suites (C4 safety 16, C6 55, C10 77, C11 privacy, C8 90, C12
      content, QA), HTTP checks, C4/C5/C7 Edge Runtime checks, C5 metadata/source tests, Stage 2
      loop, C8 concurrency, C6 allergy and C11 privacy checks.
- [x] Stage 2 loop verified: C5 import → cook → C4 propose → accept version 2, version 1 preserved
      (`f87e6b2` loop probe, repeated in later combined probes).
- [x] C4 manual-acceptance safety-timer guard and tests (`recipe_safety.test.sql`); extensions,
      wording edits, non-safety shortening and original version preservation covered.
- [x] C5 photo metadata stripping (`photo.test.ts`) and source URL validation (`source.test.ts`).
- [x] C6 `seafood`/`shell fish`/fish allergen expansion (`tonight.test.sql` now 55 assertions).
- [x] C10 every-attempt allowance, spend caps, missing-model preflight, fail-closed metering;
      77 pgTAP assertions and `supabase/tests/integration/entitlements.mjs` concurrency checks.
- [x] C9 `app/src/data/tests/*.test.mjs` run in CI (`c9-offline`, Node 24; PR #10 4/4 checks), with
      secure clear/wipe, photo upload/cache and runtime lifecycle tests. `chatgpt/data-integration`
      (`a439f84`, 3 checks) is additionally green for the app data-service layer.
- [x] C11 photo hardening (dimensions, deletion race) and C12 content regression tests.
- [ ] C8: item-existence oracle fixed to one indistinguishable error for outsiders/unknown items and
      security-audit assertion flipped (Agent #3).
- [ ] C11 integration conflict: merge current C10 into C11 and keep the combined `backend.mjs`
      mapping resolved in probe `2e584a7`; rerun C11 checks.
- [ ] Food-safety audit findings (H1/H2/M1-M5/L1-L2 above) fixed or explicitly accepted on C4/C5/C6/
      C7/C12, with the food-safety audit probes flipped to the safe behaviour (Agent #1/#2/#3 and
      owners).
- [ ] Security-audit branch final run after syncing C4/C5/C6/C8/C9/C10/C11 fixes: 0 CONFIRMED
      findings, all flipped assertions pass, workflow green (Agent #3).
- [x] C7's own CI added (`look.yml`: handler/evaluation tests + Deno check/bundle) and passing; C7
      should merge current C4 into its branch before landing.
- [ ] Hosted smoke checks (section 2) passed; local disposable-stack results do not replace them.

### 2. Deployment configuration

- [ ] Apply all migrations in order to the hosted Supabase project; verify a clean migration run,
      `household-photos` private bucket, Storage policies, Realtime publication for
      `shopping_list_items`, and all C4 safety-timer, C6 allergen, C10 metering/caps and C11
      privacy/upload-hardening migrations.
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
      Look and import models (and any other provider model), set launch values with
      `set_ai_spend_caps(daily_usd, monthly_usd, request_hold_usd)`, choose `plan_limits`/paid
      allowances, and configure RevenueCat entitlement IDs, store products, prices and sandbox.
- [ ] RevenueCat/webhook: configure webhook URL and exact Authorization header, use Supabase user
      UUID as App User ID, verify sandbox purchase → active → renewal → cancellation →
      expiration → restore and Household single-household linking; verify duplicate webhook
      deliveries are idempotent and provider failures return 502.
- [ ] Run one real Look call, one real photo import and one real URL import against the hosted
      project; confirm usage/cost rows in `ai_cost_summary` (including unknown usage/held USD) and
      that the off switch blocks new calls while in-flight cost is recorded.
- [ ] C11 hosted storage/Auth checks: deployed photo/export/delete functions with hosted secrets;
      deleted-photo/404 retry, unfinished-upload 409, >100-photo deletion resume, export signed
      URLs and account deletion last. Decide/configure PostHog/Sentry/RevenueCat deletion,
      RevenueCat subscriber cancellation prompt, sponsored-household transfer vs loss on sponsor
      deletion, and AI cost-row retention. Reprocess any pre-existing photos if present.
- [ ] C9 app configuration: add `expo-sqlite`, `expo-file-system` (legacy), `expo-image-manipulator`
      and a reconnect source (`expo-network` or NetInfo) in app build config; wire the
      `expo-sqlite` database and lifecycle in the app; confirm no secret is in the repo/client.
- [ ] Record final plan/model-rate/spend-cap/seed values and deploy/rollback procedure for
      production.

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
      local SQLite journal and cached photos. **C10:** RevenueCat sandbox purchase, trial end,
      renewal, cancellation, expiration, restore and Household sharing; confirm paywall price/
      trial/cancel copy (S12).
- [ ] **C11:** hosted account export/delete with real Auth/Storage, including another household
      member surviving and photos actually removed.
- [ ] **C5/C7 live providers:** photo import and Look on a real device with real photos, including
      one GPS-containing photo to confirm metadata is not sent; one real URL import.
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
| C4 | Codex / Agent #2 | [Draft #7](https://github.com/thtsben2/butterthumb/pull/7), `chatgpt/c4`, head `d3c8af5`. 50-case engine + QA probes; manual acceptance enforces safety-note timer minimum (`20261226160000_safety_timers.sql`, 16 assertions); seafood/shellfish allergen aliases expanded (`d3c8af5`); combined probe passed. Food-safety audit H1/M2/L1 (hidden compound allergens, imported safety cues, no-timer safety note) remain open; human 10-person study still gates acceptance. |
| C5 | DeepSeek #1 / Agent #1 | [PR #3](https://github.com/thtsben2/butterthumb/pull/3), `chatgpt/c5`, head `014769b`. CI 4/4 green; photo EXIF/GPS stripping (`68390de`), source URL validation/cap (`f229b83`), failed-transcription usage recording (`014769b`), fail-closed metering, 30 fixtures, import graph/Edge Runtime/Stage 2 loop verified in combined probe. Food-safety audit H2/M1/M2 are open on C5; live URL/provider runs remain unverified. |
| C6 | DeepSeek #2 / Agent #3 | [Draft #14](https://github.com/thtsben2/butterthumb/pull/14), `chatgpt/c6`, head `8a1121d`. Seafood/shell fish/fish allergen expansion fixed with 55 pgTAP assertions and HTTP checks; combined probe passed. Audit assertion flipped in `6a503b6`. Food-safety audit H1/M5 hidden compound/alias allergens remain open; Stage 3 gate after real Stage 2 loop and approval. |
| C7 | Codex | [Draft #9](https://github.com/thtsben2/butterthumb/pull/9), `chatgpt/c7`, head `ed3a120`. Look CI green; metadata/consent/RLS/no-safe-copy audit passed; all-feature/combined probes passed runtime. Needs current C4 merge; provider env + `ai_model_rates`; 100 labelled photos ≥85% + real-phone copy review; food-safety audit M3 (`safetyNote` not sent) open; Stage 3 gate. |
| C8 | DeepSeek #3 / Agent #3 | [Draft #8](https://github.com/thtsben2/butterthumb/pull/8), `chatgpt/c8`, head `7ebfbaf`. 90 pgTAP + concurrency HTTP verified in combined probe. Remaining security finding: item-existence oracle; approval. |
| C9 | Codex / Agent #5 | [Draft #10](https://github.com/thtsben2/butterthumb/pull/10), `chatgpt/c9`, head `a9de43b`. CI 4/4 green (`c9-offline` Node 24). Secure local clearing, actor isolation, photo cache/upload via C11 endpoint, runtime lifecycle/reconnect, account deletion/logout hooks and tests are in; app package/lifecycle wiring and real-iPhone flight-mode/termination check remain with Angelo/Swarm. Stage 4 gate applies. |
| C10 | Codex / Agent #6 | [Draft #11](https://github.com/thtsben2/butterthumb/pull/11), `chatgpt/c10`, head `a8d98ce`. Current C4/C7 merged with `propose-handler` conflict resolved; every reservation counts, USD spend caps/holds, missing-model preflight, fail-closed metering, 77 pgTAP + concurrency/RevenueCat integration tests; combined probe verified code `ea583ae` (`a8d98ce` docs only). Hosted/sandbox RevenueCat, model rates, spend caps, plan limits and prices remain operator configuration. |
| C11 | Codex / Agent #3 | [Draft #12](https://github.com/thtsben2/butterthumb/pull/12), `chatgpt/c11`, head `4517ee1`. CI green on its branch; combined probe passed pgTAP/privacy/HTTP and backend mapping resolution. Needs current C10 merged (resolve `backend.mjs` as in probe `2e584a7`); hosted Auth/Storage checks, sponsor/retention decisions and pre-existing-photo reprocessing remain. |
| C12 | Ben / DeepSeek #1 | [PR #2](https://github.com/thtsben2/butterthumb/pull/2), `chatgpt/c12`, head `e44348e`. Content audit findings fixed and shared tests green in combined probe; food-safety audit M4/L2 cross-contamination guidance and README allergen notes remain open; Ben's physical cook-through remains the human gate. |
| Backend QA | Agent #4 | [PR #13](https://github.com/thtsben2/butterthumb/pull/13), `chatgpt/backend-qa`, latest head adds the C11 JPEG fixture fix. Shared database/Edge CI + QA tests; all-feature, Stage 2 loop and latest combined probes passed. Owns merge/integration coordination; does not bypass approvals. |

## Verified evidence

- `chatgpt/backend-qa` `60bad10`: 4 checks passed (database + shared, push and PR); `05d64cc` and `73f1742` also green. Latest local fix `2d7a0e7` updates the QA upload fixture for C11's dimension guard.
- C4 probe `369ea59`: 3 checks passed; database job `160660314444`.
- Combined probe `e41d4d4`: 5 checks passed; database jobs `160661344718`, `160661344575`.
- All-feature probe `0c93877` (C4+C5+C6+C7+C8+C10+C11): 8/8 checks passed; database jobs `160663636978`, `160663636842`.
- Stage 2 loop probe `f87e6b2`: 4/4 checks passed; database job `160665009980` proved import → cook → propose → accept version 2 with version 1 preserved.
- C4 safety probe `68a2560`: 6/6 checks passed; database jobs `160673984298`, `160673984288`.
- C4/C5/C6/C11 hardening probe `c85fc8e`: 8/8 checks passed, including C4 `2299eb0`/`d3c8af5`, C5 `68390de`, C6 `8a1121d`, C11 `4517ee1`, C12 `e44348e`.
- C10 metering/caps probe `f7ac019`: 6/6 checks passed; both database jobs passed (`160699255663`, `160699255192`) after merging C10 `ea583ae`.
- Latest combined probe `8c82288`: 6/6 checks passed; database jobs `160701434311`, `160701433845`; includes C5 source URL validation and all fixes above.
- Latest C5-usage combined probe `f6c5ecf` (C4/C5 `014769b`/C6/C7/C8/C10 `ea583ae`/C11/C12): 6/6 checks passed; database jobs `160706165850` (2m33s) and `160706165499` (3m36s); includes failed-transcription usage metering, Stage 2 loop and all C10 hardening tests.
- Security audit branch `chatgpt/security-audit`: audit workflow was green on `36d0622` with 6 CONFIRMED findings; C6 assertion flipped in `6a503b6`. Remaining findings/fixes and final re-run are tracked above.

The shared TypeScript API and Angelo's folders remain unchanged. Later-stage branches stay for
review and integration preparation; their human/operator stage gates and cross-team approvals
remain in effect.
