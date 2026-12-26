# Butterthumb App Icon Spec (S14)

- **Concept (`BRAND.md` v4.2):** A pat of butter (`#FFD257`) with a thumb pressed into it. No letters, no fork, no chef's hat.
- **Vector master:** `app/assets/brand-mark.svg` (`1024×1024` rounded square, gradient `#FFDE78` → `#FFD257` → `#EDBA34`, recessed oval angled `-12°`).
- **Required exports before TestFlight / App Store submission:**
  - `icon.png` — `1024×1024` opaque PNG (no alpha channel for App Store).
  - Keep corner radius **unclipped** in the exported PNG so iOS applies its native squircle mask cleanly.
  - Background colour in `app.json` is set to `#FFD257`.
- **Bundle ID placeholder:** `app.butterthumb.ios` (confirm ownership & trademark clearance before submission).
