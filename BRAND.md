# Butterthumb brand and UI rules (version 4.2)

Working name, not yet cleared for trademarks or the App Store.

**Look at these first:** `design/brand.png`, `design/screens.png`, and one image per screen in `design/screens/`. `design/mockup.html` holds exact sizes and needs the internet for its photos. It is a picture, not app code. `design/v1`, `v2` and `v3` are old looks: ignore them.

If documents disagree: BRAND.md wins on looks, CONCEPT.md on what the app does, TASKS.md on who builds what.

## The idea

**Big, real food. A relaxed voice. Nothing in the way.** It should feel like Apple made a cooking app for your group chat: casual to use, precise in every detail.

## Two signatures

1. **Colour comes from dinner.** Screens without a full photo use a heavy blur of that dish's photo as the background.
2. **You talk, the recipe changes.** One sentence after dinner, one plain reply.

## Type

- **Geist** for all text in the app (open licence, on Google Fonts). Bundle the regular and semibold files only. Don't use Geist Mono.
- It isn't a system font, so make sure it scales with the user's text size setting. Fall back to SF Pro for characters it doesn't have.
- Parts drawn by iOS itself, such as the share sheet and alerts, stay in Apple's font.
- Titles semibold, 40 to 52, tracking about -3%. Never bold, heavy or widened. Timer 100 with fixed-width digits. Body regular, 17 to 21.
- Left-aligned, sentence case.

## Colour

| Token | Value | Use |
|---|---|---|
| white | `#FFFFFF` | Text and the main button |
| black | `#171614` | Text on the main button |
| butter | `#FFD257` | App icon, selected tab, ticks, changed amounts |
| dim | white at 72% | Secondary text |

Everything else comes from the food. Background blur: radius 64, brightness about 47%, saturation 150%. Darken it further if text fails contrast.

## Apple parts

- Use the real iOS tab bar, sheets, share sheet, haptics, SF Symbols and Dynamic Type. Don't imitate them.
- Glass is only for controls that float over a photo: the tab bar and round buttons. Never for text panels or cards. Use the system material, with a solid fallback when Reduce Transparency is on.
- Three tabs (Tonight, Cookbook, Shopping) and a separate + button.
- One white main button per screen, 60 high, fully rounded. Tab bar and round buttons are 60 to 64.

## Timer

Plain and clear: big numbers, a thin progress line, and one line about what to do meanwhile. The photo stays fully lit. No effects.

## Layout

- The photo gets the space. Words sit low, near the thumb.
- 26 px text margins, 22 px for controls.
- Photo corners: 32 to 36 for large, 15 in the calendar.
- No cards, divider lines, badges or boxes around text.

## Photos

**The whole look depends on these.**

- Shoot the launch dishes yourselves: close, light from one side, real plates, a bit of mess.
- Clean up user photos gently: light and colour only, never the food.
- **No photo yet?** Use a plain butter-coloured screen with the dish name. Never a stock photo or AI image pretending to be their dinner.
- Mockup photos are placeholders loaded from Unsplash. Check the licence and credit before using any in the app or marketing.

## Voice

A friend who's good at cooking. Short and warm. Contractions always.

| Yes | No |
|---|---|
| Nearly there. Two more minutes. | Your dish requires additional cooking time. |
| Just grab some parsley. | 1 missing ingredient |
| Good time to do the potatoes. | Proceed to step 5 |
| Okay. Next time it's 1½ tsp of salt. | Recipe updated successfully! |

No slang, no jokes in every line, no emoji. If it sounds like it's trying to be funny, cut it.

## Motion

- Springy but quick, like iOS itself. Everything can be interrupted.
- A photo grows into its dish page and back again.
- Swiping Tonight brings in the next dish with a light tap you can feel.
- Changed amounts roll to the new number.
- Reduce Motion: plain fades.

## App icon

A pat of butter with a thumb pressed into it. No letters, no fork, no chef's hat.

## Never

Lessons, streaks, points, levels or badges. A mascot or chat tab. Film words such as "take" or "scene". Drawn or AI-generated food. Scores for dinner. Flat black screens with no food colour.

## Every screen must have

- Loading, empty, error and offline states, in the same voice.
- 4.5:1 text contrast, or 3:1 for large titles, **measured on the actual photo**.
- Very large text without clipping, 44 pt touch targets, VoiceOver labels.
- A tap alternative to every swipe. A clear way to close or skip.
- Explicit Table allergen alerts near the top of any clashing dish—plain, high-contrast type, never hidden inside a badge or guessed by AI.

## The award bar

No design guarantees an award. Pass these before launch:

1. Someone recognises a screenshot with the name hidden.
2. An ordinary phone photo still looks good in the app.
3. A new user cooks a dish without being told how anything works.
4. It works fully with VoiceOver, very large text, Reduce Motion and Reduce Transparency.
5. It stays smooth on a three-year-old iPhone.
6. It feels like it belongs on the iPhone.
