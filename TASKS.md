# Who builds what

Two builders, one repo:

- **ChatGPT** (Ben runs it): everything behind the screens.
- **Angelo swarm** (Angelo runs it): everything you see and touch.

Read in this order: CONCEPT.md, BRAND.md, this file. In PLAN.md, only the sections named in its top note still count.

**Why this split:** Ben has usage to spare, so ChatGPT gets the long, heavy work and starts first. The swarm's screens split cleanly into parallel pieces, and one side owning the look keeps it consistent.

---

## Ben and Angelo at a glance

Ben makes it **work**. Angelo makes it **look and feel right**. Codes match the detailed tasks below.

| Order | Ben (with ChatGPT) | Angelo (with the swarm) |
|---|---|---|
| **1. Set up** | **Foundations** (C1): shared data shapes and sample data | **App shell** (S1): repo, app setup, fonts, colours, tab bar |
| **2. Cook a dish** | **Database** (C2) and **Recipe memory** (C3) | **Photos** (S2), **Tonight** (S3), **Dish page** (S4), **Cooking and timer** (S5) |
| **3. Make it learn** | **Recipe updater** (C4) and **Recipe import** (C5) | **After dinner** (S7) and **Cookbook, calendar and saving recipes** (S8) |
| **4. Make it clever** | **Dinner picker** (C6), **Pan checker** (C7), **Shopping logic** (C8) | **Look camera** (S6), **Shopping screen** (S9), **Who's in** (S10) |
| **5. Make it sellable** | **Offline** (C9), **Plan limits** (C10), **Privacy and deletion** (C11) | **First-time setup and sign-in** (S11), **Paywall and settings** (S12) |
| **6. Launch** | Fix bugs from testers | **Polish** (S13), **App icon, App Store and TestFlight** (S14) |

**Jobs without AI**

| Ben | Angelo |
|---|---|
| Cook and check the 20 starter dishes (C12) | Apple developer account, RevenueCat and other paid services |
| Photograph the dishes and 100 pans for the pan checker | Approve every screen on a real iPhone |
| Film the "learning to cook" videos | App Store page and posting the videos |
| Run the 10-person cooking test | Recruit 20 to 50 TestFlight testers |

**Together:** the name, launch country, prices, who owns what share, and reviewing each other's pull requests.

---

## 1. Who owns which files

| Folder | Owner |
|---|---|
| `packages/shared/` (data shapes, sample data) | ChatGPT |
| `supabase/` (database, server functions) | ChatGPT |
| `packages/ai/` (prompts, tests for AI answers) | ChatGPT |
| `app/src/data/` (loading, saving, offline sync) | ChatGPT |
| `content/` (starter recipes, ingredients) | ChatGPT writes, Ben cooks and checks |
| `app/src/app/`, `app/src/screens/` | Swarm |
| `app/src/ui/` (colours, type, components, motion) | Swarm |
| `app/assets/`, `design/` | Swarm |
| `app/package.json`, app config, build settings | Swarm. ChatGPT asks for packages in its pull request |

**Rules**

1. Never edit the other side's folders. Write what you need in the pull request.
2. One task, one branch, one pull request. The other side reviews it.
3. Screens use the shared sample data until the real data is ready, so nobody waits.
4. Changing `packages/shared` needs both of you to agree.
5. No keys in the repo. AI is only ever called from the server.
6. "Done" includes proof: test output for ChatGPT, screenshots beside the mockup for the swarm.

**Stack:** Expo, React Native, TypeScript, iPhone first. Supabase, RevenueCat, PostHog, Sentry.

---

## 2. The agreement between both sides

ChatGPT turns this into real code in task C1. Both sides build to it.

```ts
type Id = string;
type Unit = 'g' | 'ml' | 'tsp' | 'tbsp' | 'piece' | 'clove' | 'pinch' | 'to_taste';

interface Ingredient { id: Id; name: string; quantity: number | null; unit: Unit; estimated: boolean }
interface Step { id: Id; text: string; why?: string; timerSeconds?: number; lookFor?: string; safetyNote?: string }

interface Dish { id: Id; householdId: Id; name: string; photoUrl?: string; sourceUrl?: string;
  currentVersionId: Id; timesMade: number; lastMadeAt?: string }
interface Version { id: Id; dishId: Id; number: number; servings: number; minutes: number;
  ingredients: Ingredient[]; steps: Step[]; reason?: string; createdAt: string }

interface Change { target: 'ingredient' | 'step'; targetId: Id;
  field: 'quantity' | 'timerSeconds' | 'text'; from: string | number | null; to: string | number }
interface Proposal { id: Id; dishId: Id; baseVersionId: Id; changes: Change[]; reason: string;
  confidence: 'high' | 'low' }

interface Cook { id: Id; dishId?: Id; versionId?: Id; title: string; cookedAt: string;
  photoUrl?: string; feedback?: string; eaterIds: Id[] }
interface Person { id: Id; name: string; allergies: string[]; dislikes: string[]; loves: string[] }

interface TonightPick { dishId: Id; reason: string; missing: string[]; minutes: number }
interface LookAnswer { verdict: 'not_yet' | 'ready' | 'fix_it' | 'unclear';
  headline: string; detail: string; addSeconds?: number }
interface ListItem { id: Id; name: string; amount: string; aisle: string; forDishes: string[];
  probablyHave: boolean; ticked: boolean; tickedByName?: string }

interface Api {
  importDish(input: { url?: string; photoUri?: string; text?: string; mutationId?: Id }): Promise<Id>;
  getDish(id: Id): Promise<{ dish: Dish; version: Version; previous?: Version }>;
  searchDishes(query: string): Promise<Dish[]>;
  tonight(input: { eaterIds: Id[]; mode: 'normal' | 'quick' | 'cant_be_bothered'; exclude: Id[] }): Promise<TonightPick>;
  look(input: { photoUri: string; versionId: Id; stepId: Id }): Promise<LookAnswer>;
  saveCook(input: Omit<Cook, 'id'>): Promise<Id>;
  propose(input: { cookId: Id; feedback: string }): Promise<Proposal>;
  acceptProposal(id: Id, edits?: Change[]): Promise<Version>;
  rejectProposal(id: Id): Promise<void>;
  cooks(month: string): Promise<Cook[]>;
  people(): Promise<Person[]>;
  savePerson(person: Omit<Person, 'id'> & { id?: Id }): Promise<Person>;
  list(): Promise<ListItem[]>;
  addDishToList(dishId: Id): Promise<void>;
  tickItem(id: Id, ticked: boolean): Promise<void>;
}
```

Accepting a proposal always makes a **new** version. Nothing overwrites an old one.

---

## 3. ChatGPT's tasks

Do them in order unless it says otherwise.

| # | Task | Done when |
|---|---|---|
| **C1** | Shared data shapes, checks on incoming data, and sample data matching every mockup screen | Swarm can import it. Types and tests pass |
| **C2** | Database with households, invites, private photos and access rules | Tests prove one household can't read another's data |
| **C3** | Dishes, versions, proposals, cooks and counts | Accept, reject, edit and go back all tested. The original never changes |
| **C4** | Living recipes: one sentence in, small exact changes out | 50 written test cases. Vague feedback asks or changes little. It never invents an ingredient ID |
| **C5** | Import from link, photo and pasted text | 30 test recipes. Missing amounts are flagged as estimates. Source is kept |
| **C6** | Tonight: filter by allergy first, then choose using history, time and who's eating | An allergy clash is never picked in any test. Reasons use only true facts |
| **C7** | Look: photo and step in, one short answer out | 100 labelled photos, 85% agreement, and it never says food is safe to eat |
| **C8** | Shopping list: merge amounts, sort by aisle, share live | 2 onions + 1 onion = 3 onions. Two phones stay in sync |
| **C9** | Offline saving and sync in `app/src/data/` | Cook, log and tick items in flight mode, then reconnect with nothing lost |
| **C10** | Plan limits, RevenueCat updates, AI cost log and off switch | Limits can't be bypassed from the phone. Cost per request is recorded |
| **C11** | Account deletion, export, photo location removal | Deleting removes everything, including photos |
| **C12** | 20 original starter dishes in `content/` | Ben has cooked each one. Nothing copied from books or sites |

C5, C8 and C12 can run alongside others once C3 is merged.

### Paste this into ChatGPT

> You are the backend builder for Butterthumb. Read CONCEPT.md, BRAND.md and TASKS.md in full before doing anything. You own only the folders listed for ChatGPT in TASKS.md section 1. Never edit the swarm's folders.
>
> Start with task C1 only. Implement the section 2 agreement exactly, add runtime validation, and create sample data that covers every screen in design/screens.png, plus empty, long-text and error cases. If something in the agreement can't work, stop and explain before changing it.
>
> Work on a branch called chatgpt/c1. Write tests first. When finished, show the test output, list anything you did not test, and open a pull request. Do not start C2 until it is reviewed. There are no lessons, streaks, points, mascots or chat screens in this product. Do not add features that aren't in TASKS.md.

For later tasks: *"Read TASKS.md again. Do task C2 only, on branch chatgpt/c2, with the same rules."*

---

## 4. Angelo swarm's tasks

**S1 and S2 come first, done by one agent.** If several agents invent the look at once, every screen will be different. After that, run up to four in parallel.

| # | Task | Mockup | Done when |
|---|---|---|---|
| **S1** | App setup, navigation, colours, type, buttons, rows, native glass tab bar, main button, and backgrounds coloured by the food photo | All | A test page shows every component in light and dark |
| **S2** | The still: one photo component with crop, gentle clean-up and shading behind text | `tonight.png`, `book.png` | 30 ordinary phone photos look good, and text on them passes contrast |
| **S3** | Tonight. Swipe for another dish; the third swipe offers "something easier" | `tonight.png` | Matches the mockup, all states done |
| **S4** | Dish page and version history | `dish.png` | You can view and restore any version |
| **S5** | Cook mode, a plain clear timer, several timers, lock screen timers | `cook.png` | Readable at 2 metres. Timers survive locking the phone |
| **S6** | Look: camera, waiting, answer, rescue | `look.png` | Works one-handed. Bad photos get a clear retry |
| **S7** | After dinner: voice, changes, keep or edit | `next.png` | Under 10 seconds from finish to done. Skip is easy |
| **S8** | Cookbook, calendar, search, attempts side by side, and saving a new recipe | `book.png` | Smooth with 500 dishes |
| **S9** | Shopping list | `list.png` | Works one-handed. Undo a wrong tick |
| **S10** | Who's in tonight: tap people in or out | `table.png` | Adding or removing a person takes one tap. Allergies are typed by people, never guessed |
| **S11** | First-time setup and sign-in | None: design in the same style | First dish saved within 2 minutes |
| **S12** | Paywall and settings | None: design in the same style | Price, trial end and cancelling are clear |
| **S13** | Motion, haptics, accessibility, speed | All | BRAND.md checklist passes on a real iPhone |
| **S14** | App icon, App Store images, TestFlight | `brand.png` | Beta installed on both your phones |

**Parallel groups after S2:**

| Agent 1 | Agent 2 | Agent 3 | Agent 4 |
|---|---|---|---|
| S3, S4 | S5, S6 | S7, S8 | S9, S10 |

Then one agent does S11 to S14, so the finish is consistent.

### Paste this into the lead swarm agent

> You lead the app builders for Butterthumb. Read CONCEPT.md, BRAND.md and TASKS.md in full, and look at every image in design/ before doing anything. Ignore design/v1, v2 and v3, which are old looks. You own only the folders listed for the swarm in TASKS.md section 1. Never edit ChatGPT's folders.
>
> Do S1 and S2 yourself, with no parallel agents. Use Expo, React Native and TypeScript. Use sample data from packages/shared. If it isn't merged yet, start with the parts that need no data. mockup.html is a visual reference, so rebuild it properly as native components and don't use a web view.
>
> When done, show screenshots of each component next to the mockup in light and dark, list what doesn't match, and open a pull request. Wait for Angelo to approve the look before starting any screens.

### Paste this into each screen agent

> Read BRAND.md and TASKS.md. Build task S[number] only, on branch swarm/s[number]. Match design/screens/[name].png using only components from app/src/ui. If you need a new component, ask the lead agent. Include loading, empty, error and offline states, dark mode and large text. Use sample data through the shared Api, never your own. No extra features. Finish with screenshots beside the mockup and a list of differences.

---

## 5. Order of work

| Stage | ChatGPT | Swarm | Angelo and Ben | Move on when |
|---|---|---|---|---|
| **0** | C1 | S1 | Start the 10-person test. Create the private repo | C1 and S1 merged |
| **1** | C2, C3 | S2, then S3 to S5 | Approve the look on a real phone | A sample dish can be cooked start to finish |
| **2** | C4, C5 | S7, S8 | Read the test results | **Real loop works: import, cook, give feedback, get version 2** |
| **3** | C6, C7, C8 | S6, S9, S10 | Photograph pans for C7 | Ben cooks 5 real dinners with it |
| **4** | C9, C10, C11 | S11, S12 | Finish C12. Set up Apple and RevenueCat | Buying, cancelling and restoring work in test mode |
| **5** | Fix bugs | S13, S14 | TestFlight with 20 to 50 people | No major crashes. People cook a second time |

Stage 2 is the one that matters. If that loop isn't good, don't build stage 3.

**The 10-person test decides C4 and S7.** Ten people cook one dish three times, and you update the recipe by hand. If fewer than 7 give feedback without chasing after the first time, or fewer than 6 prefer version 3, stop and rethink.

## 6. Jobs only you two can do

- **Both:** agree the name, launch country and who owns what, in writing.
- **Angelo:** Apple account, paid services, approving the look.
- **Ben:** cooking the starter dishes, food and pan photos, videos.
- **Both:** keys and passwords. Never paste them into an AI chat or the repo.

## 7. Not in the first version

Discover feed, comments, nearby prices, receipts, meal-plan calendars, Watch, widgets, Android, full video recipe capture. If an agent suggests one, the answer is "later".
