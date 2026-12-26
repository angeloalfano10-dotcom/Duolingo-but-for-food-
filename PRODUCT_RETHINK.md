# Butterthumb — Product Rethink

A grounded reset for Butterthumb: less startup theatre, less gamified fluff, more of an app you'd genuinely open at 5:40pm every single day.

**Design identity stays locked:** `BRAND.md` v4.2 wins on visuals (Geist regular & semibold, `#FFD257` butter, `#FFFFFF` / `#171614`, blurred food-photo backdrops, floating glass controls only, zero cards/boxes/dividers, zero streaks/XP/mascot).

---

## 1. Honest teardown of the current repo

The prototype in `app/` looks good in screenshots, but as a working product it is a row of disconnected stage sets.

| What's broken today | Evidence in the repo | Why it hurts daily use |
|---|---|---|
| **Disconnected static screens** | `app/src/screens/` has four separate mock folders (`tonight-dish/sampleData.ts`, `next-book/sampleData.ts`, `cook-look/previewData.ts`, `list-table/previewData.ts`) with no shared state or data layer. | Changing who's eating on `TableScreen` doesn't change `TonightScreen`. Saving a note in `AfterDinnerScreen` doesn't create a new version in `DishScreen` or add to `CookbookScreen`. |
| **Missing Dishlists** | `CookbookScreen.tsx` has a meal calendar, a "You keep making" strip, and search—no Dishlists at all. | Collections were one of the best ideas from the original brainstorm (*"Send me your Dishlist"* / *"20-min weeknight dinners"*), and the app doesn't have them. |
| **Missing Kitchen Profile & appliances** | There is no screen or state for what you actually own (oven, stove, air fryer, microwave, rice cooker) or learned kitchen traits (oven runs hot, salt preference). | Tonight can't stop suggesting oven bakes when you only want the air fryer, and Living Recipes can't carry lessons from one roast to the next. |
| **Broken after-dinner feedback loop** | `AfterDinnerScreen.tsx` hard-codes `DEFAULT_PROPOSAL` (`ing-salt` and `step-roast`). Any non-empty text triggers `"Okay. Next time it's ... tsp of salt and ... minutes"`—even pure praise like *"That was amazing!"* (echoing the PR #6 preview review where broad keyword matching caused praise to trigger edits). | An app that silently proposes altering salt and roast time after you say *"best dinner all week"* loses trust instantly. |
| **No real top-of-dish allergen alert** | `TableScreen.tsx` stores typed allergies, but nothing checks dishes against them or flags clashes prominently at the top of a recipe or on import. | Allergies are a safety contract, not a nice-to-have tag. If someone texts you a peanut noodle link, you need an unmistakable alert at the top immediately. |
| **Premature paywall energy** | `PaywallScreen.tsx` (£39.99/yr or £4.99/mo "Butterthumb Plus") and paywall framing sit inside the prototype before the core cook-and-remember loop even persists data. | Asking for money before the app remembers a single real dinner feels cynical and kills the "build something we actually love" vibe. |
| **No honest imports, scaling, or offline core** | `AddDishModal.tsx`, `LookScreen.tsx`, and `SettingsScreen.tsx` are UI-only placeholders waiting on external backend tasks. | You can't paste a URL, scale a 2-person recipe to 5, or trust your cookbook offline on day one. |

---

## 2. Sharp competitive differentiation

Most cooking apps are either **filing cabinets** (great at storing, blind to tonight), **recipe factories** (pushing 10,000 strangers' dishes), or **meal-plan spreadsheets** (broken by Tuesday).

| App | What it does well | Where it falls short | Why Butterthumb wins |
|---|---|---|---|
| **Paprika** | Rock-solid web clipper, offline vault, scaling, grocery list. | Static filing cabinet. Never remembers how *your* version turned out, who's eating tonight, or what appliances you have. Utilitarian UI. | Keeps Paprika's respect for your recipes and offline speed, then adds Living Recipes, cross-dish Kitchen Memory, Table Allergen Shield, and 10-second Tonight. |
| **Mealime** | Fast weekly meal plans and consolidated grocery lists. | Pushes *their* catalog over *your* favourites. Rigid weekly plans break mid-week. Doesn't learn your kitchen. | Built around the ~12 dishes you actually repeat, plus "Plan loose, never red if skipped" and Dishlists you share like playlists. |
| **SuperCook** | Pantry-matching against thousands of recipes. | Demands exhaustive fridge/pantry upkeep nobody maintains past week one; spits out weird combo recipes. | Zero mandatory pantry tracking. Tonight works from your Table, appliances, time, energy, and past cooks—not a spreadsheet of half-lemons. |
| **NYT Cooking** | Best-in-class editorial recipes, great photography, huge comment notes. | Locked to their catalog behind a hard subscription. User tweaks live buried in personal notes instead of evolving the recipe. | Your own recipes from anywhere (links, TikTok/IG, photos, voice). Your notes become versioned Living Recipes with clean diffs. |
| **Samsung Food (Whisk)** | Big social/community footprint, shopping integrations, nutrition. | Cluttered, ad/partner-heavy feel, noisy feed, tries to be an ecosystem portal instead of a calm kitchen tool. | Calm, food-first v4.2 aesthetic with zero clutter, no empty public feed, and one clear answer when you're tired. |
| **Crouton** | Clean Apple-native design, smooth timers, step-by-step cooking. | Still treats recipes as static documents. Weak household allergy coordination and no cross-dish learning memory. | Matches the Apple-native craft while making every recipe alive, Table-aware, and appliance-aware. |
| **Mela** | Gorgeous, minimal RSS + web recipe reader and clean cook mode. | Purely personal storage and reading—no Table allergen shielding, no Tonight decision engine, no Dishlists, no post-cook version evolution. | Same love of typography and restraint, plus a daily habit loop ("Tonight" → "Cook" → one sentence → "Better next time"). |
| **Mynu** | Trendy discovery/social menu framing. | Optimizes for browsing and novelty over cooking *your* food well at 5:40pm. | Optimizes for **dishes made again**, not endless scrolling. Discovery comes later—only once real cooks fill it. |

**Our one-line wedge:** *Every other app saves a stranger's recipe. Butterthumb remembers your version, your oven, and your people.*

---

## 3. The 6 core pillars

### 1. Living Recipes with cross-dish Kitchen Memory
- After cooking, one quiet prompt: **"Anything to change next time?"** Speak, type, or skip.
- **Original is sacred.** Accepting a tweak always creates a new version (`v2`, `v3`, …). You can inspect any version or revert in one tap.
- **Praise never triggers edits.** Positive feedback (*"so good"*, *"nailed it"*) logs the cook and reinforces the dish as a keeper—it never invents ingredient or timer changes.
- **Cross-dish Kitchen Memory:** When a pattern repeats across dishes (e.g., two roasts ran 10 minutes long, or you consistently halve salt), Butterthumb records an editable Kitchen Profile belief (*"Your oven may run cool"*) and offers to apply it when relevant. Nothing changes without a tap.

### 2. Dishlists (signature playlist-like grouping)
- Butterthumb's signature vocabulary, like Spotify's Playlists: **"Send me your Dishlist"**, **"20-min weeknights"**, **"Date night"**, **"Nan's Sunday hits"**, **"Air-fryer lazy meals"**.
- A dish can belong to multiple Dishlists without duplication.
- Smart filter views sit lightly alongside custom Dishlists (e.g., quick, repeated favourites, safe for tonight's Table) without rigid folders or clutter.
- Dishlists are shareable as clean links anyone can open without an app.

### 3. Table Allergen Shield
- Add everyone you cook for—no account required for guests.
- **Explicit, never guessed:** Allergies are typed by people and checked deterministically against structured ingredient data and synonyms (e.g., peanuts, tree nuts, shellfish/seafood, dairy, gluten, egg, soy, sesame). AI never guesses safety.
- **Big top alert:** Whenever a dish (on Tonight, on the Dish page, or immediately upon import/share) clashes with someone at the Table, a crisp, unmissable high-contrast alert appears at the very top naming *who* and *which ingredient*.
- Tonight filters out allergy clashes *before* ranking suggestions.

### 4. 10-Second Tonight
- Open at dinner time and get **one confident dish** with a plain reason (*"Miso butter noodles. 18 min. Uses the rice cooker. Sam's home, and you haven't made it since October."*).
- Decided from four real inputs: **who's at the Table**, **available appliances**, **time**, and **energy** (including a judgment-free *"Can't be bothered"* mode for toast, freezer meals, or leftovers).
- Swipe or tap for a second, then a third—after that, ask one honest question (*"Quicker, lighter, or easier?"*). No infinite slot machine.

### 5. Contextual "Why" Learning
- You get better at cooking **simply by cooking dinner**.
- Short, one-line **"why"** notes appear at the exact step where they help (*"Dry the chicken skin so it browns instead of steams"*, *"Take it off the heat before stirring in yoghurt so it doesn't split"*).
- Tap any cooking term for a quick plain-English explanation.
- Compare your first attempt photo to your latest attempt side by side. Evidence of progress, never a grade.
- **Zero lessons, zero courses, zero quizzes, zero streaks, zero mascot.**

### 6. Appliance-Aware Cooking + Scaling + Honest Imports
- **Appliance-aware:** Set what you own once (oven, hob/stove, air fryer, microwave, rice cooker, slow cooker, blender). Tonight filters or flags recipes accordingly, and cook steps adapt cleanly.
- **Honest scaling:** Scale servings up or down (`0.5×`, `1×`, `2×`, custom) with fractional formatting, metric/imperial unit conversion (g/ml/tsp/tbsp/cups), and honest warnings where scaling changes cook time or pan size—not just blind multiplication.
- **Honest imports:** Bring recipes in from **website URLs, TikTok, Instagram, YouTube links (where permitted), handwritten cards/cookbook photos, or voice notes**. Source and creator are always credited. Any missing amount or unreadable scribble is explicitly flagged as an **estimate**—never silently invented.

---

## 4. What we cut & why

| Cut | Why it's out |
|---|---|
| **Streaks, XP, levels, badges, leagues** | Rewards opening the app instead of eating well. Punishes taking a break or ordering takeaway. |
| **Cartoon mascot ("Chefy")** | Turns a calm, confident tool into generic AI slop and drags the app back toward Duolingo. |
| **General AI chat tab** | A blank chat box dumps the work onto the user. Intelligence belongs inline: a better Tonight pick, a cleaner diff, a timely "why". |
| **Fake / AI-generated food photos** | Destroys trust in an app about real home cooking. No photo yet? Plain butter screen with the dish name. |
| **Empty public Discover feed at launch** | Nobody wants to scroll a ghost town. Social grows organically from shared Dishlists and family links; Discover waits until real repeat-cook data exists. |
| **Aggressive / premature paywall** | Killing momentum with a hard paywall before the app proves daily value violates the whole point of this reset. |
| **Rigid 7-day meal-plan spreadsheets** | Real life breaks them by Tuesday and makes the app feel like homework. |
| **Full manual fridge/pantry inventory** | People stop updating it in four days. Infer loosely from shopping lists; ask only when it matters. |
| **Scores or ratings for dinner** | Dinner isn't an exam. *"Made 7 times"* beats five stars. |
| **Pirated celebrity cookbook PDFs** | Legal and ethical dead end. Real creators can join later with proper credit and share. |

---

## 5. Philosophy: free-forever user recipes & earn trust first

1. **Your recipes are yours forever.** Every dish you save, edit, photograph, or version stays readable and exportable in open formats—free, always, no lock-in.
2. **Build something people genuinely love before monetizing.** We are designing Butterthumb as an app we would open in our own kitchen every night. Only once the daily loop (*Tonight → Cook → one sentence → better next time*) earns real repeat use do we think about optional paid plans (e.g., cloud sync across large households, heavy vision usage, or printed family cookbooks).
3. **No ads, no data selling, no paid placement in Tonight.** Dinner recommendations are loyal to your Table, never a sponsor.
