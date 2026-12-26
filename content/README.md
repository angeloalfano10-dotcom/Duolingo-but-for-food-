# Starter dishes

Twenty original dishes for Butterthumb's first version (task C12). Written for this project,
nothing copied from books or sites.

**Ben needs to cook and check each one.** Until a dish is marked cooked below, its amounts and
times are my best guess, not a tested recipe. If something comes out wrong, change the number
and the recipe improves — that is the whole idea of the product.

## Format

`starter-recipes.json` is one list of recipes. Each is a `Version` from
`packages/shared/src/types.ts`, minus the fields the database adds (`dishId`, `number`,
`createdAt`), with `slug` and `name` in place of `id`:

```json
{
  "slug": "shakshuka",
  "name": "Shakshuka",
  "servings": 4,
  "minutes": 30,
  "ingredients": [{ "id": "ing_shk_eggs", "name": "Eggs", "quantity": 4, "unit": "piece", "estimated": false }],
  "steps": [{ "id": "step_shk_4", "text": "…", "timerSeconds": 360, "lookFor": "…", "safetyNote": "…" }]
}
```

Rules the tests check (`packages/shared/tests/content.test.ts`):

- 20 recipes, unique slugs and names.
- Every recipe is valid against `parseVersion` (units, amounts, timers, ISO dates come from
  the loader).
- Ingredient and step ids are stable and unique inside a recipe, so a proposal can point at
  them (`ing_<short>_<thing>`, `step_<short>_<n>`).
- Weights are grams (1600 g, not 1.6 kg) and timers are whole seconds (25 minutes = 1500).
- Amounts that are a guess are `quantity: null` with `estimated: true`; "to taste" is
  `unit: "to_taste"` with `quantity: null`.

## The list

| # | Slug | Dish | Minutes | Cooked and checked by Ben |
|---|---|---|---|---|
| 1 | `lemon-garlic-chicken-thighs` | Lemon garlic chicken thighs | 45 | not yet |
| 2 | `crispy-chickpea-traybake` | Crispy chickpea traybake | 40 | not yet |
| 3 | `miso-butter-salmon` | Miso butter salmon | 25 | not yet |
| 4 | `sausage-pepper-pasta` | Sausage and pepper pasta | 30 | not yet |
| 5 | `red-lentil-dal` | Red lentil dal | 35 | not yet |
| 6 | `beef-broccoli-stir-fry` | Beef and broccoli stir-fry | 20 | not yet |
| 7 | `mushroom-risotto` | Mushroom risotto | 40 | not yet |
| 8 | `shakshuka` | Shakshuka | 30 | not yet |
| 9 | `peanut-tofu-noodles` | Peanut tofu noodles | 25 | not yet |
| 10 | `baked-feta-orzo` | Baked feta orzo | 50 | not yet |
| 11 | `mustard-pork-chops-apples` | Mustard pork chops with apples | 35 | not yet |
| 12 | `herby-fish-cakes` | Herby fish cakes | 40 | not yet |
| 13 | `aubergine-parmigiana` | Aubergine parmigiana | 75 | not yet |
| 14 | `weeknight-chicken-curry` | Weeknight chicken curry | 35 | not yet |
| 15 | `black-bean-tacos` | Black bean tacos | 25 | not yet |
| 16 | `potato-leek-soup` | Potato and leek soup | 35 | not yet |
| 17 | `stuffed-peppers` | Stuffed peppers | 65 | not yet |
| 18 | `chilli-prawn-stir-fry` | Chilli prawn stir-fry | 20 | not yet |
| 19 | `cauliflower-cheese-bake` | Cauliflower cheese bake | 45 | not yet |
| 20 | `beef-chilli` | Beef chilli | 75 | not yet |

Allergens are not tagged separately; they are in the ingredient names. Peanut tofu noodles has
peanuts (peanut butter and roasted peanuts); herby fish cakes has fish and egg; salmon fillets
and chilli prawn stir-fry cover fish and shellfish; egg noodles contain egg. Dairy appears as
butter, milk, yogurt and cheese; gluten in bread, pasta, flour, breadcrumbs and tortillas; soy in
soy sauce and tofu; sesame in sesame oil and sesame seeds. Check each ingredient list against
the household's allergies before cooking.

Safety notes give a thermometer temperature rather than a colour, the same way the sample
recipes do after the C1 review: chicken 74°C (165°F); pork, whole cuts of beef, fish and
prawns 63°C (145°F), with a 3-minute rest for pork; mince and sausages 71°C (160°F). Ben
should check those numbers against his own thermometer and the UK's current guidance while
he cooks each dish.
