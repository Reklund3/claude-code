# Flow Viewer: later phases

This document tracks the work after the [native agent tree and Detailed Cards port](flow-viewer-plan-2026-12-06.md#4-native-agent-tree-and-detailed-cards).

## Implementation status

| Work | Status |
| --- | --- |
| [Phase four: plan, role, slice, and attempt graph](#phase-four-sequence) | Implemented in `f6d8427`. Slice IDs appear on specialist cards. Plan grouping, attempt history, and roster reconciliation work within a session. |
| [Advisor markers](#15-advisor-markers-contract-revision-5) | Implemented in `82598ca`. Revision 5 and its review follow-ups landed in `eeaad29` and `39d6ab1`. Live checks are open. |
| [Pipeline history rows](#16-pipeline-history-rows-b-146-to-b-162-b-184-to-b-192) | Implemented in `e255b57`. The pane hides finished rows and settles agents that disappear from the listing. |
| [Effort labels](#13-effort-level-on-the-pane) | Implemented in `1e127ed` with review follow-ups in `39d6ab1`. Live check L1 is open. |
| [Model labels](#17-model-on-the-cards-b-196-to-b-215) | Implemented in `46f5b8b`. Live checks L-M1 through L-M5 are open. |
| [Persistence across restarts](#3-persistence-across-restarts-old-section-46) | Planned. The current graph is session-scoped. |
| [Session log](#5-session-log) | Planned. The proposed event log shows the last 50 events. |
| [Status-line counts](#4-status-line-counts) | Deferred pending a decision on the identity-only status line. |
| [Worktree indicator](#19-agent-worktree-indicator) | Implemented in `ab0ff83` with the [branch and worktree visual amendment](#amendment-branch-display-and-worktree-visual-distinction). [Section 20](#20-monospaced-card-layout) defines the current monospaced placement. Live verification is open. |
| [5-hour usage reset countdown](#18-5-hour-usage-reset-countdown) | Implemented and covered by native checks. Live reset timestamps still need verification. |
| [Monospaced card layout](#20-monospaced-card-layout) | Implemented in the working tree. Test-suite reconciliation is pending. |

**Next checkpoint.** Run the [live advisor checks](#part-3-live-check-unchanged-from-revision-4-part-5-plus-three-items). Check how the next Boss advisor marker is classified when the engine still lists a lead as idle or waiting. [Section 14](#14-open-items) tracks the remaining live checks and decisions.

Verification against `46f5b8b` with Claude Code 2.1.345: 601 native tests and 27 shell hook tests passed. The pinned TypeScript check passed, and plugin validation passed with warnings.

## Phase four sequence

All three steps shipped in `f6d8427`.

1. **Show slice IDs on existing cards.** Flow Viewer reads the dispatch prefix from eligible specialist dispatches under the two pipeline leads. The card shows the ID alongside the assignment, with `slice ?` for an unlabelled specialist. Native tests exercise this with Task tools disabled.
2. **Track attempts within a session.** A new agent ID creates an attempt. A resume keeps the same attempt. The session retains attempt metadata after the visible card expires.
3. **Group and annotate slices.** Flow Viewer uses the plan slug when Task tools provide it and a session-scoped lead otherwise. It reconciles report IDs and uses unfenced `BLOCKED:` lines to mark stopped slices.

The scenarios in section 7 describe the combined later-phase behavior, including features that follow this sequence.

## 1. Graph model (old section 4.1 to 4.4; the sub-numbers keep the old numbering)

### 4.1 Why not key on name
- A failed specialist is replaced by a **fresh** agent, never nudged with SendMessage (`coding-lead.md:53`, `test-lead.md:188`). Hand-backs are matched by id (`coding-lead.md:39`, `test-lead.md:145`, `boss.md:50`).
- Names can be reused. Boss addresses a lead "by the name you gave it (or by its agent id if that name has since been reused)" (`boss.md:58`). Test-lead does not have to name specialists: its dispatch lists `subagent_type`, `description`, `prompt` (`test-lead.md:132`). So `<your agent name>` can be missing or engine-assigned.

### 4.2 Keys

| Node | Key | Source |
|---|---|---|
| Session | `main` | no `parentAgentId` |
| Plan | `<repo>\|<slug>` | `TaskCreate` subject (`boss.md:63`). One slug per plan, reused for re-dispatch after a blocked branch (`boss.md:67,82`) |
| Role | `<plan key>\|<subagentType>` for the leads. `main\|architect`, `main\|docs` and `main\|Explore` hang off the session | `agent.spawn.subagentType` |
| Slice | `<plan key>\|<lead type>\|<slice id>` | 4.3. The lead type is part of the key because test-lead and coding-lead counts stay separate (`boss.md:91`) |
| Attempt | `agentId` | `AgentSpawnResult.agentId` (d.ts:790) |

Rules:
- **New attempt.** Every `agent.spawn` without `resume` is a new attempt, numbered per slice key.
- **Resumed run.** A spawn with `resume.agentId` (d.ts:735-741) is the same attempt, with a new run segment. This is SendMessage to an agent that succeeded (`coding-lead.md:53`, `boss.md:61`).
- **Carry-over.** A second lead of the same type on the same plan key attaches to the existing role and slice nodes, mirroring strike carry-over (`boss.md:87-95`, `coding-lead.md:59`).
- **Unresolved parent.** With no slug resolved (Task tools off, `boss.md:65`), the role goes under `main|<subagentType>#<n>`, marked "no slug".

### 4.3 Getting the slice ID
1. **At dispatch.** The lead begins each specialist Agent `description` with `<slice id>: `. Both leads copy the assigned ID at these dispatch points:
   - `agents/coding-lead.md:31`
   - `agents/test-lead.md:132`
2. **At hand-back.** The first-line `SLICE:` header confirms the ID. If it disagrees with the description prefix, Flow Viewer files the attempt under the report's ID and flags the mismatch. A later report that agrees with the dispatch ID clears the flag.
3. **Fallback.** With neither, the attempt shows "slice ?" under its parent role. Nothing is guessed from the prompt.
- Coding-lead includes the ID in the coder's prompt. The coder echoes it in a first-line `SLICE:` header when assigned an ID (`agents/coder.md:26`).

### 4.4 Statuses
- **Attempt:**
  - `running`: spawned, no report yet.
  - `completed`, `failed`, or `stopped`: from `agent.report.status`.
  - `superseded`: completed, but a later attempt exists under the same slice.
- **Slice:**
  - `running`
  - `retried xn`: more than one attempt.
  - `BLOCKED`: the parent lead's report has a `BLOCKED:` line naming this ID.
  - `done`
- **Architect and test-lead roles:** the parsed first line, with fences ignored as in the gate's awk (`pre-handback-architect-gate.sh:60-77`).

## 2. Advisor markers (old section 4.5)

- A `turn.step` `serverToolUses` entry named `advisor` adds a marker on the node of that step's loop.
- The main-loop reason is inferred: the blocked-slice checkpoint (`boss.md:124`), else the before-done checkpoint (`boss.md:125`), else `unclassified`.
- Declarations in build 2.1.346 (`claude-code.d.ts`): `serverToolUses` at 22142, `TurnStepServerToolUse` at 22163-22189, step `agentId` at 22085. These moved from 2.1.339 lines 22093, 22114-22140 and 22036.
- The full contract is in section 15, "Advisor markers contract (revision 5)".

## 3. Persistence across restarts (old section 4.6)

The graph lives in `$.state` today. On `session.start`, Flow Viewer reconciles the session graph and rebuilds cards from `$.agent.list()`. Card TTL controls the visible tree, and attempt records retain session retry history after cards expire.

Cross-session persistence is planned. The design mirrors the last 20 plans to `$.store` under their plan keys, restores them on `session.start`, and joins them with the listing by `agentId`.

## 4. Status-line counts

The status line shows the root agent and the session name or short ID. The proposed `running <n> . blocked <b> . advisor <k>` counts (mockup (a)) remain deferred under decision 7, which keeps the line identity-only.

## 5. Session log

The proposed session log shows the last 50 events (mockup (a)). The current pipeline section shows the graph and attempt state. The event log is still planned.

## 6. Prompt edits

- [Coding-lead](agents/coding-lead.md) and [test-lead](agents/test-lead.md) start the Agent `description` with the assigned ID, as in `S3: parse header` and `T-01: cover blank input`.
- [Coder](agents/coder.md) writes the first-line `SLICE:` header when coding-lead supplies the ID.

## 7. Behavioral contract (old section 5)

This original contract includes shipped graph behavior and planned work. [Slice tracking tests](mods/flow-viewer/hooks/slice-tracking.test.tsx) cover the session graph. [Section 15](#15-advisor-markers-contract-revision-5) records the advisor contract, and [section 16](#16-pipeline-history-rows-b-146-to-b-162-b-184-to-b-192) specifies when finished graph rows are hidden. The status-line count assertions and the restart scenario describe the pending work in sections 3 and 4.

```gherkin
Feature: Flow viewer shows the pipeline's live state

  Background:
    Given the flow-viewer mod is loaded
    And the main loop is boss

  Scenario: A dispatched subagent appears as running
    When main spawns an architect with description "design flow"
    Then the pane shows a node "architect" under "main" with status "running"
    And the status line reads "running 1 . blocked 0 . advisor 0"

  Scenario: An architect hand-back sets the role status from its first line
    Given an architect attempt is running
    When its report arrives with first line "STATUS: BLOCKED-AMBIGUOUS"
    Then the architect node shows "BLOCKED-AMBIGUOUS"
    And the status line's running count goes down by one

  Scenario: The task slug groups a lead under its plan
    Given main called TaskCreate with subject "impl: /r | flow-viewer | coding-lead \"cl-1\""
    When main spawns coding-lead named "cl-1"
    Then the coding-lead node appears under plan "/r|flow-viewer"

  Scenario: A New Eyes re-dispatch is a second attempt under the same slice, not a merge
    Given coding-lead spawned a coder with description "S3: parse header" and agentId "a1"
    And attempt "a1" reported completed
    When coding-lead spawns a coder with description "S3: parse header" and agentId "a2"
    Then slice "S3" shows 2 attempts keyed "a1" and "a2"
    And attempt "a1" shows status "superseded"
    And slice "S3" shows "retried x2"

  Scenario: A reused agent name does not merge attempts
    Given test-lead spawned a test-writer named "tw" for slice "T1" with agentId "b1"
    When test-lead spawns a test-writer named "tw" for slice "T1" with agentId "b2"
    Then slice "T1" shows 2 attempts

  Scenario: Resuming an agent is the same attempt
    Given attempt "a1" of slice "S1" completed
    When a spawn arrives with resume agentId "a1"
    Then slice "S1" still shows 1 attempt
    And attempt "a1" shows status "running"

  Scenario: A BLOCKED line stops a slice
    Given coding-lead is running with slices "S3" and "S4"
    When coding-lead's report contains the line "BLOCKED: S3"
    Then slice "S3" shows "BLOCKED"
    And slice "S4" shows "done"
    And the status line's blocked count is 1

  Scenario: BLOCKED inside a fenced block is ignored
    When a test-lead report has "BLOCKED: T2" only inside a fenced code block
    Then slice "T2" is not marked "BLOCKED"

  Scenario: A replacement lead on the same slug attaches to existing slice nodes
    Given plan "/r|flow-viewer" has coding-lead slice "S3" marked "BLOCKED" with 2 attempts
    When main spawns a second coding-lead for plan "/r|flow-viewer"
    Then slice "S3" keeps its 2 earlier attempts
    And any new coder for "S3" is added as attempt 3

  Scenario: Test-lead and coding-lead slices with the same ID stay separate
    Given test-lead slice "S1" and coding-lead slice "S1" on the same plan
    Then the pane shows two distinct slice nodes

  Scenario: A SLICE line that disagrees with the description is flagged
    Given a test-writer spawned with description "T1: parse"
    When its report's first line is "SLICE: T2 (tw)"
    Then the attempt is filed under slice "T2"
    And it shows a "slice mismatch" flag naming "T1"

  Scenario: An attempt with no slice ID is not guessed
    When coding-lead spawns a coder with description "fix parser"
    Then the attempt appears under coding-lead as "slice ?"

  # The advisor marker scenarios are B-73 to B-75 in section 15.

  Scenario: The viewer never alters reports
    When any agent.report passes through the mod
    Then the delivered text equals the original text

  Scenario: Structure survives a restart
    Given plan "/r|flow-viewer" with slices "S1" and "S3" was stored
    When a new session starts
    Then the pane shows plan "/r|flow-viewer" with slices "S1" and "S3" and their attempts

  Scenario: The pane opens only on request
    When the user runs "/agentflow-kenobi"
    Then the pane "Pipeline flow" opens
```

## 8. Implementation plan (old section 6)

The session graph and advisor state are defined in [types/index.d.ts](mods/flow-viewer/types/index.d.ts). [pipeline.ts](mods/flow-viewer/hooks/pipeline.ts) parses task subjects, slice prefixes, and reports and updates the graph. [advisor.ts](mods/flow-viewer/hooks/advisor.ts) tracks and classifies markers.

[register.tsx](mods/flow-viewer/hooks/register.tsx) records successful main-loop `TaskCreate` calls, local agent spawns, and agent reports. It observes advisor results from `turn.step` while forwarding the stream and result. At `session.start`, it reconciles with `$.agent.list()` and registers `/agentflow-kenobi`. The pane renders the card tree and pipeline rows. The status line continues to show session identity.

For the remaining implementation work, see [section 14](#14-open-items). For verification, see the [native validator, pinned TypeScript check, and plugin tests](flow-viewer-plan-2026-12-06.md#6-verification). The shell suite covers the orchestration hooks separately.

## 9. Data needed

Hand-back formats (plan section 2.2; first lines or line prefixes only):
- Architect: first line `STATUS: DESIGN` or `STATUS: BLOCKED-AMBIGUOUS` (`pre-handback-architect-gate.sh:7-9,44-56`).
- Test-lead: first line `TEST-STATUS: READY|GAPS|BLOCKED`. `BLOCKED:` and `GAP:` lines count only outside fenced blocks (`pre-handback-architect-gate.sh:10-12,58-79`).
- Coding-lead: one `BLOCKED: <slice>` line per stopped slice (`agents/coding-lead.md:57,77`).
- Test-lead stopped slice: `BLOCKED:` followed by the slice ID (`agents/test-lead.md:198`).
- Test specialists: first line `SLICE: <slice id> (<your agent name>)` (`agents/test-writer.md:74`, `agents/gherkin-writer.md:76`, `agents/parameter-tester.md:81`).
- Coder: first line `SLICE: <slice id>` when assigned an ID (`agents/coder.md:26`).

From plan section 2.3:
- `turn.step` result: `serverToolUses?[]` (22142), each with `name` (`advisor`), `input`, `startedAt`, `endedAt?` (`TurnStepServerToolUse` entries at 22163-22189). The step's `agentId?` is absent on main (22085). Line numbers are build 2.1.346. There is no advice text and no advisor token count.
- `tool.call` on `TaskCreate` in main gives the task slug (`agents/boss.md:63`).

## 10. Risks moved from the plan (old numbering)

- **R2, slice ID at dispatch** depends on the description convention. Without it, attempts show "slice ?".
- **R3, BLOCKED line parsing.** Coding-lead names "the slice name" (`coding-lead.md:57`); test-lead names "the slice ID" (`test-lead.md:198`). Match the first token against known IDs, and show unmatched lines at plan level as "BLOCKED (unmatched)".
- **R4, advisor reason** is heuristic. With no advisor enabled (`README.md:73-81`), no markers appear.
- **R7, Task tools off** (README.md:67): no slug, so no carry-over linking.

## 11. Mockups

The [original mockups](flow-viewer-plan-2026-12-06.md#candidate-view-mockups) include an advisor consultation timeline in (b) and retry and stop annotations in the lower half of (c). The current pane shows advisor calls as inline markers and retry and stop status in the pipeline rows. The dedicated advisor timeline is still a mockup.

## 12. Deferred questions

These came out of the advisor markers design (revision 2, the architect's report of 2026-12-11). That design is not in this file. Each question has a default that the design uses, so the advisor work does not wait on any of them.

1. **Scheduled prompts.** A `/loop` or scheduled run (`origin` `scheduled-trigger`) does not start a new request. Default used. Open: whether it should. Affects the request boundary (`isPersonPrompt`) and any later session log grouped by request.
2. **Prompts typed mid-turn.** A person prompt typed into a running turn (`turnId` set) continues the current request. Default used. Open: whether it should start a new one. Affects the request boundary and the before-done rule.
3. **`/btw` and `/rewind`.** The kit tests cover the mod's handling of each declared event shape, `{ id, messages }` included (B-120). Whether `/btw` and `/rewind` raise those shapes is a live check (section 15, Part 3). No test claims it.

## 13. Effort level on the pane

The screenshot at `/Users/kenobi/Desktop/Screenshot 2026-10-21 at 10.33.02 PM.png` shows an effort level on the main session box.

- Status: built, reviewed and tested; 409 tests pass, 0 fail, and `tsc` exits 0. An independent architect review found no blockers. The findings that were valid were fixed: the closure in the `turn.step` handler was removed, the set-segment is dimmed in the agent fallback, the label never passes `dimColor` false, and `borderParts` derives from `bottomBorder`. The design is revision 2 of the architect's plan (architect-effort-cards, 2026-12-12). Base commit: 82598ca. Live check L1 is still open.
- What it shows: every card, the Boss card and each agent card, has an effort label on its bottom border, right-aligned. No row is added. Text only, with no meter glyphs.
- Label rule: after a card's first turn, it shows the turn value only, for example `effort high`. Before its first turn, it shows the configured level dimmed as `effort set C`. There is no `(set X)` suffix.
- Boss card: the level its main loop requested (`TurnStepInput.effort`), before any cap.
- Subagent cards: `lastRequest.effort`, which is after any cap.
- Scenarios: B-163 to B-183, in the revision 2 contract. The earlier effort design (B-121 to B-143) is retired, and those IDs are not reused.
- Verified from the Claude Code docs: frontmatter `effort` applies to a subagent. It overrides the session level, but not `CLAUDE_CODE_EFFORT_LEVEL`. A per-invocation Agent `effort` parameter overrides the field. The main-session precedence list has no frontmatter step. Haiku 5.5 defaults to `medium`. An unsupported level falls back to the highest supported level at or below it.
- Unverified: whether `effort: xhigh` in agents/boss.md applies under `claude --agent boss`. Live check L1 settles it. Run `claude --agent boss` with no `--effort` and no `CLAUDE_CODE_EFFORT_LEVEL`. Compare `/effort status` and `! echo $CLAUDE_EFFORT` with the Boss card's label. Until that check runs, the pre-turn `effort set xhigh` label rests on this unverified claim. The user chose to keep the label.
- Code references: the frontmatter reader is in `mods/flow-viewer/hooks/register.tsx` (`roleField`, `roleRecord`, the role cache in `RoleCache` and `roleEntry`, and the directory search in `roleDirectories`). The earlier line citation is replaced by these names.
- Pipeline history shipped after effort. L1 and the other effort live checks in section 14 remain open.

### 13.1 Contract (revision 2)

Effort contract revision 2, scenarios B-163 to B-183.

```gherkin
Feature: Effort on the Flow Viewer cards
  Every card on the Pipeline flow pane, the Boss card and each agent card,
  shows its effort on the card's bottom border: the configured level, dimmed,
  as "set" before the card's first turn, and the current turn value after.

  Background:
    Given the flow-viewer mod is started
    And the Pipeline flow pane is open

  # ---- Absence ----

  Scenario: B-163 A card with no known effort draws its bottom border unchanged
    Given agent "a-1" of type "architect" is listed with no "effort" and no "lastRequest"
    And no agent file for "architect" has an "effort:" line
    And the session runs as no agent, and no main step has carried an effort
    When the pane is drawn
    Then the bottom border of card "a-1" is "╰" followed by (width - 2) "─" and "╯"
    And the Boss card's bottom border is "╰" followed by (columns - 2) "─" and "╯"
    And no drawn text on the pane contains "effort"

  # ---- Subagent cards ----

  Scenario: B-164 A subagent card shows the effort of its latest request
    Given agent "a-1" is listed with "lastRequest" whose "effort" is "high"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort high ─╯"
    And the label is not dimmed

  Scenario: B-165 Before its first turn a subagent card shows its configured effort as set
    Given agent "a-1" is listed with "effort" "high" and no "lastRequest"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort set high ─╯"
    And the label is drawn dimmed

  Scenario: B-166 Once a turn has run, a subagent card shows only the turn value
    Given agent "a-1" is listed with "effort" "xhigh" and "lastRequest" effort "high"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort high ─╯"
    And the bottom border of card "a-1" does not contain "set"
    And the bottom border of card "a-1" does not contain "xhigh"
    And the label is not dimmed

  Scenario: B-167 The live listing wins over the stored snapshot
    Given card "a-1" holds a snapshot of turn value "medium"
    And agent "a-1" is now listed with "lastRequest" effort "high"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort high ─╯"

  Scenario: B-168 A finished agent keeps its last turn value after it leaves the listing
    Given agent "a-1" is listed with "effort" "high" and "lastRequest" effort "high"
    When agent "a-1" reports "completed"
    And the listing no longer contains "a-1"
    And the pane is drawn while card "a-1" has not expired
    Then the bottom border of card "a-1" ends with " effort high ─╯"

  Scenario: B-169 A rebuild from the agent listing restores each card's effort
    Given the listing holds agent "a-1" with "effort" "medium" and "lastRequest" effort "medium"
    And the mod's card state is empty
    When the session starts
    And the pane is drawn
    Then the bottom border of card "a-1" ends with " effort medium ─╯"

  Scenario: B-170 A subagent's model step does not change the Boss card
    Given the session runs as agent "boss"
    When a model step runs in loop "a-1" with effort "low"
    And the pane is drawn
    Then the Boss card's label does not contain "low"

  # ---- Boss card ----

  Scenario: B-171 Before any main step the Boss card shows its configured effort as set
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "name: boss" and "effort: xhigh"
    And no main step has run
    When the pane is drawn
    Then the Boss card's bottom border ends with " effort set xhigh ─╯"
    And the label is drawn dimmed

  Scenario: B-172 A session that runs as no agent shows no configured effort on the Boss card
    Given the session runs as no agent
    And an agent file "boss.md" has "effort: xhigh"
    And no main step has run
    When the pane is drawn
    Then the Boss card's bottom border contains no "effort"

  Scenario: B-173 Once a main step has run, the Boss card shows only the level it requested
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "effort: xhigh"
    When a main-loop model step runs with effort "medium"
    And the pane is drawn
    Then the Boss card's bottom border ends with " effort medium ─╯"
    And the Boss card's bottom border does not contain "set"
    And the Boss card's bottom border does not contain "xhigh"
    And the label is not dimmed

  Scenario: B-174 A main step without an effort leaves the last shown value
    Given a main-loop model step ran with effort "high"
    When a main-loop model step runs with no effort
    And the pane is drawn
    Then the Boss card's bottom border ends with " effort high ─╯"

  # ---- Values ----

  Scenario: B-175 One agent file read gives both colour and effort
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "color: purple" and "effort: xhigh"
    When the pane is drawn three times
    Then "boss.md" was read once in each directory searched, not once per draw

  Scenario Outline: B-176 Only known levels and whole-number budgets count as effort
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "effort: <raw>"
    And no main step has run
    When the pane is drawn
    Then the Boss card's label is "<label>"

    Examples:
      | raw       | label             |
      | low       | effort set low    |
      | "max"     | effort set max    |
      | 'xhigh'   | effort set xhigh  |
      | 2048      | effort set 2048   |
      | turbo     | (none)            |
      | High      | (none)            |
      | 0         | (none)            |
      | -5        | (none)            |

  Scenario: B-177 A numeric budget that ran shows as a number
    Given agent "a-1" is listed with "lastRequest" effort 4096
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort 4096 ─╯"

  # ---- Layout ----

  Scenario Outline: B-178 The label shortens by whole words as the card narrows
    Given agent "a-1" is listed as <listing>
    When the pane is drawn with card "a-1" at <width> columns
    Then the bottom border of card "a-1" is exactly <width> columns wide
    And it ends with "<tail>"

    Examples:
      | listing                                   | width | tail                     |
      | "effort" "xhigh", "lastRequest" "high"    | 37    | " effort high ─╯"        |
      | "effort" "xhigh", "lastRequest" "high"    | 17    | " effort high ─╯"        |
      | "effort" "xhigh", "lastRequest" "high"    | 16    | " high ─╯"               |
      | "effort" "xhigh", "lastRequest" "high"    | 15    | " high ─╯"               |
      | "effort" "xhigh", "lastRequest" "high"    | 11    | " high ─╯"               |
      | "lastRequest" "xhigh"                     | 18    | " effort xhigh ─╯"       |
      | "lastRequest" "xhigh"                     | 17    | " xhigh ─╯"              |
      | "lastRequest" "xhigh"                     | 11    | " xhigh ─╯"              |
      | "lastRequest" "medium"                    | 19    | " effort medium ─╯"      |
      | "lastRequest" "medium"                    | 18    | " medium ─╯"             |
      | "lastRequest" "medium"                    | 12    | " medium ─╯"             |
      | "lastRequest" "medium"                    | 11    | "╰─────────╯"            |
      | "lastRequest" "low"                       | 16    | " effort low ─╯"         |
      | "lastRequest" "low"                       | 15    | " low ─╯"                |
      | "effort" "high", no "lastRequest"         | 21    | " effort set high ─╯"    |
      | "effort" "high", no "lastRequest"         | 20    | " set high ─╯"           |
      | "effort" "high", no "lastRequest"         | 14    | " set high ─╯"           |
      | "effort" "high", no "lastRequest"         | 13    | "───────────╯"           |

  Scenario: B-179 A label that cannot fit whole is left out, never cut
    Given agent "a-1" is listed with "effort" "medium" and no "lastRequest"
    When the pane is drawn with card "a-1" at 11 columns
    Then the bottom border of card "a-1" is "╰" followed by 9 "─" and "╯"

  Scenario: B-180 The label adds no row to a card
    Given agent "a-1" is listed with "lastRequest" effort "high"
    When the pane is drawn
    Then card "a-1" has 5 lines
    And the gutter beside "a-1" has 5 lines

  Scenario: B-181 A fallback agent card puts effort at the end of its first row only when it fits whole
    Given agent "a-1" is named "Résumé" and listed with "lastRequest" effort "high"
    When the pane is drawn wide enough for the first row and the effort segment
    Then card "a-1" is a bordered Box with 3 text rows
    And its first text row ends with " · effort high"
    When the pane is drawn too narrow for the segment to fit whole
    Then its first text row contains no "effort"

  Scenario: B-182 The Boss card fallback shows effort between status and message
    Given the session runs as an agent whose type is non-ASCII (for example "Résumé"), and a main step ran with effort "high"
    And the Boss card is drawn as a bordered Box
    When the pane is drawn
    Then the Boss card's row reads the name, the status, " · effort high", then the message

  Scenario: B-183 An expiring card's label dims with the card
    Given card "a-1" has completed with turn value "high" and is in the last 10% of its life, bounded to 2 to 5 seconds (2 seconds at the default 10-second TTL), with motion on
    When the pane is drawn
    Then the label "effort high" is inside the card's dimmed text
```

A plain-border row asserts the whole border, because its tail would be longer than the border.

## 14. Open items

**Advisor markers** (implemented through revision 5 and its review follow-ups). Native coverage is in [advisor-markers.test.tsx](mods/flow-viewer/hooks/advisor-markers.test.tsx), [advisor-params.test.tsx](mods/flow-viewer/hooks/advisor-params.test.tsx), and [advisor-units.test.tsx](mods/flow-viewer/hooks/advisor-units.test.tsx). The live checks remain open.

Closed:
- The dedupe key: loop plus id is kept, and the contract is updated in section 15.
- The check order: blocked first, then before-done, per `boss.md:124-125`. Settled; B-73 pins it. B-110 cannot tell the two orders apart.
- The single `lastLeadReport` slot: decided by the user. A BLOCKED lead report stays held until the same lead reports again or a new main dispatch starts.
- The global 200-marker cap: kept global.
- `addMarkers` `endedAt`: a later copy now fills `endedAt` on the stored marker (B-195).
- Fork spawns: a fork enters `bossAgents` but is not a main dispatch (the fork guard in the `agent.spawn` handler in `register.tsx`, `e.fork !== true && str(e.subagentType) !== 'fork'`; `index.d.ts:689` `fork: boolean`; B-193).
- `isPersonPrompt` with `drop: undefined`: it now counts as a person prompt (B-108).
- The revision 4 advisor contract not being in the repo: the revision 5 contract is in section 15.
- The `/rewind` row conflict: resolved by the section 12 item 3 rewrite.
- The `boss.md` line citations: corrected to 124 and 125.
- The stale advisor test-file headers ("Written before the implementation exists"): fixed.
- `advisor-review-2026-12-12.md`: deleted.
- Decisions O-B, O-C and O-D use the architect's defaults: a running fork counts as open work, an expired card keeps the raw loop ID, and two blocked leads is an accepted limit.

Open:
- Run the [live advisor checks](#part-3-live-check-unchanged-from-revision-4-part-5-plus-three-items) in a native Claude Code session.
- Check whether a lead run produces a second `agent.report` event that overwrites its held BLOCKED report (S2, live step 12).
- Check whether a lead still listed as idle or waiting suppresses the before-done marker (live step 13). [Known live problem](#known-live-problem) explains the shared cause with pipeline rows that stay visible.

**Pipeline history** (implemented in `e255b57`, B-146 to B-162 and B-184 to B-192). Pipeline rows hide finished rows and settle agents that left the listing. [Section 16](#16-pipeline-history-rows-b-146-to-b-162-b-184-to-b-192) records the behavior. The decided defaults:
- Keep `disp <agentId>`: yes.
- A slice mismatch keeps a completed row: no.
- A vanished lead's role line is marked stopped: yes. The user decided. The rule covers every tracked role, not only leads.
- Completed role lines hide: yes. The user decided. A completed role whose first line is `STATUS: BLOCKED-AMBIGUOUS`, `TEST-STATUS: GAPS` or `TEST-STATUS: BLOCKED`, or that has an unmatched `BLOCKED` line, or a marker, stays visible.
- A completed row with an advisor marker stays visible: yes.
- A record stopped by absence does not revert if a later listing names its agent as active. A later report or resume overrides it.
- A plan header with no role yet stays visible.
- Known limit: a stuck lead still listed as idle or waiting stays running (`mapRoleListedStatus` keeps it running). This change only settles leads absent from the listing (Pass 2b and Pass 3 of `reconcileGraphWithList` in `pipeline.ts`). See section 15, "Known live problem".

**Effort** (built, reviewed and tested; see section 13):
- The live check L1.
- The pre-turn Boss `effort set` label, which the user chose to keep. It may need changing after L1.
- The six questions from the earlier effort draft are retired. Revision 2 replaces them.
- Wide characters: the agent and Boss fallback cards size the effort segment by code-point count, not terminal cells. If the row-1 truncate-end Text cuts by cells, a segment next to wide (double-cell) characters could be cut. A plan-level limit; not fixed.
- Frontmatter form `effort:high` (no space after the colon) is accepted by `roleField`, the same as the name and color fields. Left as is.
- Session swap: the declarations (`index.d.ts`) say `$.state` values are held by the host for the session and survive a hot reload. A value written with `lasts: "transcript"` is cleared by `/clear`, but the declarations do not say whether a value written without `lasts` (as `mainEffort` is) survives `/clear` or a `session.load` swap while the plugin keeps running. The old closure that could go stale after such a swap was removed (the `turn.step` handler now compares against the stored value). Whether the Boss label resets on `/clear` is unverified live.
- Side requests: `TurnStepInput.agentId` is absent only on the main loop. The declarations say the engine's own forks (compaction, memory) carry agent ids that no list names, so those forks do not reach the Boss value. Title generation and other side requests are not documented as `turn.step` events. No live check yet.

**Model** (built, reviewed and tested; see section 17):
- The live check L-M1: what `$.session.model()` returns under `claude --agent boss`, an id such as `claude-opus-5-5` or a display name such as "Opus". If it is a display name, the name rule in `modelName` needs spaced forms and a `(...)` suffix rule. The review's suggested fix is in the review report; this doc does not repeat the code.
- A fallback ruling: when the model fits whole but the effort label does not, the fallback card currently draws nothing (`fallbackParts` shows the model only when model and effort both fit). The contract does not say which is right. Decide later.
- Wide characters: the fallback room counts code points, so a wide CJK character can overflow. The effort segment already behaves this way.
- Name-rule quirks that follow the design as written: `my-claude-finetune` becomes `finetune`; `claude-2` becomes `2`; `anthropic.claude-v2:1` becomes `claude`; `Claude-Opus-4-6` is shown whole, because the match is case-sensitive; `claude-sonnet-4-5-20250929-latest` becomes `sonnet-4-5-20250929`, because the date is stripped before `-latest`.
- An extra serial await for `$.session.model()` on every draw in the pane `ui.render`. It could join a `Promise.all` later.
- `borderPick` returns a label that nothing uses, so the effort tier rule now lives in two places (`bottomBorder` in effort.ts and `borderPick` in model.ts).
- Live checks L-M2 to L-M5, from the design: L-M2 `/model` redraws the card; L-M3 `AgentInfo.model` is set right after spawn; L-M4 Bedrock and gateway spellings; L-M5 a fallback card mid-run.

**Pending features**:
- [Cross-session persistence](#3-persistence-across-restarts-old-section-46) for saved plan and attempt history.
- [Session log](#5-session-log) for the last 50 events in the pane.
- [Status-line counts](#4-status-line-counts) if decision 7 changes.
- [Worktree indicator](#19-agent-worktree-indicator): both the base indicator (`ab0ff83`) and the [branch display and worktree visual distinction amendment](#amendment-branch-display-and-worktree-visual-distinction) are implemented and covered by `W-01` to `W-07` in [worktree.test.tsx](mods/flow-viewer/hooks/worktree.test.tsx); the two-worktree live probe remains open.

**5-hour usage reset countdown** (implemented):
- Confirm that a live 5-hour reading supplies a reset timestamp, and check whether a changed timestamp arrives when the usage percentage is the same. [Section 18](#18-5-hour-usage-reset-countdown) records the implemented behavior.

**Other ideas, not designed**:
- Pane snippets: whether to keep showing the first 120 characters of prompt and report text on cards. The security low finding is at the two `snippet()` calls in `register.tsx`: the `agent.spawn` handler (spawn prompt) and the `agent.report` handler (report text). The `SNIPPET` constant and the `snippet()` helper are also in `register.tsx`. The user has not decided.
- Proposed agent-definition rules, not approved: a lead must not end its turn while specialists are pending, and a `PENDING:` line. They would go in `agents/coding-lead.md` and `agents/test-lead.md`.

## 15. Advisor markers contract (revision 5)

This is the architect's revision 5 contract, implemented in `eeaad29` with review follow-ups in `39d6ab1`. The revision was drafted against `e255b57`. Decisions O-B, O-C and O-D use the architect's defaults: a running fork counts as open work, an expired card keeps the raw loop ID, and two blocked leads is an accepted limit. For O-A, the user decided that a BLOCKED lead report stays held until the same lead reports again or a new main dispatch starts.

### Contract, revision 5

### Part 1. Gherkin behavioral contract

**Scenario IDs:**
- Taken by other features: B-01 to B-71, B-76, B-79 to B-94.
- Effort: B-163 to B-183.
- Pipeline rows: B-146 to B-162 and B-184 to B-192.
- Retired effort IDs, not reused: B-121 to B-143.
- Reserved: B-72, B-77, B-78.
- **This feature:** B-73 to B-75, B-95 to B-120, B-144, B-145, B-193 to B-195.

**Definitions:**
- **"Main is boss":** `classicAgentType || infoAgentType` equals `boss` (the `turn.step` advisor hook in `register.tsx`).
- **"Main spawned" / "a main dispatch":** an `agent.spawn` whose result has an `agentId`, with no `parentAgentId`, no `isTeammate`, no `workflow`, `fork !== true`, and `subagentType !== "fork"`. Resumes count.
- **"Main has not spawned since":** `lastLeadReport.mainSpawnSeq === mainSpawnSeq`.
- **"A lead report":** an `agent.report` where either of these holds:
  - the graph role for `agentId` is `coding-lead` or `test-lead`;
  - there is no such role, the report is top-level, and its `subagentType` is a lead type (the `agent.report` handler in `register.tsx`).
- **"The held BLOCKED report":** a lead report with an unfenced `BLOCKED:` line (`parseUnfencedBlockedLines` in `pipeline.ts`). A later lead report does **not** replace it when all of these hold:
  - the held report is still current: main has not spawned since;
  - the new report comes from a different `agentId`;
  - the new report has no unfenced `BLOCKED:` line.
  In every other case the new report replaces it. That covers the same lead reporting again, a later BLOCKED report from any lead, and any report once main has spawned since. A conversation swap deletes it.
- **"All work is finished":** all of these hold:
  - no top-level dispatch is open (`bossAgents` is empty);
  - no attempt status is `running`, `waiting`, `idle` or `pending`;
  - no role status is `running`.
- **"A person prompt":** an accepted `prompt.submit` with all of these:
  - `origin.kind` is `composer`, `bridge` or `sdk`;
  - no `command`, no `isMeta`, no `turnId`;
  - the result beneath has no defined `drop`.

```gherkin
Feature: Flow viewer shows advisor markers

  The advisor is a server tool. The mod sees a call only in a turn.step
  result's serverToolUses. Every reason except "unclassified" is a heuristic
  and carries the word "inferred". With no advisor enabled there are no
  markers (plan risk R4). For a main-loop call by boss, the blocked-slice
  rule is checked first, then the before-done rule, else "unclassified".

  Background:
    Given the flow-viewer mod is loaded
    And the main loop is boss

  # ---- Plan scenarios, revised ----

  Scenario: B-73 An advisor call after a BLOCKED report is the blocked-slice checkpoint, even when all work is finished
    Given main spawned coding-lead "cl-1"
    And coding-lead's report contained the unfenced line "BLOCKED: S3"
    And all work is finished
    And main has not spawned since
    When a main-loop step's serverToolUses includes "advisor"
    Then the pane shows an advisor marker on "main" labelled "blocked-slice checkpoint (inferred)"

  Scenario: B-74 An advisor call with all work finished is the before-done checkpoint
    Given main dispatched coding-lead "cl-1"
    And all work is finished
    And there is no held BLOCKED report
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "before-done checkpoint (inferred)"

  Scenario: B-75 An advisor call inside a subagent is unclassified
    Given main spawned an architect attempt "arch-1"
    When a step with agentId "arch-1" includes "advisor"
    Then the marker sits on the architect node labelled "unclassified"
    And the pane shows no advisor marker on "main"

  # ---- Main-loop reason over its input space ----

  Scenario Outline: B-95 The main-loop reason follows the checkpoint rules
    Given <setup>
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "<label>"

    Examples:
      | setup                                                                                                                                                   | label                               |
      | nothing was dispatched                                                                                                                                  | unclassified                        |
      | main dispatched docs and docs reported                                                                                                                  | unclassified                        |
      | main dispatched Explore and Explore reported                                                                                                            | unclassified                        |
      | main dispatched a top-level coder and it reported                                                                                                       | before-done checkpoint (inferred)   |
      | main dispatched architect and it reported "STATUS: DESIGN"                                                                                              | before-done checkpoint (inferred)   |
      | main dispatched architect and it is still running                                                                                                       | unclassified                        |
      | architect reported "STATUS: DESIGN\nBLOCKED: S1" and nothing else ran                                                                                   | before-done checkpoint (inferred)   |
      | coding-lead reported "BLOCKED: S3" and main has not spawned since                                                                                       | blocked-slice checkpoint (inferred) |
      | coding-lead reported "BLOCKED: S99" naming no known slice, and main has not spawned since                                                               | blocked-slice checkpoint (inferred) |
      | test-lead reported "TEST-STATUS: BLOCKED\nBLOCKED: T2" and main has not spawned since                                                                   | blocked-slice checkpoint (inferred) |
      | coding-lead reported "BLOCKED: S3" while another top-level agent still runs, and main has not spawned since                                             | blocked-slice checkpoint (inferred) |
      | coding-lead reported "BLOCKED: S3" only inside a fenced block                                                                                           | before-done checkpoint (inferred)   |
      | coding-lead reported "BLOCKED: S3", then main spawned architect, which is running                                                                       | unclassified                        |
      | coding-lead reported "BLOCKED: S3", then main spawned architect, which reported                                                                         | before-done checkpoint (inferred)   |
      | coding-lead reported "BLOCKED: S3", then main resumed coding-lead "cl-1", which is running                                                              | unclassified                        |
      | main spawned test-lead "tl-1" and coding-lead "cl-1", coding-lead reported "BLOCKED: S3", then test-lead reported "TEST-STATUS: READY"                  | blocked-slice checkpoint (inferred) |
      | main dispatched coding-lead and it reported failed with empty text                                                                                      | before-done checkpoint (inferred)   |
      | coding-lead "cl-1" reported "BLOCKED: S3", then "cl-1" reported again "Summary\nAll slices done", and main has not spawned since                        | before-done checkpoint (inferred)   |
      | main spawned test-lead "tl-1" and coding-lead "cl-1", coding-lead reported "BLOCKED: S3", then main spawned architect, which reported, then test-lead reported "TEST-STATUS: READY" | before-done checkpoint (inferred)   |
      | main spawned test-lead "tl-1" and coding-lead "cl-1", test-lead reported "TEST-STATUS: BLOCKED\nBLOCKED: T2", then coding-lead reported "BLOCKED: S3", then test-lead reported again "TEST-STATUS: READY" | blocked-slice checkpoint (inferred) |

  # ---- Loop attribution ----

  Scenario: B-96 An advisor call in a lead's loop is unclassified even when the blocked-slice conditions hold for main
    Given main spawned coding-lead "cl-1" and test-lead "tl-1"
    And coding-lead's report contained "BLOCKED: S3"
    And main has not spawned since
    When a step with agentId "tl-1" includes "advisor"
    Then the test-lead role node shows "advisor · unclassified"
    And the pane shows no advisor marker on "main"

  Scenario: B-97 An advisor call in a specialist's loop marks its attempt
    Given coding-lead "cl-1" spawned a coder with description "S3: parse" and agentId "c-1"
    When a step with agentId "c-1" includes "advisor"
    Then attempt "c-1" under slice "S3" shows "advisor · unclassified"

  Scenario: B-104 An advisor call in a loop with no pipeline node gets its own line
    Given main spawned a general-purpose agent "gp-1"
    When a step with agentId "gp-1" includes "advisor"
    And a step with agentId "ghost" that no event named includes "advisor"
    Then the pane shows "advisor · agent general-purpose · unclassified"
    And the pane shows "advisor · agent ghost · unclassified"
    When "gp-1" reports and its card expires after the finished TTL
    Then the pane shows "advisor · agent gp-1 · unclassified"

  Scenario: B-194 An advisor call in a docs loop shows on the docs role and draws the pipeline section
    Given main dispatched docs "d-1" and it reported
    And no architect, lead, plan or slice exists
    When a step with agentId "d-1" includes "advisor"
    Then the pipeline section is drawn
    And the docs role node shows "advisor · unclassified"
    And the pane shows no advisor marker on "main"

  # ---- Entry shapes ----

  Scenario: B-98 An advisor entry without endedAt still marks, flagged as having no result
    Given coding-lead's report contained "BLOCKED: S3"
    And main has not spawned since
    When a main-loop step's serverToolUses includes an "advisor" entry with no endedAt
    Then the advisor marker on "main" reads "advisor · blocked-slice checkpoint (inferred) · no result"

  Scenario: B-99 Two advisor entries in one step make two markers
    Given main dispatched coding-lead and all work is finished
    When one main-loop step's serverToolUses includes "advisor" entries "adv-1" and "adv-2"
    Then the advisor marker on "main" reads "advisor x2 · before-done checkpoint (inferred)"

  Scenario Outline: B-100 A server tool use id is counted once per loop
    When <steps>
    Then <result>

    Examples:
      | steps                                                                                   | result                                                                                                  |
      | two main-loop steps both carry an "advisor" entry with id "adv-1"                       | the advisor marker on "main" reads "advisor · unclassified"                                             |
      | main spawned architect "arch-1", then a main-loop step and a step with agentId "arch-1" both carry an "advisor" entry with id "adv-1" | the marker on "main" reads "advisor · unclassified" and the architect role node shows "advisor · unclassified" |

  Scenario: B-195 A later copy of an advisor entry fills in its endedAt
    When a main-loop step carries an "advisor" entry "adv-1" with no endedAt
    And coding-lead then reported "BLOCKED: S3" and main has not spawned since
    And a later main-loop step carries "adv-1" again with endedAt set
    Then the advisor marker on "main" reads "advisor · unclassified"
    And it carries no " · no result"

  Scenario: B-145 The marker list keeps the newest 200 calls, across all loops
    When 201 main-loop steps each carry one "advisor" entry, with ids "adv-1" to "adv-201"
    Then the advisor marker on "main" reads "advisor x200 · unclassified"
    And a further step carrying "adv-1" again adds a marker, because "adv-1" was dropped as the oldest
    Given a fresh session
    When 200 main-loop steps carry ids "adv-1" to "adv-200"
    And a step with agentId "ghost" carries "adv-g"
    Then the advisor marker on "main" reads "advisor x199 · unclassified"
    And the pane shows "advisor · agent ghost · unclassified"

  Scenario Outline: B-101 No advisor entry means no marker
    When a main-loop step's result has <serverToolUses>
    Then the pane shows no advisor marker anywhere

    Examples:
      | serverToolUses               |
      | no serverToolUses field      |
      | an empty serverToolUses list |
      | one entry named "web_search" |
      | one entry named "Advisor"    |

  # ---- Pass-through ----

  Scenario: B-102 The viewer never alters a step
    When any turn.step passes through the mod, with or without advisor entries
    Then every chunk the caller receives equals the chunk from beneath, in order
    And the result the caller receives equals the result from beneath

  Scenario Outline: B-118 The viewer never alters a prompt, a refused swap, or a session start
    When <event> passes through the mod
    Then the result the caller receives equals the result from beneath

    Examples:
      | event                                                |
      | a person prompt                                      |
      | a prompt that a hook beneath drops                   |
      | a session.load that a hook beneath answers with skip |
      | a classic.SessionStart with source "clear"           |

  # ---- Identity ----

  Scenario Outline: B-103 A main loop that is not boss gets no inferred reason
    Given the session's agent type is <type>
    And coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"

    Examples:
      | type       |
      | "reviewer" |
      | unset      |

  # ---- Dispatch identity ----

  Scenario: B-193 A fork is not a main dispatch
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When main forks: an agent.spawn with fork true, subagentType "fork", and no parentAgentId
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  # ---- Request and session boundaries ----

  Scenario Outline: B-108 A person prompt after finished work starts a request with nothing dispatched
    Given main dispatched architect and it reported
    When the person submits a prompt with origin <origin> and the result beneath is <result>
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"

    Examples:
      | origin     | result                              |
      | "composer" | { text }                            |
      | "bridge"   | { text }                            |
      | "sdk"      | { text }                            |
      | "composer" | { text, drop: undefined }           |

  Scenario: B-109 A lead still running from an earlier request is unfinished, and its dispatch carries over
    Given main dispatched coding-lead "cl-1", which is still running
    When the person submits a prompt
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"
    When coding-lead "cl-1" reports "Summary\nAll slices done"
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" reads "advisor x2 · before-done checkpoint (inferred)"

  Scenario: B-110 A person prompt does not clear the blocked-slice condition
    Given coding-lead's report contained "BLOCKED: S3"
    When the person submits a prompt
    And main has not spawned since the report
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  Scenario Outline: B-111 A submission that is not a person prompt starts no request
    Given main dispatched architect and it reported
    When <submission> is submitted
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "before-done checkpoint (inferred)"

    Examples:
      | submission                                             |
      | a prompt with origin "task-notification"               |
      | a prompt with origin "peer"                            |
      | a prompt with origin "peer-send-message"               |
      | a prompt with origin "scheduled-trigger"               |
      | the slash command "/agentflow-kenobi"                  |
      | a prompt marked isMeta                                 |
      | a person prompt typed into a running turn (turnId set) |
      | a person prompt that a hook beneath drops              |

  Scenario Outline: B-112 A conversation swap announced by classic.SessionStart resets the main loop's advisor state
    Given main spawned coding-lead "cl-1" and architect "arch-1"
    And coding-lead's report contained "BLOCKED: S3"
    And a main-loop step included "advisor"
    And a step with agentId "arch-1" included "advisor" with the same id
    When a classic.SessionStart arrives with source <source>
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" reads "advisor · unclassified"
    And the architect role node still shows "advisor · unclassified"

    Examples:
      | source   |
      | "clear"  |
      | "resume" |
      | "fork"   |

  Scenario Outline: B-120 The registered session.load hook resets the advisor state on every bound swap
    Given the hook register() registers for "session.load"
    And an advisor state with lastLeadReport blocked, mainDispatched ["coding-lead"], one marker on "main" and one marker on "arch-1"
    When that hook runs with event <event> and a next that resolves <result>
    Then it returns the very object next resolved
    And the advisor state afterwards is <after>

    Examples:
      | declared meaning of the event shape | event                                  | result              | after                                                                                           |
      | clear                               | { messages: [] }                       | { id: "s2" }        | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | resume                              | { id: "s-old" }                        | { id: "s-old" }     | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | branch                              | { messages: [one kept row] }           | { id: "s3" }        | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | id and messages (declared rewind)   | { id: "s1", messages: [one kept row] } | { id: "s1" }        | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | vetoed                              | { messages: [] }                       | { skip: "on hold" } | unchanged                                                                                       |

  Scenario Outline: B-119 Only a bound session.load result counts as a swap
    When the session.load hook's result from beneath is <result>
    Then swapBound answers <bound>

    Examples:
      | result                        | bound |
      | { id: "s2" }                  | true  |
      | { id: "s2", skip: undefined } | true  |
      | { skip: "on hold" }           | false |
      | { id: "" }                    | false |
      | { id: 7 }                     | false |
      | {}                            | false |
      | null                          | false |

  Scenario: B-113 A dispatch after a swap counts toward the before-done checkpoint
    Given a classic.SessionStart arrived with source "clear"
    And main dispatched architect and it reported
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" reads "advisor · before-done checkpoint (inferred)"

  Scenario: B-114 A compaction resets nothing
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When a classic.SessionStart arrives with source "compact"
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  Scenario: B-115 A hot reload keeps all advisor state
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    And a step with agentId of coding-lead "cl-1" included "advisor"
    When session.start fires again, as on a hot reload, with $.state kept
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"
    And the coding-lead role node still shows "advisor · unclassified"

  Scenario: B-116 A new session starts with no advisor state
    Given a new session with empty $.state
    Then the pane shows no advisor marker anywhere
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"

  Scenario: B-117 A swap that does not happen resets nothing
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When a session.load is answered with skip beneath the mod
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  # ---- State shape and lifetime ----

  Scenario Outline: B-105 The mod reads and repairs its advisor key at session start
    Given <prior state>
    When the session starts
    Then during session start the mod writes the "advisor" key
    And the value written has markers [], mainSpawnSeq 0, requestSeq 0, mainDispatched [] and no lastLeadReport
    When a main-loop step includes "advisor"
    Then nothing has failed
    And the pane shows exactly one advisor marker on "main"

    Examples:
      | prior state                                                                                                                      |
      | the "advisor" key was never written                                                                                              |
      | reads of the "advisor" key answer { markers: "x", mainSpawnSeq: "y" } at the version from beneath, until the mod first writes it |
      | reads of the "advisor" key answer 42 at the version from beneath, until the mod first writes it                                  |

  Scenario Outline: B-144 ensureAdvisor keeps a valid state and repairs a broken one
    When ensureAdvisor is given <input>
    Then it returns <output>

    Examples:
      | input                                                                                                      | output                                  |
      | a valid state with 2 markers, requestSeq 3, mainSpawnSeq 4, mainDispatched ["architect"], a lastLeadReport | a value deep-equal to the input         |
      | undefined                                                                                                  | the empty state                         |
      | 42                                                                                                         | the empty state                         |
      | { markers: "x", mainSpawnSeq: "y" }                                                                        | the empty state                         |
      | a valid state whose markers hold one valid record and one with no id                                       | the state with only the valid marker    |
      | a valid state whose marker has reason "maybe"                                                              | the state with that marker removed      |
      | a valid state whose lastLeadReport has subagentType "architect"                                            | the state with no lastLeadReport        |
      | a valid state whose mainDispatched is ["coder", 5, null]                                                   | the state with mainDispatched ["coder"] |
      | a valid state with 250 valid markers                                                                       | the state with the newest 200 markers   |

  Scenario: B-106 A marker outlives its agent's card
    Given a step with agentId "arch-1" included "advisor"
    And architect "arch-1" reported
    When its card expires after the finished TTL
    Then the architect role node still shows "advisor · unclassified"

  # ---- Color ----

  Scenario Outline: B-107 The advisor marker color differs from every role color the pane draws
    Given the role colors drawn in this render are <drawn>
    When an advisor marker is drawn
    Then its color is <marker>
    And <marker> is not among the drawn role colors

    Examples:
      | drawn                                                                 | marker                    |
      | subtle (Boss, no color line), blue, green, cyan, pink, orange, yellow | purple_FOR_SUBAGENTS_ONLY |
      | subtle only                                                           | purple_FOR_SUBAGENTS_ONLY |
      | subtle, purple (a project agent colored purple), blue                 | pink_FOR_SUBAGENTS_ONLY   |
      | all eight palette keys and subtle                                     | warning                   |
```

### Part 2. Technical specification

#### 2.1 Files

| File | State at HEAD | Revision 5 change |
|---|---|---|
| `agents/boss.md` | No `color:` line (1-8). | None. |
| `mods/flow-viewer/types/index.d.ts` | `advisor: AdvisorState` (110); `AdvisorReason`, `AdvisorMarker`, `AdvisorState` (116-135). | None. |
| `mods/flow-viewer/hooks/advisor.ts` | Built. | `recordLeadReport`, `isPersonPrompt`, `addMarkers`. |
| `mods/flow-viewer/hooks/register.tsx` | Built. | Fork guard around `recordMainSpawn` in the `agent.spawn` handler. |
| `mods/flow-viewer/hooks/pipeline.ts` | Exports `ACTIVE_STATUSES`, `parseUnfencedBlockedLines`, `findRoleByAgentId`. | None. Section 5 is reported, not designed. |
| `mods/flow-viewer/hooks/advisor-*.test.tsx` | 3 files. | Stale headers; B-95 row 16 label; the new and changed rows (2.8). |

#### 2.2 Types (unchanged; types/index.d.ts:116-135)

```ts
export type AdvisorReason = 'blocked-slice checkpoint (inferred)' | 'before-done checkpoint (inferred)' | 'unclassified'
export type AdvisorMarker = { id: string; loop: string; turnId: string; stepIndex: number; requestSeq: number; reason: AdvisorReason; startedAt?: number; endedAt?: number }
export type AdvisorState = {
  markers: AdvisorMarker[]   // insertion order; newest 200 across all loops
  requestSeq: number         // +1 at each person prompt and each conversation swap
  mainSpawnSeq: number       // +1 at each main dispatch (resumes included, forks excluded); never reset
  mainDispatched: string[]   // distinct subagentType values of main dispatches in the open request span
  lastLeadReport?: { agentId: string; subagentType: 'coding-lead' | 'test-lead'; blocked: boolean; mainSpawnSeq: number }
}
```

#### 2.3 `hooks/advisor.ts`, function by function

- `MARKER_CAP = 200`. `emptyAdvisor`.
- `ensureAdvisor`, with `readMarker`. Behaviour is B-144. A valid state comes back deep-equal.
- `recordMainSpawn`: `mainSpawnSeq + 1`; adds the type to `mainDispatched` once.
- **`recordLeadReport`. CHANGE (O-A).** Replace the body with:
  ```ts
  const blocked = parseUnfencedBlockedLines(report.text).length > 0
  const held = s.lastLeadReport
  if (held && held.blocked && held.mainSpawnSeq === s.mainSpawnSeq && held.agentId !== report.agentId && !blocked) return s
  return { ...s, lastLeadReport: { agentId: report.agentId, subagentType: report.subagentType, blocked, mainSpawnSeq: s.mainSpawnSeq } }
  ```
  - The `held.mainSpawnSeq === s.mainSpawnSeq` clause keeps the state tidy. `classifyAdvisor` already refuses a stale held report, so the clause is not visible on the pane.
  - "A new dispatch starts" means a main dispatch, which bumps `mainSpawnSeq` (forks excluded).
  - "The same lead" means the same `agentId`. A resumed lead keeps its id, but a resume is itself a dispatch.
- **`isPersonPrompt`. CHANGE.** The `drop` check becomes `if (isRecord(result) && result.drop !== undefined) return false`. Basis: index.d.ts:14343 (`drop?: undefined`) and 14353 (`drop: string`).
- `startRequest`: `requestSeq + 1`; clears `mainDispatched` only when all work is finished.
- `swapBound`: matches index.d.ts:17592-17604.
- `resetConversation`:
  - `requestSeq + 1`;
  - `mainDispatched = []`;
  - deletes `lastLeadReport`;
  - removes markers whose loop is `main`;
  - keeps `mainSpawnSeq` and every other loop's markers.
- `advisorUses`: entries whose `name` is exactly `advisor`.
- `allFinished`: its three clauses (open main agents, active attempts, running roles).
- `classifyAdvisor`:
  1. A loop other than `main`, or a main loop that is not boss, gives unclassified.
  2. **Blocked-slice first**, per boss.md:124.
  3. Then before-done, per boss.md:125: all work is finished and `mainDispatched` includes one of architect, test-lead, coding-lead or coder.
  4. Otherwise unclassified.
- **`addMarkers`. CHANGE (B-195).**
  - The key stays `loop + '\u0000' + id` (settled, B-100 and B-112).
  - On a seen key, `continue` is replaced by: if the held marker has no `endedAt` and the incoming one has one, set `endedAt` on the held marker in place. Keep its reason, `turnId`, `stepIndex`, `requestSeq` and position.
  - This holds whether the held copy was stored earlier or earlier in the same batch.
  - Then append the unseen markers and keep the newest 200.
- `markerText`:
  - one marker: `advisor · <reason>`;
  - more: `advisor x<k> · <latest reason>`;
  - either form gets ` · no result` when the latest marker has no `endedAt`.
- `advisorColor`: the first free `<c>_FOR_SUBAGENTS_ONLY` in the order of `COLOR_ORDER`, else `warning`.

#### 2.4 Hook integration (`register.tsx`)

1. **Atom** `advisor`. **Shared reset helper** `resetAdvisorConversation`.
2. **`session.start`**: `update($, advisor, s => ensureAdvisor(s))`, before `return next(e)`. It never resets: it fires on every reload (index.d.ts:6758-6760), and `$.state` survives a reload (4916-4918).
3. **`classic.SessionStart`**: calls the reset helper for sources `clear`, `resume` and `fork` (sources at index.d.ts:18352). `compact` and `startup` reset nothing.
4. **`turn.step`**, the advisor hook:
   - an async generator, `yield* next(e)`;
   - `loop = e.agentId ?? 'main'` (index.d.ts:22077-22085);
   - one reason per step; markers built; `addMarkers`; invalidate.
   - The effort `turn.step` hook is separate.
5. **`prompt.submit`**.
6. **`session.load`**. It is needed because `classic.SessionStart` has no source for a rewind (index.d.ts:18352, 17563-17571, 6830-6837).
7. **`agent.spawn`**. **CHANGE.** Inside the top-level condition, keep the `bossAgents` add. Call `recordMainSpawn` only when `e.fork !== true && str(e.subagentType) !== 'fork'`.
   - Both checks are declared: `fork` at index.d.ts:689, and the type `fork` at 615-616 and 648.
   - The type check also covers a kit that does not set `fork`.
   - A fork still enters `bossAgents`; see O-B.
8. **`agent.report`**:
   - removes the agent from `bossAgents` first;
   - detects a lead report and calls `recordLeadReport`;
   - returns `result`.

#### 2.5 Drawing (the `ui.render` Pane handler and `renderPipeline`, in `register.tsx`)

- **Main markers:** `<Box key="advisor-main">` after the Boss card.
- **Pipeline markers:** markers whose loop is a role or an attempt, passed to `renderPipeline`.
  - The section draws when graph data exists or a role carries a marker (the early return in `renderPipeline`; B-194).
  - Role line: `renderRole` in `renderPipeline`. A completed role with a marker stays shown (`roleShown` in `pipeline.ts`).
  - Attempt row: the attempt rows inside `renderRole`.
- **Other loops:** one line per loop: `advisor · agent <name> · <reason>`. The name comes from the node in `agentNodes`, or the raw loop id once the node has gone (B-104).
- **Color:** `advisorColor` over `[rootType, ...node types]`, mapped through `colors`, with `subtle` as the fallback.

#### 2.6 Invariants

- Every hook calls `next(e)` once and returns its result unchanged.
- No marker exists without an entry named exactly `advisor`.
- The advisor work writes no `$.store` and uses no `lasts`.
- Every advisor write is wrapped in a `try {} catch {}` (seven sites, listed in section 2, M6). A failure leaves the event's pass-through intact.

#### 2.7 Reset table

| Boundary | Signal | `mainDispatched` | `lastLeadReport` | `mainSpawnSeq` | main markers | other markers | Scenarios |
|---|---|---|---|---|---|---|---|
| Person prompt, all work finished | `prompt.submit` | cleared | kept | kept | kept | kept | B-108 |
| Person prompt, work open | same | carried | kept | kept | kept | kept | B-109, B-110 |
| Main dispatch (resume included) | `agent.spawn` handler in register.tsx | +type | a held BLOCKED report goes stale | +1 | kept | kept | B-95 |
| Fork | `agent.spawn` with `fork` (index.d.ts:689) | kept | kept | kept | kept | kept | B-193 |
| Lead report | `agent.report` | kept | per the O-A rule | kept | kept | kept | B-95 rows 16, 18-20 |
| Bound `session.load` | index.d.ts:6830-6837, 17563-17604 | cleared | cleared | kept | cleared | kept | B-119, B-120; Part 5 |
| `classic.SessionStart` `clear`, `resume`, `fork` | index.d.ts:18352; `/clear` raises no `session.start` (17334-17335) | cleared | cleared | kept | cleared | kept | B-112, B-113 |
| Swap answered `skip` | index.d.ts:17598-17604 | kept | kept | kept | kept | kept | B-117, B-118, B-120 |
| Compaction | source `compact` | kept | kept | kept | kept | kept | B-114 |
| Hot reload | `session.start` again (6758-6760) | kept | kept | kept | kept | kept | B-115, B-144 |
| New session | `session.start` once per process (6755-6756) | empty | empty | 0 | none | none | B-105, B-116 |

#### 2.8 Tests and commands

**Code changes, one coding slice:**
- `recordLeadReport`, `isPersonPrompt` and `addMarkers` in advisor.ts.
- The fork guard in the `agent.spawn` handler in register.tsx.

**Test changes:**
- **Stale headers:** advisor-markers.test.tsx:5; advisor-params.test.tsx:10; advisor-units.test.tsx:3-7. The units file's lines 13-15 already describe the built state.
- **B-95:**
  - row 16 label: advisor-params.test.tsx:273, from `BEFORE_DONE` to `BLOCKED_SLICE`;
  - rows 18-20: add to `B95_ROWS` (210-280).
- **B-100 row 2, B-104 expiry step, B-145 second part:** next to advisor-markers.test.tsx:311-320, 275-287 and 322-341. B-104 can reuse `mock.clock` as B-106 does (377-395).
- **B-108 rows 2-4:** row 1 is advisor-markers.test.tsx:397-409.
- **B-120 row 4:** relabel only (advisor-params.test.tsx:643).
- **B-193, B-194, B-195:** new. B-193 drives `$.agent.spawn({ ..., subagentType: 'fork', fork: true })`. Whether the kit passes `fork` through is NOT VERIFIED; the `subagentType` guard covers it either way.

**Commands**, from the repository root (flow-viewer-plan-2026-12-06.md:241-243):
1. `claude plugin validate mods/flow-viewer`
2. `node mods/flow-viewer/node_modules/typescript/bin/tsc -p mods/flow-viewer`
3. `claude plugin test mods/flow-viewer`

### Part 3. Live check (unchanged from revision 4 Part 5, plus three items)

Steps 1 to 10 of revision 4 Part 5 stand. That covers:
- the sync script;
- `claude --agent boss --advisor opus`;
- a three-phase request;
- the role markers;
- an optional BLOCKED run;
- `/clear`, `/resume`, `/branch`, `/rewind`;
- a run with no advisor (R4);
- notes on "no result" markers, the entry name, and hook failures.

Add:

11. Run `/btw` and `/subtask` while a BLOCKED report is held. Record whether the next Boss marker still reads "blocked-slice checkpoint (inferred)" (B-193 live).
12. Record how many `agent.report` events one lead run raises, and whether a resumed or receipt path raises a second clean one (S2).
13. Leave a lead resting as `idle` or `waiting`. Record whether a later Boss advisor call stays "unclassified" (section 5).

### Known live problem

A lead that the engine still lists as `idle` or `waiting`, and that has not reported, stays `running` in the pipeline. `allFinished` then returns false, and the before-done marker stays silent. The cause has three paths, one for each `allFinished` clause:

- **Roles (the running-roles clause of `allFinished` in `advisor.ts`).**
  - `mapRoleListedStatus` in `pipeline.ts` maps everything except completed, failed and stopped to `running`.
  - Pass 1 changes a role's status only when the mapped value is not `running` (Pass 1 of `reconcileGraphWithList` in `pipeline.ts`).
  - Pass 2b of `reconcileGraphWithList` (commit e255b57) stops only roles whose latest agent is absent from the listing.
- **Attempts (the active-attempts clause of `allFinished` in `advisor.ts`).**
  - `ACTIVE_STATUSES` includes `idle` and `waiting` (in `pipeline.ts`).
  - `mapListedStatus` in `pipeline.ts` keeps them, and Pass 3 of `reconcileGraphWithList` writes them back.
- **Top-level dispatches (the open-main-agents clause of `allFinished` in `advisor.ts`).**
  - `ACTIVE_AGENT_STATUSES` includes `waiting` (in `register.tsx`).
  - The `turn.complete` handler in `register.tsx` keeps listed active ids in `bossAgents`, and the `session.start` handler rebuilds the list the same way.
  - A top-level `agent.report` removes its ID immediately. Listing reconciliation removes IDs once the engine stops listing them as active.

A report from the affected agent updates its role or attempt in `recordAgentReport` in `pipeline.ts`. A top-level report also removes that agent from `bossAgents`. Live step 13 checks this behavior with the host's real agent listing.

## 16. Pipeline history rows (B-146 to B-162, B-184 to B-192)

This contract is built (revision 2). The decided defaults are in section 14 (see "Pipeline history" there).

```gherkin
Feature: The pipeline section hides finished rows and settles agents that left the listing

  # Conventions:
  # - "The lead" is coding-lead "cl-1", spawned top-level with name "cl-1" and no TaskCreate,
  #   so its role key is "main|coding-lead#1". Its coders are spawned with parentAgentId "cl-1".
  # - "Hidden" or "has no node X" means the drawn pane tree has no node keyed X.
  # - "The role line" of a role node is its first Text, without the leading spaces.
  # - The agent listing names no agent unless a step says otherwise.
  # - Reconciliation runs only when a step says the session starts again (hot reload)
  #   or a main-loop turn completes (no agentId).

  Scenario: B-146 A completed attempt and its finished slice are hidden
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    When "c-1" reports completed with "done"
    Then the pane has no node "slice-main|coding-lead#1|S1" and no node "attempt-c-1"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-147 A retry after card expiry attaches to its hidden slice
    Given the lead is running, coder "a1" was dispatched as "S3: parse header" and reported completed
    And the finished lifetime has passed, so the card "card-a1" is gone
    When coder "a2" is dispatched as "S3: parse header"
    Then the slice "slice-main|coding-lead#1|S3" reads "slice S3 · retried x2"
    And it shows "#2 coder disp a2 · running"
    And it has no node "attempt-a1"
    And the card "a2" row 1 reads "coder · #2 · running"

  Scenario Outline: B-148 An unfinished attempt stays visible
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    And the agent listing names "cl-1" as running and "c-1" as <listed>
    When the session starts again (hot reload)
    Then the slice "slice-main|coding-lead#1|S1" is shown
    And it shows "#1 coder disp c-1 · <shown>"
    Examples:
      | listed  | shown   |
      | running | running |
      | waiting | waiting |
      | idle    | idle    |
      | pending | running |

  Scenario Outline: B-149 A failed or stopped attempt stays visible under a running lead
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    When "c-1" reports <status> with "error"
    Then the slice reads "slice S1 · <status>"
    And it shows "#1 coder disp c-1 · <status>"
    Examples:
      | status  |
      | failed  |
      | stopped |

  Scenario: B-150 A failed attempt stays beside its running retry
    Given test-lead "tl-1" is running, test-writer "b1" was dispatched as "T1: parse" and reported failed
    When test-writer "b2" is dispatched as "T1: parse"
    Then the slice "slice-main|test-lead#1|T1" reads "retried x2"
    And it shows "#1 test-writer disp b1 · failed" and "#2 test-writer disp b2 · running"

  Scenario: B-151 A slice whose retry completed hides with its failed attempt, and a later retry still numbers on
    Given the lead is running, coder "a1" on "S3: parse" reported failed and coder "a2" on "S3: parse" reported completed
    Then the pane has no node "slice-main|coding-lead#1|S3"
    When coder "a3" is dispatched as "S3: parse"
    Then the slice shows "#3 coder disp a3 · running" and "#1 coder disp a1 · failed"
    And it has no node "attempt-a2"

  Scenario: B-152 A blocked slice shows its line and every attempt
    Given the lead is running, coder "a1" on "S3: parse" reported completed and coder "a2" on "S3: parse" reported completed
    When the lead reports completed with "Summary\nBLOCKED: S3 - failed twice"
    Then the slice "slice-main|coding-lead#1|S3" reads "slice S3 · BLOCKED"
    And it shows "#1 coder disp a1 · superseded" and "#2 coder disp a2 · completed"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-153 When a lead completes, its slices hide unless they are blocked
    Given the lead is running with coder "c-3" on "S3: a" failed, "c-4" on "S4: b" completed and "c-5" on "S5: c" failed
    When the lead reports completed with "BLOCKED: S3"
    Then "slice-main|coding-lead#1|S3" reads "slice S3 · BLOCKED" and shows "#1 coder disp c-3 · failed"
    And the pane has no node "slice-main|coding-lead#1|S4" and no node "slice-main|coding-lead#1|S5"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-154 An attempt still running keeps its slice and its role visible after its lead completes
    Given the lead is running and coder "c-6" on "S6: d" has not reported
    When the lead reports completed with "Summary"
    Then the slice "slice-main|coding-lead#1|S6" is shown with "#1 coder disp c-6 · running"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-155 A completed lead with an unmatched BLOCKED line stays visible while its finished slices hide
    Given the lead's only coder "c-1" on "S1: work" reported completed
    When the lead reports completed with "BLOCKED: S99"
    Then "role-main|coding-lead#1" is shown with "BLOCKED (unmatched): S99"
    And the pane has no node "slice-main|coding-lead#1|S1"

  Scenario Outline: B-156 An unfinished attempt whose agent left the listing is stopped when the graph is reconciled
    Given the lead is running and coder "c-1" was dispatched as "S1: work" and never reported
    And the agent listing names "cl-1" as running and does not name "c-1"
    When <trigger>
    Then the slice reads "slice S1 · stopped"
    And it shows "#1 coder disp c-1 · stopped"
    Examples:
      | trigger                                  |
      | the session starts again (hot reload)    |
      | a main-loop turn completes (no agentId)  |

  Scenario: B-157 An attempt the listing still names as running is not stopped
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    And the agent listing names "cl-1" and "c-1" as running
    When a main-loop turn completes
    Then the slice shows "#1 coder disp c-1 · running"

  Scenario: B-158 An attempt stopped by reconciliation hides once its lead completes
    Given B-156 left "c-1" as "stopped" under a running lead
    When the lead reports completed with "Summary"
    Then the pane has no node "slice-main|coding-lead#1|S1"
    And the pane has no node "role-main|coding-lead#1"

  Scenario: B-159 A late report overrides the stopped status from reconciliation
    Given B-156 left "c-1" as "stopped" under a running lead
    When "c-1" reports completed with "SLICE: S1\ndone"
    Then the pane has no node "slice-main|coding-lead#1|S1"
    When coder "c-2" is dispatched as "S1: work"
    Then the slice shows "#2 coder disp c-2 · running" and has no node "attempt-c-1"

  Scenario Outline: B-160 attemptShown decides an attempt row from its status, its slice and its marker
    Given an attempt with status <status> in a slice whose blocked flag is <blocked>
    And the set of marked loops <marked> the attempt's agentId
    When attemptShown is evaluated
    Then it answers <shown>
    Examples:
      | status     | blocked | marked           | shown |
      | running    | false   | does not contain | true  |
      | waiting    | false   | does not contain | true  |
      | idle       | false   | does not contain | true  |
      | failed     | false   | does not contain | true  |
      | stopped    | false   | does not contain | true  |
      | completed  | false   | does not contain | false |
      | superseded | false   | does not contain | false |
      | completed  | true    | does not contain | true  |
      | superseded | true    | does not contain | true  |
      | completed  | false   | contains         | true  |
      | superseded | false   | contains         | true  |

  Scenario Outline: B-161 sliceShown decides a slice line from its attempts, its blocked flag, its role and markers
    Given a slice with attempts <attempts>, blocked <blocked>, and a role whose status is <role>
    And the marked loops are <marked>
    When sliceShown is evaluated
    Then it answers <shown>
    Examples:
      | attempts              | blocked | role      | marked             | shown |
      | completed             | false   | running   | none               | false |
      | superseded, completed | false   | running   | none               | false |
      | failed, completed     | false   | running   | none               | false |
      | failed                | false   | running   | none               | true  |
      | stopped               | false   | running   | none               | true  |
      | failed, running       | false   | running   | none               | true  |
      | failed                | false   | completed | none               | false |
      | running               | false   | completed | none               | true  |
      | completed             | true    | completed | none               | true  |
      | failed                | false   | stopped   | none               | true  |
      | (no attempt records)  | false   | running   | none               | true  |
      | completed             | false   | running   | the completed one  | true  |
      | failed, completed     | false   | completed | the failed one     | true  |
      | completed             | false   | stopped   | none               | false |
      | stopped               | false   | stopped   | none               | true  |

  Scenario: B-162 An advisor marker keeps a completed attempt row visible
    Given the lead is running and coder "c-1" was dispatched as "S3: parse"
    And a step in the loop of "c-1" lists an "advisor" server tool use
    When "c-1" reports completed with "done"
    Then the slice "slice-main|coding-lead#1|S3" is shown
    And "attempt-c-1" shows "· completed" and "advisor · unclassified"

  Scenario Outline: B-184 A completed role line hides when nothing under it is shown
    Given <setup>
    Then the pane has no node "<role node>"
    Examples:
      | setup                                                                                                             | role node               |
      | architect "arch-1" reported completed with "STATUS: DESIGN\nthe contract"                                           | role-main|architect     |
      | the lead's only coder "c-1" on "S1: work" reported completed, then the lead reported completed with "Summary"       | role-main|coding-lead#1 |
      | test-lead "tl-1" ran test-writer "w1" on "T1: parse", which reported completed, then "tl-1" reported completed with "TEST-STATUS: READY" | role-main|test-lead#1 |

  Scenario Outline: B-185 roleShown decides a role line
    Given a role with status <status>, unmatched BLOCKED <unmatched>, first-line status <statusText>
    And <marker> of its agentIds is a marked loop
    And <slice> of its slices answers sliceShown true
    When roleShown is evaluated
    Then it answers <shown>
    Examples:
      | status    | unmatched | statusText                | marker | slice | shown |
      | running   | none      | none                      | none   | none  | true  |
      | failed    | none      | none                      | none   | none  | true  |
      | stopped   | none      | none                      | none   | none  | true  |
      | completed | none      | none                      | none   | none  | false |
      | completed | S99       | none                      | none   | none  | true  |
      | completed | none      | none                      | one    | none  | true  |
      | completed | none      | none                      | none   | one   | true  |
      | completed | none      | STATUS: DESIGN            | none   | none  | false |
      | completed | none      | TEST-STATUS: READY        | none   | none  | false |
      | completed | none      | STATUS: BLOCKED-AMBIGUOUS | none   | none  | true  |
      | completed | none      | TEST-STATUS: GAPS         | none   | none  | true  |
      | completed | none      | TEST-STATUS: BLOCKED      | none   | none  | true  |
    # The last three rows encode open decision O-2's default.

  Scenario Outline: B-186 A role whose agent left the listing without a report is marked stopped
    Given main spawned <type> "<id>" with no TaskCreate, and "<id>" has not reported
    And the agent listing does not name "<id>"
    When <trigger>
    Then the role line of "<role node>" reads '<line>'
    Examples:
      | type        | id     | role node               | trigger                               | line                                    |
      | coding-lead | cl-1   | role-main|coding-lead#1 | the session starts again (hot reload) | coding-lead "cl-1" (no slug) · stopped  |
      | coding-lead | cl-1   | role-main|coding-lead#1 | a main-loop turn completes            | coding-lead "cl-1" (no slug) · stopped  |
      | test-lead   | tl-1   | role-main|test-lead#1   | a main-loop turn completes            | test-lead "tl-1" (no slug) · stopped    |
      | architect   | arch-1 | role-main|architect     | a main-loop turn completes            | architect · stopped                     |
    # The architect row holds under open decision O-1's default.

  Scenario Outline: B-187 A role that reported, or that the listing still names, is not marked stopped by absence
    Given the lead's only coder "c-1" on "S1: work" reported completed
    And <history>
    And the agent listing <listing>
    When a main-loop turn completes
    Then <outcome>
    Examples:
      | history                                    | listing                    | outcome                                                                  |
      | the lead reported completed with "Summary" | names no agent             | the pane has no node "role-main|coding-lead#1"                           |
      | the lead reported failed with "error"      | names no agent             | the role line reads 'coding-lead "cl-1" (no slug) · failed'              |
      | the lead has not reported                  | names "cl-1" as running    | the role line reads 'coding-lead "cl-1" (no slug) · running'             |
      | the lead has not reported                  | names "cl-1" as waiting    | the role line reads 'coding-lead "cl-1" (no slug) · running'             |
      | the lead has not reported                  | names "cl-1" as idle       | the role line reads 'coding-lead "cl-1" (no slug) · running'             |
      | the lead has not reported                  | names "cl-1" as completed  | the pane has no node "role-main|coding-lead#1"                           |
      | the lead has not reported                  | names "cl-1" as killed     | the role line reads 'coding-lead "cl-1" (no slug) · stopped'             |

  Scenario Outline: B-188 A late report or a resume overrides a stopped status set by absence
    Given B-186 row 2 left "role-main|coding-lead#1" as "stopped"
    When <event>
    Then <outcome>
    Examples:
      | event                                   | outcome                                                       |
      | "cl-1" reports completed with "Summary" | the pane has no node "role-main|coding-lead#1"                |
      | "cl-1" reports failed with "error"      | the role line reads 'coding-lead "cl-1" (no slug) · failed'   |
      | main resumes "cl-1"                     | the role line reads 'coding-lead "cl-1" (no slug) · running'  |

  Scenario Outline: B-189 A lead that vanished no longer silences the before-done checkpoint
    Given main is boss
    And main dispatched the lead, and its coder "c-1" on "S1: work" reported completed
    And the lead has not reported, and the agent listing names no agent
    And <reconcile>
    When a main-loop step lists an "advisor" server tool use
    Then the main loop's marker reads "<marker>"
    Examples:
      | reconcile                         | marker                                       |
      | a main-loop turn completes        | advisor · before-done checkpoint (inferred)  |
      | no main-loop turn has completed   | advisor · unclassified                       |

  Scenario Outline: B-190 A plan header hides only when every role under it is hidden
    Given TaskCreate ran with subject 'impl: /r | flow-viewer | coding-lead "cl-1"'
    And <state>
    Then the node "plan-/r|flow-viewer" is <shown>
    Examples:
      | state                                                                                                         | shown     |
      | no coding-lead has been spawned yet                                                                           | shown     |
      | coding-lead "cl-1" is running                                                                                 | shown     |
      | "cl-1" ran coder "c-1" on "S1: work", which reported completed, then "cl-1" reported completed with "Summary" | not shown |
      | "cl-1" ran coder "c-1" on "S3: parse", which reported failed, then "cl-1" reported completed with "BLOCKED: S3" | shown   |

  Scenario: B-191 A slice-mismatch flag does not keep a completed attempt visible
    Given test-lead "tl-1" is running, test-writer "w1" was dispatched as "T-02: parse" and reported failed
    And test-writer "w2" was dispatched as "T-02b: parse fix"
    When "w2" reports completed with "SLICE: T-02 (tw)"
    Then the pane has no node "slice-main|test-lead#1|T-02" and no node "slice-main|test-lead#1|T-02b"
    And the card "w2" row 1 reads "test-writer · #2 · completed"
    And the card "w2" row 2 reads "T-02 · slice mismatch (T-02b) · parse fix"

  Scenario: B-192 Leads without a plan slug follow the same rules
    Given no TaskCreate runs in the session
    And coding-lead "cl-1" ran coder "c-1" on "S1: first", "c-1" reported completed, then "cl-1" reported completed with "Summary"
    And coding-lead "cl-2" is running and coder "c-2" was dispatched under it as "S1: second"
    Then the pane has no node "role-main|coding-lead#1"
    And "role-main|coding-lead#2" contains "(no slug)" and "#1 coder disp c-2 · running"
```

## 17. Model on the cards (B-196 to B-215)

Status: implemented in `46f5b8b`, reviewed and covered by the native suite. Live checks L-M1 through L-M5 remain open in [section 14](#14-open-items).

Decisions (the user approved the revision with its defaults):
- O-M1: agent cards show the resolved model (`AgentInfo.model` from the listing). The user chose this.
- O-M2: keep a family-only tier, such as `haiku`, which merges versions (default).
- O-M3: drop `[1m]`, so a model and its 1M variant get the same name (default).
- O-M4: the model drops before the effort shortens, so B-178 is unchanged (default).
- O-M5: no "model" word before the label, and no dimming before the first request (default).
- O-M6: the Boss card shows the session model even in a session that runs as no agent (default).
- O-M7: a `classic.PostModelSwitch` hook invalidates the pane (default).

Review-added tests beyond the contract:
- B-202: an empty listed model does not overwrite the snapshot (review-added, beyond the contract).
- B-205: a refused `session.model` does not fall back to boss.md (review-added, beyond the contract).
- B-208: the redraw invalidates `ui.render` (review-added, beyond the contract).
- B-210: a negative row with the short effort label (review-added, beyond the contract).
- The Bedrock ARN name row (contract-inferred; review-added, beyond the contract).

```gherkin
Feature: Model on the Flow Viewer cards
  Every card shows the model it runs on, left-aligned on its bottom border,
  shortened by the name rule, and dropped before the effort label shortens.

  Background:
    Given the flow-viewer mod is started
    And the Pipeline flow pane is open

  Scenario: B-196 A card with no known model draws its border as today
    Given agent "a-1" is listed with no "model"
    And "session.model" is refused
    When the pane is drawn
    Then every bottom border equals what the effort contract B-163 to B-183 gives

  Scenario Outline: B-197 The name rule
    Given agent "a-1" is listed with "model" "<raw>" and no effort
    When the pane is drawn with card "a-1" at 40 columns
    Then the card's model label is "<label>"

    Examples:
      | raw                                          | label      |
      | claude-haiku-5-5                             | haiku 5.5  |
      | claude-sonnet-4-5-20250929                   | sonnet 4.5 |
      | us.anthropic.claude-sonnet-4-5-20250929-v1:0 | sonnet 4.5 |
      | claude-sonnet-4-5@20250929                   | sonnet 4.5 |
      | claude-opus-4-6[1m]                          | opus 4.6   |
      | claude-3-5-sonnet-20241022                   | sonnet 3.5 |
      | claude-3-opus-20240229                       | opus 3     |
      | haiku                                        | haiku      |
      | test-model                                   | test-model |
      | (empty)                                      | (none)     |
      | Résumé-model                                 | (none)     |
      | (65 printable characters)                    | (none)     |

  Scenario: B-198 A subagent card shows its listed model on the left
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5" and "lastRequest" effort "high"
    When the pane is drawn with card "a-1" at 37 columns
    Then its bottom border is 37 columns wide
    And it starts with "╰─ sonnet 5.5 ─"
    And it ends with " effort high ─╯"

  Scenario: B-199 The model shows before the first request and is not dimmed
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5" and no "lastRequest"
    When the pane is drawn
    Then its bottom border starts with "╰─ sonnet 5.5 ─"
    And the model label is not dimmed

  Scenario: B-200 The listing's model is shown, not the answered or spawned one
    Given the spawn answered model "test-model"
    And agent "a-1" is listed with "model" "claude-sonnet-5-5" and "lastRequest" model "test-model"
    When the pane is drawn
    Then the pane contains "sonnet 5.5" and does not contain "test-model"

  Scenario: B-201 The live listing wins over the snapshot
    Given card "a-1" holds a snapshot of model "claude-opus-5-5"
    And agent "a-1" is now listed with "model" "claude-sonnet-5-5"
    When the pane is drawn
    Then its bottom border contains "sonnet 5.5" and not "opus"

  Scenario: B-202 A finished agent keeps its model after it leaves the listing
    Given agent "a-1" was listed with "model" "claude-sonnet-5-5"
    When "a-1" reports "completed" and leaves the listing
    And the pane is drawn before card "a-1" expires
    Then its bottom border starts with "╰─ sonnet 5.5 ─"

  Scenario: B-203 A rebuild restores each card's model
    Given the listing holds "a-1" with "model" "claude-haiku-5-5"
    And the mod's card state is empty
    When the session starts and the pane is drawn
    Then card "a-1"'s bottom border starts with "╰─ haiku 5.5 ─"

  Scenario: B-204 The Boss card shows the main loop's model from the session
    Given "session.model" answers "claude-haiku-5-5"
    When the pane is drawn
    Then the Boss card's bottom border starts with "╰─ haiku 5.5 ─"

  Scenario: B-205 The Boss card never reads the model from an agent file
    Given the session runs as agent "boss"
    And "boss.md" has "model: claude-opus-5-5"
    And "session.model" answers "claude-haiku-5-5"
    When the pane is drawn
    Then the Boss card shows "haiku 5.5" and no "opus"

  Scenario: B-206 A session that runs as no agent still shows the session model
    Given the session runs as no agent
    And "session.model" answers "claude-sonnet-5-5"
    When the pane is drawn
    Then the Boss card's bottom border starts with "╰─ sonnet 5.5 ─"

  Scenario: B-207 Model steps do not change the Boss card's model
    Given "session.model" answers "claude-haiku-5-5"
    When a main-loop step runs with model "claude-opus-5-5"
    And a step in loop "a-1" runs with model "claude-opus-5-5"
    And the pane is drawn
    Then the Boss card shows "haiku 5.5"

  Scenario: B-208 A model switch redraws the pane
    Given "session.model" answers "claude-haiku-5-5"
    When "session.model" starts answering "claude-sonnet-5-5"
    And a "classic.PostModelSwitch" event fires
    Then the pane is invalidated
    And the next draw's Boss card shows "sonnet 5.5"

  Scenario Outline: B-209 The model drops before the effort shortens
    Given agent "a-1" is listed as <listing>
    When the pane is drawn with card "a-1" at <width> columns
    Then its bottom border is exactly <width> columns wide
    And it starts with "<head>"
    And it ends with "<tail>"

    Examples:
      | listing                          | width | head             | tail                |
      | sonnet-5-5, effort high          | 30    | ╰─ sonnet 5.5 ─  |  effort high ─╯     |
      | sonnet-5-5, effort high          | 29    | ╰─ sonnet ─      |  effort high ─╯     |
      | sonnet-5-5, effort high          | 26    | ╰─ sonnet ─      |  effort high ─╯     |
      | sonnet-5-5, effort high          | 25    | ╰──              |  effort high ─╯     |
      | sonnet-5-5, effort high          | 16    | ╰──              |  high ─╯            |
      | sonnet-5-5, set high, no request | 34    | ╰─ sonnet 5.5 ─  |  effort set high ─╯ |
      | sonnet-5-5, set high, no request | 13    | ╰──              | ───╯                |
      | sonnet-5-5, no effort            | 16    | ╰─ sonnet 5.5 ─╯ | ─╯                  |
      | sonnet-5-5, no effort            | 15    | ╰─ sonnet ────╯  | ─╯                  |
      | sonnet-5-5, no effort            | 11    | ╰──              | ───╯                |
      | haiku-5-5, no effort             | 11    | ╰─ haiku ─╯      | ─╯                  |
      | test-model, no effort            | 15    | ╰──              | ───╯                |

  Scenario: B-210 The effort tiers are unchanged when a model is listed
    Given each row of B-178 with "model" "claude-sonnet-5-5" added to the listing
    When the pane is drawn at that row's width
    Then the border ends with that row's tail

  Scenario: B-211 The model adds no row
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5"
    When the pane is drawn
    Then card "a-1" has 5 lines and its gutter has 5 lines

  Scenario: B-212 A fallback agent card puts the model before the effort, only when it fits whole
    Given agent "a-1" is named "Résumé" with "model" "claude-sonnet-5-5" and "lastRequest" effort "high"
    When the pane is drawn wide enough for both segments
    Then its first row ends with " · sonnet 5.5 · effort high"
    When the pane is drawn wide enough only for the effort segment
    Then its first row ends with " · effort high" and contains no "sonnet"

  Scenario: B-213 The Boss fallback reads name, status, model, effort, then message
    Given the Boss card is drawn as a bordered Box
    And "session.model" answers "claude-haiku-5-5"
    And a main step ran with effort "high"
    When the pane is drawn
    Then the row reads the name, the status, " · haiku 5.5", " · effort high", then the message

  Scenario: B-214 An expiring card's model dims with the card
    Given card "a-1" with model "claude-sonnet-5-5" is in its last tenth of life with motion on
    When the pane is drawn
    Then "sonnet 5.5" is inside the card's dimmed text

  Scenario: B-215 A dimmed "set" effort does not dim the model
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5" and "effort" "high" and no "lastRequest"
    When the pane is drawn at 37 columns
    Then "effort set high" is dimmed and "sonnet 5.5" is not
```

## 18. 5-hour usage reset countdown

Implemented in [usage.tsx](mods/flow-viewer/hooks/usage.tsx) and wired into the pane lifecycle in [register.tsx](mods/flow-viewer/hooks/register.tsx). The usage header reads `resetsAt` from both `$.session.usage()` and `session.measure`. The value is taken from the `five_hour` entry with the highest finite percentage, and on a tie from the later entry, which is the entry the 5-hour figure comes from. If that entry has no valid timestamp, the countdown is hidden.

- The header shows muted text such as `5h reset 1h 24m` beside the usage figure. The ship and its percentage continue to represent the higher of the 5-hour and weekly readings.
- The timestamp must be an RFC 3339 date-time. `T` and `Z` may be either case, seconds may be omitted, a fraction may have any number of digits, and the offset must be `Z` or `±HH:MM`. Out-of-range or overflowing fields, leap seconds, a space separator, and years before 0100 are rejected.
- The countdown refreshes at each displayed minute boundary and when the reset timestamp changes at the same percentage. It hides on missing, invalid or expired input, and when the header is too narrow. While the shortest countdown text would still fit, the pane redraws once a minute even when the current text is hidden.
- Closing the pane cancels its timer. A close that a later hook refuses leaves the countdown running. Opening the pane ends any ship animation, so a pane reopened during one first shows the still image. When the engine unloads the pane (its drawing threw, or the plugin unloaded), the close hooks do not run, so a wake armed before then fires once within a minute and then clears itself.
- The committed tests in [usage-countdown.test.tsx](mods/flow-viewer/hooks/usage-countdown.test.tsx) and [usage-countdown-params.test.tsx](mods/flow-viewer/hooks/usage-countdown-params.test.tsx) cover scenarios U-01 to U-33. The test kit cannot raise a close from the person, so no pane test drives that path directly. The close hook does not read the close's origin, so a person's close runs the same code that the plugin-origin pane tests (U-11, U-24, U-25) and the unit tests of `usage.close` cover. The native suite and the pinned TypeScript check pass.

For live verification, check that the host supplies the 5-hour timestamp and sends changed timestamps when the percentage stays the same. Check the terminal layout with motion on and off.

## 19. Agent worktree indicator

Status: implemented in [worktree.ts](mods/flow-viewer/hooks/worktree.ts) and wired in [register.tsx](mods/flow-viewer/hooks/register.tsx), with native coverage in [worktree.test.tsx](mods/flow-viewer/hooks/worktree.test.tsx). Live verification is pending.

Render a muted ` · worktree` suffix in a local subagent's existing status row when the host verifies that the agent is in a different Git working copy of the session's repository. Use the literal label from the [original mockup](flow-viewer-plan-2026-12-06.md#1-what-the-screenshot-shows-versus-what-exists). The baseline is the working copy that contains the session's current directory, including when Claude starts inside a linked worktree.

### Working-copy matching

1. Read the session directory from `$.session.cwd()` or a main-loop `classic.CwdChanged` event's `new_cwd`. Use `agent_id` to distinguish subagent events. Read the agent directory from its local `AgentInfo.cwd` roster entry. A spawn request supplies an intended directory, while the roster supplies the observed directory.
2. Query `$.vcs.list({ path: sessionCwd })` once per refresh. Retain Git entries and deduplicate normalized roots. Find the deepest matching root for each directory by matching whole path components. For example, `/repo/work` matches `/repo/work/src`, while `/repo/work-old` requires a different match.
3. Accept absolute POSIX and Windows drive paths. Remove `.` components, repeated separators, and trailing separators while preserving roots. Normalize slash spelling and drive-letter case for Windows drive paths. Preserve path-component case. Treat relative paths, `..` components, UNC paths, and unresolved aliases as unknown.
4. Verify the session with `$.vcs.detect({ path: sessionCwd })`. Verify each distinct candidate agent directory that matches a different listed root with `$.vcs.detect({ path: cwd })`. Require Git results whose detected roots agree with the listed matches and whose normalized `mainRoot ?? root` values agree with each other. This catches unrelated repositories nested beneath a listed root and discrepancies caused by symlinks.
5. Omit the badge for unknown or unmatched directories, fewer than two distinct listed Git roots, rejected or denied lookups, or conflicting evidence. A session-level failure leaves all cards unlabelled. A failed candidate lookup leaves that candidate unlabelled.

These inputs are declared in the bundled API as `AgentInfo.cwd`, `VcsListedCopy`, `VcsWorkingCopy`, and `CwdChangedHookInput`. The host supplies the VCS data under its existing workspace trust rules.

### Refresh and rendering

- Keep an in-memory snapshot keyed to the session directory. Refresh it on `session.start`, including hot reload, after a successful local spawn, and after a main-loop `classic.CwdChanged`. Invalidate the old snapshot on a main directory change. Read the roster once after spawn. A new agent without a roster entry is eligible at the next observation.
- Reuse the existing roster at main `turn.complete` reconciliation. Refresh when the directory or relevant roster locations change, or when a previously missing directory becomes available. A newer refresh takes precedence over an older in-flight result.
- In the pane, use the existing live roster map and the snapshot. A missing current roster entry or unknown directory draws without the badge. All VCS calls belong to refreshes. The slice needs no background polling or persisted state. Keep Git, filesystem, and permission state read-only.
- On a monospaced card, append the full suffix only when it fits the status row's existing cell budget. On a bordered fallback card, reserve the existing title, status, and model and effort text first. Omit the suffix if its full width cannot be established. Keep card height, slice and attempt labels, messages, the Boss card, and the usage countdown as they are.

### Implementation and verification

Path matching, verification, and status-row sizing live in [worktree.ts](mods/flow-viewer/hooks/worktree.ts), wired into the refresh lifecycle and card rendering in [register.tsx](mods/flow-viewer/hooks/register.tsx), with committed native acceptance and unit coverage (`W-01` to `W-06`) in [worktree.test.tsx](mods/flow-viewer/hooks/worktree.test.tsx).

| Case | Expected behavior |
| --- | --- |
| Session starts in the main checkout or a linked checkout | An agent in the session's own copy has no badge. An agent in a verified different copy of the same repository shows `worktree`. |
| Multiple agents, nested listed roots, similarly prefixed paths, and a nested unrelated repository | Match the deepest whole-component root and label only agents with matching Git evidence. |
| Roster entry arrives late after spawn, hot reload rebuilds the roster, or the session directory changes | The next refresh shows badges for the current roster and session directory. An older in-flight refresh cannot replace that evidence. |
| A lookup is empty, unavailable, denied, or disagrees with the listed root | Render the affected cards without the suffix. |
| Status row fits the suffix exactly or falls one column short, in either card form | Show the whole suffix at exact fit and omit it one column short. Preserve model, effort, status, and card height. Repeated renders make zero VCS calls. |

Run `git diff --check`, `node mods/flow-viewer/node_modules/typescript/bin/tsc -p mods/flow-viewer`, `claude plugin validate mods/flow-viewer`, and `claude plugin test mods/flow-viewer`.

For live verification, use a trusted local repository with two existing working copies. Start Claude with the mod loaded from each copy. Compare a normal read-only subagent with one started in the other copy through a permitted local probe using `$.agent.spawn({ cwd: otherCopy, ... })`. Record when each directory first appears in the roster, whether the different-copy agent gets the badge, and whether reload restores it. Host behavior in this probe remains unverified.

### Amendment: branch display and worktree visual distinction

Status: implemented in [worktree.ts](mods/flow-viewer/hooks/worktree.ts) and [register.tsx](mods/flow-viewer/hooks/register.tsx), covered by `W-01` to `W-07` in [worktree.test.tsx](mods/flow-viewer/hooks/worktree.test.tsx). Live two-worktree probe remains open.

Locked visual choices:
- **Session branch placement:** Muted suffix on the Boss card's centered status row (for example `idle · feat/x`; detached HEAD shows `@<sha7>`), with no separate `Branch` or `Root agent` header row (the agent label shows only in the Boss card's status line, for example `agent boss · session test`); omitted outside Git repositories or when session VCS verification fails.
- **Monospaced worktree card border:** Double horizontal glyph `═` (`╭═══ title ═══╮` / `╰═══ ... ═══╯`), preserving `CARD_ROWS = 5` and effort/model bottom-border slots.
- **Minimum truncated `<ref>` prefix:** 8 characters (` · <8+ chars>…` on monospaced worktree cards, ` · wt:<8+ chars>…` on fallback worktree cards).

Rather than spending horizontal status-row cells on a literal ` · worktree` word alone, evolve the feature into **branch/ref awareness** across the pane, and indicate isolated linked-worktree execution through **distinct card styling** plus that worktree's own branch or commit ref.

#### Data already available from existing VCS calls

Both engine declarations already carry branch and revision fields on the calls `worktree.ts` makes:
- `VcsWorkingCopy` (`$.vcs.detect`): `branch: string | null` (validated by core to 1–100 ASCII characters from letters, digits, and `._/@#:+-`) and `revision: string | null` (used when `branch` is `null` on detached-HEAD checkouts, common with `git worktree add --detach` and isolated agent worktrees).
- `VcsListedCopy` (`$.vcs.list`): `path`, `vcs`, and optional `branch`.

No new host permissions, shell calls, or filesystem reads are required.

#### Target rendering rules

1. **Where branch/ref appears (no redundant noise):**
   - **Boss card status row:** Shows, as a muted (dim) suffix after the status text (for example `idle · feat/x`), the session working copy's active `branch`, or `@<short-revision>` (first 7 characters of `revision`) when detached. Omitted when outside a Git repository or when `$.vcs.detect` fails.
   - **Same-checkout subagent cards:** Show no branch text, since they share the session's checkout and branch.
   - **Verified linked-worktree subagent cards:** Show that worktree's own `branch` (or `@<short-revision>` if detached), and render the card with the worktree visual treatment below.
2. **Visual distinction for linked-worktree cards:**
   - **Monospaced cards:** Swap the horizontal border glyph from solid `─` (`╭─── title ───╮`) to dashed `┄` (`╭┄┄┄ title ┄┄┄╮` / `╰┄┄┄ ... ┄┄┄╯`) or double `═`, signaling an isolated worktree at a glance with **zero extra rows (`CARD_ROWS = 5` unchanged) and zero horizontal column cost**—even when the card is too narrow to print the branch name.
   - **Bordered fallback cards (`borderStyle="round"`):** Because fallback border glyphs are owned by the surface element, prefix the muted status-row ref as ` · wt:<ref>` (falling back to ` · wt` when narrow) so fallback cards retain an explicit worktree distinction.
3. **Truncation tiers for long branch names:**
   - Unlike fixed 11-column ` · worktree`, branch names can reach 100 characters. Reserve title, status, model, and effort budgets first, then pick the widest tier that fits the remaining single-cell budget:
     1. Full ref (` · <ref>` on monospaced worktree card or Boss; ` · wt:<ref>` on fallback worktree card).
     2. End-truncated ref with `…` down to a minimum readable prefix (at least 8 characters of `<ref>` shown, e.g. ` · feat/flo…`).
     3. Bare marker (` · wt`) on fallback worktree cards; omit text suffix on monospaced worktree cards (where the dashed/double border still marks the worktree) and on Boss.

#### Lifecycle and refresh changes

1. **Single-worktree repositories:** Remove the `roots.length < 2` early return *ahead* of `$.vcs.detect({ path: sessionCwd })` so repositories without linked worktrees still resolve and display the session's branch on Boss. Keep the `roots.length >= 2` and `agentListedRoot !== sessionListedRoot` gates for candidate subagent `$.vcs.detect` calls.
2. **Mid-session `git switch` / `git checkout`:** Claude Code emits `classic.CwdChanged` on directory moves, not on in-place branch switches via `Bash`. Update `worktree.reconcile` at main `turn.complete` to re-verify `$.vcs.detect({ path: sessionCwd })` (plus `$.vcs.detect` only for active verified worktree directories) instead of short-circuiting purely on unchanged `cwd` paths, calling `$.ui.invalidate('ui.render')` only when `sessionRef` or the `worktreeCwd -> ref` map actually changes.
3. **Render purity preserved:** `ui.render` continues to read only the in-memory snapshot and live roster map, making zero VCS calls.

#### Migration path (how to get there)

1. **Step 1 — Checkpoint & live probe the base slice:** Commit the current passing Section 19 implementation (`678` native tests) as a clean baseline, and run the two-worktree live check above to record exact `VcsWorkingCopy.branch` and `VcsWorkingCopy.revision` payloads on both attached and detached checkouts.
2. **Step 2 — Lock three small visual choices:**
   - Monospaced worktree horizontal border glyph: dashed `┄` vs. double `═`.
   - Boss branch placement: muted suffix inside Boss's centered status row (chosen; the `Branch <ref>` and `Root agent <label>` header rows above Boss are removed) vs. a header line above Boss.
   - Minimum truncated `<ref>` length before dropping the text suffix (default: 8 characters).
3. **Step 3 — Slice A (`worktree.ts` snapshot & refresh):** Generalize `WorktreeSnapshot` from `verifiedCwds: ReadonlySet<string>` to `{ sessionCwd, sessionRef?: string, worktrees: ReadonlyMap<string, { ref?: string }> }`, allow session `detect` when `roots.length < 2`, and refresh branch refs on `turn.complete` with diff-gated invalidation.
4. **Step 4 — Slice B (formatting & border helpers):** Add `formatVcsRef(branch, revision)`, tiered status-row ref fitting, and an optional horizontal border character parameter on `borderParts` / `bottomBorder` while keeping all effort and model border contracts (`B-163` to `B-215`) invariant for non-worktree cards.
5. **Step 5 — Slice C (`register.tsx` wiring & native tests):** Wire `sessionRef` into Boss and `{ isWorktree, ref }` into `renderNodeCard`, expand [worktree.test.tsx](mods/flow-viewer/hooks/worktree.test.tsx) to cover single-checkout Boss branch, detached `@sha7` fallback, `git switch` updates at `turn.complete`, long-branch truncation tiers, and worktree border glyphs, then re-run `tsc`, `claude plugin validate`, and `claude plugin test`.

## 20. Monospaced card layout

Use ` · ` to separate labels. A monospaced subagent card stays five rows. The title is the name, or the agent type when the agent has no name. Verified worktree cards keep their double horizontal borders and show the worktree ref beside the title when it fits. The next row is the description, including the slice ID and attempt number when present. The message uses the two remaining body rows, with an indented continuation.

The bottom-left group contains the type and status. The bottom-right group contains the model and effort. On narrow borders, shorten the model to its family and then hide it. Next shorten a report status such as `TEST-STATUS: GAPS` to `GAPS`, hide the type, then shorten and hide the effort. A process status such as `GAPS` or `DESIGN` remains when it fits. Agent event statuses drop at 11–12 columns.

The monospaced Boss card puts the session branch in the title and the status at the bottom-left. Include the agent type there only when one is known. The body consists of the existing optional message row. Bordered fallback cards keep their existing layout.

The saved native cases are B-216 to B-226 in [card-layout.test.tsx](mods/flow-viewer/hooks/card-layout.test.tsx) and [card-layout-params.test.tsx](mods/flow-viewer/hooks/card-layout-params.test.tsx).
