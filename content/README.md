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

Allergens are not tagged separately in the app yet; they are in the ingredient names and
compound ingredients. This list and the app's keyword matching are a conservative filter,
not a guarantee: check product labels for hidden allergens and avoid cross-contamination before
cooking.

Compound and brand-dependent ingredients in this set:

- **Orzo** (baked feta orzo) is wheat pasta, so it contains gluten/wheat.
- **Soy sauce** (beef and broccoli stir-fry, peanut tofu noodles, chilli prawn stir-fry) is
  normally brewed with wheat as well as soy. Check labels for gluten-free soy sauce.
- **Vegetable stock** (mushroom risotto, baked feta orzo, potato and leek soup) and **beef
  stock** (beef chilli) commonly contain celery and may contain gluten or sulphites. Check the
  label or use a certified stock.
- **Mustard** is in mustard pork chops with apples (wholegrain mustard) and cauliflower cheese
  bake (mustard). **Sausages** (sausage and pepper pasta) can contain gluten (rusk) and
  sulphites.
- **Egg noodles** (chilli prawn stir-fry) contain egg and wheat; rice noodles (peanut tofu
  noodles) still need a label check for wheat cross-contact.
- **Bread, flour, breadcrumbs, pasta and tortillas** contain gluten; **butter, milk, yogurt,
  cheese and cream** are dairy; **peanut butter and roasted peanuts** are peanuts; **tofu, miso
  and soy sauce** are soy and usually wheat; **sesame oil and sesame seeds** are sesame;
  **fish, salmon, prawns and egg noodles** cover fish, shellfish and egg. **Curry powder**
  (weeknight chicken curry) and **sweet chilli sauce** (chilli prawn stir-fry) can contain
  mustard, celery or sulphites depending on the brand.

Per-dish allergen checklist (check the pack for every branded item):

| Slug | Allergens and hidden-ingredient checks |
|---|---|
| `lemon-garlic-chicken-thighs` | No tagged allergen in the listed ingredients; raw chicken cross-contamination. |
| `crispy-chickpea-traybake` | Dairy (Greek yogurt). |
| `miso-butter-salmon` | Fish (salmon), dairy (butter), soy (miso), sesame (sesame seeds). |
| `sausage-pepper-pasta` | Gluten (penne; sausages may contain rusk), dairy (parmesan), sulphites (sausages). |
| `red-lentil-dal` | No tagged allergen in the listed ingredients; check coconut milk and spices. |
| `beef-broccoli-stir-fry` | Soy and gluten (soy sauce), corn (cornflour); raw beef cross-contamination. |
| `mushroom-risotto` | Dairy (butter, parmesan), celery and possible gluten (vegetable stock). |
| `shakshuka` | Egg, gluten (bread); raw egg cross-contamination. |
| `peanut-tofu-noodles` | Peanut (peanut butter, roasted peanuts), soy and gluten (tofu, soy sauce), sesame (sesame oil). |
| `baked-feta-orzo` | Dairy (feta), gluten (orzo, stock), celery (vegetable stock). |
| `mustard-pork-chops-apples` | Dairy (butter), mustard (wholegrain mustard); raw pork cross-contamination. |
| `herby-fish-cakes` | Fish (white fish), egg, gluten (flour); raw fish and egg cross-contamination. |
| `aubergine-parmigiana` | Dairy (mozzarella, parmesan). |
| `weeknight-chicken-curry` | Curry powder may contain mustard, celery or sulphites; raw chicken cross-contamination. |
| `black-bean-tacos` | Dairy (cheddar), gluten (tortillas). |
| `potato-leek-soup` | Dairy (butter, milk), celery and possible gluten (vegetable stock). |
| `stuffed-peppers` | Dairy (cheddar). |
| `chilli-prawn-stir-fry` | Shellfish (prawns), egg and gluten (egg noodles), soy and gluten (soy sauce); raw prawn cross-contamination. |
| `cauliflower-cheese-bake` | Dairy (milk, butter, cheddar), gluten (flour, breadcrumbs), mustard. |
| `beef-chilli` | Celery and possible gluten (beef stock); raw mince cross-contamination. |

Every raw meat, fish, prawn and egg step carries a cross-contamination safety note: wash hands,
boards and knives, keep raw food away from cooked or ready-to-eat food, and do not reuse raw
marinade or utensils. The Tonight and living-recipe screens use the same maintained allergen
dictionary (compound terms such as orzo, soy sauce, stock, pesto, hummus, satay, Worcestershire
sauce, whey, albumen and marzipan are treated conservatively) and remind allergic households to
check labels, but a recipe's ingredient list can still be incomplete or a brand can change its
recipe: read the label every time.

Safety notes give a thermometer temperature rather than a colour, the same way the sample
recipes do after the C1 review: chicken 74°C (165°F); pork, whole cuts of beef, fish and
prawns 63°C (145°F), with a 3-minute rest for pork; mince and sausages 71°C (160°F). Ben
should check those numbers against his own thermometer and the UK's current guidance while
he cooks each dish.
