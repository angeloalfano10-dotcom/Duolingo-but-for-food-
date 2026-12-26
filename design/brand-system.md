# Butterthumb Design System (S1 & S2 — BRAND.md v4.2)

**The idea:** Big, real food. A relaxed voice. Nothing in the way.

## Exact Colour Tokens

| Token | Value | Use |
| --- | --- | --- |
| `white` | `#FFFFFF` | Text and the main button |
| `black` | `#171614` | Text on the main button |
| `butter` | `#FFD257` | App icon, selected tab, ticks, changed amounts, no-photo screens |
| `dim` | `rgba(255, 255, 255, 0.72)` | Secondary text |

- **Colour comes from dinner:** screens without a full photo use a heavy blur of that dish's photo (`radius 64`, brightness `~47%`, saturation `150%`, darkened further if contrast fails). Never flat black screens with no food colour.
- **No photo yet:** plain `butter` (`#FFD257`) surface with the dish name (`#171614`). Never drawn or stock food pretending to be dinner.

## Typography

- **Geist** Regular (`400`) and SemiBold (`600`) ONLY. No Geist Mono, no bold/heavy/widened.
- Titles: SemiBold `40–52`, tracking `-3%`.
- Timer: SemiBold `100`, `tabular-nums`.
- Body: Regular `17–21` (default `18`).
- Left-aligned, sentence case, Dynamic Type enabled (`allowFontScaling`).

## Layout & Glass Rules

- Main white button: `60` high, fully rounded, **one per screen**.
- Tab bar & round glass buttons: `60–64` (`62`).
- Text margins: `26`. Control margins: `22`.
- Photo corners: `32–36` (`34`) large, `15` calendar.
- **No cards, divider lines, badges, or boxes around text.**
- Glass only on floating controls over a photo, with solid fallback when Reduce Transparency is on.
- Reduce Motion switches to plain fades. `44 pt` minimum touch targets, VoiceOver labels.

## TheStill (S2)

- Variants: `full`, `card`, `hero`, `thumb`, `circle`.
- Cover crop with `{ x, y }` focal point.
- Gentle light & colour clean-up glaze (never alters the food).
- Pure WCAG contrast helper (`src/ui/contrast.ts`) guaranteeing `4.5:1` for body text and `3:1` for large titles.
- Plain butter `#FFD257` no-photo state, plus warm loading and error fallbacks.
