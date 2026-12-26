# Butterthumb BRAND.md v4.2 Checklist (S13)

Status key: **Code-verified** (checked statically / in QA pass) · **iPhone QA pending** (requires physical iPhone hardware).

## Brand & Visual Rules

| Rule | Status | Notes |
| --- | --- | --- |
| Exact colour tokens (`#FFFFFF`, `#171614`, `#FFD257`, `rgba(255,255,255,0.72)`) | Code-verified | Defined in `app/src/ui/tokens.ts` |
| Geist Regular (400) & SemiBold (600) only (no Geist Mono, no 700/300) | Code-verified | Loaded in `app/src/app/_layout.tsx` via `@expo-google-fonts/geist` |
| Titles 40–52 SemiBold, tracking -3%; Timer 100 tabular-nums; Body 17–21 | Code-verified | Defined in `TYPOGRAPHY` scale |
| Dynamic Type scaling (`allowFontScaling`) without clipping | iPhone QA pending | `allowFontScaling` enabled on primitives; test AX5 on real iPhone |
| Colour comes from dinner (blurred dish photo, radius 64, ~47% brightness) | iPhone QA pending | `DinnerBackdrop` uses `blurRadius={64}` + computed scrim; 150% saturation pass optional |
| No photo yet = plain butter `#FFD257` screen with dish name | Code-verified | `TheStill` and `DinnerBackdrop` `noPhoto` mode |
| Main white button `60` high, fully rounded, one per screen | Code-verified | `PrimaryButton` |
| Tab bar & round glass buttons `60–64` | Code-verified | `GlassTabBar` & `IconCircleButton` (`62pt`) |
| `26` text margins, `22` control margins | Code-verified | `SPACING.textMargin`, `SPACING.controlMargin` |
| No cards, divider lines, badges, or boxes around text | Code-verified | Audited across S1–S12 |
| Glass only on floating controls over a photo, solid fallback when Reduce Transparency is on | Code-verified | `AccessibilityInfo` wired in `ThemeProvider` |
| Reduce Motion -> plain fades | Code-verified | `motion.ts` + `RootLayout` + `DinnerBackdrop` |
| `44 pt` min touch targets & VoiceOver labels | Code-verified | Enforced in UI primitives & screens; full VoiceOver walkthrough pending on device |
| `4.5:1` body / `3:1` large title contrast measured on actual photo | Code-verified (math) | Verified in `contrast.ts`; re-check against 30 real phone photos in iPhone QA |
| Loading, empty, error, offline states in every screen | Code-verified | Present across S3–S12 |
| Zero forbidden features (streaks, points, lessons, mascots, chat, Discover, scores, meal plans) | Code-verified | Zero occurrences |

## Award Bar (Before Launch)

1. Someone recognises a screenshot with the name hidden — **iPhone QA pending**
2. An ordinary phone photo still looks good in the app — **iPhone QA pending** (test 30 real photos)
3. A new user cooks a dish without being told how anything works — **10-person test pending**
4. Works fully with VoiceOver, very large text, Reduce Motion, Reduce Transparency — **iPhone QA pending**
5. Smooth on a 3-year-old iPhone — **iPhone QA pending**
6. Feels like it belongs on the iPhone — **iPhone QA pending**
