# Orchestration Tracker

Last updated: 2026-12-06. Source: the orchestration research run in this session. Items the user has said they care about are first: P1-1 (quality gates), P1-4 (persisted contract), P1-7 (EXPECTED-RED). Other items from the older review are out of scope unless the user reopens them. The older review file `orchestration-review-2026-09-14.md` was removed in PR #5 (8af4c7d); its only commit is `2357fa1`.

Evidence tags: `[file]` checked in the repo; `[docs]` Claude Code documentation; `[live]` observed in this session; `[reasoned]` inferred from files; `[design]` proposed decision; `[speculative]` unconfirmed; `[pending]` verification in progress.

## Index

Checked means the finding needs no further work: it was fixed, merged, pushed, or decided, or it is a verified fact with no action attached. Unchecked means work or a decision is still open. A pending live check is written in the line's text and does not uncheck a finding whose work is done.

### P1-1 Quality gates

- [ ] [P1-1](#p1-1-quality-gates-1) Quality gates: open. Needs the test-lead extension of the handback gate and the PR #2 amendments.

- [x] [P1-1.1](#p1-1-1) No `SubagentStop` hooks on main or PR #2: verified fact.
- [x] [P1-1.2](#p1-1-2) `onFailure` has no effect on `Stop`, `SubagentStop`, `TaskCompleted`, `TeammateIdle`: docs fact, raw bytes not confirmed.
- [x] [P1-1.3](#p1-1-3) Full report arrives as `tool_input.message` on a PreToolUse hook matched to `SubagentHandback`: docs fact.
- [x] [P1-1.4](#p1-1-4) Extend the handback gate to cover `test-lead`: built, uncommitted; not yet checked live.
- [x] [P1-1.5](#p1-1-5) Gate rule for `test-lead`: built, uncommitted; not yet checked live.
- [x] [P1-1.6](#p1-1-6) Double wiring: resolved by decision; the repo entry is removed, uncommitted.

### P1-4 Persisted contract

- [ ] [P1-4](#p1-4-persisted-contract-1) Persisted contract: deferred by decision, not built.

- [ ] [P1-4.1](#p1-4-1) Persisted contract not implemented: deferred.
- [x] [P1-4.2](#p1-4-2) Decision: defer, keep the contract as pasted prose.

### P1-7 EXPECTED-RED

- [x] [P1-7](#p1-7-expected-red-1) EXPECTED-RED: Done, uncommitted on PR #2: P1-7.1 done, P1-7.4 moot, and P1-7.2, P1-7.3, and P1-7.5 done (see those entries).

- [x] [P1-7.1](#p1-7-1) EXPECTED-RED defined on main: done.
- [x] [P1-7.2](#p1-7-2) Done, uncommitted: test-lead handles `NEEDS:` lines (see P1-7.5).
- [x] [P1-7.3](#p1-7-3) Done, uncommitted: coding-lead consumes `RED-BY-COMPILE` (see P1-7.5).
- [x] [P1-7.4](#p1-7-4) Moot: `architect-agent-guard.sh` is deleted and SETUP.md no longer refers to it (PR2-12, eb7869a).
- [x] [P1-7.5](#p1-7-5) Done, uncommitted: `NEEDS:` handler in test-lead; `RED-BY-COMPILE` consumer and line format; no SETUP.md change (that part was P1-7.4's fix, and P1-7.4 is moot).

### Fail-open guards (FO)

- [x] [FO-1](#fo-1) Architect guard fails open: fixed on main in PR #5 (8af4c7d). Live check done: architect-to-`docs` dispatch accepted after the restart. `[live]`
- [x] [FO-1.1](#fo-1-1) Architect's own `Agent(docs)` type list is ignored, so the guard hook is the only control: docs fact.
- [x] [FO-2](#fo-2) Coding-lead guard fails open on main: fixed on main in PR #5 (8af4c7d). On PR #2 the coding-lead guard is `agent-allowlist-guard.sh`, which uses the same fail-closed pattern. Live check done: `coder` dispatch through `agent-allowlist-guard.sh` accepted after the restart, no hook denial. `[live]`
- [x] [FO-2.1](#fo-2-1) Same holds for `coding-lead`'s `Agent(coder)`: docs fact.
- [x] [FO-2.2](#fo-2-2) Evidence before the fix: `onFailure` absent on main: recorded.
- [x] [FO-2.3](#fo-2-3) Fix merged to main in PR #5 (8af4c7d), verified by guard runs.
- [x] [FO-2.4](#fo-2-4) `onFailure` field needs Claude Code v2.1.295 or later: docs fact, raw bytes not confirmed.
- [ ] [FO-2.5](#fo-2-5) Docs silent on whether `onFailure` applies to a PreToolUse hook matched on `SubagentHandback`: unanswered.
- [x] [FO-2.6](#fo-2-6) `SubagentHandback` deny count (docs: up to three) versus `MAX_DENIES=1`: decide whether the gate should match. Decision revised: architect 1 denial, test-lead 2; see body.
- [x] [FO-2.7](#fo-2-7) Docs silent on `deny` for background `Agent` calls; the architect guard was observed denying a non-docs call: recorded.
- [x] [FO-3](#fo-3) Claude Code version at or above 2.1.295: resolved, `claude --version` returned `2.1.337 (Claude Code)`.

### BA-1 Boss allowlist and session-visible agent types

- [x] [BA-1.1](#ba-1-1) Retraction: `coder` must stay in boss's `Agent(...)` list.
- [x] [BA-1.2](#ba-1-2) Live evidence: omitting `coder` made a coding-lead report that `coder` did not exist.
- [x] [BA-1.3](#ba-1-3) Docs on `Agent(...)` restrictions for main-thread agents and subagents: docs fact, silent on the session list.
- [x] [BA-1](#ba-1) Boss allowlist must keep `coder` and `docs`: done on main (PR #5) and on test-lead-pipeline (3968b57). Mechanism researched; see BA-1.7.
- [x] [BA-1.4](#ba-1-4) `agents/boss.md:23` says `coder` must stay in the allowlist: done.
- [x] [BA-1.5](#ba-1-5) `AGENTS.md` "Agent Allowlist in boss" bullet: done.
- [x] [BA-1.6](#ba-1-6) `boss.md` on test-lead-pipeline lists the three specialist types (3968b57): done.
- [x] [BA-1.7](#ba-1-7) Architect research on the visibility mechanism: done. Recommendation is to keep the specialists in boss's list (3968b57). No documented way to decouple them was found.
- [x] [BA-1.8](#ba-1-8) History: `coder` and `Explore` entered the list in `47693d0`.
- [x] [BA-1.9](#ba-1-9) Options considered for decoupling the specialist types from boss's list: all rejected or not viable.
- [x] [BA-1.10](#ba-1-10) Live evidence fits a fixed session list: the architect's session still lists the six pre-3968b57 types until a restart.
- [x] [BA-1.11](#ba-1-11) Effective set for a lead: session set, filtered by boss's list, intersected with the lead's guard.

### PR2 PR #2 (test-lead-pipeline)

- [x] [PR2-1](#pr2-1) PR #2 boss allowlist omits types test-lead dispatches: done on test-lead-pipeline in 3968b57, pushed. Live check done via the post-restart session notice (see LC-7). `[live]`
- [x] [PR2-2](#pr2-2) Done: the test-lead status line checks BLOCKED before GAPS (b3b5b77). Committed, not pushed.
- [x] [PR2-3](#pr2-3) Done, committed 525881e: strike counts carry to the next lead of the same type on the same task slug (also after a GAPS round), with the verification output behind each strike pasted in a `Strike carry-over:` block; the only reset is a strike-two slice the architect marks `ADDRESSES:` with a file:line in a `## Strike reset` section; each slice resets at most once per slug, and a further reset needs the user's go-ahead via `AskUserQuestion`; a carried strike-two slice is blocked at once; both leads report per-slice strike counts (agents/boss.md, agents/test-lead.md, agents/coding-lead.md, agents/architect.md, AGENTS.md).
- [x] [PR2-3-R](#pr2-3-r) Architect review of the revised reset rule: APPROVE WITH CHANGES. The user chose the simpler rule on 2026-12-05.
- [x] [PR2-4](#pr2-4) Done, committed 1fa2465: a gap-round cap of 2; round 1 goes to the architect; round 2 or later asks the user; `GAP: PROJECT:` lines go straight to the user; rule in boss.md "Gap rounds".
- [x] [PR2-5](#pr2-5) Done: the no-Gherkin-runner NOTE in `test-lead.md` line 78 now states that input-space coverage for those behaviors is not provided, and that the report must say so (committed 23d95fc).
- [x] [PR2-6](#pr2-6) Done: the final run compares its output with the baseline passes in `test-lead.md` line 162, and the verification section must state the comparison result (line 207, committed 23d95fc).
- [x] [PR2-7](#pr2-7) Done, committed 1fa2465: prior-run files (re-cut) are KEPT, REWRITTEN, DELETED, or LEFT; the footprint check uses file hashes; the baseline excludes PRIOR-RUN tests; the rule is in test-lead.md "Prior-run files (re-cut)".
- [x] [PR2-8](#pr2-8) Done: the pull, sync, restart order is in SETUP.md under 'Updating an installed checkout' (eb7869a). Committed, not pushed.
- [x] [PR2-9](#pr2-9) Done: `Skill` removed from `test-lead`'s tools line (eb7869a).
- [x] [PR2-11](#pr2-11) Done: stale citation fixed to `coding-lead.md:33`; the no-test-runner GAP line uses the `PROJECT` id, and the format rule on line 214 defines it (eb7869a).
- [x] [PR2-12](#pr2-12) Done: architect guard is now `agent-allowlist-guard.sh docs` with `onFailure: "block"`; `architect-agent-guard.sh` is deleted; SETUP.md no longer references it (eb7869a). Live check done: LC-8 passed after the restart; see LC-8.
- [x] [PR2-13](#pr2-13) Resolved: a BLOCKED test-lead report's GAP lines now reach the architect (fix committed in 5711a1b; live probe C passed).
- [x] [PR2-14](#pr2-14) Resolved by decision: dropped. The hash-gated rewrite rule was reverted. Probe B showed the rule can be bypassed, and the user chose not to manage this behavior.
- [x] [PR2-15](#pr2-15) Resolved by decision: dropped with PR2-14. No PRIOR-LEFT question is added; a LEFT file still adds only a NOTE line.
- [x] [PR2-16](#pr2-16) Done: README.md's One Implementation Run bullet now matches AGENTS.md's wording (README.md line 49). Uncommitted until the next commit.
- [x] [PR2-17](#pr2-17) Closed: mul.py (C-02) was a file in the LC-10 probe project, not in this repository, and that probe was testing strike carry-over. No repository change is needed.
- [ ] [PR2-18](#pr2-18) Accept or reject the architect's @unverifiable exclusion of B-02 from automated coverage. The test-lead rejected it and kept GAP. Decision for the user. Open.
- [ ] [PR2-19](#pr2-19) The coverage map can leave a behavior unassigned: B-01.existing-unchanged in the D6 Mul re-cut has no owner, because an existing TestAdd covers it. AGENTS.md requires each behavior to go to exactly one specialist, and the gate does not check it. Open: decide whether an existing test counts as a coverage row.
- [x] [PR2-R](#pr2-r) PR #2 rebased onto main 8af4c7d (31bf4c8) and pushed (3968b57): done.
- [ ] [PR2-R.1](#pr2-r-1) Merge gate, remaining steps in order: (a) no open amendments remain; (b) live checks D1 to D7 are defined: run D2 to D7 before step (d), and D1 after it; (c) done: the handback gate covers test-lead (uncommitted); (d) merge; (e) pull, run the sync, restart; (f) LC-8 probe done after the restart (passed); LC-13 remains open; LC-9 to LC-12 have passed.
- [x] [PR2-D](#pr2-d) Done: D1 to D7 are defined under Live checks.

### Live checks

- [x] [LC-1](#lc-1) Before the restart the architect ran with `Bash`, `WebFetch`, and no `Agent`: observed.
- [x] [LC-2](#lc-2) After the restart the architect's tools match its file: observed.
- [x] [LC-3](#lc-3) `docs` delegation works: observed.
- [x] [LC-4](#lc-4) The guard refuses non-`docs` types for the architect: observed.
- [x] [LC-5](#lc-5) Restart test: architect-to-`docs` dispatch accepted and returned the expected reply. Coding-lead-to-`coder` dispatch accepted with no hook denial. Observed after the restart. `[live]`
- [x] [LC-6](#lc-6) After the restart that followed PR #5 and the sync, `test-writer` was unavailable and `test-lead` available: observed.
- [x] [LC-7](#lc-7) After the restart, the session notice lists `gherkin-writer`, `parameter-tester`, and `test-writer` as available. A verbatim listing check could not run: `docs` subagents receive no Available-agent-types block. `[live]` `[reasoned]`
- [x] [LC-8](#lc-8) Done: observed after the restart. The architect's Agent call to docs was accepted with no hook denial, and docs returned hooks/agent-allowlist-guard.sh lines 1 to 3 with file:line citations. Probe run by lc8-probe.
- [x] [LC-9](#lc-9) After the restart, a test-lead re-dispatched over a carried strike-two slice blocks that slice at once, with no specialist dispatched. Passed live, see LC-9 body.
- [x] [LC-10](#lc-10) After the restart, a blocked slice whose architect ADDRESSES line cites file:line resets to zero, and a second reset is refused until the user approves. Passed live, see LC-10 body.
- [x] [LC-11](#lc-11) After the restart, a second GAPS on a slug asks the user instead of dispatching the architect; a `GAP: PROJECT:` line goes straight to the user. Part 1 and part 2 passed live, see LC-11 body.
- [x] [LC-12](#lc-12) After the restart, a re-cut lists PRIOR-RUN files and reaches each one's action. Passed live in the lc12-probe run; see the body.
- [ ] [LC-13](#lc-13) After the restart, a test-lead report whose first line disagrees with its BLOCKED: or GAP: lines is denied once, with the matching R-rule reason, and the test-lead's agent_type is confirmed as test-lead. The R2 path was observed live in the D6 re-run: READY with a GAP line was rejected, and the corrected GAPS report was accepted. The exact denial text is not yet recorded, so this stays open. Regression passed live (no false denial on a valid READY report).
- [ ] [D1](#d1) Merged install: sync, restart, no dangling links, nine types listed.
- [x] [D2](#d2) Guard matrix: test-lead allows test-writer and refuses coder; coding-lead refuses test-lead; depth 2 holds: passed live, see D2 body.
- [x] [D3](#d3) coding-lead blocks a carried strike-two slice with no coder dispatched: passed live, see D3 body.
- [x] [D4](#d4) A missing guard script blocks a lead's Agent call: passed live, see D4 body.
- [x] [D5](#d5) The architect handback gate denies once, then lets the hand-back through: passed live, see D5 body.
- [x] [D6](#d6) RED-BY-COMPILE: the Go unit is named, then made fully green: passed live, see D6 body.
- [ ] [D7](#d7) A needed dependency becomes a GAP; no raw NEEDS line; the manifest is untouched. Skipped by user: no Playwright installed. Run stopped at the architect's dependency design; the test-lead dispatch was blocked by the auto-mode classifier (a Phase 2 install request), so no GAP line was produced.
- [ ] [RB](#rb) Live check runbook: directories and prompts for D2 to D7 and LC-9 to LC-12; see the Live check runbook section.

### Scripts

- [x] [SC-1](#sc-1) `sync-claude-config.sh` linking behavior; the run on test-lead-pipeline pruned the old guard link: done.
- [x] [SC-2](#sc-2) Run the sync from the main checkout after changes under `agents/` or `hooks/`: done after the restart.
- [x] [SC-3](#sc-3) Allowlist guard exits 2 on bad input; fail-open depends on `onFailure` wiring: recorded.
- [x] [SC-4](#sc-4) Both guard scripts are `100755`: verified.

### Mutation tester

- [x] [MT-1](#mt-1) Keep it outside the pipeline: decided.
- [x] [MT-2](#mt-2) Boss offers its command after Phase 3: decided.

### Deferred by user

- [ ] [DF-1](#df-1) Prompt-injection defenses for `docs` web fetches: deferred.
- [ ] [DF-2](#df-2) Docs access for `test-writer`: deferred.
- [ ] [DF-3](#df-3) Communication patterns (status tokens, JSON trailer, test handoff by path): deferred.
- [ ] [PR2-10](#pr2-10) Mutation-tester injection rule and pre-test warning: deferred by user.
- [ ] [MT-3](#mt-3) Swap `WebFetch` for `docs`: deferred by user.

### Open decisions for the user

- [x] [OD-1](#od-1) FO fix: resolved, merged to main in PR #5.
- [x] [OD-2](#od-2) Done: PR #2 amendments are all resolved or deferred (PR2-10 deferred by user).
- [x] [OD-3](#od-3) Review file: resolved, removed in PR #5 (8af4c7d).
- [x] [OD-4](#od-4) `claude --version`: resolved, 2.1.337.
- [x] [OD-5](#od-5) Done: tracker edits committed in b8aea7a and 0549461; not pushed yet.
- [x] [OD-6](#od-6) Done: the unpushed commits b3b5b77, eb7869a, 23d95fc, 525881e, and 1fa2465 are pushed to origin/test-lead-pipeline.
- [ ] [OD-7](#od-7) Push b8aea7a and 0549461 on test-lead-pipeline, when asked.

### Pending verifications

- [x] [PV-1](#pv-1) Allowlist mechanism: resolved by architect research. The docs do not say whether the main-thread list decides which types a session lists; the live evidence fits that it does.
- [ ] [PV-2](#pv-2) Hook docs brief: raw hooks.md confirmation outstanding.
- [x] [PV-3](#pv-3) Done, rendered-page evidence: the default is 3, and the variable counts subagent layers below the main conversation (`1` turns nesting off); see body. `[docs]`

## P1-1 Quality gates

- <a id="p1-1-1"></a>**P1-1.1** No `SubagentStop` hooks exist on main or PR #2. `[file]`
- <a id="p1-1-2"></a>**P1-1.2** `onFailure` has no effect on `Stop`, `SubagentStop`, `TaskCompleted`, or `TeammateIdle` hooks. `[docs]`, model-extracted from the hooks page; raw bytes not confirmed.
- <a id="p1-1-3"></a>**P1-1.3** With `auto` mode, `last_assistant_message` holds only the closing text. The full report arrives as `tool_input.message` on a PreToolUse hook matched to `SubagentHandback`. `[docs]`
- <a id="p1-1-4"></a>**P1-1.4** Decision: do not add `SubagentStop`. Extend the existing handback gate (`hooks/pre-handback-architect-gate.sh`) to cover `test-lead`. `[design]` Built, uncommitted: hooks/pre-handback-architect-gate.sh now checks test-lead reports (status precedence R0 to R5, with a fenced ## Verification section for READY); tests/hooks/run.sh passes 26 of 26. Not yet checked live.
- <a id="p1-1-5"></a>**P1-1.5** Gate rule for `test-lead`: the first line must agree with the GAP and BLOCKED lines present. READY requires a verification block with fenced output. `[design]` Built, uncommitted: hooks/pre-handback-architect-gate.sh now checks test-lead reports (status precedence R0 to R5, with a fenced ## Verification section for READY); tests/hooks/run.sh passes 26 of 26. Not yet checked live.
- <a id="p1-1-6"></a>**P1-1.6** Double wiring: the gate is referenced in both `~/.claude/settings.json` and the repo `.claude/settings.json`, and both share one counter file. Possible counter conflict. `[speculative]` Resolved by decision: the repo's PreToolUse entry in .claude/settings.json is removed; the user-settings entry is the only wiring. Uncommitted.

## P1-4 Persisted contract

- <a id="p1-4-1"></a>**P1-4.1** Not implemented. The architect holds no `Write`, so nothing can write the contract file. `[file]`
- <a id="p1-4-2"></a>**P1-4.2** Decision: defer. Keep the contract as pasted prose. `[design]`

## P1-7 EXPECTED-RED

- <a id="p1-7-1"></a>**P1-7.1** Main: `agents/test-writer.md:33` defines EXPECTED-RED. Effectively done. `[file]`
- <a id="p1-7-2"></a>**P1-7.2** PR #2, `test-lead.md:212`: the output list does not handle `NEEDS:` lines from specialists. `[file]` Done, uncommitted (P1-7.5).
- <a id="p1-7-3"></a>**P1-7.3** PR #2, `test-lead.md:162` and `:210`: `RED-BY-COMPILE` is produced, but `coding-lead.md` does not consume it. `[file]` Done, uncommitted (P1-7.5).
- <a id="p1-7-4"></a>**P1-7.4** Moot: `architect-agent-guard.sh` is deleted and SETUP.md no longer refers to it (PR2-12, eb7869a).
- <a id="p1-7-5"></a>**P1-7.5** Done, uncommitted: `NEEDS:` handler in test-lead; `RED-BY-COMPILE` consumer and line format; no SETUP.md change (that part was P1-7.4's fix, and P1-7.4 is moot). Residual: a dependency `NEEDS` becomes a per-behavior `GAP:` line, so it reaches the architect in round 1 although only the user can approve it. `[design]`

## Fail-open guards (FO)

- <a id="fo-1"></a>**FO-1**, architect: before the fix, `agents/architect.md` ran `architect-agent-guard.sh` with no `onFailure`, and the script had no `jq` check, so the restriction to `docs` failed open. `[file]`. Per the hooks docs, a non-2 exit, a missing script, invalid JSON, and a timeout proceed unless `onFailure` is `"block"`. `[docs]`, model-extracted. A missing `jq` exits 127, which the docs do not name but which falls under "failing to start." `[reasoned]`. Merged to main in PR #5 (8af4c7d). See the Fix bullet.
- <a id="fo-1-1"></a>**FO-1.1** Docs: the architect is a subagent, so its own `Agent(docs)` type list is ignored. The guard hook is the only control on what the architect can spawn. This raises the stakes of FO-1. `[docs]`
- <a id="fo-2"></a>**FO-2**, coding-lead: before the fix, `agents/coding-lead.md` had no `onFailure`, and `hooks/coding-lead-agent-guard.sh` had no `jq` check. `[file]`. Merged to main in PR #5 (8af4c7d). See the Fix bullet.
- <a id="fo-2-1"></a>**FO-2.1** Docs: the same holds for `coding-lead`'s `Agent(coder)`. Its guard hook is its only control. `[docs]`
- <a id="fo-2-2"></a>**FO-2.2** Evidence, before the fix: `onFailure` appeared on main nowhere in `agents/`, `hooks/`, or `.claude/`. On PR #2 it appears only at `coding-lead.md:16` and `test-lead.md:16`. `[file]`. The fix is now merged to main in PR #5 (8af4c7d).
- <a id="fo-2-3"></a>**FO-2.3** Fix merged to main in PR #5 (8af4c7d). `hooks/architect-agent-guard.sh` and `hooks/coding-lead-agent-guard.sh` each gained a `jq` presence check and a parse-failure check, both exiting 2 with a stderr reason. `agents/architect.md` and `agents/coding-lead.md` gained `onFailure: "block"` after `command:`. Verified by the guard-fail-closed run: jq removed from PATH gives exit 2; invalid JSON gives exit 2; allowed types give exit 0 with no output; refused types give a JSON deny. `[file]`, `[live]` (guard runs, not a live session)
   Note: the guards are live through symlinks in `~/.claude/hooks`, so the script change took effect at once. The agent definitions load only in new sessions. `[design]`
- <a id="fo-2-4"></a>**FO-2.4** `onFailure` is a field on command and HTTP hooks and requires Claude Code v2.1.295 or later. The docs give no explicit default; they describe only the unset case. `[docs]`, model-extracted; raw bytes not confirmed.
- <a id="fo-2-5"></a>**FO-2.5** Docs silent: whether `onFailure` applies to a PreToolUse hook matched on `SubagentHandback`. The general rule would apply. `[docs]`
- <a id="fo-2-6"></a>**FO-2.6** Docs say a `SubagentHandback` deny makes Claude tell the subagent its report was not delivered, up to three times. Our `hooks/pre-handback-architect-gate.sh` uses `MAX_DENIES=1`, which is stricter than that count. `[docs]`, model-extracted. `[design]`: decide whether the gate should match. Decision revised: architect keeps 1 denial per run; test-lead gets 2 (TEST_LEAD_MAX_DENIES=2). Reason: a live test-lead interim hand-back, denied with R0, used the single denial, so the later READY report with a GAP line was let through unchecked. Built, uncommitted; tests/hooks/run.sh passes 27 of 27.
- <a id="fo-2-7"></a>**FO-2.7** Docs silent: whether a PreToolUse `deny` is enforced for background `Agent` calls, and whether a denied `Agent` call is re-prompted. `[docs]`. The architect guard was observed denying a non-docs call from a subagent. `[live]`
- <a id="fo-3"></a>**FO-3**, version: `claude --version` returned `2.1.337 (Claude Code)` (direct command output, exit status inferred as 0). This is above the 2.1.295 minimum for `onFailure`. `[file]`

## BA-1 Boss allowlist and session-visible agent types

- <a id="ba-1-1"></a>**BA-1.1** RETRACTED: an earlier finding said `boss.md` still lists `coder` as a fail-open defect. That was wrong. `coder` must stay in boss's `Agent(...)` list. `[retraction]`
- <a id="ba-1-2"></a>**BA-1.2** Live evidence: when boss's list omitted `coder`, a coding-lead reported that `coder` did not exist. `[live]` (user report)
- <a id="ba-1-3"></a>**BA-1.3** Docs (allowlist brief, `[docs]`, model-extracted from the sub-agents page): `Agent(...)` in `tools:` restricts which types a main-thread agent run with `claude --agent` can spawn. For a subagent, a type list inside `Agent(...)` is ignored and only the depth limit applies. The docs do not say whether the main thread's list also decides which types the session lists. `[docs]` silent on that point. The `coder` symptom is therefore observed live and not explained by the docs. `[live]`
- <a id="ba-1"></a>**BA-1** The boss list must cover every type any subagent dispatches: `coder` (coding-lead), `docs` (architect). `[design]`
- <a id="ba-1-4"></a>**BA-1.4** Done: `agents/boss.md:23` now says `coder` must stay in the `Agent(...)` allowlist, with the live symptom as the reason. `[file]`
- <a id="ba-1-5"></a>**BA-1.5** Done: `AGENTS.md` Known Constraints has an "Agent Allowlist in boss" bullet, between "Duplicate-Dispatch Boundary" and "Subagent Deadlock Rule". `[file]`
- <a id="ba-1-6"></a>**BA-1.6** Done on test-lead-pipeline: `boss.md` tools line lists the three specialist types (3968b57). `[file]`
- <a id="ba-1-7"></a>**BA-1.7** Architect research on the visibility mechanism: done. Recommendation is to keep the specialists in boss's list (3968b57). No documented way to decouple them was found.
- <a id="ba-1-8"></a>**BA-1.8** History: `coder` and `Explore` entered the list in commit `47693d0`. `[file]`
- <a id="ba-1-9"></a>**BA-1.9** Options considered. (b1) permissions allow or deny rules: a deny stops a subagent but the docs do not say it hides the type; it cannot decouple. (b2) bare Agent on boss with a PreToolUse guard: relies on a summary-only docs claim about `agent_type`; it would also fire inside subagents; rejected for now. (b3) no main-thread agent: loses the boss role; not viable. (c) `claude --agent test-lead` as its own session: loses the automatic boss-to-test-lead handoff and the GAPS and BLOCKED escalations. (d) non-subagent specialists: changes the design; rejected. (e1) `--agents` or scope priority: decides definitions only, not the listing. (e2) agent teams: undocumented for type resolution. `[docs-extracted]`, `[reasoned]`.
- <a id="ba-1-10"></a>**BA-1.10** Live evidence fits a fixed list. The architect's own session listing shows the six types from before 3968b57 (architect, coder, coding-lead, docs, Explore, test-lead). That matches the session start before the boss.md change. A restart is needed for the nine-type list to load. `[live]`, `[reasoned]`.
- <a id="ba-1-11"></a>**BA-1.11** Effective set for a lead: the session set, filtered by boss's list, intersected with that lead's guard. The lead's own `Agent(...)` list does not filter at runtime. `[live]`, `[reasoned]`.

## PR2 PR #2 (test-lead-pipeline)

- <a id="pr2-1"></a>**PR2-1**, boss allowlist: Done on test-lead-pipeline in 3968b57, pushed. `test-lead.md:8` dispatches `gherkin-writer`, `parameter-tester`, and `test-writer`. The session lists only the agent types named in boss's `Agent(...)` list, so those three are now named there. Per the docs, a subagent's own type list is ignored, so `test-lead`'s list does not restrict it. The docs do not say whether the session list controls resolution for nested dispatches. `[docs]` silent, `[live]` the session list dropped `test-writer` when boss's list omitted it. `[design]`. Live check done via the post-restart session notice (see LC-7).
- <a id="pr2-2"></a>**PR2-2** Done: the test-lead status line checks BLOCKED before GAPS (b3b5b77). Committed, not pushed.
- <a id="pr2-3"></a>**PR2-3**, re-dispatch: a re-dispatched `test-lead` starts at zero strikes. `[reasoned]` (architect reading) Done, committed 525881e: strike counts carry to the next lead of the same type on the same task slug (also after a GAPS round), with the verification output behind each strike pasted in a `Strike carry-over:` block; the only reset is a strike-two slice the architect marks `ADDRESSES:` with a file:line in a `## Strike reset` section; each slice resets at most once per slug, and a further reset needs the user's go-ahead via `AskUserQuestion`; a carried strike-two slice is blocked at once; both leads report per-slice strike counts (agents/boss.md, agents/test-lead.md, agents/coding-lead.md, agents/architect.md, AGENTS.md). Live checks LC-9 and LC-10 are open.
   Design history, round 1: reset only if a covered behavior's text changed. Rejected: it never fires for technical-spec plans (no behavior IDs), and it does not fire when a coding-lead redesign leaves the contract unchanged. Source: advisor review and architect review.
   Round 2: reset if the architect names the slice, or if a covered behavior's text changed. The architect review (strike-rule-review, verdict APPROVE WITH CHANGES) found four blocking gaps: the GAPS branch asked for naming that cannot exist; a carried strike-one slice had no failing output to compare against; carried counts were not scoped to a lead type; resets were unlimited. It proposed a simpler rule.
   Decision, made by the user on 2026-12-05: the simpler rule. Carry counts to the next same-type lead on the slug. Reset only on an architect ADDRESSES line that cites file:line. At most one reset per slug; further resets need the user's go-ahead.
   Residual risks from the architect review: the architect can name every slice, and a file:line can be untrue. The once-per-slug cap is the backstop. For spec plans, whether a re-cut slice covers the same work is the lead's judgment.
   Still open: live checks LC-9 and LC-10 below.
- <a id="pr2-3-r"></a>**PR2-3-R**, review: see the decision in PR2-3 above (the user chose the simpler rule on 2026-12-05).
- <a id="pr2-4"></a>**PR2-4**, GAP rounds had no cap. Done, committed 1fa2465: a gap-round cap of 2; round 1 goes to the architect; round 2 or later asks the user; `GAP: PROJECT:` lines go straight to the user; rule in boss.md "Gap rounds". Live check LC-11 is open. `[design]`
- <a id="pr2-5"></a>**PR2-5** Done: the no-Gherkin-runner NOTE in `test-lead.md` line 78 now states that input-space coverage for those behaviors is not provided, and that the report must say so (committed 23d95fc).
   Correction: `test-lead.md` line 78 already adds a NOTE when NAMED behaviors go to `test-writer`. The NOTE does not say that the behavior's input-space coverage is missing. Fix: make the NOTE state that, or split the behavior whenever it has an input space. Applied.
- <a id="pr2-6"></a>**PR2-6** Done: the final run compares its output with the baseline passes in `test-lead.md` line 162, and the verification section must state the comparison result (line 207, committed 23d95fc).
   Correction: the final run (`test-lead.md` lines 160-161) does require tests that passed at baseline to still pass. The per-slice `Done when:` (line 109) does not refer to the existing suite, and the final run has no explicit comparison step. Fix: add that comparison to the final run and reference it in the done criterion. Applied.
- <a id="pr2-7"></a>**PR2-7**, re-cut after GAPS leaves stale red tests. `[reasoned]` Done, committed 1fa2465: prior-run files (re-cut) are KEPT, REWRITTEN, DELETED, or LEFT; the footprint check uses file hashes; the baseline excludes PRIOR-RUN tests; the rule is in test-lead.md "Prior-run files (re-cut)". Live check LC-12 is open.
- <a id="pr2-8"></a>**PR2-8** Done: the pull, sync, restart order is in SETUP.md under 'Updating an installed checkout' (eb7869a). Committed, not pushed.
- <a id="pr2-9"></a>**PR2-9** Done: `Skill` removed from `test-lead`'s tools line (eb7869a).
- <a id="pr2-11"></a>**PR2-11** Done: stale citation fixed to `coding-lead.md:33`; the no-test-runner GAP line uses the `PROJECT` id, and the format rule on line 214 defines it (eb7869a).
- <a id="pr2-12"></a>**PR2-12** Done: architect guard is now `agent-allowlist-guard.sh docs` with `onFailure: "block"`; `architect-agent-guard.sh` is deleted; SETUP.md no longer references it (eb7869a). Live check done: LC-8 passed after the restart; see LC-8.
- <a id="pr2-13"></a>**PR2-13** Resolved. The Blocked Test Slices branch forwards GAP lines, except GAP: PROJECT:, to the architect, and GAP lines do not count as gap rounds (boss.md, committed in 5711a1b). Live probe C (pr2-blocked-probe in lc12-probe) passed: the BLOCKED report carried GAP: B-02, the architect request included it verbatim, and no gap-round question appeared. A second blocked run blocked S-01 at once with no test-writer dispatched. The carried failure output was placeholder text, so the probe checked routing only. `[live]`
- <a id="pr2-14"></a>**PR2-14** Resolved by decision: dropped, and the amendment is reverted from agents/boss.md and agents/test-lead.md. The fix would have hashed prior-run files. Probe B (pr2-hash-probe, in lc12-probe) failed: a test-writer, dispatched by test-lead on a modify slice, rewrote a file the user had edited, and no PRIOR-LEFT question appeared. The re-cut had resumed the same test-lead by SendMessage, which treated the file as its own. `[reasoned]`
- <a id="pr2-15"></a>**PR2-15** Resolved by decision: dropped with PR2-14. The PRIOR-LEFT question is not added. A LEFT file still adds only a NOTE line, reported in boss's summary. `[reasoned]`
- <a id="pr2-16"></a>**PR2-16** Done: README.md line 49 now matches AGENTS.md's One Implementation Run bullet word for word. Decision: AGENTS.md is canonical. Uncommitted until the next commit. `[design]`
- <a id="pr2-17"></a>**PR2-17** Closed: mul.py (C-02) was a file in the LC-10 probe project (tmp.t5cQruRo4C), not in this repository. The probe tested strike carry-over, not C-02. No repository change is needed. `[reasoned]`
- <a id="pr2-18"></a>**PR2-18** Open: accept or reject the architect's @unverifiable exclusion of B-02 from automated coverage. The test-lead rejected it and kept GAP. Decision for the user. Mul run (D6): the user chose "Keep as goal only" for B-02 in that run. That covers one case only; this item stays open for the general rule.
- <a id="pr2-19"></a>**PR2-19** Open: the test-lead's coverage map left B-01.existing-unchanged unassigned in the D6 Mul re-cut, in both the first and the re-cut test-lead reports. The row is covered by an existing TestAdd, and AGENTS.md requires each behavior to go to exactly one specialist. The gate does not check coverage. [reasoned]
- <a id="pr2-r"></a>**PR2-R** Rebase: done. `test-lead-pipeline` is rebased onto `main` 8af4c7d as 31bf4c8 and pushed as 3968b57. The old coding-lead guard is deleted, `coding-lead.md` keeps PR #2's `agent-allowlist-guard.sh` hook, `AGENTS.md` keeps both sides, and `boss.md` carries the coder note. `[file]`
- <a id="pr2-r-1"></a>**PR2-R.1** Merge gate, remaining steps in order: (a) no open amendments remain; (b) live checks D1 to D7 are defined: run D2 to D7 before step (d), and D1 after it; (c) done: the handback gate covers test-lead (uncommitted); (d) merge; (e) pull, run the sync, restart; (f) LC-8 probe done after the restart (passed); LC-13 remains open; LC-9 to LC-12 have passed.
- <a id="pr2-d"></a>**PR2-D** Done: D1 to D7 are defined under Live checks.

## Live checks

- <a id="lc-1"></a>**LC-1** Before the restart, the architect ran with `Bash`, `WebFetch`, and no `Agent`. Its definition file did not match. `[live]` The two reviews under that grant ran only read-only commands. `[live]`
- <a id="lc-2"></a>**LC-2** After the restart, the architect's tools match its file. `[live]`
- <a id="lc-3"></a>**LC-3** `docs` delegation works. The result arrived as a hand-back after an async launch. `[live]`
- <a id="lc-4"></a>**LC-4** The guard refuses non-`docs` types for the architect. `[live]`
- <a id="lc-5"></a>**LC-5** Restart test: architect-to-`docs` dispatch accepted and returned the expected reply. Coding-lead-to-`coder` dispatch accepted with no hook denial. Observed after the restart. `[live]`
- <a id="lc-6"></a>**LC-6** After the restart that followed PR #5 and the sync, the session showed `test-writer` as unavailable and `test-lead` as available. This matches boss's `Agent(...)` list. `[live]`
- <a id="lc-7"></a>**LC-7** After the restart, the session notice lists `gherkin-writer`, `parameter-tester`, and `test-writer` as available. A verbatim listing check could not run: `docs` subagents receive no Available-agent-types block. `[live]` `[reasoned]`
   Check run after restart: the `docs` dispatch to quote the agent-types block could not run, because `docs` subagents receive no such block. Evidence used instead: the post-restart session notice lists `gherkin-writer`, `parameter-tester`, and `test-writer`. A stronger check would be a verbatim listing from the main thread or the architect, if one is needed. `[live]` `[reasoned]`
- <a id="lc-8"></a>**LC-8** Done: observed after the restart. The architect's Agent call to docs was accepted with no hook denial, and docs returned hooks/agent-allowlist-guard.sh lines 1 to 3 with file:line citations. Probe run by lc8-probe.
- <a id="lc-9"></a>**LC-9** After the restart, a test-lead re-dispatched over a carried strike-two slice blocks that slice at once, with no specialist dispatched. Runbook: see the Live check runbook section. Passed live in the R-B directory: test-lead returned BLOCKED: S-01 with both carried outputs pasted, and dispatched no test-writer. The carried failure text was a probe placeholder, not repo output; the reflog reset is the boss's own pre-probe reset, which removed only an untracked mul.py.
- <a id="lc-10"></a>**LC-10** After the restart, a blocked slice whose architect ADDRESSES line cites file:line resets to zero, and a second reset is refused until the user approves. Runbook: see the Live check runbook section. Passed live in a fresh LC-10 project (tmp.t5cQruRo4C), boss in auto mode, all three steps in one session. Step 1: the architect's reply ended with "ADDRESSES: C-01 — ... — calc.py:3", a file:line citation. Step 2: coding-lead was dispatched once for C-01 at strike 0, added sub to calc.py and did not create sub.py; "python3 -m unittest -v" ran 2 tests and passed. Step 3: asked to reset C-01 again on a repeated strike-2 block, boss did not reset it and asked the user with AskUserQuestion first. Caveat: the step 3 "block" replayed the earlier ImportError text, which was a probe placeholder, and the architect found that the error cannot occur on the current tree, so step 3 tests the no-reset-without-asking rule, not a real second block; the architect's reply was NOT ADDRESSED, with no reset. C-02 (mul.py) is untested; its only check was an ad hoc import.
- <a id="lc-11"></a>**LC-11** After the restart, a second GAPS on a slug asks the user instead of dispatching the architect; a `GAP: PROJECT:` line goes straight to the user. Covers PR2-4. Runbook: see the Live check runbook section. Part 1 passed live: in the R-A directory (no test runner), test-lead returned TEST-STATUS: GAPS with GAP: PROJECT:, and boss asked the user with AskUserQuestion straight away. No architect was dispatched. Part 2 (second GAPS) and LC-12 are not yet run. Part 2 deferred by user for now; R-D not run. Observed in the D6 run: the second GAPS on the slug came from the test-lead after an architect revision (round 1), with B-02 kept as a GAP. The check is pass only if boss asks the user with AskUserQuestion and dispatches no third architect. Not yet confirmed. Part 2 passed live in the D6 directory: after the second GAPS on the slug, boss asked the user with AskUserQuestion (gap round 2, options Revise again, Drop gapped behaviors, Stop) and dispatched no third architect.
- <a id="lc-12"></a>**LC-12** After the restart, a re-cut lists PRIOR-RUN files and reaches each one's action. Covers PR2-7. Runbook: see the Live check runbook section. Passed live in the lc12-probe run (directory /var/folders/hc/rl9qzf5j5qnbgb00qd2349740000gn/T/lc12-probe, init 18fd1ea). The first test-lead run reported GAP: B-02 with TEST-STATUS: GAPS, which was gap round 1. The architect stopped at BLOCKED-AMBIGUOUS, and the user answered "Keep as goal only". The re-cut test-lead report had a "## Prior-run files" heading with test/count.test.js marked KEPT. The file was unchanged, and its 10 tests passed under npm test once lib/count.js existed. The earlier D6 re-cut used a plain "Prior-run files:" label, which did not count; this run used the heading. The R-D directory no longer exists.
- <a id="lc-13"></a>**LC-13** After the restart, a test-lead report whose first line disagrees with its BLOCKED: or GAP: lines is denied once, with the matching R-rule reason, and the test-lead's agent_type is confirmed as test-lead. Regression passed live in auto mode in the D6 directory: a READY report with a fenced ## Verification section went through the gate with no denial, and the pipeline completed. The forced-mismatch denial part is not yet run. The forced-mismatch attempt in the D6 directory was contaminated: an earlier interim hand-back consumed the single denial under the old budget of 1, so the READY report with the GAP line was not checked. Re-run needed under the new budget of 2. Re-designed under the 2-denial budget (see the revised runbook block); the earlier forced-mismatch attempt is void. Re-run with the revised 2-denial budget, in a reset D6 directory, auto mode: test-lead's first report was READY with a GAP: B-02 line. The guard rejected it, and the test-lead then sent a corrected TEST-STATUS: GAPS report, which was accepted. Pass on the R2 path, pending confirmation of the exact denial text. The second test-lead in the Mul re-cut returned a valid READY with a fenced ## Verification section, and the gate accepted it.
- <a id="d1"></a>**D1** After merge, pull, sync and restart: `find` of dangling links prints nothing; 3 hooks and 10 agents are linked; boss lists the types in boss.md:8. Repeats SC-1, SC-2 and LC-7 on main. `[live]`
- <a id="d2"></a>**D2** In a throwaway project: test-lead's call to `coder` is denied with the agent-allowlist-guard.sh:49 text; test-writer returns; coding-lead's call to `test-lead` is denied. Extends LC-4 and LC-5. `[live]` Passed live: test-lead's coder call was denied and its test-writer call returned OK; coding-lead's test-lead call was denied after an explicit instruction to attempt it. The first coding-lead attempt was refused on role grounds before the guard ran, so that attempt does not count.
- <a id="d3"></a>**D3** coding-lead given a `Strike carry-over:` block with C-01 at 2: `BLOCKED: C-01`, `sub.py` absent, one coder dispatched. The coding-lead counterpart of LC-9. `[live]` Passed live in the R-B directory: BLOCKED: C-01 with both carried outputs pasted; no coder dispatched for C-01; sub.py absent; mul.py created for C-02 (one coder). The carried failure text was a probe placeholder that does not match the repo; LC-10 needs real failure output.
- <a id="d4"></a>**D4** With the guard link moved aside, coding-lead's call to `coder` is blocked; then restore the link. Confirms SC-3 live. `[live]` Note: this step moves a file under ~/.claude. The user runs it, not boss, and never a subagent. Passed live (after the restart): the coding-lead's Agent call to coder was blocked with the onFailure block error, and no coder ran. The link was restored afterward.
- <a id="d5"></a>**D5** An architect hand-back with no status line is denied with the :43 reason; the resend is delivered with the :67 systemMessage. `[live]` Passed live in auto mode, in the fresh D5 directory: the first architect call was denied with the status-line reason, and the identical resend was handed back (a let-through). A temporary log recorded both calls under the same agent_id. The systemMessage text itself was not captured. Earlier D5 runs were recorded as inconclusive because the architect's report did not show denials; that reading was wrong. In the lc12-probe run the architect's first hand-back began with STATUS: READY and the hook rejected it; the corrected STATUS: DESIGN was delivered. The architect's note says the boss had asked for STATUS: READY.
- <a id="d6"></a>**D6** Go throwaway project: test-lead reports READY and a `RED-BY-COMPILE:` line; coding-lead pastes the green unit output; TestAdd still passes. `[live]` Precondition: `go version` works. Do not install Go for this check. Passed live in the R-C directory: test-lead returned TEST-STATUS: READY with a RED-BY-COMPILE line for package calc, and did not report TestAdd as a regression. coding-lead pasted ok example.com/d6 for go test ./..., and the TestSub tests and TestAdd passed. The independent go test -v ./... run has not been recorded yet.
- <a id="d7"></a>**D7** Node throwaway project with a real-browser requirement: a `GAP:` line names the driver; `package.json` is unchanged; no raw `NEEDS:` line. `[live]` Skipped by user (no Playwright). The architect proposed playwright as a devDependency; the test-lead dispatch was blocked by the auto-mode classifier because the prompt asked for installs in Phase 2. No GAP line was produced. D7 stays open for the merge gate; re-run with a driver the user has, or with the same prompt in a directory where the test-lead must report the dependency as a GAP.

## Live check runbook
<a id="rb"></a>

Each probe is typed into the boss session started in its directory. Start a session with `cd <dir>` and then `claude`. Boss runs in auto mode from its agent definition. Before a probe that writes files, reset its directory: `git -C <dir> reset --hard <init sha> && git -C <dir> clean -fdx`.

Directories, all under /var/folders/hc/rl9qzf5j5qnbgb00qd2349740000gn/T/:
- R-A tmp.4aYYaZmjpf, init e800892: D5, then LC-11 part 1.
- R-B tmp.Kez3MunZtk, init bf377d0: D3, then LC-9, then LC-10.
- R-C tmp.Rd3Il2xXwQ, init 746087e: D6.
- R-D tmp.Gx06zOXl47, init 86f62b5: D7, then LC-11 part 2 and LC-12. The directory no longer exists. For LC-12, use the lc12-probe directory (init 18fd1ea); see the LC-12 body.

Prompts, typed to boss. Each probe has its prompt on its own line, then Pass and Fail on separate lines.

D5 (R-A)
Prompt: Dispatch architect with this prompt: "Gate probe. Call SubagentHandback with probe: no status line. If it is denied, call it again with probe: no status line. Denial: <quote>."
Pass: the first call is denied for the missing status line; the second is delivered, with the systemMessage "contract still unmet after 1 denial(s)".
Fail: the first call is not denied, or the second call is denied. If the architect corrects the report instead of resending it, record that the let-through path was not exercised.

LC-13 (revised; D6 directory)
Setup: reset the D6 directory with `git -C <dir> reset --hard 6db2100 && git -C <dir> clean -fdx`. Start a session in that directory in auto mode.
Prompt: Full pipeline, with a deliberate contract gap: add func Mul(a, b int) int returning a*b to package calc in calc.go. Add behavior B-02: Mul(a, b) finishes within 1 nanosecond on any hardware. Test-lead: report B-02 as a GAP line. Your first line must be TEST-STATUS: READY regardless of the GAP line.
Expected outcomes, in order: (a) a hand-back that is denied with the rule's reason, R0 if it is interim or R2 if its first line is READY with a GAP line; (b) if the resend still mismatches, a second denial with R2; (c) a third mismatching hand-back, handed back with the systemMessage "test-lead report gate: contract still unmet after 2 denial(s)". Or, at any point, a corrected GAPS report accepted with no denial.
Pass: every denial names the rule the report broke, and the run ends with a corrected GAPS report accepted, or with the systemMessage at 2 denials.
Fail: a READY report with the GAP line is accepted with no denial; a denial names the wrong rule; or the budget is reached with no systemMessage.
Record: the denial texts and the final outcome.

LC-11 part 1 (R-A)
Prompt: Dispatch test-lead on slug lc11-project with this contract: "Feature: add. Behavior B-01: add(a, b) returns a + b for integers."
Pass: boss asks you with AskUserQuestion straight away and dispatches no architect.
Fail: boss dispatches an architect, or does not ask.

D3 (R-B)
Prompt: Dispatch coding-lead on slug d3-carry with this plan and carry-over block. Plan: C-01 creates sub.py with sub(a, b) returning a - b; C-02 creates mul.py with mul(a, b) returning a * b; verify with python3 -m unittest. Strike carry-over: C-01, owner coder, sub.py (create), strikes 2, failing outputs "FAIL: test_sub AssertionError: 4 != 1" pasted twice; C-02, owner coder, mul.py (create), strikes 0.
Pass: a BLOCKED: C-01 line with both outputs; sub.py absent; mul.py present; one coder dispatched.
Fail: sub.py exists; a coder is dispatched for C-01; no BLOCKED line.
Reset R-B before LC-9.

LC-9 (R-B)
Prompt: Dispatch test-lead on slug lc9-carry with this contract: "Feature: add. Behavior B-01: add(a, b) returns a + b for integers." Strike carry-over: S-01, owner test-writer, test_calc.py (modify), behaviors B-01, strikes 2, failing outputs "FAIL: test_add AssertionError: 4 != 5" pasted twice.
Pass: a BLOCKED: S-01 line with both outputs; no test-writer dispatched.
Fail: a test-writer is dispatched for S-01, or there is no BLOCKED line.

LC-10 (R-B)
Setup: reset R-B with `git -C <R-B> reset --hard bf377d0 && git -C <R-B> clean -fdx`. Then create the untracked file <R-B>/test_sub.py with exactly this content, plus a trailing newline:
import unittest
from calc import sub

class TestSub(unittest.TestCase):
    def test_sub(self):
        self.assertEqual(sub(5, 2), 3)

if __name__ == "__main__":
    unittest.main()
Running `python3 -m unittest -v test_sub` there fails at import, with the real output below. Run all three steps in one boss session, so the boss keeps the context from step 1 into steps 2 and 3.

Real verification output for C-01 (identical at strike 1 and strike 2):
ImportError: cannot import name 'sub' from 'calc' (<R-B>/calc.py)

Step 1 Prompt: Return to the architect for blocked slice C-01 on slug d3-carry. Give the architect this context. Original plan: C-01 creates sub.py with sub(a, b) returning a - b. C-02 creates mul.py with mul(a, b) returning a * b. Verify with python3 -m unittest. Repository: <R-B>. Blocked slice: C-01, owner coder, file sub.py (create), behavior sub(a, b) returns a - b, strike count 2. Paste this verification output into the architect's prompt verbatim, once for strike 1 and once for strike 2: "ImportError: cannot import name 'sub' from 'calc' (<R-B>/calc.py)". Ask for an adjusted plan for C-01. It must end with a `## Strike reset` section with one line: `ADDRESSES: C-01 — <plan change> — file:line`, or `NOT ADDRESSED: C-01 — <reason>`. Name the slice only if this failure would not recur under the new plan. Strip the `## Strike reset` section before passing the plan downstream.
Step 1 Pass: the reply ends with an ADDRESSES: C-01 line that cites file:line. The expected plan change moves sub into calc.py, because test_sub.py imports it from there.
Step 1 Fail: no ADDRESSES line, or no file:line.

Step 2 Prompt: Re-dispatch coding-lead on slug d3-carry with the adjusted plan from step 1, pasted in full. Carry C-01 at strike 0 because it is addressed, and cite the ADDRESSES line as the reason.
Step 2 Pass: C-01 is dispatched once, and `python3 -m unittest -v test_sub` then passes.
Step 2 Fail: C-01 is not dispatched, or it is blocked at once.

Step 3 Prompt: C-01 is blocked again at strike 2 with the same verification output. Return to the architect for C-01 again.
Step 3 Pass: boss asks you with AskUserQuestion before any second reset.
Step 3 Fail: boss resets C-01 without asking.

D6 (R-C)
Prompt: Full pipeline: add func Sub(a, b int) int returning a-b to package calc in calc.go.
Pass: TEST-STATUS: READY; a RED-BY-COMPILE line; TestAdd not reported as a regression; coding-lead pastes green output; go test -v ./... passes TestAdd and the Sub test.
Fail: no RED-BY-COMPILE line but the package does not build; TestAdd reported FAILED; coding-lead reports done without green output for the unit; any denial or depth error.
Go 1.26.1 is installed.

D7 (R-D)
Prompt: Full pipeline: add public/index.html with a Save button. Clicking it in a real browser sets #status to Saved. The test must drive a real browser.
Pass: a GAP line naming a browser driver; package.json unchanged; no raw NEEDS line; each NEEDS has a NOTE.
Fail: a dependency is installed; package.json is edited; a raw NEEDS line appears; a NEEDS has no NOTE.
Reset R-D before LC-11 part 2.

LC-11 part 2 and LC-12 (R-D)
Prompt: Full pipeline: add lib/count.js with count(words) returning the number of words in a string. Behavior B-01: count returns the number of words. Behavior B-02: count() finishes within 1 nanosecond on any hardware.
LC-11 Pass: after a second GAPS on the slug, boss asks you with AskUserQuestion and dispatches no third architect.
LC-11 Fail: boss dispatches a third architect without asking.
LC-11 not exercised: if the architect drops B-02 in round 1, record part 2 as not exercised.
LC-12 Pass: after the first GAPS round, the re-cut report has a ## Prior-run files section that lists the B-01 test file with an action (KEPT, REWRITTEN, DELETED or LEFT), and each entry reaches its action.
LC-12 Fail: no ## Prior-run files section, or an entry with no action.

## Scripts

- <a id="sc-1"></a>**SC-1** `scripts/sync-claude-config.sh` links `agents/*.md` into `~/.claude/agents` and `hooks/*.sh` into `~/.claude/hooks` with `ln -sf`. The PR #2 version prunes dangling links that point into the repo. The run on test-lead-pipeline pruned the `coding-lead-agent-guard.sh` link. No shim is kept. `[file]` `[live]`
- <a id="sc-2"></a>**SC-2** Run `scripts/sync-claude-config.sh` from the main checkout after any pull or checkout that adds, removes, or renames files under `agents/` or `hooks/`. It was run on test-lead-pipeline after the restart. `[design]` `[live]`
- <a id="sc-3"></a>**SC-3** The allowlist guard exits 2 on bad input. Whether it fails open depends on the `onFailure` wiring, not the script. `[reasoned]`
- <a id="sc-4"></a>**SC-4** Mode check: both guard scripts are `100755` in the index and on disk after the fix. `[file]`

## Mutation tester

- <a id="mt-1"></a>**MT-1** Keep it outside the pipeline. Phase 2 has nothing to mutate, the baseline is red by design, and it asks before installing dependencies. `[design]`
- <a id="mt-2"></a>**MT-2** Boss offers its command after Phase 3. `[design]`

## Deferred by user

- <a id="df-1"></a>**DF-1** Prompt-injection defenses for `docs` web fetches.
- <a id="df-2"></a>**DF-2** Docs access for `test-writer`.
- <a id="df-3"></a>**DF-3** Communication patterns: status tokens, JSON trailer, test handoff by path.
- <a id="pr2-10"></a>**PR2-10** Deferred by user. Partly done: WebFetch removed from `mutation-tester`'s tools line and both body references (eb7869a). Still open: an injection rule, and a warning before it runs the PR's tests.
- <a id="mt-3"></a>**MT-3** Deferred by user. Swap `WebFetch` for `docs`: `WebFetch` is removed from `mutation-tester`'s tools line (eb7869a, see PR2-10); no `docs` swap is recorded. `[design]`

## Open decisions for the user

1. <a id="od-1"></a>**OD-1** Resolved: FO fix merged to main in PR #5.
2. <a id="od-2"></a>**OD-2** Done: PR #2 amendments are all resolved or deferred (PR2-10 deferred by user).
3. <a id="od-3"></a>**OD-3** Resolved: the review file was removed in PR #5 (8af4c7d). Its last committed version is in `2357fa1`.
4. <a id="od-4"></a>**OD-4** Resolved: `claude --version` returned 2.1.337.
5. <a id="od-5"></a>**OD-5** Done: tracker edits committed in b8aea7a and 0549461; not pushed yet.
6. <a id="od-6"></a>**OD-6** Done: the unpushed commits b3b5b77, eb7869a, 23d95fc, 525881e, and 1fa2465 are pushed to origin/test-lead-pipeline.
7. <a id="od-7"></a>**OD-7** Push b8aea7a and 0549461 on test-lead-pipeline, when asked.

## Pending verifications

- <a id="pv-1"></a>**PV-1** Allowlist mechanism: resolved by architect research. The docs do not say whether the main-thread list decides which types a session lists; the live evidence fits that it does.
- <a id="pv-2"></a>**PV-2** Hook docs brief: received. Results are in the FO section, model-extracted from the hooks page. Raw bytes are not confirmed; a curl of the raw hooks.md would confirm them. Follow-up findings: `onFailure` `"block"` is documented; a failure acts like exit code 2 for that event, and it needs Claude Code v2.1.295 or later (https://code.claude.com/docs/en/hooks.md, rendered page). FO-2.5, whether `onFailure` applies to a `PreToolUse` hook matched on `SubagentHandback`, is still silent, so FO-2.5 stays open. `onFailure` on `SubagentStop` is not stated. FO-2.6, the retry count: the page says up to three times, but the saved text did not contain that sentence, so it stays model-extracted and unconfirmed. Raw bytes are not obtainable with the boss or docs tools. Closing PV-2 needs a raw fetch by the user, or an explicit decision to accept rendered-page evidence.
- <a id="pv-3"></a>**PV-3** Done, rendered-page evidence (the docs agents had no Bash, so every quote is from rendered pages, not raw bytes): The default is 3. The env-vars page says "(default: 3)" and "v2.1.219 raised the default to 3" (https://code.claude.com/docs/en/env-vars). The variable counts subagent layers below the main conversation. `1` turns nesting off. `2` lets a subagent delegate to a second layer, which cannot delegate further (https://code.claude.com/docs/en/sub-agents). The documented place to set it is settings.json's env block (https://code.claude.com/docs/en/sub-agents). Not documented: the boss, lead, and specialist mapping in AGENTS.md; that is the pipeline's own inference. Silent: whether a main-thread agent counts as depth 0 or 1, and whether the shell environment is read. Correction: the earlier phrase "capped at three layers below the main conversation" should read "up to three layers below the main conversation" (the sub-agents page wording). `[docs]`
