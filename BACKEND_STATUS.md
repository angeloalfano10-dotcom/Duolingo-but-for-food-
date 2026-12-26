# Butterthumb backend status

All backend work from `thtsben2/butterthumb` (C1–C12, shared database/Edge QA, and the app data-layer integration) is imported on the destination repository's `integration/backend-consolidation` branch for Angelo's consolidated review. Exact source SHAs and the follow-up process are recorded in [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md).

| Task | Owner | State |
| --- | --- | --- |
| C1 | Codex and DeepSeek | Shared types, validation and fixtures. Source PR #1, merged in source `main`. |
| C2 | Codex | Households, invites and private Storage isolation. Source PR #4, merged in source `main`. |
| C3 | Codex | Immutable recipe versions, proposals, cooking history and idempotent cooks. Source PR #5, merged in source `main`. |
| C4 | Codex / DeepSeek #1 | Source PR #7, `chatgpt/c4`. Grounded living-recipe proposals, 50-case evaluation and safety-timer enforcement. Human 10-person study and cross-team approval remain gates. |
| C5 | DeepSeek #1 | Source PR #3, `chatgpt/c5`. Text/link/photo importer, SSRF guards, metadata stripping, source URL validation, 30 fixtures, authenticated `import-recipe` Edge Function and fail-closed C10 metering. Real vision-provider and live-URL runs remain operator checks. |
| C6 | DeepSeek #2 | Source PR #14, `chatgpt/c6`. Allergy-first Tonight ranking with seafood/shellfish aliases. Stage 3 gate awaits the real Stage 2 loop. |
| C7 | Codex | Source PR #9, `chatgpt/c7`. Guarded Look handler, consent gate, vision adapter and 100-photo evaluation harness. Needs provider configuration, labelled photos and >=85% agreement before hosted acceptance. |
| C8 | DeepSeek #3 | Source PR #8, `chatgpt/c8`. Household shopping list, merging, aisles, optimistic tick conflicts and Realtime. |
| C9 | Codex | Source PR #10, `chatgpt/c9`. SQLite offline journal/replay, secure local clearing, account isolation and sanitized photo upload. Needs device flight-mode/reconnect verification. |
| C10 | Codex draft / DeepSeek #1 | Source PR #11, `chatgpt/c10`. Server-side entitlements, plan limits, bounded AI holds/metering, spending caps, off switch and RevenueCat webhook. Operator setup required before launch. |
| C11 | Codex / backend #3 | Source PR #12, `chatgpt/c11`. Account export/deletion, sanitized photo upload and privacy hardening. Hosted Auth/Storage verification and retention decisions remain. |
| C12 | Ben | Source PR #2, `chatgpt/c12`. Twenty original starter dishes in `content/` with regression tests. Ben's physical cook-through remains the acceptance gate. |
| Backend QA | DeepSeek #4 | Source PR #13, `chatgpt/backend-qa`. Shared Supabase database/Edge CI and QA pgTAP/HTTP/concurrency checks. |
| Data integration | Butterthumb 3 | Source PR #23, `chatgpt/data-integration`. Complete `app/src/data/` adapter, offline runtime, person removal RPC, guest linking and local-stack verification. |

The shared TypeScript contract and Angelo's frontend folders are preserved. Stage/operator gates remain in effect and are listed with unresolved findings in `BACKEND_INTEGRATION.md`.
