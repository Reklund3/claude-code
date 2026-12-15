# Flow Viewer adversarial review: open findings

Originally reviewed against `f9dab60`; re-verified on 2026-12-15 against `d86c0a6` and the H3 follow-up commit. The remaining items are code findings, hygiene tasks, and live verification requests.

## High severity

### H1. State survives a conversation swap

- [ ] Check whether `/clear` also resets subagent cards, advisor markers, and the Boss effort label. In a live session, `/clear` cleared the pipeline rows at the bottom of the pane and cleared the Boss card.
  - Status: Open. Needs a live check of /clear and /resume against the swap handlers.
- [ ] Resume into a conversation with agents still in the host roster and check that its cards rebuild. In the live `/resume` after `/clear`, the bottom rows and Boss card details stayed cleared. Check `/fork` and a successful `session.load` for messages, advisor markers, or effort carried over from the previous conversation. The swap handlers reset only `identity` and `advisor`, leaving `bossWorking`, `bossAgents`, `agentNodes`, `droppedIds`, `pipeline`, `mainEffort`, and `rootMessage` untouched. B-112 and B-120 currently assert that advisor reset retains subagent markers. Also check whether a mid-turn `/clear` (without a matching `turn.complete`) can leave `bossWorking` stuck at `true`. [Swap handlers](mods/flow-viewer/hooks/register.tsx) · [Advisor reset](mods/flow-viewer/hooks/advisor.ts)
  - Status: Open. Needs a live check.

### H2. Unicode punctuation and fallback card height

- [x] Keep ordinary punctuation such as em dashes and curly quotes from forcing a card into fallback when the characters can be safely drawn at the expected width. Check that fallback cards still occupy five rows so their gutters and packet overlays align. Reproduce with both a prompt and a report in a nested agent tree. [Card renderer](mods/flow-viewer/hooks/register.tsx) · [Packet routes](mods/flow-viewer/hooks/packetRoutes.ts) · Done: [render-text-params.test.tsx](mods/flow-viewer/hooks/render-text-params.test.tsx)

### H3. Spawn and report ordering

- [x] Preserve a fast agent's report when it arrives before the spawn handler has written the agent into the graph, and guard concurrent reports against stale graph snapshots (`7344abd`). Done: [report-order.test.tsx](mods/flow-viewer/hooks/report-order.test.tsx) · [report-order-units.test.tsx](mods/flow-viewer/hooks/report-order-units.test.tsx)
  - Status: Done in 7344abd (pushed).
- [x] Check three remaining ordering edge cases: (1) orphan child reports arriving before the parent lead's role exists in the graph are dropped instead of buffered (`isTrackedReporter`); (2) the resume branch in `recordAgentSpawn` returns before consuming `earlyReports`; and (3) a late or duplicate spawn of an already-settled lead can call `restampLeadReport` and carry an older `BLOCKED` hold onto the current `mainSpawnSeq`. [Pipeline](mods/flow-viewer/hooks/pipeline.ts) · [Spawn hook](mods/flow-viewer/hooks/register.tsx) · [Advisor](mods/flow-viewer/hooks/advisor.ts) · Done: [report-order.test.tsx](mods/flow-viewer/hooks/report-order.test.tsx) · [report-order-units.test.tsx](mods/flow-viewer/hooks/report-order-units.test.tsx) · [resume-status.test.tsx](mods/flow-viewer/hooks/resume-status.test.tsx) · [advisor-units.test.tsx](mods/flow-viewer/hooks/advisor-units.test.tsx)
  - Status: Done (B-256, B-257, B-258).

### H4. First packet frame in an unfocused window

- [x] *(d86c0a6)* Do not mark a packet as notified before checking focus in the [overlay](mods/flow-viewer/hooks/pulse.tsx) (`shouldPostArrival`), while keeping delivery independent via `queueDeliveries`. Done: [pulse-focus.test.tsx](mods/flow-viewer/hooks/pulse-focus.test.tsx) · [pulse-decision.test.tsx](mods/flow-viewer/hooks/pulse-decision.test.tsx)
  - Status: Done in d86c0a6 (pushed).
- [ ] Confirm whether `isMotionReduced` returning early before the arrival-posting loop in [pulse.tsx](mods/flow-viewer/hooks/pulse.tsx) (skipping arrival flashes while message delivery still runs) is intentional, and record the decision.
  - Status: Open. Decision still needed.

## Medium severity

### M1. Image encoding during ship animation

- [x] *(d86c0a6)* Replace the spread of the full pixel buffer into `String.fromCharCode` with chunked conversion (`encodeBase64`, 8192-byte chunks). [Ship renderer](mods/flow-viewer/hooks/usage-ship.ts) · Done: [usage-ship-units.test.tsx](mods/flow-viewer/hooks/usage-ship-units.test.tsx)
  - Status: Done in d86c0a6 (pushed).

### M2. Session state growth

- [x] Bound assigned `pendingTasks` (never pruned), finished plan history, and `droppedIds` (uncapped) while preserving active work and retry history (`earlyReports` at 16 and `MARKER_CAP` at 200 are already bounded). Review the cost of deep-cloning the whole graph on each mutation (`cloneGraph`) and the per-value limit before adding persistence. [Graph updates](mods/flow-viewer/hooks/pipeline.ts) · [Card expiry](mods/flow-viewer/hooks/register.tsx)
  - Status: Done in d86c0a6 (pushed). pendingTasks, finished plans and droppedIds are bounded (limits 4, 4, 16, 16, 256). cloneGraph is kept, and no persistence was added. Residual: an impl: task for a non-lead type still creates an empty plan header.

### M3. Stale status after an agent resumes

- [x] Clear a resumed specialist's `BLOCKED` slice and drop a resumed role's old first line so the card and pipeline row show `running` (`7344abd`). Done: [resume-status.test.tsx](mods/flow-viewer/hooks/resume-status.test.tsx)
  - Status: Done in 7344abd (pushed).
- [ ] Close two remaining stale-blocked paths: (1) `unmatchedBlocked` is never cleared anywhere in [pipeline.ts](mods/flow-viewer/hooks/pipeline.ts), leaving `"BLOCKED (unmatched)"` permanently on the role; and (2) resuming a lead (`recordAgentSpawn` role resume path) does not clear `slice.blocked` on its matched slices.
  - Status: Open. Not changed in this round.

### M4. Named TaskCreate matches an unnamed lead

- [ ] *(partial, d86c0a6)* The working-tree change in [pipeline.ts](mods/flow-viewer/hooks/pipeline.ts) (`||` → `&&`) and [pipeline-task-match.test.tsx](mods/flow-viewer/hooks/pipeline-task-match.test.tsx) keep a named pending task from matching an unnamed lead, **but** `t.name === undefined && name === undefined` also stops an unnamed pending task from matching a named lead. Change the fallback condition to `t.name === undefined` (if unnamed tasks should match any lead of that type) and add a third test row covering unnamed task + named lead. Still open: decide how `parseTaskSubject` should handle a repository path containing `|`.
  - Status: Open. The && condition still needs a decision, and so does how parseTaskSubject handles a | in a repository path.

### M5. Idle agents

- [x] Leave a lead idle or waiting without reporting. Record whether the lead's row stays visible and the before-done advisor marker goes unclassified. Compare the three-way `idle` split in code before deciding how to align them: `ACTIVE_STATUSES` includes `idle`, `ACTIVE_AGENT_STATUSES` excludes it, and `UNFINISHED_NODE_STATUSES` includes it. There is currently no behavioral test coverage for this case. [Pipeline state](mods/flow-viewer/hooks/pipeline.ts) · [Register](mods/flow-viewer/hooks/register.tsx) · [Advisor completion check](mods/flow-viewer/hooks/advisor.ts)
  - Status: Done in d86c0a6 (pushed). Idle and waiting count as open work. The pipeline role line shows the latest agent's listed state. A same-name resolution was added beyond the spec (B-252 row 5).

### M6. Preview text and agent file lookup

- [ ] Decide whether to keep first-line prompt and report previews and whether to redact sensitive text before storage and rendering. Scope the bundled agent-file lookup so an externally installed plugin does not probe an unrelated `../../agents` directory. [Preview and role lookup](mods/flow-viewer/hooks/register.tsx)
  - Status: Scope part done in d86c0a6 (pushed) (bundledAgentDirectory). Preview redaction is open and awaits the user's decision.

### M7. Duplicate text, status, and width helpers

- [x] Review duplication between `displayName` and `sanitizeText`, `nodeStatus` and `mapListedStatus`, the two `fit` functions (`card-layout.ts` and `worktree.ts`), and effort selection in `bottomBorder` and `borderPick`. `bottomBorder`, `borderPick`, and `modelTexts` currently have zero production callers (only unit tests in `effort-units.test.tsx` and `model-units.test.tsx`). [Card helpers](mods/flow-viewer/hooks/card-layout.ts) · [Worktree helpers](mods/flow-viewer/hooks/worktree.ts) · [Effort helpers](mods/flow-viewer/hooks/effort.ts) · [Model helpers](mods/flow-viewer/hooks/model.ts)
  - Status: Done in d86c0a6 (pushed). displayName, nodeStatus and the duplicate fit are merged. bottomBorder, borderPick and modelTexts are deleted.

### M8. Unclosed code fence swallows `BLOCKED:` lines

- [ ] Decide how `parseUnfencedBlockedLines` should handle an unclosed `` ``` `` or `~~~` fence (e.g. a truncated lead report): today it stays in fence mode until EOF, skipping every subsequent `BLOCKED:` line and preventing the advisor's blocked-slice checkpoint from triggering. Pin the chosen behavior in tests (`slice-tracking.test.tsx` currently covers closed fences only). [Blocked parser](mods/flow-viewer/hooks/pipeline.ts) · [Slice tests](mods/flow-viewer/hooks/slice-tracking.test.tsx)
  - Status: Open. Decision needed on unclosed fences.

### M9. `promoteNoSlugRole` drops `unmatchedBlocked` on merge

- [ ] When `promoteNoSlugRole` merges a no-slug role onto an existing plan role, copy/merge `oldRole.unmatchedBlocked` into `targetRole.unmatchedBlocked` (the create-new branch copies it; the merge branch drops it). [Role promotion](mods/flow-viewer/hooks/pipeline.ts)
  - Status: Open.

### M10. Branch hygiene before merge

- [ ] Split the unrelated 35-line awk fence-tracking rewrite in [pre-handback-architect-gate.sh](hooks/pre-handback-architect-gate.sh) into its own branch/PR with new test cases in [tests/hooks/run.sh](tests/hooks/run.sh).
  - Status: Open.
- [ ] Move or remove unrelated [memory-architecture-research-2026-09-22.md](memory-architecture-research-2026-09-22.md) from this branch, and decide whether the scratch HTML mockups under `work/` belong in the PR.
  - Status: Open.

### M11. Silent `catch {}` blocks in advisor and hook paths

- [ ] Review the 10 empty `catch {}` blocks in [register.tsx](mods/flow-viewer/hooks/register.tsx) (8 around advisor state updates, 1 around `mainEffort`, 1 around `ui.invalidate`). Decide whether to keep silent pass-through as-is or add a lightweight error counter / debug flag so dropped advisor markers are diagnosable in a live session.
  - Status: Open. Decision needed.

## Low severity

- [ ] **L1 — Redraw latency.** Batch the ~12 independent sequential `await` reads in the [pane render hook](mods/flow-viewer/hooks/register.tsx) and measure during animation.
  - Status: Open. Not started. Measure first.
- [ ] **L2 — Hook forwarding on failure.** Verify that a refused `$.command.register` or failed status write in `session.start` still allows `next(e)` to run (`B-04` currently swallows the throw without asserting `next(e)` ran). Also review unwrapped mod work running before `next(e)` in `turn.complete` (including worktree VCS I/O) and `agent.report`. [Hooks](mods/flow-viewer/hooks/register.tsx) · [Startup test](mods/flow-viewer/hooks/register.test.tsx)
  - Status: Partly done in d86c0a6 (pushed). session.start and classic.SessionStart forward on failure (B-241, B-242). turn.complete and agent.report are still open.
- [ ] **L3 — Model labels.** Fix the strip-order bug in [modelName](mods/flow-viewer/hooks/model.ts) where stripping `-\d{8}$` before `-latest$` turns `claude-sonnet-4-20250929-latest` into `"sonnet 4.20250929"` (strip `-latest$` first). Also check spaced display names and custom gateway names against the real host spellings from the [live checklist](flow-viewer-later-phases-2026-12-06.md#effort-and-model).
  - Status: Open. The strip-order bug is not fixed. Needs real host spellings from a live check.
- [ ] **L4 — Catalog metadata.** Choose a license (missing `LICENSE` is a submission-blocking error under `claude plugin validate --profile directory`), add author information, and supply an icon before catalog submission. [Plugin manifest](mods/flow-viewer/.claude-plugin/plugin.json)
  - Status: Open. Needs the user's license choice.
- [ ] **L5 — Same-millisecond route-ID collision.** [packetRoutes](mods/flow-viewer/hooks/packetRoutes.ts) keys routes by `${node.id}:${dir}:${at}`, so a replacement message in the same millisecond collides in `flow.delivered` and suppresses delivery/flash in [register.tsx](mods/flow-viewer/hooks/register.tsx). Add a monotonic sequence number to the route ID.
  - Status: Open.
- [ ] **L6 — Over-broad slice prefix parser.** `parseSlicePrefix` in [pipeline.ts](mods/flow-viewer/hooks/pipeline.ts) treats any single-word colon prefix (e.g. `TODO: fix parser`) as a slice ID. Decide whether to tighten the slice ID pattern.
  - Status: Open.
- [ ] **L7 — In-flight D2/D3/D4 completion and test/doc drift.** Land the D2, D3, and D4 implementation slices (clearing the 9 `EXPECTED-RED` failures) and commit the 6 untracked working-tree files with the modified ones. Fix the misleading `"now applied"` comment and stale `CC-04` title in [card-characterization.test.tsx](mods/flow-viewer/hooks/card-characterization.test.tsx), clean up the 4 stale `"expected to fail"` headers (`report-order.test.tsx`, `resume-status.test.tsx`, `subagent-session-start.test.tsx`, `usage-countdown.test.tsx`), drop the fixture self-check at `model-cards.test.tsx:289` and leftover `typeof usage.generation === 'function'` guard at `usage-countdown.test.tsx:406`, and refresh stale line citations / `§2.8` in [flow-viewer-contracts-2026-12-14.md](flow-viewer-contracts-2026-12-14.md) (plus optionally document `B-216`–`B-237` and update the test count in [flow-viewer-plan-2026-12-06.md](flow-viewer-plan-2026-12-06.md)).
  - Status: D2, D3 and D4 are done in d86c0a6 (pushed). The test-cleanup and doc-refresh items are open.
- [ ] **L8 — Minor fallback and overlay follow-ups.** Confirm whether bordered fallback cards intentionally skip the short effort tier and family-only model tier ([effort.ts](mods/flow-viewer/hooks/effort.ts), [model.ts](mods/flow-viewer/hooks/model.ts)), and verify whether the host auto-cancels `surface.every` on unmount in [pulse.tsx](mods/flow-viewer/hooks/pulse.tsx).
  - Status: Open.
