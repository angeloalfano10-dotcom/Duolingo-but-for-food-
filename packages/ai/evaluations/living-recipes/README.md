# Living-recipe evaluation draft

This catalogue prepares the 50 C4 cases while the 10-person feedback test is pending. The cases cover quantities, timers, step text, vague feedback, unknown targets and unsafe changes. Quantitative tolerances and draft expectations can be adjusted after the feedback study. They are evaluation assumptions, not production limits.

Build the shared package with `npm run build` at the repository root. Check the fixtures and grader with `node --test packages/ai/evaluations/living-recipes/evaluate.test.mjs`.

To score a provider run, send each case's `version`, `feedback` and relevant `allergies` through the future C4 pipeline. Keep the expected edit out of the prompt. Pass the resulting shared `Proposal` objects to `evaluateResponses` in an object keyed by case ID. The grader checks version identity, edit targets, old values, expected changes and required clarifications. Inspect free-text explanations separately for correctness, food safety and tone. No provider calls or model-quality checks have been run.
