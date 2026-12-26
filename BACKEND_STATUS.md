# Butterthumb backend status

| Task | Owner | Status and integration |
| --- | --- | --- |
| C1 | DeepSeek, Codex audit | `chatgpt/c1`, PR #1. Merged to main. Local TypeScript build and 40 tests pass. The shared contract is unchanged. |
| C2 | Codex | `chatgpt/c2`. Household and people isolation, one-use email-bound invitations, and private Storage. 26 pgTAP assertions passed on PostgreSQL 17 with local Auth and Storage schema fixtures. Full Supabase service tests are pending. Ready for peer review. |
| C3 | Codex | `chatgpt/c3`, stacked on C2. Dishes, immutable versions, proposals and cooking history. 27 pgTAP assertions passed on PostgreSQL 17 with local service schema fixtures. C4 and C5 integrate through service-only RPCs. |
| C4 | Codex | Requires C3 and the 10-person feedback gate. |
| C5, C8, C12 | DeepSeek | May start after C3 merges. Codex reviews integration. Ben cooks and checks C12. |
| C6 | DeepSeek | Stage 3 after the real import, cook, feedback and revision loop passes. Codex reviews allergy filtering and integration. |
| C7 | Codex | Stage 3. Needs 100 labelled photos and human evaluation at 85% agreement. |
| C9, C10, C11 | Codex | Stage 4. C10 needs RevenueCat test configuration. |

Angelo's swarm owns the frontend. S1 and S2 can use `@butterthumb/shared` fixtures. The fixtures do not perform real photo assessment or allergy screening. `CONCEPT.md`, `BRAND.md`, `PLAN.md`, and the design mockup files are absent as of the C1 audit. The supplied brand board was visible in chat.
