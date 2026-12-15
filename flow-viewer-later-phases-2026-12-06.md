# Flow Viewer: remaining work

See the [main plan](flow-viewer-plan-2026-12-06.md) for current behavior. Open defects are tracked in local review notes that are not in the repository. The earlier contracts and implementation history are available with `git show f9dab60:flow-viewer-later-phases-2026-12-06.md`.

## Unstarted features

- [ ] **Persistence across restarts.** Save the last 20 plans with roles, slices, and attempts in `$.store`. Restore them at session start and reconcile by agent ID. Verify what `$.agent.list()` carries into a new process.
- [ ] **Status-line counts.** Decide whether to extend the identity-only line before implementing running, blocked, and advisor counts.

## Live checks

### Advisor and pipeline

- [ ] Run a three-phase request with `claude --agent boss --advisor opus`. Verify before-done and subagent markers. If a lead reports `BLOCKED:`, verify the blocked-slice marker takes priority. Run a control session with the advisor disabled and check for zero markers.
- [ ] Record advisor event names and missing-result behavior. Check the host event shapes for `/clear`, `/resume`, `/branch`, and `/rewind`. Try `/btw` and `/subtask` while a BLOCKED report is held and check the next marker.
- [ ] Count `agent.report` events for a lead run and a resume. Check whether a second report clears a held BLOCKED report.
- [ ] Run the parked-lead probe for M5 (idle agents). The probe is described in the local review notes.

### Worktree and usage

- [ ] In a trusted repository with two existing worktrees, start the mod from each copy. Compare a same-copy read-only subagent with one in the other copy. Check roster timing, hot reload, branch changes, and detached HEAD refs.
- [ ] Check whether the host supplies the 5-hour `resetsAt` timestamp and updates it when the percentage stays the same. Check the countdown with motion enabled and disabled, and the ship's alignment, shield collapse, and readable percentage in a terminal with and without image support.

### Effort and model

- [ ] **Effort L1.** Start `claude --agent boss` without `--effort` or `CLAUDE_CODE_EFFORT_LEVEL`. Compare `/effort status` and `! echo $CLAUDE_EFFORT` with the Boss card before and after its first turn. Check whether the previous turn's effort survives a conversation swap or changes after title generation or another side request.
- [ ] **Model L-M1 to L-M5.** Record whether `$.session.model()` returns an ID or display name. Check redraw after `/model`, `AgentInfo.model` immediately after spawn, and a bordered fallback card mid-run. Record Bedrock and gateway spellings where available.

### Pane and session behavior

- [ ] Verify the root agent label with the Boss selected through settings and with no agent selected. Check `session_title` on `SessionStart` after `claude -n test` and on `UserPromptSubmit` after `/rename`.
- [ ] Verify that an open pane stays available and toggles closed after hot reload, `/clear`, and `/resume`.
- [ ] Check depth-two spawn parent IDs, gutter alignment for ▶ and ◀, and wheel and keyboard scrolling in the docked pane.
- [ ] Decide how roster rebuild should handle workflow agents. Live spawns exclude them and the listing has no workflow flag.

## Open decisions

- [ ] Decide whether scheduled prompts and prompts entered mid-turn should start new request groups for advisor classification.
- [ ] Decide whether a bordered fallback card should show the model when the model fits and the effort label does not. Check the available width next to wide characters for both labels.
- [ ] Decide whether to pursue the [dedicated advisor timeline](flow-viewer-plan-2026-12-06.md#b-why-the-advisor-was-called-consultation-timeline-partly-supported).
- [ ] Decide whether to require leads to wait for pending specialists and report a `PENDING:` line.

## Deferred

- **Session log.** Park the proposed 50-event list to keep the pane compact.
