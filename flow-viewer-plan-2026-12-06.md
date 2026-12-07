# Flow Viewer: Technical Specification and Behavioral Contract

## Decisions recorded (user, 2026-12-06)
- Direction: the flow viewer is a Claude Code mod for now. A Rust app is parked. Panes need a mod. A status-line command or a settings hook can show session data without one.
- Glance question: (a) what is running now.
- Location: `mods/flow-viewer/` in this repo.
- Slice IDs: coding-lead and test-lead dispatch descriptions will start with the slice ID in a later build (`agents/coding-lead.md:31`, `agents/test-lead.md:132`). This plan does not make that edit.
- Test-lead is on hold. No tests have been written.
- Phase one: a slash command toggles the pane on and off. The command name is open; the design uses /flow.
- The phase-one pane shows two things: the current session's name, and the root agent's name. The root agent is this session's main agent.
- The phase-one toggle keeps no stored flag. /flow closes the pane if $.ui.panes() lists it, and opens it otherwise. This stays correct after a close by the person (Ctrl+X then X, or Esc), after a hot reload, and after /clear or /resume. The pane is not saved to $.store.
- Later phases add the other agents to the pane, as a tree.
- Phase-one scope and the open questions are in section 10.
- The architect reviews the plan against the Claude Code docs before any build.
- Unnamed sessions: the pane shows the session id, from $.session.id(). Its source is the bundled API types only, not the docs.
- The pane shows the custom session name when one is set. It reaches a mod only as session_title at classic.SessionStart. The auto-generated title and the default display name never reach a mod.
- Phase one includes a status line through $.ui.status. Every such line starts with a forced "⚠ flow-viewer:" prefix. This is not the statusLine setting, which a plugin cannot supply.
- Phase one stays a pane mod, not a plain status-line command.
- Test runner: `claude plugin test`, with no TypeScript install in this repo. Phase one has no type-checking against the API types.
- Esc: the pane's open call includes `closeOnEscape: true`, so Esc closes the pane as well as Ctrl+X then X.
- Status line: always on, from session start, whether or not the pane is open.
- Status line text: "agent <label> · session <name>" when a custom name is set; "agent <label> · session id <first 8 characters of the id>" otherwise. The engine adds the "⚠ flow-viewer:" prefix. The 8-character length is the contract's default and is still open.
- Root agent label: "(no agent)" when neither agent_type nor $.session.info().agentType is set.
- Phase one stores the captured session name and root agent in $.state. It writes nothing to $.store. The toggle keeps no stored flag.
- Command name: `/agentflow-kenobi`, replacing `/flow`. The user chose it so the command won't collide with a built-in or another plugin's command. The pane id stays `flow`. Check the name in the command typeahead before the build.

## Candidate view mockups

Labels used in the mockups:
- **ILLUSTRATIVE**: invented sample values.
- **SCREENSHOT CLAIM**: taken from `/Users/kenobi/Desktop/Screenshot 2026-10-21 at 10.33.02 PM.png`, unverified.
- `file:line`: a rule in this repo.

Every agent id, slice ID, task slug, timestamp, and label in these mockups is ILLUSTRATIVE unless marked otherwise. Role names, report first lines, and the `BLOCKED:` and `SLICE:` formats come from the repo.

### (a) What is running now: live subagent tree (fully supported by the API)

```
+-- Pipeline flow : what is running now ----------------------------------+
| plan  /Users/kenobi/git/hub/claude-code | flow-viewer     (ILLUSTRATIVE) |
|                                                                          |
| main (boss)                                                   running    |
| |- architect            disp a7f2c0   STATUS: DESIGN          done       |
| |- test-lead "tl-1"     disp b19c44   TEST-STATUS: READY      done       |
| |  |- slice T1  test-writer       #1  disp c3d011             done       |
| |  `- slice T2  parameter-tester  #1  disp c41e8a             done       |
| `- coding-lead "cl-1"   disp d80255                           running    |
|    |- slice S1  coder  #1  disp e0119b                        done       |
|    |- slice S3  coder  #1  disp e0a4d7                        superseded |
|    |            coder  #2  disp e1f93c                        running    |
|    |              [worktree]  label: "running go test ./calc/..."        |
|    `- slice ?   coder  #1  disp e2b760   (no "<id>: " prefix) running    |
|                                                                          |
| legend: disp = agentId of that dispatch; #n = attempt n of the slice     |
|         slice key = plan | lead type | slice ID  (never agent name)      |
|                                                                          |
|-- session log ---------------------------------------------------------- |
| 23:49:29  spawn   coder S3 #2  disp e1f93c  parent cl-1                  |
| 23:49:30  report  coder S3 #1  disp e0a4d7  completed -> superseded      |
| 23:49:32  report  test-lead tl-1  TEST-STATUS: READY                     |
| 23:49:33  spawn   coder ?  #1  disp e2b760  parent cl-1                  |
+--------------------------------------------------------------------------+
 status line:  ⚠ flow-viewer: running 3 . blocked 0 . advisor 1
```

Phase one's status line is identity only. The counts belong to a later phase.

### (b) Why the advisor was called: consultation timeline (partly supported)

```
+-- Advisor consultations -------------------------------------------------+
| time      loop        trigger                     basis                  |
|                                                                          |
| 23:49:33  main        before a plan               SCREENSHOT CLAIM       |
|           advice:     "plan skips auth"           SCREENSHOT CLAIM       |
|                       "split in 3 PRs"            SCREENSHOT CLAIM       |
|           note: boss has NO before-plan checkpoint (agents/boss.md:128); |
|                 in this pipeline this would render as "unclassified"     |
|                                                                          |
| 00:05:10  architect   unclassified                no checkpoint defined  |
|           advice:     [not available]                       ILLUSTRATIVE |
|                                                                          |
| 00:12:04  main        BLOCKED slice (= same error x2)        (inferred)  |
|           cause:      coding-lead report line "BLOCKED: S3"              |
|                       two-strike stop  agents/coding-lead.md:55-57       |
|                       checkpoint       agents/boss.md:125                |
|           advice:     [not available]                       ILLUSTRATIVE |
|                                                                          |
| 00:40:51  main        before done                            (inferred)  |
|           cause:      all attempts reported; coding-lead was dispatched  |
|                       checkpoint       agents/boss.md:126                |
|           advice:     [not available]                       ILLUSTRATIVE |
|                                                                          |
| calls 7   tokens read 766k                        SCREENSHOT CLAIM       |
| "silent on every routine turn"                    SCREENSHOT CLAIM       |
+--------------------------------------------------------------------------+
 [not available]: the verified types expose only name, input, startedAt,
 endedAt per advisor call (claude-code.d.ts:22017-22043); no advice text,
 no advisor token count. Times other than 23:49:33 are ILLUSTRATIVE.
```

### (c) Which fork decided to retry or stop: fork-layer decision list (no source)

```
+-- JEV fork layer -- SCREENSHOT CLAIM: no counterpart in repo or API ----+
| forks 1,777                                         SCREENSHOT CLAIM     |
|                                                                          |
| decision        score  route              outcome                        |
| which file      0.91   sharp -> code      test/api.spec.ts  (log 23:49:32)|
| which tool      0.58   split -> Sonnet    [not shown in screenshot]      |
| retry or stop   0.88   sharp -> code      retry once        (log 23:49:29)|
|                                                                          |
| rule: sharp -> runs in code ; split -> Sonnet       SCREENSHOT CLAIM     |
|                                                                          |
|== grounded counterpart: what this pipeline can actually render ========= |
|                                                                          |
| slice      lead          attempt  disp     outcome      decision         |
| S3         coding-lead   #1       e0a4d7   failed verif -> retry         |
|                                            fresh coder, coding-lead.md:53|
| S3         coding-lead   #2       e1f93c   same signat. -> stop          |
|                                            "BLOCKED: S3" coding-lead.md:57|
| T2         test-lead     #1       c41e8a   failed verif -> retry         |
|                                            test-lead.md:188-191          |
| T2         test-lead     #2       c5a002   passed       -> done          |
|                                                                          |
| no score and no route: leads decide in prose under the two-strike rule   |
| (coding-lead.md:55, test-lead.md:190-195). Retry = a 2nd dispatch under  |
| the same slice key; stop = a BLOCKED: line in the lead's report.         |
| Slice IDs, disp ids, and outcomes in this lower table are ILLUSTRATIVE.  |
+--------------------------------------------------------------------------+
```

## 0. Summary of decisions

1. **What it is.** A live Claude Code mod: a pane beside the chat, a one-line status entry, and a `/agentflow-kenobi` command. It is not a static diagram and not a report built from artifacts. Nothing this repo produces at run time could feed those (section 2). Only the mod API sees the pipeline as it runs.
2. **Where it lives.** In this repo, under a new top-level folder `/Users/kenobi/git/hub/claude-code/mods/flow-viewer/`. The branch name `flow-viewer-mod` points to this repo. It loads with `claude --plugin-dir <repo>/mods/flow-viewer` or `CLAUDE_CODE_PLUGIN_DIRS`, and both hot-reload (plugin-authoring `reference.md:43`). `scripts/sync-claude-config.sh` links only `agents/*.md` and `hooks/*.sh` (`/Users/kenobi/git/hub/claude-code/scripts/sync-claude-config.sh:51-64`). It is not extended in this work.
3. **Question it answers at a glance: (a) What is running now** (mockup a). Only (a) is fully observable. (b) and (c) appear as annotations, each limited to what the data supports:
   - (b) **when** the advisor was called, and **which boss checkpoint** it most likely served. That checkpoint is inferred and labelled as inferred. The advice text is not shown.
   - (c) **which lead retried or stopped which slice**, as in the lower half of mockup c. No fork layer with scores exists to render.
4. **Stable structure.** Nodes are keyed on role and slice ID, never on agent name. Each attempt is keyed on its own `agentId` (section 4).

## 1. What the screenshot shows versus what exists

| Graphic element | Real counterpart | Rendered? |
|---|---|---|
| Lead box ("main session") | The main loop, which is `boss` here (`/Users/kenobi/git/hub/claude-code/.claude/settings.json:5`) | Yes |
| Subagents with done/running | `agent.spawn` / `agent.report` / `$.agent.list()` | Yes, as status and label. No % bar: the API has no progress percentage. |
| "runs in a worktree" | `AgentInfo.cwd` | Yes, a marker |
| Advisor "before a plan / same error x2 / before done" | This pipeline defines only blocked-slice and before-done checkpoints (`/Users/kenobi/git/hub/claude-code/agents/boss.md:125-126`), and explicitly no before-plan checkpoint (`boss.md:128`) | Yes, markers with inferred reasons |
| Advisor "last advice", "tokens read 766k" | Not in the verified types (2.3) | No |
| "JEV fork layer", forks, scores, sharp/split | No counterpart. Retry or stop is decided in prose by the leads (`/Users/kenobi/git/hub/claude-code/agents/coding-lead.md:49-57`, `/Users/kenobi/git/hub/claude-code/agents/test-lead.md:182-198`) | No. Replaced by retry/stop annotations on slices. |
| Session log | Built from the events below | Yes |
| Bottom status bar | `$.ui.status(text)` | Yes |

## 2. Data sources (grounded)

### 2.1 What this repo produces at run time: nothing renderable
- `hooks/agent-allowlist-guard.sh` writes no log. It allows silently or prints a deny JSON (`/Users/kenobi/git/hub/claude-code/hooks/agent-allowlist-guard.sh:34-52`).
- `hooks/pre-handback-architect-gate.sh` keeps only per-agent deny counters in `$TMPDIR/claude-architect-gate/*.denies`, and deletes them on success (`/Users/kenobi/git/hub/claude-code/hooks/pre-handback-architect-gate.sh:108-132`).
- `hooks/post-edit-format.sh` is a formatter (`/Users/kenobi/git/hub/claude-code/.claude/settings.json:7-17`).
- Boss's task list holds one task per implementation run, with subject `impl: <absolute repo path> | <task slug> | <subagent_type> "<name>"` (`/Users/kenobi/git/hub/claude-code/agents/boss.md:61-63`). It is opt-in and lives only in the session (AGENTS.md "Task Tools Are Opt-In").

### 2.2 Hand-back formats parsed (first lines or line prefixes only)
- Architect: first line `STATUS: DESIGN` or `STATUS: BLOCKED-AMBIGUOUS` (`pre-handback-architect-gate.sh:7-9,44-56`).
- Test-lead: first line `TEST-STATUS: READY|GAPS|BLOCKED`. `BLOCKED:` and `GAP:` lines count only outside fenced blocks (`pre-handback-architect-gate.sh:10-12,58-79`).
- Coding-lead: one `BLOCKED: <slice>` line per stopped slice (`/Users/kenobi/git/hub/claude-code/agents/coding-lead.md:57,77`).
- Test-lead stopped slice: `BLOCKED:` followed by the slice ID (`/Users/kenobi/git/hub/claude-code/agents/test-lead.md:198`).
- Test specialists: first line `SLICE: <slice id> (<your agent name>)` (`/Users/kenobi/git/hub/claude-code/agents/test-writer.md:74`, `/Users/kenobi/git/hub/claude-code/agents/gherkin-writer.md:76`, `/Users/kenobi/git/hub/claude-code/agents/parameter-tester.md:81`).
- Coder: no structured slice line; its report is a free-form summary (`/Users/kenobi/git/hub/claude-code/agents/coder.md:26`). Section 4.3 closes this gap.

### 2.3 Mod API events (this build's types: `/private/tmp/claude-501/bundled-skills/2.1.337/361976e2fb1a42dff99080823b44e47b/plugin-authoring/types/claude-code.d.ts`; the path changes per build)
- `agent.spawn` input: `subagentType`, `description`, `name?`, `parentAgentId?` (absent means main), `fork`, `background`, `cwd?`, `resume?.agentId` (d.ts:588-764; especially 613, 622, 667, 689, 735-741, 751). Result: `agentId`, `model` (d.ts:777-799).
- `agent.report` input: `agentId`, `parentAgentId?`, `subagentType`, `status: 'completed'|'failed'|'stopped'`, `text` (d.ts:453-489). Observed only: always `next(e)`, never rewritten or consumed.
- `$.agent.list()` gives `AgentInfo`: `id`, `type`, `status`, `parentId?`, `label`, `startTime`, `cwd`, `model?` (d.ts:193-282).
- `turn.step` result: `serverToolUses?[]`, each with `name` (`advisor`), `input`, `startedAt`, `endedAt?` (d.ts:21996, 22017-22043). The step's `agentId?` is absent on main (d.ts:21939). There is no advice text and no advisor token count.
- `tool.call` on `TaskCreate` in main gives the task slug (`boss.md:63`).

## 3. Placement and shape

Files:
- `mods/flow-viewer/.claude-plugin/plugin.json`: name `flow-viewer`, `"types": "./types/index.d.ts"`
- `mods/flow-viewer/hooks/hooks.json`: `{ "modules": ["./register.tsx"] }`
- `mods/flow-viewer/hooks/register.tsx`: the hooks
- `mods/flow-viewer/types/index.d.ts`: the `PluginState` contract
- `mods/flow-viewer/hooks/*.test.tsx`: run by `claude plugin test`
- README.md / SETUP.md: a "Flow viewer (optional)" section giving the `--plugin-dir` line
- `.gitignore` (modify: add `mods/flow-viewer/.claude-plugin/types/`)
- `README.md` (modify: add a "Flow viewer (optional)" section with the `claude --plugin-dir <repo>/mods/flow-viewer` line)
- `mods/flow-viewer/hooks/register.test.tsx` (create, for `claude plugin test`)

Surfaces:
- **Pane** `flow` (mockup a), opened by `/agentflow-kenobi` through `$.ui.open({ id: 'flow', title: 'Pipeline flow' })`. It is never opened unasked.
- **Status line**: `running <n> . blocked <b> . advisor <k>`. Phase one's status line is identity only. The counts belong to a later phase.
- **Session log**: the last 50 events.

## 4. Graph model: stable nodes, per-dispatch attempts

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
1. **At dispatch (required for coders).** New convention: a lead's Agent `description` starts with `<slice id>: `. Edits:
   - `/Users/kenobi/git/hub/claude-code/agents/coding-lead.md:31`
   - `/Users/kenobi/git/hub/claude-code/agents/test-lead.md:132`
2. **At hand-back.** The `SLICE:` first line from test specialists confirms the ID. If it disagrees with the description prefix, the attempt is filed under the report's ID and flagged "slice mismatch".
3. **Fallback.** With neither, the attempt shows "slice ?" under its parent role. Nothing is guessed from the prompt.
- Optional: a `SLICE:` first line for coders in `/Users/kenobi/git/hub/claude-code/agents/coder.md:26`.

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

### 4.5 Advisor markers
- Each `turn.step` with a `serverToolUses` entry named `advisor` adds a marker on the node of that step's loop.
- Inferred reason, main loop only:
  - `blocked-slice checkpoint (boss.md:125)` if the latest lead report had a `BLOCKED:` line and main has not spawned since.
  - Else `before-done checkpoint (boss.md:126)` if every attempt has finished and architect, test-lead, coding-lead, or coder was dispatched.
  - Else `unclassified`.
- Advisor calls in architect or the leads are always `unclassified` (`coding-lead.md:55`, `test-lead.md:196` define no checkpoint).
- Every inferred reason carries the word "inferred".

### 4.6 Persistence across restarts
- The graph lives in `$.state` and is mirrored to `$.store` under the plan key (last 20 plans).
- `session.start` restores plans and joins them with `$.agent.list()` by `agentId`.

## 5. Behavioral contract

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

## 6. Implementation plan
1. Write `types/index.d.ts`: `PluginState['flow-viewer']` = `{ plans, roles, slices, attempts, advisor, log }`, keyed as in 4.2.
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
6. Run `claude plugin validate`, `tsc -p mods/flow-viewer`, and `claude plugin test mods/flow-viewer`. The existing `tests/hooks/run.sh` covers only the bash gate (`/Users/kenobi/git/hub/claude-code/tests/hooks/run.sh:1-4`) and stays unchanged.

## 7. Out of scope
- The fork-layer view as drawn in mockup (c), top half: fork counts, scores, sharp/split routing.
- Advisor advice text and advisor token totals.
- Progress percentages and an effort meter.
- Model-name claims from the graphic.
- A static diagram, an HTML report, or a published page.
- Changes to `scripts/sync-claude-config.sh`.
- Sharing the mod.
- `mutation-tester`.
- Any blocking, denying, or rewriting of tool calls, spawns, or reports.

## 8. Open risks
- **R1, glance question.** The user chose (a). (b) can show when the advisor was called and an inferred trigger, but not the advice. (c) can show only the lead-level retry/stop table, not the fork layer.
- **R2, slice ID at dispatch** depends on the description convention. Without it, attempts show "slice ?".
- **R3, BLOCKED line parsing.** Coding-lead names "the slice name" (`coding-lead.md:57`); test-lead names "the slice ID" (`test-lead.md:198`). Match the first token against known IDs, and show unmatched lines at plan level as "BLOCKED (unmatched)".
- **R4, advisor reason** is heuristic. With no advisor enabled (`/Users/kenobi/git/hub/claude-code/README.md:73-81`), no markers appear.
- **R5, API volatility.** The types are per build (2.1.337). Type-check on each build.
- **R6, restart join.** Whether `$.agent.list()` lists agents from a previous process has not been checked live (d.ts:650-656). `$.store` is the fallback.
- **R7, Task tools off** (README.md:67): no slug, so no carry-over linking.
- **R8, nested spawns** from leads are visible per d.ts:643-667 and 21935-21937. This needs one live check at spawn depth 2 (`/Users/kenobi/git/hub/claude-code/.claude/settings.json:3`).

## 9. Practices the skill recommends

Source: the plugin-authoring skill, bundled at /private/tmp/claude-501/bundled-skills/2.1.337/361976e2fb1a42dff99080823b44e47b/plugin-authoring/ (SKILL.md and reference.md).

- Build a panel or live view as a pane mod, not a web page. Pages are for documents to read or send.
- Declare every `$.state` key in the types contract. `claude plugin validate` checks the module against it.
- Keep values a drawing reads in atoms. Writing to an atom redraws its readers.
- Pass events through with `next(e)` unless you mean to answer. Rewrite only with `next({ ...e, ... })`.
- Mind the width. A pane opened unasked needs 144 columns. After the person has opened that pane once, 110 columns is enough. Source: https://code.claude.com/docs/en/plugins/mods/interface#when-a-pane-waits-for-a-wider-terminal.
- Check in this order: `claude plugin validate`, then `tsc -p` against the types, then `claude plugin test`, with tests seeded from earlier stored state.
- Read failures in the transcript. Hot reload prints one dim line per failed hook, and `claude --debug` logs every occurrence.
- Offer to share once, after the mod has loaded and the person has seen it work. Ask whether the repository should be public or private before creating anything. Claude Code requires a .claude-plugin/marketplace.json for distribution. The secret scan is a step of the plugin-authoring skill, not a Claude Code requirement.

## 10. Phase one scope

### In scope
- The slash command that toggles the pane.
- The pane showing the session name and the root agent name.
- The toggle keeping no stored flag: /agentflow-kenobi closes the pane if $.ui.panes() lists it, and opens it otherwise.
- The status line through $.ui.status, with the forced "⚠ flow-viewer:" prefix.
- /agentflow-kenobi is registered in session.start, and command.run returns {}.

### Out of scope for phase one
- The subagent tree.
- Advisor markers.
- Retry and stop annotations.
- Persistence across sessions.
- Sharing.

### Live checks needed before build
1. With boss set only by the "agent" setting and no --agent flag, do agent_type on classic.SessionStart and $.session.info().agentType both read "boss"? Does not block the build.
2. With no agent at all, are both values absent? Then the label must be "(no agent)". Does not block the build.
3. Does classic.SessionStart give session_title after `claude -n test`? After a mid-session /rename, which event carries the new name? The bundled types also put session_title on UserPromptSubmit; test that too. Does not block the build.
4. After a hot reload, is the pane still open, and does $.ui.panes() list it? Then /agentflow-kenobi must close it. Does not block the build.
5. Does the pane survive /clear and /resume? Does not block the build.
6. Is /agentflow-kenobi already taken by a built-in command or another plugin? A taken name throws and skips the rest of session.start. Blocks the build.

Check 6 can be done before build: type / in a Claude session without the mod and look for agentflow-kenobi in the command list.

### Open question
- Still open: the status-line id length (default 8 characters).
- Still open: whether a mid-session /rename refreshes the name. This waits on live check 3.
- Still open: README or SETUP for the launch line (default README).

## 11. Phase-one findings

- Identity in $.state: classic.SessionStart does not fire on a hot reload, and module variables reset on one. So the captured session name and agent are kept in $.state.
- Esc closes a pane only when it is opened with closeOnEscape: true. Source: https://code.claude.com/docs/en/plugins/mods/interface (keys table).
- $.ui.panes(), $.session.id(), and $.session.info().agentType are types-only. Their source is the bundled API types, not the docs.
- The full Gherkin contract is in the architect's report and is not in this file.
