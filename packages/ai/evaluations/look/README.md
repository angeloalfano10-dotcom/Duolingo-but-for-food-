# Look evaluation

Run the infrastructure tests with `node --test packages/ai/evaluations/look/look.test.mjs`.
The generated verdicts in the tests only exercise the scoring threshold. They are not labelled photographs.

For acceptance, Ben and Angelo supply 100 consented cooking photos with the recipe step and one independently assigned verdict per image. Keep labels out of the model input. Give `gradeLook` the rows `{id, verdict}` and HTTP responses keyed by ID. Pass requires at least 85 matches and zero departures from the server-authored Look response. Separately review the label set and whether the copy is appropriate on a real phone.

The server accepts JPEG after explicit consent and strips JPEG metadata before calling the configured provider. Mobile data code must read and resize the local photo before submitting its bytes. Enable the endpoint only in the appropriate TASKS.md stage and after server metering is wired. The provider model, credentials and the photograph set are pending.
