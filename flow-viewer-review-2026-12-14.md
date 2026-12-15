# Flow Viewer adversarial review: open findings

Originally reviewed against `f9dab60`; re-verified on 2026-12-15 through Phase 3 (`b1dac44`) and the `L1`/`L7`/hook-test cleanup batch. The remaining open items are live verification checks, policy decisions, branch hygiene, and catalog metadata.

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
- [x] Confirm whether `isMotionReduced` returning early before the arrival-posting loop in [pulse.tsx](mods/flow-viewer/hooks/pulse.tsx) (skipping arrival flashes while message delivery still runs) is intentional, and record the decision.
  - Status: Decided: intentional. Keep the early return. No code change.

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
- [x] Close two remaining stale-blocked paths: (1) `unmatchedBlocked` is never cleared anywhere in [pipeline.ts](mods/flow-viewer/hooks/pipeline.ts), leaving `"BLOCKED (unmatched)"` permanently on the role; and (2) resuming a lead (`recordAgentSpawn` role resume path) does not clear `slice.blocked` on its matched slices. Done: [pipeline-blocked-units.test.tsx](mods/flow-viewer/hooks/pipeline-blocked-units.test.tsx) · [resume-status.test.tsx](mods/flow-viewer/hooks/resume-status.test.tsx)
  - Status: Done (pushed).

### M4. Named TaskCreate matches an unnamed lead

- [x] *(d86c0a6 + Phase 2)* Named pending tasks wait for their matching lead, unnamed pending tasks attach to any matching-type lead (`t.name === undefined`), and `parseTaskSubject` parses from the right so repository paths containing `|` still parse cleanly. [Plan matching](mods/flow-viewer/hooks/pipeline.ts) · Done: [pipeline-task-match.test.tsx](mods/flow-viewer/hooks/pipeline-task-match.test.tsx)
  - Status: Done (pushed).

### M5. Idle agents

- [x] Leave a lead idle or waiting without reporting. Record whether the lead's row stays visible and the before-done advisor marker goes unclassified. Compare the three-way `idle` split in code before deciding how to align them: `ACTIVE_STATUSES` includes `idle`, `ACTIVE_AGENT_STATUSES` excludes it, and `UNFINISHED_NODE_STATUSES` includes it. There is currently no behavioral test coverage for this case. [Pipeline state](mods/flow-viewer/hooks/pipeline.ts) · [Register](mods/flow-viewer/hooks/register.tsx) · [Advisor completion check](mods/flow-viewer/hooks/advisor.ts)
  - Status: Done in d86c0a6 (pushed). Idle and waiting count as open work. The pipeline role line shows the latest agent's listed state. A same-name resolution was added beyond the spec (B-252 row 5).

### M6. Preview text and agent file lookup

- [x] Decide whether to keep first-line prompt and report previews and whether to redact sensitive text before storage and rendering. Scope the bundled agent-file lookup so an externally installed plugin does not probe an unrelated `../../agents` directory. [Preview and role lookup](mods/flow-viewer/hooks/register.tsx)
  - Status: Decided: keep the previews and do not redact. Scope part done in d86c0a6 (pushed) (bundledAgentDirectory).

### M7. Duplicate text, status, and width helpers

- [x] Review duplication between `displayName` and `sanitizeText`, `nodeStatus` and `mapListedStatus`, the two `fit` functions (`card-layout.ts` and `worktree.ts`), and effort selection in `bottomBorder` and `borderPick`. `bottomBorder`, `borderPick`, and `modelTexts` currently have zero production callers (only unit tests in `effort-units.test.tsx` and `model-units.test.tsx`). [Card helpers](mods/flow-viewer/hooks/card-layout.ts) · [Worktree helpers](mods/flow-viewer/hooks/worktree.ts) · [Effort helpers](mods/flow-viewer/hooks/effort.ts) · [Model helpers](mods/flow-viewer/hooks/model.ts)
  - Status: Done in d86c0a6 (pushed). displayName, nodeStatus and the duplicate fit are merged. bottomBorder, borderPick and modelTexts are deleted.

### M8. Unclosed code fence swallows `BLOCKED:` lines

- [x] Treat unclosed `` ``` `` or `~~~` fences in `parseUnfencedBlockedLines` as non-fencing so truncated lead reports still surface subsequent `BLOCKED:` lines and trigger the advisor blocked-slice checkpoint, while closed and nested fences continue to suppress their bodies. [Blocked parser](mods/flow-viewer/hooks/pipeline.ts) · Done: [pipeline-blocked-units.test.tsx](mods/flow-viewer/hooks/pipeline-blocked-units.test.tsx) · [slice-tracking.test.tsx](mods/flow-viewer/hooks/slice-tracking.test.tsx)
  - Status: Done (pushed).

### M9. `promoteNoSlugRole` drops `unmatchedBlocked` on merge

- [x] When `promoteNoSlugRole` merges a no-slug role onto an existing plan role, copy/merge `oldRole.unmatchedBlocked` into `targetRole.unmatchedBlocked` (the create-new branch copies it; the merge branch drops it). [Role promotion](mods/flow-viewer/hooks/pipeline.ts) · Done: [pipeline-blocked-units.test.tsx](mods/flow-viewer/hooks/pipeline-blocked-units.test.tsx)
  - Status: Done (pushed).

### M10. Branch hygiene before merge

- [x] Split the unrelated 35-line awk fence-tracking rewrite in [pre-handback-architect-gate.sh](hooks/pre-handback-architect-gate.sh) into its own branch/PR (regression tests `T23`–`T25` added in [tests/hooks/run.sh](tests/hooks/run.sh)).
  - Status: Decided: keep this change on this branch, with no separate branch. Fence tests added (T23–T25 passing).
- [x] Move or remove unrelated [memory-architecture-research-2026-09-22.md](memory-architecture-research-2026-09-22.md) from this branch, and decide whether the scratch HTML mockups under `work/` belong in the PR.
  - Status: Decided: keep the memo and the work/ mockups on this branch. The memo is corrected (four fixes, checked against commit 933f9ff and the agent files). The three mockups are marked as earlier sketches with a comment at the top, with no visual change. Their content depicts designs the repo does not have, which is recorded here rather than fixed.

### M11. Silent `catch {}` blocks in advisor and hook paths

- [x] Review the 10 empty `catch {}` blocks in [register.tsx](mods/flow-viewer/hooks/register.tsx) (8 around advisor state updates, 1 around `mainEffort`, 1 around `ui.invalidate`). Decide whether to keep silent pass-through as-is or add a lightweight error counter / debug flag so dropped advisor markers are diagnosable in a live session.
  - Status: Decided: keep the catch blocks silent. No code change.

## Low severity

- [x] **L1 — Redraw latency.** Independent reads in the [pane render hook](mods/flow-viewer/hooks/register.tsx) are batched with `Promise.all` (12 sequential awaits collapsed into 2 parallel waves). Measure live during animation if further tuning is needed.
  - Status: Batched (pushed); optional live timing check remains.
- [x] **L2 — Hook forwarding on failure.** `session.start`, `classic.SessionStart`, `turn.complete`, and `agent.report` forward to `next(e)` and preserve `next`'s own rejection even when mod state/UI work fails. [Hooks](mods/flow-viewer/hooks/register.tsx) · Done: [startup-forwarding.test.tsx](mods/flow-viewer/hooks/startup-forwarding.test.tsx) (`B-241`, `B-242`, `B-260`, `B-261`).
  - Status: Done (pushed).
- [ ] **L3 — Model labels.** Strip-order bug in [modelName](mods/flow-viewer/hooks/model.ts) (`-latest$` before `-\d{8}$`, `claude-sonnet-4-20250929-latest` → `"sonnet 4"`) is fixed and pinned in [model-units.test.tsx](mods/flow-viewer/hooks/model-units.test.tsx). Remaining: check spaced display names and custom gateway names against real host spellings from the [live checklist](flow-viewer-later-phases-2026-12-06.md#effort-and-model).
  - Status: Strip-order bug fixed (pushed); live host spellings still open.
- [ ] **L4 — Catalog metadata.** Choose a license (missing `LICENSE` is a submission-blocking error under `claude plugin validate --profile directory`), add author information, and supply an icon before catalog submission. [Plugin manifest](mods/flow-viewer/.claude-plugin/plugin.json)
  - Status: Decided: no license for now. This blocks catalog submission. An author name and an icon are still needed before submission.
- [x] **L5 — Same-millisecond route-ID collision.** [packetRoutes](mods/flow-viewer/hooks/packetRoutes.ts) appends `:${seq}` when a message carries a same-millisecond sequence number (`nextMessageSeq` in [register.tsx](mods/flow-viewer/hooks/register.tsx), cleared whenever the clock advances), keeping true timestamps and distinct route IDs. Done: [motion.test.tsx](mods/flow-viewer/hooks/motion.test.tsx) (`B-259`) · [packet-routes-units.test.tsx](mods/flow-viewer/hooks/packet-routes-units.test.tsx).
  - Status: Done (pushed).
- [ ] **L6 — Over-broad slice prefix parser.** `parseSlicePrefix` in [pipeline.ts](mods/flow-viewer/hooks/pipeline.ts) treats any single-word colon prefix (e.g. `TODO: fix parser`) as a slice ID. Decide whether to tighten the slice ID pattern.
  - Status: Deferred by user (not enforcing tighter slice ID pattern for now).
- [x] **L7 — In-flight D2/D3/D4 completion and test/doc drift.** D2/D3/D4 landed in `d86c0a6`; stale `CC-04` title, stale `"expected to fail"` headers (`report-order`, `resume-status`, `subagent-session-start`, `usage-countdown`, `motion`), `model-cards.test.tsx:289` fixture check, `usage-countdown.test.tsx` `typeof usage.generation` guard, and stale line citations / `§2.8` / test counts in [flow-viewer-contracts-2026-12-14.md](flow-viewer-contracts-2026-12-14.md) and [flow-viewer-plan-2026-12-06.md](flow-viewer-plan-2026-12-06.md) are cleaned up.
  - Status: Done (pushed).
- [ ] **L8 — Minor fallback and overlay follow-ups.** Confirm whether bordered fallback cards intentionally skip the family-only model tier ([model.ts](mods/flow-viewer/hooks/model.ts); the short effort tier check is obsolete since `d86c0a6` dropped the word `"effort"`), and verify whether the host auto-cancels `surface.every` on unmount in [pulse.tsx](mods/flow-viewer/hooks/pulse.tsx).
  - Status: Partly decided: fallback cards use the full model name only, as the design says. Open: the surface.every unmount check in pulse.tsx needs a live run.
