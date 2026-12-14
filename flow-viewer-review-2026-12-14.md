# Flow Viewer adversarial review: open findings

Reviewed against `f9dab60`. The remaining items are code findings and live verification requests.

## High severity

### H1. State survives a conversation swap

- [ ] Check whether `/clear` also resets subagent cards, advisor markers, and the Boss effort label. In a live session, `/clear` cleared the pipeline rows at the bottom of the pane and cleared the Boss card.
- [ ] Resume into a conversation with agents still in the host roster and check that its cards rebuild. In the live `/resume` after `/clear`, the bottom rows and Boss card details stayed cleared. Check `/fork` and a successful `session.load` for messages, advisor markers, or effort carried over from the previous conversation. The swap handlers reset advisor conversation state and leave the other atoms to the host. B-112 and B-120 currently assert that advisor reset retains subagent markers. [Swap handlers](mods/flow-viewer/hooks/register.tsx) · [Advisor reset](mods/flow-viewer/hooks/advisor.ts)

### H2. Unicode punctuation and fallback card height

- [x] Keep ordinary punctuation such as em dashes and curly quotes from forcing a card into fallback when the characters can be safely drawn at the expected width. Check that fallback cards still occupy five rows so their gutters and packet overlays align. Reproduce with both a prompt and a report in a nested agent tree. [Card renderer](mods/flow-viewer/hooks/register.tsx) · [Packet routes](mods/flow-viewer/hooks/packetRoutes.ts) · Done: [render-text-params.test.tsx](mods/flow-viewer/hooks/render-text-params.test.tsx)

### H3. Spawn and report ordering

- [ ] Preserve a fast agent's report when it arrives before the spawn handler has written the agent into the graph. Also check concurrent reports that renumber or reassign attempts, since a report can sync sibling cards from an older graph snapshot. Verify both event orders with the hooks in [register.tsx](mods/flow-viewer/hooks/register.tsx).

### H4. First packet frame in an unfocused window

- [ ] Mount the overlay unfocused with an already-arrived packet, then focus the window. The [overlay](mods/flow-viewer/hooks/pulse.tsx) records notification before checking focus, so the arrival flash can be lost. Decide when to send or discard the flash and verify that the message is still delivered by the separate delivery timer.

## Medium severity

### M1. Image encoding during ship animation

- [ ] Replace the spread of the full pixel buffer into `String.fromCharCode` with bounded conversion. Check image output and frame overhead at the current size. [Ship renderer](mods/flow-viewer/hooks/usage-ship.ts)

### M2. Session state growth

- [ ] Bound assigned tasks, finished plan history, and dropped agent IDs while preserving active work and retry history. Review the cost of cloning the whole graph on each update and the per-value limit before adding persistence. [Graph updates](mods/flow-viewer/hooks/pipeline.ts) · [Card expiry](mods/flow-viewer/hooks/register.tsx)

### M3. Stale status after an agent resumes

- [ ] Verify that a resumed architect or lead shows its active status on the card and pipeline row, and that a resumed specialist does not keep a stale BLOCKED slice. Keep this separate from the advisor rule that deliberately holds a BLOCKED report for classification. [Resume handling](mods/flow-viewer/hooks/pipeline.ts)

### M4. Named TaskCreate matches an unnamed lead

- [ ] Preserve a named pending task for its matching lead when an unnamed dispatch arrives first. Keep the fallback for tasks created without a name. Decide how the task subject parser should handle a repository path containing `|`. [Plan matching](mods/flow-viewer/hooks/pipeline.ts)

### M5. Idle agents

- [ ] Leave a lead idle or waiting without reporting. Record whether the lead's row stays visible and the before-done advisor marker goes unclassified. Compare the Boss card with the pipeline and advisor checks before deciding how to align them. The Boss active set excludes idle agents and the pipeline maps an idle lead to running. [Pipeline state](mods/flow-viewer/hooks/pipeline.ts) · [Advisor completion check](mods/flow-viewer/hooks/advisor.ts)

### M6. Preview text and agent file lookup

- [ ] Decide whether to keep first-line prompt and report previews and whether to redact sensitive text before storage and rendering. Scope the bundled agent-file lookup so an externally installed plugin does not probe an unrelated `../../agents` directory. [Preview and role lookup](mods/flow-viewer/hooks/register.tsx)

### M7. Duplicate text, status, and width helpers

- [ ] Review duplication between `displayName` and `sanitizeText`, `nodeStatus` and `mapListedStatus`, the two `fit` functions, and effort selection in `bottomBorder` and `borderPick`. Check callers and unit tests before retiring old border helpers. [Card helpers](mods/flow-viewer/hooks/card-layout.ts) · [Worktree helpers](mods/flow-viewer/hooks/worktree.ts) · [Effort helpers](mods/flow-viewer/hooks/effort.ts) · [Model helpers](mods/flow-viewer/hooks/model.ts)

## Low severity

- [ ] **L1 — Redraw latency.** Batch independent reads in the [pane render hook](mods/flow-viewer/hooks/register.tsx) and measure during animation.
- [ ] **L2 — Startup hook forwarding.** Verify that a refused `$.command.register` or failed status write still allows `next(e)` to run. Exercise both [startup hooks](mods/flow-viewer/hooks/register.tsx).
- [ ] **L3 — Model labels.** Check dated IDs ending in `-latest`, spaced display names, and custom gateway names in [modelName](mods/flow-viewer/hooks/model.ts). Use the real host spellings from the [live checklist](flow-viewer-later-phases-2026-12-06.md#effort-and-model).
- [ ] **L4 — Catalog metadata.** Choose a license, add author information, and supply an icon before catalog submission. [Plugin manifest](mods/flow-viewer/.claude-plugin/plugin.json)
