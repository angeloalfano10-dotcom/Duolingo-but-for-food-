# Butterthumb

**The cookbook that remembers.**

Butterthumb is an iPhone-first cooking app (built with Expo + React Native + TypeScript) designed for everyday home cooking: calm, fast, food-first, and free of Duolingo-style gimmicks. No streaks, no XP, no mascot, no chat tab.

See [PRODUCT_RETHINK.md](file:///c:/Users/angel/Downloads/butterthumb/PRODUCT_RETHINK.md) for the product reset, competitive differentiation, and 6 core pillars.

---

## What it does

- **Living Recipes & Kitchen Memory** — Speak or type one sentence after dinner. Butterthumb proposes exact, optional tweaks (creating a new version while keeping the original intact) and learns cross-dish habits like an oven that runs cool. Praise never triggers edits.
- **Dishlists** — Playlist-like collections for your recipes (*"20-min weeknights"*, *"Date night"*, *"Air-fryer lazy meals"*), built to share cleanly.
- **Table Allergen Shield** — Add the people you cook for (no account needed). Allergies are explicitly typed, never guessed, and trigger a clear top-of-dish alert whenever a recipe clashes.
- **10-Second Tonight** — One confident dinner suggestion based on who's eating, your appliances, time, and energy—including a judgment-free *"Can't be bothered"* mode.
- **Contextual "Why" Learning** — Short tips at the exact step where they help (*"Dry skin browns, wet skin steams"*). Learn naturally by cooking.
- **Appliance-Aware Cooking, Scaling & Honest Imports** — Filter by what you own (oven, stove, air fryer, microwave, rice cooker), scale portions honestly, and import from URLs, TikTok/IG, handwritten cards, or voice with estimates clearly marked.

---

## Architecture

The Expo app lives in `app/`:

```text
app/
├── assets/          # Brand mark SVG and icon specs
└── src/
    ├── app/         # Expo Router routes ((tabs)/, dish/, cook/, look/, after-dinner/, attempts/, etc.)
    ├── core/        # Shared domain models, reactive store, feedback parser, allergen checker,
    │                # scaling/unit conversion, Tonight picker, honest import & persistence
    ├── ui/          # BRAND.md v4.2 design system (Geist, tokens, DinnerBackdrop, TheStill,
    │                # GlassTabBar, PrimaryButton, ListRow, motion, contrast helpers)
    └── screens/     # Feature screens (Tonight, Dish, Cook, Look, AfterDinner, Cookbook,
                     # Shopping, Table, AddDish, Onboarding, Settings, Paywall, DesignSystem)
```

> **Note:** Earlier prototype screens used siloed per-folder mock data. The revamp consolidates state and logic into `app/src/core/` so every screen reads and mutates the same living cookbook.

### Visual identity (`BRAND.md` v4.2)

- **Type:** Geist (regular & semibold only, sentence case, left-aligned, tight display tracking)
- **Color:** `#FFFFFF` text/primary button, `#171614` ink on white/butter, `#FFD257` butter accent, white at 72% secondary text—everything else comes from the blurred food photo (`DinnerBackdrop`)
- **Layout:** No cards, no boxes, no divider lines, no badges. Glass only on floating controls over photography.
- **Navigation:** Three tabs (**Tonight**, **Cookbook**, **Shopping**) plus the separate **+** button.

---

## How to run

```bash
cd app
npm install
npm start
```

Target a specific platform:

```bash
npm run ios        # iOS Simulator / Expo Go on iPhone
npm run android    # Android Emulator
npm run web        # Web preview
npm run typecheck  # TypeScript check (tsc --noEmit)
```

---

## Key docs

- [PRODUCT_RETHINK.md](file:///c:/Users/angel/Downloads/butterthumb/PRODUCT_RETHINK.md) — Honest teardown, competitive table, 6 pillars, what we cut, philosophy
- [BRAND.md](file:///c:/Users/angel/Downloads/butterthumb/BRAND.md) — Visual and voice rules (v4.2)
- [CONCEPT.md](file:///c:/Users/angel/Downloads/butterthumb/CONCEPT.md) — Original product concept notes
- [TASKS.md](file:///c:/Users/angel/Downloads/butterthumb/TASKS.md) — Historical split of backend and app tasks

---

## Backend

The backend from `thtsben2/butterthumb` (shared contracts, Supabase migrations and Edge Functions, AI packages, starter recipes, the app data layer and backend CI) is integrated on `integration/backend-consolidation`. Exact source SHAs, conflict resolutions, unresolved findings, operator setup and human gates are in [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md) and [BACKEND_STATUS.md](BACKEND_STATUS.md); backend checks run under `.github/workflows/`, and the app data adapters and wiring notes live in `app/src/data/`.
