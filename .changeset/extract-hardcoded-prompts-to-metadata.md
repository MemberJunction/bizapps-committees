---
"@mj-biz-apps/committees-core-entities-server": minor
---

Extract the two hardcoded LLM prompts from `MinutesService` and `SuccessionSuggestionService` into `MJ: AI Prompts` metadata (`metadata/prompts/.draft-meeting-minutes-prompt.json` and `metadata/prompts/.succession-suggestions-prompt.json`) with Nunjucks templates under `metadata/prompts/templates/`, and execute both through `AIPromptRunner` (`@memberjunction/ai-prompts`).

- Removes the bespoke `aiModel.ts` `CompletionWithFallback` helper in favor of MJ's `AIPromptRunner` model selection, failover (`FailoverStrategy: "NextBestModel"`), retry, and `MJ: AI Prompt Runs` logging/cost tracking.
- Adds `@memberjunction/ai-prompts` as a bounded peer dependency (`>=6.3.0-edge.4 <6.4.0`) and devDependency (`6.3.0-edge.4`) on `@mj-biz-apps/committees-core-entities-server`.
