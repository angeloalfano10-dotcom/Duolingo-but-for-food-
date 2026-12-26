# App Store & TestFlight Prep (S14)

## Screenshot Frames (iPhone 6.9" & 6.3", BRAND.md v4.2)

Capture these directly on a real iPhone once the 20 starter dish photos are shot:

1. **Tonight** — full-bleed dish photo, low title, `"Let's cook"` pill.
2. **Dish** — hero photo + blurred backdrop, `"You've made this 7 times"`, `was X` butter diff.
3. **Cook** — fully lit photo, `100pt` tabular timer (`26:40`), `"Good time to do the potatoes."`.
4. **Look** — one-handed pan check with short plain verdict (no food-safety clearance claim).
5. **After dinner** — `"How was it?"` → `"Okay. Next time it's 1½ tsp of salt."`.
6. **Cookbook** — December photo calendar + `"You keep making"`.
7. **Shopping** — blurred food backdrop, butter ticks, household note.

## App Store Copy Draft (Plain Voice, No Hype)

- **Name:** Butterthumb *(working name — clear trademarks before submission)*
- **Subtitle:** Dinner gets better every time.
- **Short description:** Save the dinners you actually make. Cook with a clear timer. Say one sentence after eating, and the recipe adjusts itself for next time.

## TestFlight Checklist (20–50 Testers)

- [ ] Export opaque `1024×1024` `icon.png` from `app/assets/brand-mark.svg`
- [ ] Confirm Apple Developer Team ID & replace `REPLACE_WITH_APP_STORE_CONNECT_APP_ID` in `app/eas.json`
- [ ] Wire ChatGPT backend (`packages/shared/`, `supabase/`, `app/src/data/` — C1–C11)
- [ ] Add RevenueCat sandbox products matching `PaywallScreen` copy
- [ ] Run `eas build --platform ios --profile preview` and install on Angelo & Ben's iPhones
- [ ] Complete `design/brand-checklist.md` real-iPhone QA items
- [ ] Invite 20–50 testers and collect feedback on the after-dinner loop (Stage 2 gate)
