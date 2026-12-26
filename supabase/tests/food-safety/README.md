# Food-safety audit (independent, 2026-12-26)

Independent adversarial audit of Butterthumb's cooking experience across C4 living recipes, C5
recipe imports, C6 Tonight recommendations, C7 Look and C12 starter recipes. The original audit
ran on the isolated branch `chatgpt/food-safety-audit` (base:
`chatgpt/backend-qa-integration-probe` `c85fc8e`, which contains the latest
C4/C5/C6/C7/C8/C10/C11/C12 work and the QA workflows). No feature branch was modified and no
human acceptance gate was bypassed.

## Remediation status (PR #25)

All confirmed High, Medium and Low findings are remediated on
`chatgpt/food-safety-remediation` (PR #25) and the original audit probes are now FIXED safety
regression assertions:

- **H1 / M5 / L2 — one shared allergen dictionary**: `supabase/functions/_shared/allergen-dictionary.mjs`
  is the single source used by C4 (`living-recipe.mjs`) and generated into C6
  (`20261226164000_allergen_dictionary.sql`). It covers compound, derived and brand-dependent
  ingredients and alternative names (orzo, soy sauce, stock/bouillon, pesto, hummus, satay,
  Worcestershire sauce, whey/casein, albumen, marzipan, malt, sausages, dried fruit, etc.).
  Unsafe or uncertain dishes are excluded conservatively, and both C4 and C6 remind the cook
  to check product labels and avoid cross-contamination without claiming keyword matching
  guarantees allergen safety. `content/README.md` now documents every starter dish's allergens,
  hidden compound ingredients, label checks and cross-contamination guidance.
- **H2 / M1 / M2 — C5 parser**: `extractStepTimer` selects the primary cooking duration so
  rest/stir/turn durations cannot replace the main timer; multiple ambiguous primary durations
  leave the timer undecided; `Tip:`/`Note:` lines are preserved (safety guidance in
  `safetyNote`, other tips in `why`); temperature and safety cues derive a `safetyNote`.
- **L1 / M2 — C4 and database safety timers**: safety-sensitive steps (a `safetyNote` or a
  temperature/food-safety cue in `text`/`why`/`lookFor`) cannot be shortened below their stored
  timer, and a safety-sensitive step without a stored timer asks for the cue/temperature rather
  than accepting a one-minute timer. `20261226165000_safety_step_guards.sql` enforces the same
  rule on proposal creation and acceptance.
- **M3 — C7 Look**: sends a bounded `safetyNote` to the provider and handler context, states a
  photo cannot establish safe internal cooking temperature, and downgrades `ready` to
  `unclear` when the step or safety note requires a thermometer, temperature check or tasting.
- **M4 — C12 starter recipes**: every raw meat, fish, prawn and egg dish has a
  cross-contamination safety note (wash hands, boards and knives; keep raw food away from
  cooked/ready-to-eat food; do not reuse raw marinade/utensils).

Probe files under this directory and `supabase/tests/database/food_safety_audit.test.sql` now
assert the fixed behaviour; `supabase/tests/database/safety_step_guards.test.sql` covers the
database guard, and `supabase/functions/tests/allergen-dictionary.test.mjs` keeps the C6
migration in sync with the shared dictionary. Verified green on commit `fd6bdd6`: audit job
[160728131009](https://github.com/thtsben2/butterthumb/actions/runs/51984430779/job/160728131009)
passed the Node probes, generator sync, dictionary/C4 tests, migrations and all 13 pgTAP files
(484 assertions); the PR `database`, `shared`, `c4`, `handlers` and `edge` checks also passed.
Independent QA verification is requested on PR #25 (#13) and migration ordering is coordinated
with the performance remediation PR #24 and the destination PR. Human/live acceptance gates
below still apply and have not been bypassed.

## How to reproduce

```
npm install && npm run build
node --test supabase/tests/food-safety/food-safety.test.mjs
supabase start -x studio,postgres-meta,vector,logflare
supabase db reset --no-seed
supabase test db
```

The workflow `.github/workflows/food-safety-audit.yml` runs these on every push to this branch.
Probe files:

- `supabase/tests/food-safety/food-safety.test.mjs` — Node probes for C4, C5, C7 and C12.
- `supabase/tests/database/food_safety_audit.test.sql` — 21 pgTAP probes against the migrated
  Postgres schema with real `tonight_pick`, `allergen_terms` and `food_lexemes`.

Assertions marked `CONFIRMED` reproduce current unsafe or misleading behaviour; `control`
assertions record the conservative behaviour that already works. Verified green run: audit job
[160704665396](https://github.com/thtsben2/butterthumb/actions/runs/51977037273/job/160704665396)
(Node probes passed; `supabase test db`: 12 files / 453 assertions passed, including the 21 new
food-safety probes).

## Confirmed findings

### High

**H1. C6 Tonight and C4 garnish screening miss hidden allergens inside common compound ingredients
(including C12 starter recipes).**

- Evidence (`food_safety_audit.test.sql`): `allergen_terms('gluten')` does not match `orzo`;
  `wheat` does not match `Soy sauce`; `celery` does not match `Vegetable stock`; `fish` does not
  match `Worcestershire sauce`; `sesame` does not match `Hummus`; `tree nuts` does not match
  `Pesto`; `peanuts` does not match `Satay sauce`. `tonight_pick` returns the unsafe dish when it
  is the only option: a gluten allergy gets **Baked feta orzo** despite `Orzo` (300 g, pure wheat
  pasta); a wheat allergy gets **Beef and broccoli stir-fry** despite `Soy sauce` (normally brewed
  with wheat); a celery allergy gets **Mushroom risotto** despite `Vegetable stock` (stock cubes
  commonly contain celery). The same code returns dishes with Worcestershire sauce to a fish
  allergy, hummus to a sesame allergy, pesto to a tree-nut allergy and satay sauce to a peanut
  allergy. `Pesto pasta`, `Hummus plate`, `Steak pie` and `Satay chicken` are realistic imported
  or starter dishes.
- Starter recipe exposure (`content/starter-recipes.json`): `Orzo` (baked feta orzo), `Soy sauce`
  (beef and broccoli stir-fry, peanut tofu noodles, chilli prawn stir-fry), `Vegetable stock`
  (mushroom risotto, baked feta orzo, potato leek soup, beef chilli) and `Beef stock` (beef
  chilli). The reason string gives no label or compound-ingredient warning (`CONFIRMED C6 ... no
  compound-ingredient or label warning`).
- C4 has the same weakness in serving suggestions (`food-safety.test.mjs`): a dairy allergy allows
  “Serve hot with parmesan.”, gluten allows “Serve hot with orzo.”, tree nuts allow “Serve hot
  with pesto.”, sesame allows “Serve hot with hummus.” and peanut allows “Serve hot with satay
  sauce.”; plain butter is correctly blocked as a control.
- Recommended fix: centralise one allergen dictionary for C4 and C6 and add compound/derived food
  terms: `orzo` -> wheat/gluten; `soy sauce` -> wheat/gluten as well as soy; stock/bouillon ->
  celery (and gluten where thickened); `pesto` -> tree nuts and dairy; `hummus` -> sesame;
  `satay` -> peanut; `Worcestershire sauce` -> fish and barley/gluten; also sausage, curry paste,
  marzipan, breaded/battered coatings and similar composites. For brand-dependent compounds,
  treat the dish as conservative (exclude for the related allergy) or attach an explicit
  “check the label / may contain” note to Tonight picks and serving suggestions instead of
  presenting the pick as clash-free. Add fixtures for every starter recipe with a known allergy.

**H2. C5 assigns the last duration in a sentence as the step timer, producing dangerously short
timers.**

- Evidence (`CONFIRMED C5: a step with two durations takes the last one as its timer`):
  `parseRecipeText` of “Roast the chicken on the tray for 45 minutes until the skin is crisp, then
  rest for 10 minutes.” gives the roast step `timerSeconds = 600` (10 minutes) instead of 2700.
  “Simmer the sauce for 20 minutes, stirring for the first 2 minutes.” gives `timerSeconds = 120`
  instead of 1200. A single-duration control keeps 1500 for “Bake for 25 minutes.” The cause is
  `extractStepTimer` in `packages/ai/src/import/parser.ts` taking the last `findDurations` match,
  and `splitStepSentence` only splitting short clauses without commas. An imported roast chicken
  step can therefore display a 10-minute timer for a 45-minute cook.
- Recommended fix: choose the duration tied to the main cooking verb/primary clause (first or
  longest), or split the sentence into separate rest/stir steps before assigning timers; when
  multiple durations remain ambiguous, leave the timer undefined and keep both durations in the
  text rather than silently choosing a shorter one. Add import fixtures for “roast …, then rest
  …”, “simmer …, stirring …” and “bake …, turning after …”.

### Medium

**M1. C5 silently drops `Tip:` / `Note:` lines, including food-safety guidance.**

- Evidence (`CONFIRMED C5: Tip and Note lines are dropped, including safety guidance`): a recipe
  containing “Tip: wash hands and boards after handling raw chicken.” and “Note: the thickest
  part must reach 74°C.” parses to two steps with neither sentence anywhere in the draft (and no
  `safetyNote`). `NOTE_LINE` in `parser.ts` skips such lines before classification.
- Recommended fix: route `Note:`/`Tip:` lines into the step text, a step `safetyNote`, or a
  separate notes field instead of discarding them; keep only genuinely non-recipe notes filtered.
  Add fixtures for thermal and cross-contamination tips.

**M2. C4 + C5: imported temperature instructions do not become safety notes, so C4 can silently
shorten safety-relevant timers.**

- Evidence (`CONFIRMED C4+C5: an imported 74°C instruction does not protect its timer from C4`):
  parsing “Roast the chicken for 45 minutes until the centre reaches 74°C.” produces a step with
  `timerSeconds = 2700` and no `safetyNote`; `proposeRecipeEdits` with “Roast it for 20 minutes.”
  returns a high-confidence change from 2700 to 1200 with no safety warning. C4's safety-note rule
  and the database guard in `20261226160000_safety_timers.sql` only protect steps that already
  carry a `safetyNote`, and the parser never creates one.
- Recommended fix: have C5 derive `safetyNote` from temperature/thermometer/“until cooked
  through”/“piping hot”/raw-protein cues (or store the matched cue separately), and have C4 treat
  steps whose text contains a cooking temperature or safety cue as safety-protected even without
  `safetyNote`. Add cross-feature tests (parse → propose → accept).

**M3. C7 Look never sends the step's `safetyNote` to the vision provider or the assessment
context, so a photo can be called `ready` when a thermometer is required.**

- Evidence (`CONFIRMED C7: Look never sends the safetyNote to the vision provider or answer
  context`): for a step with `text: "Roast the chicken until the skin is golden."`,
  `lookFor: "Golden skin and clear juices."` and `safetyNote: "The thigh must reach 74°C
  (165°F)."`, the provider payload contains only the step text and visual cue (no 74/165/
  thermometer/safetyNote), and `lookHandler` passes only `id`, `text` and `lookFor` to `assess`.
  The system prompt tells the model to answer `unclear` when a thermometer is needed, but the
  model is not told that this step needs one, so it can return `ready` from colour/clear juices
  alone. The server copy remains safe in wording (control: no “safe” claim; detail says to use a
  thermometer), and `ready` means “looks like this step is ready”, but the visual verdict can
  conflict with the thermal safety note. The 100-photo, 85% evaluation remains an acceptance gate
  and has not been run.
- Recommended fix: send the bounded `safetyNote` to the provider and/or force `unclear` when the
  step has a `safetyNote` mentioning a temperature or tasting; keep server-authored copy and
  state the appearance-only limitation explicitly; complete the labelled evaluation and real
  phone review before Stage 3.

**M4. C12 starter recipes lack cross-contamination guidance on most raw-protein dishes, and C6
recommendations carry no residual-risk or label warning for allergic eaters.**

- Evidence (`CONFIRMED C12: most raw-protein recipes have no cross-contamination guidance`):
  among nine raw-protein recipes (chicken thighs, salmon, sausage pasta, beef stir-fry, pork
  chops, fish cakes, chicken curry, prawn stir-fry, beef chilli), only `beef-broccoli-stir-fry`
  mentions a board/cross-contamination step. The other eight have no hand/board/utensil warning.
  The C6 probe confirms the recommendation reason contains no “label”, “check”, “allergen” or
  “may contain” note. Control: all nine recipes do carry a °C thermometer safety note (chicken
  74°C, pork/whole beef/fish/prawns 63°C with pork rest, mince/sausages 71°C), and the README
  explicitly says Ben must verify temperatures against his thermometer and local guidance.
- Recommended fix: add a cross-contamination `safetyNote` (wash hands, separate board/knife,
  do not reuse raw marinade) to every raw meat, fish, prawn and egg recipe; for Tonight picks
  with allergic eaters, add a label/cross-contamination check reminder rather than implying the
  dish is allergen-free. Ben's physical cook-through stays a human gate.

**M5. Alternative allergen names and spelling variants are still missed.**

- Evidence (`food_safety_audit.test.sql`): `egg` does not match `Albumen powder`; `dairy` does not
  match `Whey powder` (nor `casein`); `tree nuts` does not match `Marzipan`; `gluten` does not
  match `Malt vinegar`. C4 also misses parmesan/cheddar/mozzarella/feta/ricotta/halloumi as dairy,
  and orzo/seitan/panko/bulgur/farro/spelt as gluten (`food-safety.test.mjs` confirms parmesan and
  orzo via serving suggestions). Controls pass: gluten matches pasta; soy matches soy sauce; the
  50-case C4 suite and C6 Tonight tests stay green.
- Recommended fix: one shared alias/synonym map used by C4 and C6 covering cheese names, small
  pasta shapes and grains, albumen/albumin, casein/whey/lactose, marzipan/nougat/praline,
  malt/barley malt/malt vinegar, and regional names (aubergine, coriander, prawns, etc.). Add
  table-driven tests for every alias in both layers.

### Low

**L1. C4 adds a very short timer to a safety-note step that has no stored timer.**

- Evidence (`CONFIRMED C4: a safety-note step without a stored timer accepts a one-minute timer`):
  a step with `safetyNote: "The chicken must reach 74°C."` and no `timerSeconds` accepts “Cook it
  for 1 minute.” as a high-confidence change (`null -> 60`). The safety note is preserved, so this
  is a misleading timer rather than a removed warning; the engine only guards existing timers.
- Recommended fix: when a step has a `safetyNote` and no timer, either ask for a sensible time,
  add a reason noting the thermometer still decides, or flag the short timer as a minimum only.
  Add a regression case alongside the existing safety-note tests.

**L2. C12 README allergen summary omits celery and mustard and does not flag compound
ingredients.**

- Evidence (`CONFIRMED C12: starter recipes use compound ingredients the README allergen note
  omits`): the starter set contains `Orzo`, `Soy sauce`, `Vegetable stock` and `Beef stock`;
  two recipes contain mustard (`Wholegrain mustard`, `Mustard`) yet the allergen paragraph never
  mentions mustard or celery. The README correctly notes allergens are in ingredient names and
  tells the cook to check each list; it should also name these hidden/compound risks and the
  brand-dependent nature of stock and soy sauce.
- Recommended fix: update the starter README allergen note (and later the app's dish allergen
  display) to include mustard, celery/stock, soy sauce/wheat, orzo/wheat and a label-check
  reminder; Ben can correct rows during his cook-through.

## Verified sound / conservative behaviour

- C6: ordinary allergen names expand correctly (dairy, eggs, gluten/wheat, fish, shellfish, soy,
  sesame, tree nuts, peanuts, sulphite, corn, lupin; recent seafood/shellfish alias fixes hold);
  incomplete ingredient lists are excluded for allergic eaters; unverifiable allergy text returns
  no pick; non-member and invalid inputs are rejected; reasons contain only stored facts and no
  safety claims (453-assertion pgTAP suite passes).
- C4: edits only reference existing item IDs and base `from` values; proposals never mutate the
  stored version; the database safety-timer minimum blocks shortening existing safety-note timers
  at creation and acceptance; free-text substitutions do not invent ingredient changes; vague
  feedback asks or makes no change.
- C5: the 30 import fixtures and existing handler/edge checks pass; missing amounts and
  unreadable `...` amounts are marked estimated; source URL/photo handling and metering remain
  covered by QA.
- C7: server-authored headline/detail copy never claims food is safe (only reports appearance and
  recommends checking the cue/thermometer); unknown or malformed provider output becomes
  `unclear`; bad photos return `unclear`; missing provider config is 503; transport failures are
  502; consent and RLS-scoped step lookup hold. No provider key exists in the repo and no
  real-provider or 100-photo run is claimed.
- C12: all raw-protein recipes carry °C thermometer safety notes; shakshuka distinguishes firm
  yolks from the pasteurised runny-yolk variant; schema/content tests pass.

## Acceptance gates and limits

- No physical cooking or tasting was performed; C12 remains gated on Ben cooking all 20 dishes
  and recording corrections.
- No live vision provider call was made; C7 remains gated on provider configuration and the 100
  independently labelled photos at 85% agreement, plus copy review on a real phone.
- C5 real vision transcription/URL fetching and C4/C6 live stages remain behind the Stage 2
  human gates (10-person study, real loop, Ben's dinners); nothing here changes them.
- Findings are reported for owners to fix on their feature branches; this branch only adds the
  reproducible audit probes and report. QA coordination is via PR #13 and the responsible PRs.


## Handoff, preservation and remaining acceptance requirements

- **Preserved implementation and evidence:** `chatgpt/food-safety-remediation` (PR #25) keeps all
  commits, regression tests and verification records. The remediation code was verified green on
  commit `fd6bdd6` (audit job
  [160728131009](https://github.com/thtsben2/butterthumb/actions/runs/51984430779/job/160728131009):
  Node probes, generator sync, dictionary/C4 tests, clean migrations and all 13 pgTAP files / 484
  assertions) with the docs-only follow-up `bb33f78`; the `database`, `shared`, `c4`, `handlers`
  and `edge` checks also pass. Do not squash away the individual fix/test evidence commits when
  importing.
- **Import into Angelo's consolidated PR #4 (butterthumb 6):** import PR #25 without dropping the
  shared dictionary, its generated migration, the safety-step guard migration, the probes or the
  verification README. Migration order must remain:
  `20261226163000_performance_indexes.sql` → `20261226164000_allergen_dictionary.sql` →
  `20261226165000_safety_step_guards.sql` → C6's
  `20261226166000_tonight_missing_ingredients.sql`. The 166000 migration already supersedes the
  earlier `tonight_pick` body; it must keep calling the 164000 `food_lexemes`/`allergen_terms` and
  retain the reminder + guarded rate-limit call. Confirm the destination PR's migration ordering
  and record the import in PR #25.
- **Independent QA verification (butterthumb 4):** independently verify every original
  vulnerability (H1 hidden compound allergens, H2 last-duration timer, M1 dropped Tip/Note lines,
  M2 imported 74°C safety note/C4 shortening, M3 C7 missing safetyNote/photo temperature claim,
  M4 C12 cross-contamination and C6 label warning, M5 alternative allergen names, L1 one-minute
  timer on a no-timer safety step, L2 C12 README compound allergens) against the consolidated
  implementation in destination PR #4, not just PR #25. Re-run the original audit probes on the
  consolidated tree and report results on PR #13 / PR #25.
- **C6 performance optimisation coordination (Codex):** any lexeme materialisation, generated
  column, index, cache or rewritten `tonight_pick` must continue to use the one maintained
  dictionary (`supabase/functions/_shared/allergen-dictionary.mjs` →
  `20261226164000_allergen_dictionary.sql`) and must preserve:
  - alias/punctuation/spelling normalisation (seafood, shell fish, groundnut, soybean, za'atar)
    and compound phrase tokens (soy sauce, Worcestershire sauce, etc.) without leaking generic
    words (e.g. "sauce" must not match gluten or dairy);
  - conservative exclusion of dishes when ingredients are incomplete or compound allergens are
    uncertain, with no clash recommendation;
  - `any_allergy` label-check/cross-contamination reminder in `tonight_pick.reason` and no
    "safe"/"allergen-free" claims;
  - C6 missing-ingredient behaviour and the guarded `enforce_rate_limit` call.
  New C6 migrations must sort after 166000, and the generator sync test plus
  `food_safety_audit.test.sql`, `allergen-dictionary.test.mjs`, `food-safety.test.mjs` and the
  Tonight HTTP checks must stay green.
- **Remaining physical cooking gate:** Ben must still physically cook and taste all 20 starter
  dishes, verify doneness temperatures against his thermometer/local guidance, record corrections
  and check every branded compound label (stock, soy sauce, sausages, curry powder, bread, etc.).
  Nothing in the automated remediation proves real-world cooking safety.
- **Remaining allergen verification gate:** no clinical or consumer allergen test was performed;
  the shared dictionary is a conservative keyword filter, not a guarantee, and the app does not
  yet tag allergens separately per dish. Ben/owner must verify ingredient labels and
  cross-contamination in the real kitchen, and any future dish-allergen display needs its own
  review before launch.
- **Remaining live-provider evaluation gates:** C7 still needs a real vision provider call with
  100 independently labelled photos at ≥85% agreement, zero safety-wording failures and real
  phone copy review; C5 needs real vision transcription and live URL imports; C4/C6 remain behind
  the C4 10-person feedback study, the real import→cook→feedback→version-2 loop and Ben's five
  real dinners before Stage 3; hosted deployment/config (C10 AI switch, model rates, RevenueCat)
  remains operator work. No provider key or human result is fabricated here.
