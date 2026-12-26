# Butterthumb backend status

| Task | Owner | Status and integration |
| --- | --- | --- |
| C1 | DeepSeek, Codex audit | `chatgpt/c1`, PR #1. Audited and patched. Local TypeScript build and 40 tests pass. The shared contract is unchanged. |
| C2 | Codex | Household membership, invitations and private photos. Follow C1 review. |
| C3 | Codex | Build on C2. Dishes, immutable versions, proposals and cooking history. |
| C4 | Codex | Requires C3 and the 10-person feedback gate. |
| C5, C8, C12 | DeepSeek | C5: `chatgpt/c5`, PR #3, importer implemented in `packages/ai/src/import` with edge function in `supabase/functions/import-recipe`; CI runs all 30 fixture cases against it. The root `npm run build`/`npm test` now also build and test `packages/ai`. C8 and C6 start when C3 merges. Codex reviews integration. Ben cooks and checks C12. |
| C6 | DeepSeek | Stage 3 after the real import, cook, feedback and revision loop passes. Codex reviews allergy filtering and integration. |
| C7 | Codex | Stage 3. Needs 100 labelled photos and human evaluation at 85% agreement. |
| C9, C10, C11 | Codex | Stage 4. C10 needs RevenueCat test configuration. |

Angelo's swarm owns the frontend. S1 and S2 can use `@butterthumb/shared` fixtures. The fixtures do not perform real photo assessment or allergy screening. `CONCEPT.md`, `BRAND.md`, `PLAN.md`, and the design mockup files are absent as of the C1 audit. The supplied brand board was visible in chat.
