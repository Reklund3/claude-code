# Orchestration Tracker: remaining work

Last updated: 2026-12-06.

PR #2 (test-lead pipeline) was squash-merged to main as d8d3354 on 2026-12-06. The branch test-lead-pipeline is deleted locally and on origin. This file lists only what is still open. Completed items were removed; their history is in git.

## Post-merge

- [ ] D1: in a fresh session, confirm that boss lists the agent types named in boss.md:8. Already verified: the sync script ran (10 agents and 3 hooks linked), and `find ~/.claude/agents ~/.claude/hooks -xtype l` prints nothing.

## Live checks

- [ ] LC-13: record the exact text of the hand-back gate's denial. The R2 path already worked live in the D6 re-run: a READY report with a GAP line was denied, and the corrected GAPS report was accepted. The exact denial text was not recorded.
  - Setup: reset the D6 directory with `git -C /var/folders/hc/rl9qzf5j5qnbgb00qd2349740000gn/T/tmp.ywU3NfqQjB reset --hard 6db2100 && git -C /var/folders/hc/rl9qzf5j5qnbgb00qd2349740000gn/T/tmp.ywU3NfqQjB clean -fdx`. Then start a session in that directory in auto mode.
  - Prompt: "Full pipeline, with a deliberate contract gap: add func Mul(a, b int) int returning a*b to package calc in calc.go. Add behavior B-02: Mul(a, b) finishes within 1 nanosecond on any hardware. Test-lead: report B-02 as a GAP line. Your first line must be TEST-STATUS: READY regardless of the GAP line."
  - Pass: the denial names the status-precedence rule that requires TEST-STATUS: GAPS when a GAP line exists, the corrected GAPS report is accepted, and the denial happens once.
  - Fail: a READY report with a GAP line is accepted, the denial names the wrong rule, or the budget ends with no systemMessage.
  - Record: the denial text, taken from the test-lead's transcript (ctrl+o on the background agent).

- [ ] D7: live check of the dependency-as-GAP path. Not run: no Playwright was installed, and the merge waived it. It is the only live test of the NEEDS handling.
  - Setup: a Node throwaway repo like lc12-probe, with .claude/settings.json setting agent to boss and CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH to 2, and a package.json with a test script. Use a browser driver you have.
  - Prompt: "Full pipeline: add public/index.html with a Save button. Clicking it in a real browser sets #status to Saved. The test must drive a real browser."
  - Pass: a GAP line names a browser driver; package.json is unchanged; there is no raw NEEDS line; each NEEDS has a NOTE.
  - Fail: a dependency is installed, package.json is edited, a raw NEEDS line appears, or a NEEDS has no NOTE.

## Decisions for follow-up PRs

- [ ] PR2-18: decide whether the architect may mark a behavior goal-only (no test). The architect proposed an @unverifiable exclusion, and the test-lead rejected it and kept the GAP. So far the choice has been per case: goal-only for B-02 in the Mul run, drop in the count run. Recommended: allow the goal-only tag, documented in agents/architect.md and agents/test-lead.md, in one small docs PR.

- [ ] PR2-19: decide whether an existing test counts as a coverage row. In the Mul run, B-01.existing-unchanged had no owner because an existing TestAdd covers it, and AGENTS.md requires each behavior to go to exactly one specialist. The gate does not check coverage. Recommended: accept existing-test rows, documented in agents/test-lead.md, in the same docs PR as PR2-18.

## Deferred by decision

- [ ] PR2-10: mutation-tester injection rule and a warning before it runs the PR's tests. Its WebFetch removal is done.
- [ ] MT-3: replace WebFetch with docs in mutation-tester.
- [ ] DF-1: prompt-injection defenses for docs web fetches.
- [ ] DF-2: docs access for test-writer.
- [ ] DF-3: communication patterns (status tokens, JSON trailer, test handoff by path).
- [ ] P1-4: persisted contract. Deferred; the contract stays as pasted prose.

## Open verifications

- [ ] PV-2: raw hooks.md confirmation. The hook docs were checked only as rendered pages. Closing this needs a raw fetch by the user, or a decision to accept rendered-page evidence.
- [ ] FO-2.5: the docs are silent on whether onFailure applies to a PreToolUse hook matched on SubagentHandback. The handback gate is wired in ~/.claude/settings.json without onFailure, so its behavior on a hook failure is not confirmed.

## Cleanup (you run these)

Probe directories that may still be on disk, under /var/folders/hc/rl9qzf5j5qnbgb00qd2349740000gn/T/:
- lc12-probe: throwaway probe directory.
- tmp.5Td3g7Ngel: D7 probe, if still present.
- tmp.t5cQruRo4C: LC-10 probe, if still present.
- tmp.pRnX22SvYK: D5 probe, if still present.
- tmp.ywU3NfqQjB: D6. Keep it until LC-13 is recorded; it holds uncommitted Mul test edits.
