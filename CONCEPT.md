# Butterthumb: concept for a cooking app

Working title, explained in section 9. 26 December 2026. Concept only, nothing built.

**Release tags:** **Launch** = first public version. **Next** = the months after. **Later** = needs scale, money or proof. ★ = could genuinely set the product apart.

---

## Current direction (26 December 2026)

**Look at:** `design/app-preview.html` (tap through it) and `design/app-screens.png`. Where this section disagrees with the rest of this file, BRAND.md or TASKS.md, this section wins.

**The app is one table.** Dishes are real pans and plates seen from above. The light on the table follows the evening. The font is Geist. There is no bottom tab bar.

**Four places, as plain words at the top:** Tonight, Saved, Discover, Kitchen. Add a recipe (+) sits beside them. The shopping list lives in Kitchen.

| Feature | What it does | Whose idea |
|---|---|---|
| **Dishlists** (main feature) | Your saved recipes, grouped: Date night, Under 30 minutes, Nan's recipes. Shareable. Search by dish or ingredient. | Ben |
| **Add from anywhere** | TikTok, Instagram or web link, cookbook scan, handwritten card, voice, typing. Guessed amounts are always flagged. | Ben and Angelo |
| **Allergy alert** | Big and red, above everything else on the recipe. Tonight never suggests a dish that clashes with who's eating. | Ben |
| **Calendar** | A photo on every day you cooked, planned dinners faded, and how often you make each dish. | Ben |
| **Discover** | Photo grid of what others cooked, ranked by how many made it again. Save a copy in one tap. | Ben |
| **Scale and convert** | Change the number of people; switch between grams and cups. Steps update too. | Ben and Angelo |
| **Guided cooking** | One big step at a time, several timers at once, and Look for checking the pan. | Angelo and Ben |
| **Shopping list** | Sorted by aisle, filled from a recipe or a whole Dishlist, shared. | Ben |
| **Kitchen** | What's in your fridge and cupboard, what to use up first, and what to buy. Bought food moves in; cooked food moves out. | Ben |
| **Fridge photo** | One photo lists what you have. You correct it before it counts. | Ben |
| **Appliances** | Stove, oven, microwave, air fryer, rice cooker, blender. Tonight only shows what yours can make. | Ben |
| **Ratings** | You and whoever ate rate each dinner out of 5 plates. Saved can sort by top rated. | Ben |
| **Surprise me** | The dice spins the table and lands on a dinner that fits. | Concept |
| **Recipes that learn** | Say how it went and the next version changes. | Concept |

### Onboarding: clear the table

Fourteen dinners start on the table. Each answer clears the ones that don't work, and the rest grow. The last plate is tonight's dinner.

1. What's for dinner? (start, or skip)
2. Anything you can't eat?
3. What do you cook with? (common ones already on)
4. How long have you got?
5. What's in the fridge? (one photo, or skip it)
6. Tonight's dinner, with how much of it you already have

Rules for the build:
- Skippable from every question. Every question has a default.
- Ask for the camera only when they tap Take a photo.
- No account until they save or share something. Returning users need a Sign in link on the first screen (not in the preview).
- No paywall in onboarding. Test showing it after the first cooked dinner.
- If nothing fits, relax time first, then appliances. Never allergies.

**Borrowed from:** Apple's onboarding guidance (fast, fun, optional; teach by doing; ask for money after people have tried it), Duolingo (a real first lesson before sign-up), Crouton, 2024 Apple Design Award (one clear step at a time while cooking), Tiimo, iPhone App of the Year 2025 (make a stressful decision feel calm).

**Not in the first version:** nearby shop prices (needs a price source), generated cooking videos, and famous chefs' recipes copied from books (copyright; sign real creators instead).

**Allergy rule:** a recipe with unknown or guessed ingredients must say "check this one", never "safe".

---

## 1. The big idea

### Every app saves recipes. None of them remember dinner.

A saved recipe is a stranger's instructions. It doesn't know your oven runs hot, that Sam hates coriander, or that you halved the sugar last time and it was better. Home cooks carry all of that in their heads, or lose it.

The best cookbook in any house shows this. It's the one with stains, pencil notes and "double the garlic" in the margin.

> **Butterthumb is the cookbook that gets better every time you cook from it.**

You cook. You say one sentence about how it went. The recipe quietly rewrites itself for next time: *your* version, for *your* oven and *your* people.

This is also how learning happens. Nobody takes a lesson. You make the same curry five times, each version improves, and the app explains why at the moment it matters.

### What people need

| The real moment | What they need | What most apps offer |
|---|---|---|
| 5:40pm, tired, "what's for dinner?" | One good answer | 10,000 options |
| Standing in the shop | What to buy, and a plan if it's missing | A list that ignores the shelf |
| Something looks wrong in the pan | Help with this pan, now | A paragraph written months ago |
| Everyone's eating | To enjoy it | A prompt to rate and post |
| Three weeks later, "that chicken thing" | To find it and make it better | The original, unchanged |
| Cooking for others | To know who eats what | One person's profile |
| Mum's recipe exists only in Mum's hands | To keep it | A blank form |

### What research suggests

- 70% in one survey of 2,004 people said they get bored cooking the same dishes. Only 26% of those tired of cooking blamed a lack of variety. That hints that more recipes won't fix it.
- HelloFresh reported 64% of cooks have wanted to "quit dinner" at some point.
- I found no app whose recipes update from a history of your own cooks. NYT Cooking is testing AI edits, and others remember general tastes. This was a quick search, so check it properly before claiming to be first.

These surveys come from food companies, so treat them as hints.

---

## 2. Principles

1. **One answer beats a hundred options.**
2. **The app learns, so the user doesn't have to study.**
3. **Cooking first, phone second.** Success is less screen time while cooking.
4. **Repeating a dish is a success.** Most apps push novelty. Real cooks have about a dozen dishes they love.
5. **Dinner belongs to the household,** not one account.
6. **Evidence over opinion.** "Made 9 times" says more than five stars.
7. **Never punish absence.** No streaks, points, levels, leagues or guilt.
8. **The AI has no face.** No mascot, no chat tab. It shows up as a better recipe, a good suggestion or a timely answer.

Principle 8 drops the "Chefy" character. A cartoon chef makes it feel like every other AI app and pulls it back towards Duolingo.

---

## 3. Five flagship features

### ★ 1. Living recipes

After a cook, one question: **"Anything to change next time?"** Speak, type or skip.

> "Bit salty, and the potatoes needed longer."

```
  Next time                          version 4
  -------------------------------------------
  Soy sauce       2 tbsp  ->  1 1/2 tbsp
  Potatoes        35 min  ->  45 min
  Why: your last two roasts also ran long,
  so your oven may run cool.

  [ Keep ]     [ Edit ]     [ Not this time ]
```

- The original is always preserved. You can view any version or go back.
- Nothing changes without a tap.
- Lessons carry across dishes. If three roasts run long, new oven recipes arrive adjusted.
- This is the moat: after 50 cooks, leaving means losing a cookbook nobody else has.

### ★ 2. Tonight

Open the app at dinner time and see **one dish**, with a reason.

> **Miso butter noodles.** 18 minutes. You have everything except spring onions. Sam's home, and you haven't made it since October.

- Swipe for a second, then a third. After that, one question: "Quicker, lighter, or something new?"
- Uses your repeat dishes, who's eating, time, weather, what needs using up and energy level.
- "I really can't be bothered" is a real option. It offers beans on toast, freezer food or leftovers, without judgement.

### ★ 3. Look

Point the camera at the pan at any point while cooking. It already knows the recipe, the step and your past versions.

> "Not yet. The edges are brown but the middle is still pale. Two more minutes, and don't stir."

- One short answer, never an essay or a score.
- Also handles "what's this?", "is this chopped small enough?" and "I've burnt the garlic, what now?"
- **Hard limit:** it never says meat, fish, eggs or leftovers are safe from a photo. It gives written temperature guidance.

### ★ 4. Your table

Add the people you feed. They don't need an account.

- Each has allergies, dislikes, favourites and a history of what they've eaten.
- "Dinner for me, Sam and Nan" gives dishes that work for all three.
- "What did I make last time they came round?" has an answer.
- Guests can respond by link: no app, two taps, "loved it / not for me".
- Allergies are typed by people and checked against ingredient data. The AI never guesses them.

### ★ 5. Handed down

Capture a recipe from someone who cooks by feel.

- Prop up the phone while Nan cooks and talks. It listens and turns the session into a recipe.
- "A bit of flour" becomes a careful estimate, marked as an estimate, with follow-up questions.
- Her voice stays attached to each step, so you hear her say "until it looks like this".
- It also reads handwritten cards and keeps the original image.
- Everyone present must agree to be recorded, and it stays private to the family by default.

This is the most emotional feature and the strongest marketing story. It's a poor daily habit on its own, so it supports the first four.

---

## 4. Full feature list

### A. Getting recipes in

| Feature | Tag |
|---|---|
| Save from any website through the share sheet | Launch |
| Save from TikTok, Instagram and YouTube links, where the platform permits | Launch |
| Photograph a cookbook page or handwritten card, for private use | Launch |
| Say it aloud: "it's basically pasta, garlic, chilli..." | Launch |
| Honest import: missing amounts are flagged, never invented silently | Launch |
| Source and creator always shown | Launch |
| Move everything from Paprika and similar apps | Launch |
| ★ Handed down: basic voice capture | Launch |
| Handed down: full video capture with steps | Next |
| ★ Reverse a restaurant dish: photo and description give a first attempt you then refine | Next |
| Duplicate finder: "you have four carbonaras, compare them?" | Next |
| Cookbook shelf: scan books you own and search their indexes | Later |

### B. Deciding

| Feature | Tag |
|---|---|
| ★ Tonight, one answer with a reason | Launch |
| "Can't be bothered" mode | Launch |
| Search in plain words: "that spicy thing from summer" | Launch |
| Filter by time, equipment, washing up and effort | Launch |
| ★ Household vote: send three options and everyone taps one | Next |
| ★ The stretch: about once a fortnight, one dish slightly beyond your usual | Next |
| Forgotten favourites | Next |
| Mood search: "rainy, sad, soup" | Next |
| Cooking for a date, exam week or a hangover | Later |

### C. Cooking

| Feature | Tag |
|---|---|
| One step at a time, large type, screen stays on | Launch |
| Amounts shown inside each step | Launch |
| Several named timers, also on the lock screen | Launch |
| ★ Look | Launch |
| Rescue: too salty, too thin, burnt, split, missing something | Launch |
| Swaps that explain the effect: "yoghurt works, but take it off the heat first" | Launch |
| Scale portions, with warnings where time or tin size changes | Launch |
| Hands-free voice: "next", "how much butter?" | Next |
| ★ One timeline for several dishes, so everything finishes together | Next |
| Two-cook mode: splits steps across two phones | Next |
| "I'm running late" re-times the whole meal | Next |
| Skill-aware wording: detail for beginners, shorthand for experienced cooks | Next |
| Listening for the sizzle or boil | Later, prove first |
| Smart oven and thermometer links | Later |

### D. Remembering

| Feature | Tag |
|---|---|
| ★ Living recipes with version history | Launch |
| Meal photo calendar **(Ben's idea)** | Launch |
| "Made 7 times" with every attempt side by side **(Ben's idea)** | Launch |
| One-line note by voice | Launch |
| Log a meal without a recipe | Launch |
| ★ Backfill: find past food photos on the phone and build your history, with permission | Next |
| Meals out and takeaways, so a craving can become a recipe | Next |
| On this day | Next |
| ★ Kitchen profile: what it believes about your oven, salt level and tastes, all editable | Next |
| Yearly printed cookbook of your real versions | Later |

### E. Getting better, without lessons

| Feature | Tag |
|---|---|
| Tap any term for a short clip | Launch |
| ★ "Why" lines at the exact step: "dry skin browns, wet skin steams" | Launch |
| First-attempt vs latest photo | Launch |
| ★ Pattern notes, rare and useful: "Your last three sauces split. Lower heat should fix it." | Next |
| "Fix this dish": work out what went wrong afterwards | Next |
| Freestyle: cook from ingredients with light guidance, no recipe | Next |
| Side-by-side experiments: "try half with vinegar" | Later |

No lesson tab, course, test or skill level.

### F. Shopping and the kitchen

| Feature | Tag |
|---|---|
| Add a meal's ingredients in one tap, merged and sorted by aisle | Launch |
| Shared live list | Launch |
| "You probably have this", based on past shops | Launch |
| Repeat the shop for a meal **(Ben's idea)** | Launch |
| Works offline | Launch |
| Cost estimate, clearly labelled | Next |
| ★ "They don't have it": suggests a swap in the shop and updates tonight's recipe | Next |
| ★ Use it up: plans the other half of the coriander into a later meal | Next |
| Receipt scan for prices and rough stock | Next |
| Order through a grocery partner | Next |
| Nearby price comparison **(Angelo's idea)** | Later, needs a data source |

### G. Planning

| Feature | Tag |
|---|---|
| Pencil in: drag dishes onto days, nothing goes red if skipped | Launch |
| ★ Plan three, not seven: a loose set of meals in any order | Launch |
| Leftovers become tomorrow's lunch | Next |
| Calendar-aware: quick dinner on a late day | Next |
| Batch and freezer tracking | Next |
| Shared menus for a trip, flat or event **(Ben's idea)** | Next |
| ★ Host mode: menu, shopping, prep timeline and guest allergies | Next |

### H. Social

| Feature | Tag |
|---|---|
| Share a dish by link, viewable without the app | Launch |
| Household cookbook | Launch |
| ★ "Made it" proof: reviews come only from people who logged a cook | Next |
| ★ Dish family tree: see how a recipe changed as people passed it on | Next |
| ★ What people changed: "62 of 90 cooks used less sugar" | Next, needs volume |
| Discover: photo grid of dishes people really cooked **(Ben's idea)** | Next |
| Small circles of friends | Next |
| Cook-along: same dish, same evening, different kitchens | Later |
| Creator cookbooks | Later |
| Taste neighbours: people whose repeat dishes match yours | Later |

**Discover ranks dishes by how often people make them again,** not by likes. That rewards good food over pretty food, and no major feed does it as far as I know.

### I. Health and money, gently

| Feature | Tag |
|---|---|
| Allergy and diet filters | Launch |
| "More veg", "more protein", "lighter" adjustments | Next |
| Monthly home-cooked cost compared with takeaway | Next |
| Optional nutrition estimate, hidden by default | Later |

### J. Native iOS

| Feature | Tag |
|---|---|
| Share sheet import | Launch |
| Timers on the lock screen and Dynamic Island | Launch |
| Siri and Spotlight: "what's for dinner?" | Launch if small, otherwise Next |
| Tonight and shopping widgets | Next |
| Apple Watch timers and shopping list | Next |
| iPad on the counter | Next |
| Location reminder at the supermarket | Next |
| Apple Health, opt-in | Later |
| Apple TV or Vision Pro | Skip until people ask |

Apple's developer pages say iOS 27's on-device model accepts images. That could make some simple checks free and private. Test quality before relying on it.

### K. Small touches

| Feature | Tag |
|---|---|
| Cups to grams, by ingredient | Launch |
| "Half a tin left" note for next time | Launch |
| Tap an ingredient to see where it's used | Launch |
| Knuckle-friendly buttons for messy hands | Launch |
| Skip the blog story, keep the source link | Launch |
| Automatic food photo clean-up that never fakes the food | Next |
| "What do I wash up while this simmers?" | Next |
| Guest view that hides private notes | Next |
| Tin size converter | Next |
| Print one clean page for the fridge | Next |

---

## 5. Ideas I'd reject

| Idea | Why |
|---|---|
| Streaks, XP, levels, badges | You ruled it out, and they reward opening the app over eating well |
| Open-ended AI recipe generator | Easy to copy and untested. AI should adapt dishes people have cooked |
| Full pantry inventory | People stop updating it. Guess from shopping and ask only when it matters |
| Fridge photo as the main feature | Good demo, but fridges hide things. Make it an optional input |
| Exact calories from a photo | Unreliable, and a different product |
| Scoring people's food | Dinner isn't an exam |
| Seven-day meal plans | Life breaks them by Tuesday |
| Live nearby prices at launch | No simple source covers all shops |
| Celebrity recipes from pirated books | Legal risk. Sign real creators later |
| Public feed at launch | It would be empty, and moderation is real work |
| AI-generated food photos | They destroy trust in an app about real cooking |
| General chat tab | A blank box makes the user do the work |

**Weak spots in my own idea**

- *Will people give feedback after eating?* This is the biggest risk. Keep it to one sentence, ask when they next open the app if they skip, and test it before anything else.
- *Can AI turn "bit salty" into a good edit?* Usually for salt, time and heat. Baking is much harder, so suggest smaller changes and show less certainty.
- *Value builds slowly.* Import and Tonight must be useful on day one, before the memory exists.
- *A big player could copy it.* They can copy the feature but not a user's 50 cooks. Speed and taste matter.

---

## 6. Habit without tricks

| Rhythm | Trigger | Value |
|---|---|---|
| Daily | "What's for dinner?" | Tonight |
| While cooking | Steps, timers, a worry | Look and cook mode |
| Weekly | The shop | Shared list |
| Monthly | Looking back | Your meals, forgotten favourites |
| Yearly | Birthdays, holidays | "What did we make last year?" |

- One optional notification a day, at the time you normally decide on dinner. It stops itself if ignored.
- A month away gets "Here's something easy", never "We miss you".
- Export is free, always. People trust a cookbook they can take with them.

**North star:** dishes made again. It proves the food was good, the recipe was used and the memory has value.

---

## 7. Navigation

**Three places and one button.**

```
   Tonight        Cookbook        List         ( + )
```

- **Tonight:** the suggestion, anything pencilled in, and whatever is cooking.
- **Cookbook:** your dishes, people, calendar and history. Search sits at the bottom, near the thumb.
- **List:** shopping.
- **+:** save, snap, say or log.

Look lives inside cooking. Settings sit behind your photo. Discover joins Cookbook later and earns a tab only if people use it.

**First two minutes:** "What's a dish you make all the time?" Say it or paste a link. It becomes your first page. Add who you cook for, then see Tonight. No quiz and no account until there's something to save.

---

## 8. Visual identity: use leaves a mark

> **This whole section is out of date. Follow BRAND.md.** Stained pages are gone. A dish simply says how many times you've made it and what changed.

**A dish's page wears in as you cook it.** New recipes are spotless. Each cook adds a small mark drawn from its real ingredients: a tomato ring, a turmeric thumbprint, a soy drip. After ten cooks, the page is unmistakably yours.

It isn't a reward or a score. It's what happens to loved cookbooks. It also makes every user's cookbook unique, and very easy to recognise in a video.

**The look: enamelware.** Bright white, a thin cobalt rim, and food as the warm colour. It avoids the usual cream-and-terracotta recipe look.

| Token | Light | Dark | Use |
|---|---|---|---|
| Enamel | `#F7F9FA` | `#0F1420` | Background |
| Page | `#FFFFFF` | `#182033` | Recipe surface |
| Cobalt | `#1F3FA8` | `#8FA8FF` | Rim, actions, links |
| Ink | `#141A2B` | `#EEF1F8` | Text |
| Slate | `#5A647A` | `#A3AEC4` | Secondary text |
| Butter | `#FFD65A` | `#FFD65A` | Highlight, with Ink text |

- **Stain colours:** tomato, turmeric, soy, beetroot, herb oil, blueberry. Used only for marks, never buttons.
- **Type:** Familjen Grotesk for dish names, SF Pro for everything else. Handwriting appears only when it's a real scan.
- **Layout:** big photo, big name, lots of space. Hairlines over boxes and shadows.
- **Marks sit in margins** and never behind text. They can be turned off, and VoiceOver reads "made 7 times" instead.

**Signature moments**

1. Finishing a cook presses one new mark into the page, with a soft haptic.
2. Changed amounts are crossed out and rewritten as you watch.
3. Dragging through versions moves the photos and amounts together.
4. The portion control rolls every number at once.
5. A lid slides over the pan icon when a timer is running.
6. Opening a dish grows its photo into the page without a cut.

**Voice:** calm, brief, a bit dry. "Needs two more minutes." "You've made this 11 times. It's yours now."

---

## 9. Name

| Name | For | Against |
|---|---|---|
| **Butterthumb** | Warm, odd, memorable. The mark on a loved page, and the thumb on the phone. Gives you the logo | Several recipe apps already use "Butter" |
| **The Usual** | Exactly the dishes you repeat | Hard to search for or protect |
| **Dogear** | Folded page, short | Sounds like a reading app |
| **Seconds** | "Can I have seconds?" is the best compliment | Sounds like a timer |
| **Oldspoon** | Family, inheritance | Feels old-fashioned |
| **Margin Notes** | Describes the feature | Sounds like study software |
| **Pinch** | Short and friendly | Very likely crowded |

**Pick: Butterthumb.** Logo: a yellow thumbprint whose ridges are also the rings of a cut onion.

**Tagline:** *The cookbook that remembers.*

One quick search found no exact match. That isn't a clearance check, so look at trademarks, domains, handles and both app stores first.

---

## 10. Making money

**Free builds the habit. Paid is the memory and the help.**

| | Free | Plus | Household |
|---|---|---|---|
| Test price | $0 | $6.99 a month or $39.99 a year | $59.99 a year, up to 6 people |
| Saving, cooking, timers, calendar | Unlimited | Unlimited | Unlimited |
| Shopping list | Yes, shared with one person | Yes | Shared with everyone |
| Tonight | One suggestion a day | Full, tuned to you | Tuned to everyone |
| Living recipes | First 3 dishes | Unlimited | Shared versions |
| Look | 5 in total | Included, fair use | Included, fair use |
| Handed down | 1 recipe | Unlimited | Shared family book |

- For comparison, one 2026 listing puts Samsung Food's paid tier at $6.99 a month or $59.99 a year.
- **Never lock someone's own recipes or history.** If they stop paying, everything stays readable and exportable.
- **Best paywall moment:** the fourth dish that wants to improve. They've already seen it work three times.
- Offer a 14-day trial on yearly plans, because the value needs several cooks to show.
- **Household is the strategic plan.** One person pays, several depend on it, and it's harder to cancel.

**Later income:** printed yearly cookbooks, gift subscriptions with Handed down, grocery referral fees, creator cookbooks with a revenue share. **Never:** ads, selling data, or paid placement in Tonight.

At $39.99, assuming a 15% store fee, you keep about **$34** per yearly subscriber before tax, AI and hosting. Keep AI under about **$0.30 a month each**. Measure Look's real cost before setting limits.

---

## 11. Marketing

**Lead with the feeling, prove it with the product.**

| Campaign | The hook |
|---|---|
| **Version 1 to version 10** | One dish cooked ten times, changes on screen. Ben can start today |
| **Get Nan's recipe before it's too late** | Real families capturing a dish. The strongest emotional angle |
| **"What's for dinner?"** | Couples having the same argument, then one answer |
| **Show us your stains** | People share their most ruined cookbook page. Works before launch |
| **Is this done?** | Quick clips of Look on real pans |
| **The most re-made dishes in 2027** | Data story for press, once there's enough volume |

- **Launch timing:** start videos now for "learn to cook in 2027". The app doesn't need January, because dinner happens all year. Mother's Day is the natural moment for Handed down.
- **Built-in growth:** guest feedback links, shared lists, household invites and recipe links with a page people want to save.
- **First 100 users:** couples and flatmates who already cook twice a week. They'll build memory faster than total beginners.
- **App Store:** "Butterthumb: Recipe Keeper". Lead with a recipe rewriting itself.

---

## 12. What to build first

### Prove the bet before building the app

Ask 10 people to cook the same dish three times over two or three weeks. Take their one-line feedback by message, update the recipe by hand with AI, and send the new version back.

**Carry on if** at least 7 give feedback without chasing after the first time, and at least 6 say version 3 is clearly better. **If not,** Living recipes is wrong and the plan changes cheaply.

### Launch: the smallest version that feels complete

1. Import from links, photos and voice
2. Cook mode with timers
3. Living recipes
4. Tonight
5. Look, with rescue and swaps
6. Meal calendar, counts and attempts
7. People and allergies
8. Shared shopping list
9. Wearing-in pages and polish

If that is too much, cut in this order: voice capture, planning, then Look. **Never cut** Living recipes, Tonight or cook mode.

### After launch

- **Next:** host mode, household vote, "they don't have it", backfill, full Handed down, widgets, Watch.
- **Then:** made-it proof, dish family trees and Discover, once there are enough real cooks to fill them.
- **Later:** creators, printed books, prices, Android if demand is clear.

### Why it could last

1. **Personal history** that improves with use.
2. **Household ties**, with several people relying on one cookbook.
3. **Outcome data:** what people changed and made again, used only in anonymous totals and with consent.
4. **A look nobody else has**, because each user's cooking creates it.

---

## 13. Decide together

1. **Is "the cookbook that remembers" the app you both want?** Everything follows from this.
2. **Who comes first?** I'd choose couples and flatmates who already cook a bit. Choosing beginners would move Look above Tonight.
3. **Which country?** It affects shopping, prices and units.

---

## Sources

- Cooking fatigue: [Jennie-O/OnePoll coverage](https://www.inkl.com/news/burnt-out-people-are-bored-by-cooking-the-same-meals-over-and-over-again), [HelloFresh report](https://www.hellofresh.com/eat/reports/stateofhomecooking)
- NYT Cooking AI test: [Emergent](https://emergent.sh/news/nyt-cooking-app-tests-ai-recipe-modification)
- Samsung Food pricing: [2026 app comparisons](https://grate-six.vercel.app/blog/best-recipe-app), [pricing comparison](https://nutrola.app/en/blog/top-10-recipe-apps-2026-features-pricing-compared). Check the current price directly
- iOS 27: [Apple documentation updates](https://developer.apple.com/documentation/updates.md), [WWDC26 Apple Intelligence guide](https://developer.apple.com/wwdc26/guides/apple-intelligence/)
- Existing "Butter" apps: [Buttter](https://apps.apple.com/app/id1602499643), [Butter](https://mwm.ai/apps/butter-quick-recipes/6759067133)

Read through search summaries, not in full. Prices, targets and test thresholds in this document are my proposals.
