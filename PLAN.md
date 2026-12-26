# Chefy: full app plan

> **SUPERSEDED by CONCEPT.md. Do not build from this file.** The lesson-based direction, branding, screens, pricing and build order are out. Still useful as reference: section 7 (shop prices), section 8 (chef recipes and copyright), section 9 (tech stack only) and section 10 (App Store, privacy and safety).

Working title. "Chefy" is Ben's name for the AI coach, used here for the app too. Check the App Store, trademarks and domains before committing to it.

Written 26 December 2026. Status: plan only, nothing built.

Labels: **[you]** came from your chat. **[call]** is a decision made in this plan that you can overrule.

---

## 1. The idea

**Chefy teaches you to cook by getting you to cook real meals. You take a photo, it tells you how you did, and every meal you make joins a calendar you're proud of.**

For people aged roughly 18 to 30 who live on takeaway and the same three meals, and have decided this is the year they learn. **[call]**

### What you asked for

| Idea | Where it lives |
|---|---|
| Duolingo for cooking, with theory **[you]** | Learn tab |
| Photo of each meal in a calendar, with a count of how often you make it **[you]** | My Table tab |
| Take a picture, AI says how you're doing **[you]** | Chefy, inside every cook |
| "Low IQ" simple **[you]** | One instruction per screen, no unexplained jargon |
| Pinterest-style discovery, copy recipes **[you]** | Discover tab |
| Shared menus **[you]** | Menus, inside My Table |
| Shopping lists that remember what each meal needs **[you]** | Shop tab |
| Nearby shop prices **[you]** | Shop tab, phased (section 7) |
| Famous chef recipes **[you]** | Changed, see section 8 |
| Immaculate UI and microfeatures **[you]** | Sections 4 and 5 |

### Why it can win

Mynu already covers the photo meal log. Its listing describes a recipe keeper, meal log and planner, with a paid Plus tier for unlimited menus and dishes, collaborators, full history and an annual recap. A Mynu clone would be late.

The gap to aim for is the loop: **learn → cook → get feedback → see your progress**. The log is what keeps people. The coaching is what they pay for.

### What it is not

- Not a calorie or diet tracker.
- Not a database of 100,000 recipes. A small tested set beats a big bad one.
- Not a general chatbot with a chef hat.

---

## 2. The core loop

1. Open the app. Today's card shows one thing to cook.
2. Tap ingredients you don't have. They go on the shopping list.
3. Cook in full-screen steps with timers.
4. At one or two key moments, Chefy asks for a photo and replies with one fix.
5. Photograph the finished dish. It becomes a plate on your calendar.
6. The skill levels up and the next dish unlocks.

**North star metric:** people who cook at least 2 meals in a week using the app.

**Streaks are weekly, not daily.** The user picks 1 to 5 cooks a week. Daily cooking is unrealistic for beginners, and a broken streak makes people quit. **[call]**

---

## 3. Screens

Four tabs plus a raised centre camera button: **Learn · Discover · (camera) · Shop · My Table**

### Onboarding (under 90 seconds)

1. Full-bleed dish video. "Learn to cook in 2027." One button.
2. "What can you cook right now?" Toast / Pasta / A few things / I'm decent.
3. "What do you want to be able to make?" Pick 3 from a photo grid.
4. Allergies and foods you don't eat. Used as a hard filter.
5. Equipment: hob, oven, air fryer, microwave.
6. Cooks per week.
7. The payoff: the 3 dishes they picked appear at the end of a personal path, with the skills needed to reach them.
8. Paywall, with a clear "Continue free" option.
9. Ask for an account only when they save something.

Ask for camera permission at the first photo, and notifications after the first finished cook.

### Learn

- A vertical path of dishes, grouped into chapters.
- Each stop is 1 minute of theory, then a real cook that uses it.
- Theory formats: swipe cards, "which pan is hot enough?" photo quizzes, drag-to-order steps.
- "I already know this" lets people skip by cooking a test dish.

**Launch curriculum: 6 chapters, 30 lessons, 30 dishes**

| Chapter | Teaches | Final dish |
|---|---|---|
| 1. Don't burn it (free) | Heat, pans, salt, eggs | Perfect omelette |
| 2. Knife time | Grip, onion, garlic, prep order | Stir fry |
| 3. Pasta properly | Pasta water, emulsions, simple sauce | Cacio e pepe |
| 4. Brown means flavour | Searing, resting, pan sauce | Chicken with pan sauce |
| 5. Oven does the work | Roasting, trays, timing several things | Sunday roast tray |
| 6. Make it taste good | Salt, fat, acid, heat, fixing mistakes | Cook without a recipe |

Each dish needs vegetarian and common-allergen swaps where possible.

### Cook mode

The most important screen in the app.

- One step per screen in huge type, readable from two metres away.
- The screen stays awake. Tap anywhere on the right half to advance.
- Quantities appear inside the step, so nobody scrolls back to the ingredients.
- Timers start inline, stack, and show on the lock screen as Live Activities.
- "What does this mean?" on any technique opens a 5-second looping clip.
- "I messed up" button: too salty, burnt, too thin, missing an ingredient.
- Later: voice control ("next", "how long left?").

### Chefy photo check

```
+-----------------------------+
|        [ your photo ]       |
|                             |
|  Nearly. Give it 2 more min |
|                             |
|  Good   Even colour         |
|  Fix    Edges are still pale|
|                             |
|  [ Check again ]  [ Next ]  |
+-----------------------------+
```

- One verdict, one good thing, one fix. Never an essay.
- Verdicts: Keep going / Nearly / Perfect / Let's fix it.
- Chefy sees the recipe step and what "right" looks like for it, so feedback is specific.
- If the photo is dark or unclear, it asks for another and does not guess.
- The finished dish gets a friendly note and a next-time tip. No harsh score out of 10. **[call]**

**Food safety rule:** a photo can't prove meat, fish, eggs or leftovers are safe. Chefy never says food is safe to eat from a picture. Those steps show fixed, human-written temperature guidance.

### Discover

- Two-column masonry grid of real dishes people cooked.
- Filters: under 20 min, cheap, my level, no oven, veggie.
- Dish page: photo, cook's note, recipe, "Cook this", "Save a copy", "See 48 versions".
- **Copy keeps credit.** Your version shows "from @ben", and you can change it.
- Comments are off at launch, reactions only. It makes moderation much smaller. **[call]**
- Seed the feed with your own tested dishes, labelled as from the Chefy kitchen. Never use fake users.

### Shop

- Add a whole meal in one tap. Duplicates merge (2 onions + 1 onion = 3 onions).
- Sorted by aisle. Big tick targets for one-handed use.
- "You probably have this" section for oil, salt and spices.
- Shared live, so two people can split up in a shop.
- "Buy again" remembers the list for each meal.
- Price estimate per meal and per portion.

### My Table

- Month calendar where each day you cooked is a round photo of the plate.
- Tap a dish: every time you made it, side by side, first attempt to latest.
- "Made 7 times", last cooked, your notes, average cost.
- Menus: collections such as "Date night" or "Flat dinners". Invite people by link to add and vote.
- Monthly recap and "Your 2027 in food", both built for sharing.

### Settings

Profile, diet and allergies, units, notifications, subscription, restore purchase, privacy, export data, delete account.

---

## 4. Visual direction: "The Plate"

**One idea carries the whole app: every meal is a plate.** The camera shutter is a plate. The calendar is a table filling with plates. The learning path is a table seen from above. Finishing a dish sets a plate down. People should recognise a screenshot with the logo hidden.

Avoid the default recipe-app look: cream background, terracotta, elegant serif, leaf icons. Also avoid purple gradients, glass cards everywhere and emoji as icons.

### Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| Porcelain | `#F3F6F5` | `#101513` | Background |
| Plate | `#FFFFFF` | `#1A211E` | Raised surfaces |
| Ink | `#17211D` | `#F1F5F3` | Text |
| Steel | `#5C6963` | `#9DAAA4` | Secondary text |
| Tomato | `#D92D1A` | `#FF6B57` | Main action only |
| Butter | `#FFD34E` | `#FFD34E` | Progress and wins, with dark text |
| Herb | `#1E7B4F` | `#5CC48F` | Done and correct |

- Food supplies the colour. Each dish page takes a soft tint from its own photo, with a contrast check.
- One Tomato button per screen.
- Never use colour alone for meaning. Pair it with an icon or word.

### Type

- **Display:** Gabarito, bold and tight. Dish names, verdicts, numbers.
- **Everything else:** SF Pro, the system font.
- Scale: 40 / 28 / 20 / 17 / 15 / 13. Cook mode steps use 32 to 36.
- Tabular numbers for timers, quantities and prices.

### Shape and space

- 4 pt spacing grid, 20 pt screen margins.
- Circles are only for plates and the shutter. That keeps the idea special.
- Photos 20 pt radius, sheets 28 pt, buttons full pill.
- Separate with space first, hairlines second. Shadows only under plates.

### Photography

Half the UI quality is the photos. Shoot the 30 launch dishes yourselves: directly overhead for plates, 45 degrees for heroes, window light, same two or three backgrounds. Use photos of the dish you actually cooked, because AI food images teach people the wrong target.

### Copy voice

Like a mate who can cook. Short and never patronising.

- Yes: "Pan's not hot enough. Wait until water dances."
- No: "Unfortunately, your sear has not reached the optimal level."

---

## 5. Microfeatures

**Launch**

1. **Plate drop.** The finished photo shrinks to a circle and lands on the calendar with a soft clink and haptic.
2. **Shutter ring** fills with the verdict colour while Chefy looks.
3. **Portion dial.** Turn it and every quantity rolls to its new number.
4. **Timer simmer.** The background gently bubbles, faster near the end.
5. **Shopping tick** strikes through, then slides down after a short pause so mistakes are easy to undo.
6. **Before/after slider** between your first and latest attempt.
7. **Shared photo transition** from feed card to dish page to cook mode.
8. **Pull to refresh** tosses a pancake.

**Later**

9. Home screen widget with this week's plates.
10. Shake for "what can I cook tonight?"
11. Shared menu voting by flicking plates onto the table.
12. App icon that changes with your chapter.

**Motion rules:** 150 to 250 ms for taps, springs for plates only, everything interruptible. Respect Reduce Motion. Sounds are off when the phone is silent.

**Quality bar:** 60 fps scrolling on a mid-age iPhone, designed empty/loading/error/offline states for every screen, 44 pt minimum touch targets, VoiceOver labels, Dynamic Type, 4.5:1 text contrast.

---

## 6. Making money

### Plans

Test prices, not proven ones. **[call]**

| | Free | Chefy Pro |
|---|---|---|
| Price | £0 / $0 | $9.99 a month, or $49.99 a year with a 7-day trial |
| Lessons | Chapter 1 | All chapters, plus new ones |
| Chefy photo checks | 3 in total | Included, fair-use limit of 10 a day |
| Meal log and calendar | Unlimited | Unlimited |
| Discover and copying | Yes | Yes |
| Shopping list | Yes | Yes, plus shared live lists |
| Menus | 1 | Unlimited, shared |
| Progress comparisons and recap | Basic | Full |

The meal log stays free. It costs little, creates shareable content, and is the reason people come back.

### Where the paywall appears

1. After the personalised path in onboarding, skippable.
2. After finishing Chapter 1, their proudest moment.
3. On the fourth photo check.
4. When creating a second menu.

Show the yearly price, monthly equivalent, trial end date and how to cancel. Send a reminder before the trial ends. No fake countdowns.

### Evidence and tests

RevenueCat's 2026 figures, as summarised in search results, put hard paywalls at 10.7% median day-35 conversion against 2.1% for freemium, with nearly equal one-year retention. Read the full report before relying on them.

That is an argument against being too generous. This plan starts with a skippable paywall because Discover needs free users posting. **First test:** the skippable paywall against one that requires starting a trial.

### Rough maths

Yearly plan at $49.99, assuming a 15% store fee, before tax, refunds, AI and hosting: about **$42.49 per subscriber**.

| Installs that become yearly subscribers | Installs needed for 1,000 | First-year net |
|---|---|---|
| 2% | 50,000 | about $42,500 |
| 4% | 25,000 | about $42,500 |
| 8% | 12,500 | about $42,500 |

These are scenarios, not forecasts. Confirm your store fee tier.

### AI cost guardrail

- Target: AI costs under 10% of net revenue. On the yearly plan that is about **$0.35 per subscriber per month**.
- Measure the real cost of 100 photo checks before setting the daily limit.
- Shrink photos before upload, cap the reply length and use the cheapest vision model that passes the test set.
- Enforce limits on the server. Add a monthly spending cap with a kill switch.

---

## 7. Shop prices

This is the riskiest feature, because live prices for every local shop are not available from one simple source. My search found US options but no official UK supermarket price source.

| Stage | What users get | Source |
|---|---|---|
| Launch | "About $6, $1.50 a portion", marked as an estimate | Your own table of typical prices per country |
| Next | "You paid $1.20 last time" | Prices users type in or scan from receipts |
| US | Store prices or a ready-made basket | Kroger's developer programme and Instacart's developer platform, subject to their terms and approval |
| Later | "Cheapest near you" | Enough receipt data per area, or a paid data partner |

Avoid building on supermarket scrapers. They break often and may breach the shops' terms. Every price shows its source and date.

---

## 8. Famous chefs and recipes

**Don't use cookbook PDFs from Z-Library, and don't put Gordon Ramsay's name on the app.** Those are pirated copies. Using his name or face to sell a subscription also implies he endorses it, which invites a legal claim and an App Store takedown.

What is allowed is more useful than it sounds. The US Copyright Office says a bare ingredient list or simple set of directions isn't protected by copyright, but creative explanations can be, and so can photos. Rules vary by country, so get advice before launch.

Do this instead:

1. **Launch:** 30 original recipes for classic dishes, written, cooked and photographed by you.
2. **Growth:** "Guest chef" chapters with food creators who have signed up, for a fixed fee or revenue share.
3. **Later:** approach well-known chefs once you have user numbers.
4. **Imports:** users can save recipes privately from a link, with the source shown. Imported text can't be published to Discover.

---

## 9. How it gets built

### Stack

| Part | Choice | Why |
|---|---|---|
| App | Expo + React Native + TypeScript, iOS first | You're on Windows. Changes appear live on an iPhone, whereas Swift needs a cloud build for each look |
| Animation | Reanimated, Gesture Handler, Skia | Enough for the plate interactions |
| Builds | EAS Build to TestFlight | No Mac needed |
| Backend | Supabase: Postgres, auth, storage, functions | One service for most needs |
| Subscriptions | RevenueCat over Apple in-app purchase | Paywalls, trials and tests |
| Analytics / crashes | PostHog / Sentry | Funnels and errors |
| AI | Any vision model, called only from the server | Provider can be swapped without an app update |

The alternative is SwiftUI: a slightly more native feel but much slower visual iteration from Windows. Live Activities and widgets will need a small amount of Swift either way.

### Main data

- `profiles`: name, handle, level, weekly goal, diet, allergies, units, country
- `recipes`: owner, title, photo, time, portions, level, visibility, `copied_from`, source link
- `recipe_ingredients`: recipe, ingredient, quantity, unit, note
- `recipe_steps`: recipe, order, text, timer, photo-check instructions, safety note
- `ingredients`: name, aisle, allergens, typical price by country
- `chapters`, `lessons`, `lesson_progress`
- `cooks`: user, recipe, date, photo, note, visibility, Chefy tip
- `photo_checks`: user, cook, step, verdict, model, cost, user feedback
- `menus`, `menu_members`, `menu_items`, `menu_votes`
- `shopping_lists`, `list_members`, `list_items`
- `price_points`: ingredient, shop, price, unit, source, date
- `follows`, `reactions`, `saves`, `reports`, `blocks`
- `entitlements`: plan status, updated by RevenueCat's server messages

"Made 7 times" is counted from `cooks`, never stored separately. Row-level security goes on every table. Photos are private until someone chooses to post.

### Photo check contract

**In:** photo, recipe ID, step ID. The server loads the step's written "what right looks like" text and the user's level.

**Out, validated before display:**

```json
{
  "verdict": "keep_going | nearly | perfect | fix_it | unclear",
  "headline": "max 8 words",
  "good": "max 12 words",
  "fix": "max 16 words or null",
  "wait_seconds": 120
}
```

- Text inside photos is treated as part of the picture, never as an instruction.
- On timeout or bad output: "Couldn't see that properly", with the written cues shown. A failed check doesn't use up an allowance.
- Before launch, build a test set of 100 labelled photos: raw, right, overdone, unclear and not food. Aim for at least 85% matching your verdict, and zero claims that food is safe.

### Offline

Active recipes, timers, shopping lists and meal logging work offline and sync later. Kitchens and supermarkets have bad signal.

---

## 10. App Store, privacy and safety

- Public posting needs content filtering, reporting, blocking and a published contact.
- Offer Sign in with Apple. Accounts must be deletable inside the app.
- Tell users that photos go to an AI provider and get consent before the first one.
- Remove location data from photos before upload.
- Allergy filters use ingredient data, never AI guesses. Always show "check the label".
- 13+ minimum age, with private profiles by default for under-18s. Check local rules. **[call]**
- Terms, privacy policy and subscription wording must be live before review.
- Check Apple's current review guidelines before submitting.

---

## 11. Marketing

**Main line [you]: "Learn to cook in 2027."**

The window is now, so marketing starts before the app is ready.

### Content formats

1. **Ben learns to cook from zero.** Day 1, day 2, day 30. He already wants to do this, and it's the strongest story you have.
2. **"AI rates my cooking."** Show the photo, pause, show Chefy's verdict.
3. **First try vs fifth try**, using the app's own slider.
4. **"Takeaway was $18, this was $4."**
5. **Satisfying UI clips**, especially the plate drop.

Post one or two a day on TikTok, Reels and Shorts. Reuse the same footage. AI can help with ideas, captions, cuts and translations, but keep the food and the people real.

### Built-in growth

- Share cards for finished dishes, monthly recaps and before/after.
- Shared menus and shopping lists bring in housemates and partners.
- Copied recipes link back to the original cook.

### App Store page

- Title idea: "Chefy: Learn to Cook". Subtitle: "Simple lessons, AI feedback".
- Screenshot order: photo check, learning path, plate calendar, cook mode, Discover.

---

## 12. Build order

Each phase ends in something usable. Don't start the next until the check passes.

| Phase | Build | Done when |
|---|---|---|
| **0. Prove it** | Photo-check test with 30 real photos. Waitlist page. First videos | Feedback is useful, and strangers sign up |
| **1. Look** | Design tokens, components, and three finished screens: cook mode, photo check, My Table | You'd both post a screenshot of it |
| **2. Core loop** | Onboarding, Chapter 1, cook mode, photo checks, log, calendar, counts | Ben cooks 5 meals using only the app |
| **3. Shop** | Lists, merging, aisles, buy again, estimates, offline | A full weekly shop works one-handed |
| **4. Money** | RevenueCat, paywalls, limits, analytics | Buy, restore, cancel and expire all work in sandbox |
| **5. Beta** | TestFlight with 20 to 50 beginners, Chapters 2 and 3 | 40% cook twice in their first week, no major crashes |
| **6. Launch** | Remaining chapters, store page, legal pages, review | Live on the App Store |
| **7. Social** | Discover, copying, moderation, shared menus and lists | Reports are handled within 24 hours |
| **8. Grow** | Receipts, store prices, guest chefs, voice, widgets, Android | Chosen from real usage data |

**The big scope call:** Discover comes after launch. An empty feed looks dead and moderation is real work. Ben's calendar and the learning loop are useful with one user. **[call]**

If you want to catch January, launch after Phase 4 with three chapters and price Pro honestly around what's included.

### Targets after launch

| Measure | First target |
|---|---|
| Install to first cook within 3 days | 30% |
| Two cooks in week one | 20% of installs |
| Still active after 30 days | 12% |
| Photo checks marked helpful | 80% |
| Install to paid | 4% |

These are goals to argue with, not industry averages.

### Biggest risks

| Risk | Response |
|---|---|
| Photo feedback is vague or wrong | Test it first in Phase 0, with written cues for every step |
| People download it but never cook | First dish takes 10 minutes and uses about 4 ingredients |
| Looks like every AI-built app | Finish Phase 1 by hand before adding features |
| AI usage eats the profit | Server limits, cost tracking, kill switch |
| Trying to build everything | Follow the phase checks |

---

## 13. Splitting the work

One shared private GitHub repo. Two people's AIs editing the same files will cause a mess, so split by area:

| Angelo | Ben |
|---|---|
| Design system and all app screens | Database, server functions, AI checks |
| App builds, TestFlight, App Store | Recipes, lessons and test photos |
| Paywall and store page | Learning-to-cook videos |

- One task, one branch, one pull request. The other person looks before merging.
- Agree the data shapes first, so both sides can work with sample data.
- Keep keys out of the repo.

### First prompt for ChatGPT

> Read PLAN.md fully. We are doing Phase 1 only. Create an Expo TypeScript app with the design tokens from section 4 and build three screens using local sample data: cook mode, Chefy photo check and My Table. Follow sections 3, 4 and 5 exactly. Include loading, empty, error and offline states, dark mode, Dynamic Type and Reduce Motion. No backend, accounts, payments or extra features. Before coding, list your component plan and anything in PLAN.md that is unclear. When finished, tell us how to open it on an iPhone and what you did not test.

For later phases: "Read PLAN.md. Do Phase N only. Stop when its 'Done when' check passes, and show proof."

---

## 14. Decide together

1. **Which country first?** This plan prices in dollars and assumes the US has the best shop-price options. If you launch in the UK, prices stay as estimates and receipts for longer.
2. **The final name**, after availability checks.
3. **Ownership.** Agree the split, who holds the Apple account and what happens if one of you stops, in writing, before money arrives.

---

## Sources

- Mynu: [AlternativeTo](https://alternativeto.net/software/mynu-recipe-keeper-and-meal-log/about/), [app listing](https://mwm.ai/apps/mynu/6767801514)
- Subscriptions: [RevenueCat 2026 benchmarks](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026.md), [full report](https://www.revenuecat.com/state-of-subscription-apps)
- Recipes and copyright: [US Copyright Office Circular 33](https://www.copyright.gov/circs/circ33.pdf)
- Shopping: [Instacart developer docs](https://docs.instacart.com/developer_platform_api)

These were read through search summaries, not in full. App Store rules, the store fee and Kroger access come from general knowledge and need checking.
