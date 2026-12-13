# Flow Viewer: later phases

This backlog follows the [native agent tree and Detailed Cards port](flow-viewer-plan-2026-12-06.md#4-native-agent-tree-and-detailed-cards). The graph, advisor indicators, session log, and persistence described here are planned.

## Phase four sequence

1. **Show slice IDs on the existing cards.** Adopt the dispatch prefix in section 4.3 and read it from specialist dispatches under the two pipeline leads. Show the ID alongside the assignment, with `slice ?` for an unlabelled specialist dispatch. Verify this with Task tools disabled.
2. **Track attempts within a session.** A new agent ID creates a new attempt. A resume keeps the attempt associated with that agent ID. Keep this metadata after its visible card expires.
3. **Group and annotate slices.** Use the plan slug when Task tools supply one and the session-scoped lead when no slug is available. Use the report IDs and unfenced `BLOCKED:` lines to reconcile attempts and mark stopped slices.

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
1. **At dispatch.** The lead begins each specialist Agent `description` with `<slice id>: `. The convention belongs at these dispatch points:
   - `agents/coding-lead.md:31`
   - `agents/test-lead.md:132`
2. **At hand-back.** The `SLICE:` first line from test specialists confirms the ID. If it disagrees with the description prefix, the attempt is filed under the report's ID and flagged "slice mismatch".
3. **Fallback.** With neither, the attempt shows "slice ?" under its parent role. Nothing is guessed from the prompt.
- Optional: a `SLICE:` first line for coders in `agents/coder.md:26`.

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

- Each `turn.step` with a `serverToolUses` entry named `advisor` adds a marker on the node of that step's loop.
- Inferred reason, main loop only:
  - `blocked-slice checkpoint (boss.md:125)` if the latest lead report had a `BLOCKED:` line and main has not spawned since.
  - Else `before-done checkpoint (boss.md:126)` if every attempt has finished and architect, test-lead, coding-lead, or coder was dispatched.
  - Else `unclassified`.
- Advisor calls in architect or the leads are always `unclassified` (`coding-lead.md:55`, `test-lead.md:196` define no checkpoint).
- Every inferred reason carries the word "inferred".
- Data: `turn.step` result `serverToolUses?[]` (claude-code.d.ts:22093), each with `name`, `input`, `startedAt`, `endedAt?` (22114-22140). The step's `agentId?` is absent on main (22036). Line numbers are build 2.1.339 and moved from 21996, 22017-22043 and 21939.

## 3. Persistence across restarts (old section 4.6)

- The graph lives in `$.state` and is mirrored to `$.store` under the plan key (last 20 plans).
- `session.start` restores plans and joins them with `$.agent.list()` by `agentId`.
- Reconcile the graph with `agentNodes` when drawing or reloading. Card TTL controls the visible tree. Attempt records carry retry history independently.

## 4. Status-line counts

The status line shows `running <n> . blocked <b> . advisor <k>` (old section 3 line 193; mockup (a) line 63). It waits on lifting decision 7 (identity-only status line).

## 5. Session log

The last 50 events (old section 3 line 194; mockup (a) lines 57-61).

## 6. Prompt edits

- `agents/coding-lead.md:31` and `agents/test-lead.md:132`: the Agent `description` starts with `<slice id>: `.
- Optionally `agents/coder.md:26`: a `SLICE:` first line for coders.

## 7. Behavioral contract (old section 5)

The scenarios have no IDs; number them after B-60, in the order shown (B-61 to B-78). Its status-line and pane-node wording assumes items 1 to 5.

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

  Scenario: An advisor call after a BLOCKED report is the blocked-slice checkpoint
    Given coding-lead's report contained "BLOCKED: S3"
    And main has not spawned since
    When a main-loop step's serverToolUses includes "advisor"
    Then the pane shows an advisor marker on "main" labelled "blocked-slice checkpoint (inferred)"

  Scenario: An advisor call with all work finished is the before-done checkpoint
    Given every attempt has reported and the session dispatched coding-lead
    When a main-loop step's serverToolUses includes "advisor"
    Then the marker is labelled "before-done checkpoint (inferred)"

  Scenario: An advisor call inside a subagent is unclassified
    When a step with agentId of the architect attempt includes "advisor"
    Then the marker sits on the architect node labelled "unclassified"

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

Extend the native plugin's existing `session.start` and `ui.render` hooks in the sequence above.

1. Extend `types/index.d.ts` with the graph and later advisor and log keys, using the identities in section 4.2.
2. `register.tsx`. Every hook calls `next(e)`; none denies or rewrites.
   - `tool.call` on `TaskCreate`: parse the subject.
   - `agent.spawn`: `await next(e)`, then create the attempt and resolve role and slice.
   - `agent.report`: `await next(e)`, then update statuses and parse first lines and unfenced `BLOCKED:` lines; return `next`'s result unchanged.
   - `turn.step`: `await next(e)`, then find advisor entries.
   - `session.start`: restore, join with `$.agent.list()`, register `/agentflow-kenobi` (the `$.command.register` name is `agentflow-kenobi`).
   - `ui.render` on `{ component: 'Pane' }`, then check e.requestId is 'flow' (source: https://code.claude.com/docs/en/plugins/mods/interface#pick-where-to-draw): renders mockup (a).
   - `$.ui.status` after each update.
3. Pure functions for parsing (subject, first line, fenced BLOCKED/GAP scan, slice prefix) and for reasoning about attempts and slices, tested in `*.test.tsx`.
4. Prompt edits from 4.3 (`coding-lead.md:31`, `test-lead.md:132`; optionally `coder.md:26`).
5. README/SETUP section.
6. Run the [native validation, pinned TypeScript check, and plugin tests](flow-viewer-plan-2026-12-06.md#6-verification). The shell suite covers the orchestration hooks separately.

## 9. Data needed

Hand-back formats (plan section 2.2; first lines or line prefixes only):
- Architect: first line `STATUS: DESIGN` or `STATUS: BLOCKED-AMBIGUOUS` (`pre-handback-architect-gate.sh:7-9,44-56`).
- Test-lead: first line `TEST-STATUS: READY|GAPS|BLOCKED`. `BLOCKED:` and `GAP:` lines count only outside fenced blocks (`pre-handback-architect-gate.sh:10-12,58-79`).
- Coding-lead: one `BLOCKED: <slice>` line per stopped slice (`agents/coding-lead.md:57,77`).
- Test-lead stopped slice: `BLOCKED:` followed by the slice ID (`agents/test-lead.md:198`).
- Test specialists: first line `SLICE: <slice id> (<your agent name>)` (`agents/test-writer.md:74`, `agents/gherkin-writer.md:76`, `agents/parameter-tester.md:81`).
- Coder: no structured slice line; its report is a free-form summary (`agents/coder.md:26`). Section 4.3 closes this gap.

From plan section 2.3:
- `turn.step` result: `serverToolUses?[]` (22093, moved from 21996), each with `name` (`advisor`), `input`, `startedAt`, `endedAt?` (22114-22140, moved from 22017-22043). The step's `agentId?` is absent on main (22036, moved from 21939). There is no advice text and no advisor token count.
- `tool.call` on `TaskCreate` in main gives the task slug (`agents/boss.md:63`).

## 10. Risks moved from the plan (old numbering)

- **R2, slice ID at dispatch** depends on the description convention. Without it, attempts show "slice ?".
- **R3, BLOCKED line parsing.** Coding-lead names "the slice name" (`coding-lead.md:57`); test-lead names "the slice ID" (`test-lead.md:198`). Match the first token against known IDs, and show unmatched lines at plan level as "BLOCKED (unmatched)".
- **R4, advisor reason** is heuristic. With no advisor enabled (`README.md:73-81`), no markers appear.
- **R7, Task tools off** (README.md:67): no slug, so no carry-over linking.

## 11. Mockups

Mockups (b) and (c): see the plan's "Candidate view mockups".

## 12. Deferred questions

These came out of the advisor markers design (revision 2, the architect's report of 2026-12-11). That design is not in this file. Each question has a default that the design uses, so the advisor work does not wait on any of them.

1. **Scheduled prompts.** A `/loop` or scheduled run (`origin` `scheduled-trigger`) does not start a new request. Default used. Open: whether it should. Affects the request boundary (`isPersonPrompt`) and any later session log grouped by request.
2. **Prompts typed mid-turn.** A person prompt typed into a running turn (`turnId` set) continues the current request. Default used. Open: whether it should start a new one. Affects the request boundary and the before-done rule.
3. **`/btw` and `/rewind`.** The advisor design resets main-loop advisor state for these, as it does for `/branch`, by reading them as `session.load` swaps (generated declarations, lines 6835-6837). That reading is unverified. Open: what `/btw` swaps, and whether `/rewind` binds a new conversation. Affects two rows of the reset table. No tests cover them until they are verified.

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
- Code references: the frontmatter reader is at `mods/flow-viewer/hooks/register.tsx:134-181` (`roleField` at 134-137, `roleRecord` at 141-156, role cache at 158-181, directory search at 113-132). The earlier citation `register.tsx:108-119` is stale.
- Sequence: the test-lead and the coding-lead are done. Only the live check L1 (user) remains, then pipeline history after effort.

## 14. Open items

**Advisor markers** (built in 82598ca; not verified live). Each item below is open, with no decision yet:
- The live check of the advisor markers (tests 1 to 4 from the user's test plan), which the user runs.
- The dedupe key. The code uses loop plus id (`advisor.ts`, `addMarkers`). Contract B-112 says id alone, and B-112 is the reason for the change. Decide whether to keep loop plus id and update the contract, or revert.
- Blocked-before-done order. `advisor.ts:150` checks blocked before before-done. Contract B-110 expects the reverse. Decide which to keep.
- The single `lastLeadReport` slot. B-95 row 16 pins that a READY report overwrites a BLOCKED one. Decide whether that is intended.
- The global 200-marker cap. It applies across all loops, not per loop.
- `addMarkers` (`advisor.ts:166`) never sets `endedAt` on a later copy of a marker.
- Stale `running` attempts can silence the before-done marker for the session (`pipeline.ts:777-788`). This has the same root as the hide-completed rows that stay stuck. Needs a live check.
- A duplicate lead report overwrites BLOCKED with `blocked: false` (`register.tsx:1074-1080`, the `recordLeadReport` call in the `agent.report` handler). Needs a live check.
- Fork spawns count as main dispatches. `register.tsx:977`, the main-dispatch check in the `agent.spawn` handler, has no fork exclusion. Unknown whether `agent.spawn` carries a fork flag.
- `isPersonPrompt` rejects `drop: undefined`.
- The revision 4 advisor contract is not in the repo. Its text survives only in the kit tests (B-73 to B-120, B-144, B-145).
- The `/rewind` row in B-120 conflicts with item 3 in section 12. It is a kit test only, not verified live.
- The boss.md line citations in the contract and this document are off by one since the colour line was removed.
- The header comments in the advisor test files say "Written before the implementation exists", which is now stale.
- `advisor-review-2026-12-12.md` is untracked in the repo root. The user has not decided whether to keep it.

**Pipeline history** (built, B-146 to B-192; 492 tests pass). Pipeline rows hide finished rows and settle agents that left the listing. The code is in `mods/flow-viewer/hooks/pipeline.ts` and `register.tsx`. The decided defaults:
- Keep `disp <agentId>`: yes.
- A slice mismatch keeps a completed row: no.
- A vanished lead's role line is marked stopped: yes. The user decided. The rule covers every tracked role, not only leads.
- Completed role lines hide: yes. The user decided. A completed role whose first line is `STATUS: BLOCKED-AMBIGUOUS`, `TEST-STATUS: GAPS` or `TEST-STATUS: BLOCKED`, or that has an unmatched `BLOCKED` line, or a marker, stays visible.
- A completed row with an advisor marker stays visible: yes.
- A record stopped by absence does not revert if a later listing names its agent as active. A later report or resume overrides it.
- A plan header with no role yet stays visible.
- Known limit: a stuck lead still listed as idle or waiting stays running (`mapRoleListedStatus` keeps it running). This change only settles leads absent from the listing.

**Effort** (built, reviewed and tested; see section 13):
- The live check L1.
- The pre-turn Boss `effort set` label, which the user chose to keep. It may need changing after L1.
- The six questions from the earlier effort draft are retired. Revision 2 replaces them.
- Wide characters: the agent and Boss fallback cards size the effort segment by code-point count, not terminal cells. If the row-1 truncate-end Text cuts by cells, a segment next to wide (double-cell) characters could be cut. A plan-level limit; not fixed.
- Frontmatter form `effort:high` (no space after the colon) is accepted by `roleField`, the same as the name and color fields. Left as is.
- Session swap: the declarations (`index.d.ts`) say `$.state` values are held by the host for the session and survive a hot reload. A value written with `lasts: "transcript"` is cleared by `/clear`, but the declarations do not say whether a value written without `lasts` (as `mainEffort` is) survives `/clear` or a `session.load` swap while the plugin keeps running. The old closure that could go stale after such a swap was removed (the `turn.step` handler now compares against the stored value). Whether the Boss label resets on `/clear` is unverified live.
- Side requests: `TurnStepInput.agentId` is absent only on the main loop. The declarations say the engine's own forks (compaction, memory) carry agent ids that no list names, so those forks do not reach the Boss value. Title generation and other side requests are not documented as `turn.step` events. No live check yet.

**Other ideas, not designed**:
- Pane snippets: whether to keep showing the first 120 characters of prompt and report text on cards. The security low finding is at the two `snippet()` calls, `register.tsx:985` (spawn prompt) and `:1057` (report text); `SNIPPET` is at `:78` and `snippet()` at `:253`. The user has not decided.
- A countdown to the 5-hour session reset beside the usage figure. Feasibility is unchecked.
- Proposed agent-definition rules, not approved: a lead must not end its turn while specialists are pending, and a `PENDING:` line. They would go in `agents/coding-lead.md` and `agents/test-lead.md`.
