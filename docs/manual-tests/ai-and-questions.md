# AI & Questions — Manual Tests

> When to use: After changes to `src/main/ai/`, `src/main/questions/`,
> `src/main/understanding/`, `src/main/tasks/`, `src/main/platforms/`,
> `src/renderer/components/questions/`, `src/renderer/stores/questions-store.ts`,
> or prompt templates.

## AI Processing (Prompt A — Real-Time)

- [ ] **Start recording and wait 30+ seconds** — Verify the first AI analysis fires (check the AI status indicator or logs). It should contain an understanding of what you are doing on screen.
- [ ] **Continue recording for another 30–60 seconds while performing a clear task** — Verify subsequent Prompt A calls fire, updating the understanding.
- [ ] **Record for several minutes while switching between apps** — Verify the AI tracks app/context switches and updates its understanding.

## AI Processing (Prompt B — Session End)

- [ ] **Stop a recording after 2+ minutes of meaningful activity** — Verify Prompt B runs (session processing indicator shown) and produces a summary with tasks and steps.
- [ ] **Check the completed workflow in the Library** — It should show the AI-generated summary, identified tasks with steps, and associated platforms.
- [ ] **Verify task matching** — If you performed a task similar to a previously recorded one, verify it matched to the existing task (occurrence count incremented) rather than creating a duplicate.
- [ ] **Verify platform detection** — The platforms you used should appear with correct names and identifiers (bundle IDs for apps, domains for websites).

## Question System

- [ ] **Set question mode to "curious" in Settings > General** — Record for 30+ seconds and verify questions may appear.
- [ ] **Set question mode to "interactive"** — Record and verify questions appear more frequently.
- [ ] **Set question mode to "off"** — Record for several minutes and verify no questions are generated.
- [ ] **Answer a question in the floating panel** — Type an answer and submit. Verify it disappears from the panel and appears as "answered" on the Questions page.
- [ ] **Dismiss a question** — Click dismiss and verify it is removed from pending.
- [ ] **Snooze a question** — Snooze and verify the question disappears temporarily.
- [ ] **Visit the Questions page from the sidebar** — Verify all pending questions are listed with suggested answers and screenshot thumbnails.

## Task & Platform Matching

- [ ] **Record two sessions performing the same task** — Stop both, then check the Library. The task should appear once with occurrence count 2 (not as two separate tasks).
- [ ] **Record a session using an app previously seen** — Verify the platform entry is updated (knowledge merged) rather than duplicated.
