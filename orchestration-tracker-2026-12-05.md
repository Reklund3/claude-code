# Orchestration Tracker

Last updated: 2026-12-05. Source: the orchestration research run in this session. Items the user has said they care about are first: P1-1 (quality gates), P1-4 (persisted contract), P1-7 (EXPECTED-RED). Other items from the older review are out of scope unless the user reopens them. The older review file `orchestration-review-2026-09-14.md` was removed from the working tree; its only commit is `2357fa1`.

Evidence tags: `[file]` checked in the repo; `[docs]` Claude Code documentation; `[live]` observed in this session; `[reasoned]` inferred from files; `[design]` proposed decision; `[speculative]` unconfirmed; `[pending]` verification in progress.

## Status summary

| ID | Item | Status |
|---|---|---|
| P1-1 | Quality gates | Open. Blocked on PR #2 amendment. |
| P1-4 | Persisted contract | Deferred by decision. |
| P1-7 | EXPECTED-RED | Open on PR #2. Done on main. |
| FO-1 | Architect guard fails open | Fixed on main, uncommitted. `jq` check, parse-failure exit 2, and `onFailure: "block"` added. Verified. |
| FO-2 | Coding-lead guard fails open on main | Fixed on main, uncommitted. Same three changes. Verified. |
| FO-3 | Claude Code version at or above 2.1.295 | Resolved. `claude --version` returned `2.1.337 (Claude Code)`. |
| BA-1 | Boss allowlist must keep `coder` and `docs` | Done: `boss.md:23` and the `AGENTS.md` bullet. Docs silent on mechanism; observed live. |
| PR2-1 | PR #2 boss allowlist omits types test-lead dispatches | Open. Add the three types as a precaution. |
| PR2-2 | PR #2 TEST-STATUS ranks GAPS above BLOCKED | Open. Blocks merge. |

## P1-1 Quality gates

- No `SubagentStop` hooks exist on main or PR #2. `[file]`
- `onFailure` has no effect on `Stop`, `SubagentStop`, `TaskCompleted`, or `TeammateIdle` hooks. `[docs]`, model-extracted from the hooks page; raw bytes not confirmed.
- With `auto` mode, `last_assistant_message` holds only the closing text. The full report arrives as `tool_input.message` on a PreToolUse hook matched to `SubagentHandback`. `[docs]`
- Decision: do not add `SubagentStop`. Extend the existing handback gate (`hooks/pre-handback-architect-gate.sh`) to cover `test-lead`. `[design]`
- Gate rule for `test-lead`: the first line must agree with the GAP and BLOCKED lines present. READY requires a verification block with fenced output. `[design]`
- Double wiring: the gate is referenced in both `~/.claude/settings.json` and the repo `.claude/settings.json`, and both share one counter file. Possible counter conflict. `[speculative]`

## P1-4 Persisted contract

- Not implemented. The architect holds no `Write`, so nothing can write the contract file. `[file]`
- Decision: defer. Keep the contract as pasted prose. `[design]`

## P1-7 EXPECTED-RED

- Main: `agents/test-writer.md:33` defines EXPECTED-RED. Effectively done. `[file]`
- PR #2, `test-lead.md:212`: the output list does not handle `NEEDS:` lines from specialists. `[file]`
- PR #2, `test-lead.md:162` and `:210`: `RED-BY-COMPILE` is produced, but `coding-lead.md` does not consume it. `[file]`
- PR #2, `SETUP.md`: no subsection for `architect-agent-guard.sh`, though it says four scripts are documented. `[file]`
- Fix: add the `NEEDS:` handler to `test-lead`, the `RED-BY-COMPILE` consumer to `coding-lead` (every unit must be fully green), and the `SETUP.md` subsection. `[design]`

## Fail-open guards (FO)

- FO-1, architect: before the fix, `agents/architect.md` ran `architect-agent-guard.sh` with no `onFailure`, and the script had no `jq` check, so the restriction to `docs` failed open. `[file]`. Per the hooks docs, a non-2 exit, a missing script, invalid JSON, and a timeout proceed unless `onFailure` is `"block"`. `[docs]`, model-extracted. A missing `jq` exits 127, which the docs do not name but which falls under "failing to start." `[reasoned]`. Fixed on main, uncommitted. See the Fix bullet.
- Docs: the architect is a subagent, so its own `Agent(docs)` type list is ignored. The guard hook is the only control on what the architect can spawn. This raises the stakes of FO-1. `[docs]`
- FO-2, coding-lead: before the fix, `agents/coding-lead.md` had no `onFailure`, and `hooks/coding-lead-agent-guard.sh` had no `jq` check. `[file]`. Fixed on main, uncommitted. See the Fix bullet.
- Docs: the same holds for `coding-lead`'s `Agent(coder)`. Its guard hook is its only control. `[docs]`
- Evidence, before the fix: `onFailure` appeared on main nowhere in `agents/`, `hooks/`, or `.claude/`. On PR #2 it appears only at `coding-lead.md:16` and `test-lead.md:16`. `[file]`. The fix is now on main, uncommitted.
- Fix applied on main, uncommitted: `hooks/architect-agent-guard.sh` and `hooks/coding-lead-agent-guard.sh` each gained a `jq` presence check and a parse-failure check, both exiting 2 with a stderr reason. `agents/architect.md` and `agents/coding-lead.md` gained `onFailure: "block"` after `command:`. Verified by the guard-fail-closed run: jq removed from PATH gives exit 2; invalid JSON gives exit 2; allowed types give exit 0 with no output; refused types give a JSON deny. `[file]`, `[live]` (guard runs, not a live session)
   Note: the guards are live through symlinks in `~/.claude/hooks`, so the script change took effect at once. The agent definitions load only in new sessions. `[design]`
- `onFailure` is a field on command and HTTP hooks and requires Claude Code v2.1.295 or later. The docs give no explicit default; they describe only the unset case. `[docs]`, model-extracted; raw bytes not confirmed.
- Docs silent: whether `onFailure` applies to a PreToolUse hook matched on `SubagentHandback`. The general rule would apply. `[docs]`
- Docs say a `SubagentHandback` deny makes Claude tell the subagent its report was not delivered, up to three times. Our `hooks/pre-handback-architect-gate.sh` uses `MAX_DENIES=1`, which is stricter than that count. `[docs]`, model-extracted. `[design]`: decide whether the gate should match.
- Docs silent: whether a PreToolUse `deny` is enforced for background `Agent` calls, and whether a denied `Agent` call is re-prompted. `[docs]`. The architect guard was observed denying a non-docs call from a subagent. `[live]`
- FO-3, version: `claude --version` returned `2.1.337 (Claude Code)` (direct command output, exit status inferred as 0). This is above the 2.1.295 minimum for `onFailure`. `[file]`

## BA-1 Boss allowlist and session-visible agent types

- RETRACTED: an earlier finding said `boss.md` still lists `coder` as a fail-open defect. That was wrong. `coder` must stay in boss's `Agent(...)` list. `[retraction]`
- Live evidence: when boss's list omitted `coder`, a coding-lead reported that `coder` did not exist. `[live]` (user report)
- Docs (allowlist brief, `[docs]`, model-extracted from the sub-agents page): `Agent(...)` in `tools:` restricts which types a main-thread agent run with `claude --agent` can spawn. For a subagent, a type list inside `Agent(...)` is ignored and only the depth limit applies. The docs do not say whether the main thread's list also decides which types the session lists. `[docs]` silent on that point. The `coder` symptom is therefore observed live and not explained by the docs. `[live]`
- The boss list must cover every type any subagent dispatches: `coder` (coding-lead), `docs` (architect). `[design]`
- Done: `agents/boss.md:23` now says `coder` must stay in the `Agent(...)` allowlist, with the live symptom as the reason. `[file]`
- Done: `AGENTS.md` Known Constraints has an "Agent Allowlist in boss" bullet, between "Duplicate-Dispatch Boundary" and "Subagent Deadlock Rule". `[file]`
- History: `coder` and `Explore` entered the list in commit `47693d0`. `[file]`

## PR2 PR #2 (test-lead-pipeline)

- PR2-1, boss allowlist: PR #2 `agents/boss.md` lists `Agent(architect, test-lead, coding-lead, coder, Explore, docs)`. `test-lead.md:8` dispatches `gherkin-writer`, `parameter-tester`, and `test-writer`, and those three are not in boss's list. Per the docs, a subagent's own type list is ignored, so the list on `test-lead` does not restrict it. Whether boss's list must name those types is undocumented, and the `coder` symptom suggests it might. `[docs]` silent, `[live]` by analogy. Decision: add `gherkin-writer`, `parameter-tester`, and `test-writer` to PR #2's boss list as a precaution, and cover it in the live checks. `[design]`
- PR2-2, precedence: `test-lead.md:194-199` sets `TEST-STATUS: GAPS` whenever any GAP line exists, even with a BLOCKED line present. `boss.md:79` says to paste every GAP line and never mentions BLOCKED, so the blocked branch and two-strike escalation can be skipped. `[file]`, `[reasoned]`. Blocker.
- PR2-3, re-dispatch: a re-dispatched `test-lead` starts at zero strikes. `[reasoned]` (architect reading)
- PR2-4, GAP rounds: no cap. Proposed: after a second GAPS on the same slug, ask the user. `[design]`
- PR2-5, fallback: drops input-space coverage without saying so. `[reasoned]` (adversarial reading)
- PR2-6, Phase 3 done check ignores the existing suite. `[reasoned]`
- PR2-7, re-cut after GAPS leaves stale red tests. `[reasoned]`
- PR2-8, sync before pull breaks Phase 2. `[reasoned]`
- PR2-9, `Skill` in `test-lead`: may bypass the guard. Drop it. `[speculative]` / `[design]`
- PR2-10, `mutation-tester`: `Bash` and `WebFetch` with no injection rule. It runs the PR's tests without warning. A default session can dispatch it. `[file]` (`mutation-tester.md:8`), `[reasoned]`
- PR2-11, nits: stale citation at `test-lead.md:121` (should point at `coding-lead.md:33`); a GAP line without a behavior id. `[file]`
- PR2-12, move the architect guard onto `agent-allowlist-guard.sh` with docs as the only allowed type and `onFailure: "block"`, then delete `architect-agent-guard.sh`. `[design]`
- Rebase note: on rebase onto main, `hooks/coding-lead-agent-guard.sh` will conflict (modified on main, deleted on PR #2). Take PR #2's deletion. The `boss.md:23` and `AGENTS.md` bullets carry over. PR2-1 (the three missing types in boss's list) must land with the `AGENTS.md` bullet, or PR #2 breaks the rule it inherits. `[design]`
- Merge gate: rebase on main, apply the amendments above, run live checks D1-D7 in a throwaway project, merge, then extend the handback gate. `[design]`

## Live checks

- Before the restart, the architect ran with `Bash`, `WebFetch`, and no `Agent`. Its definition file did not match. `[live]` The two reviews under that grant ran only read-only commands. `[live]`
- After the restart, the architect's tools match its file. `[live]`
- `docs` delegation works. The result arrived as a hand-back after an async launch. `[live]`
- The guard refuses non-`docs` types for the architect. `[live]`
- Restart test: after a new session starts, the first architect-to-`docs` dispatch and the first coding-lead-to-`coder` dispatch are the real test of `onFailure`. If either shows a hook-failed block, delete the two `onFailure` lines to roll back. The `jq` checks do not depend on `onFailure` and stay. `[design]`

## Scripts

- `scripts/sync-claude-config.sh` links `agents/*.md` into `~/.claude/agents` and `hooks/*.sh` into `~/.claude/hooks` with `ln -sf`. PR #2 adds pruning of dangling links that point into the repo. Safe once a shim keeps `coding-lead-agent-guard.sh` for older checkouts. `[reasoned]`
- Run the sync only from the main checkout, and only after PR #2 merges. `[design]`
- The allowlist guard exits 2 on bad input. Whether it fails open depends on the `onFailure` wiring, not the script. `[reasoned]`
- Mode check: both guard scripts are `100755` in the index and on disk after the fix. `[file]`

## Mutation tester

- Keep it outside the pipeline. Phase 2 has nothing to mutate, the baseline is red by design, and it asks before installing dependencies. `[design]`
- Boss offers its command after Phase 3. `[design]`
- Swap `WebFetch` for `docs`. `[design]`

## Deferred by user

- Prompt-injection defenses for `docs` web fetches.
- Docs access for `test-writer`.
- Communication patterns: status tokens, JSON trailer, test handoff by path.

## Open decisions for the user

1. Resolved: the FO-1 and FO-2 fix is applied on main, uncommitted. Commit it on a branch when asked. Its rebase against PR #2 conflicts on the guard scripts; PR #2 deletes `coding-lead-agent-guard.sh`.
2. Route the PR #2 amendment (PR2-1 through PR2-12)?
3. Review file removed. `orchestration-review-2026-09-14.md` was deleted from the working tree; its last committed version is in `2357fa1`. The uncommitted status header was discarded with it. Nothing to decide unless the deletion should be committed.
4. Resolved: `claude --version` returned 2.1.337.

## Pending verifications

- Allowlist docs brief: received. The docs do not say whether a main agent's list decides which types a session lists. This is open for BA-1 and PR2-1. The `coder` symptom is the only evidence. `[docs]` silent.
- Hook docs brief: received. Results are in the FO section, model-extracted from the hooks page. Raw bytes are not confirmed; a curl of the raw hooks.md would confirm them.
- Nesting depth: the sub-agents docs say nesting is capped at three layers below the main conversation. The repo `.claude/settings.json` sets `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=2`. Check what that variable means before relying on either number. `[docs]` `[open]`
