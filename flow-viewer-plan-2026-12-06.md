# Flow Viewer: Technical Specification and Behavioral Contract

## Decisions recorded (user, 2026-12-06)
- Direction: the flow viewer is a Claude Code mod for now. A Rust app is parked. Panes need a mod. A status-line command or a settings hook can show session data without one.
- Glance question: (a) what is running now.
- Location: `mods/flow-viewer/` in this repo.
- Slice IDs: coding-lead and test-lead dispatch descriptions will start with the slice ID in a later phase (`agents/coding-lead.md:31`, `agents/test-lead.md:132`). This plan does not make that edit; it is in flow-viewer-later-phases-2026-12-06.md.
- Tests: `mods/flow-viewer/hooks/register.test.tsx` (B-01 to B-19, B-39), `boss-row.test.tsx` and `boss-params.test.tsx` (B-20 to B-37). Phase three changes B-39 and adds B-38 and B-40 to B-60.
- Phase one: a slash command toggles the pane on and off. The command is `/agentflow-kenobi` (the last item in this list); the first design used /flow.
- The phase-one pane shows two things: the current session's name, and the root agent's name. The root agent is this session's main agent.
- The phase-one toggle keeps no stored flag. /flow closes the pane if $.ui.panes() lists it, and opens it otherwise. This stays correct after a close by the person (Ctrl+X then X, or Esc), after a hot reload, and after /clear or /resume. The pane is not saved to $.store.
- Phase three adds the session's other agents to the pane, as a tree of cards (section 4). Slices, attempts and advisor markers are later phases.
- Phase-one scope and the open questions are in section 10.
- The architect reviews the plan against the Claude Code docs before any build.
- Unnamed sessions: the pane shows no session row (B-12). The status line shows the first 8 characters of the session id, from $.session.id(); its source is the bundled API types only, not the docs.
- The pane shows the custom session name when one is set. It reaches a mod only as session_title at classic.SessionStart. The auto-generated title and the default display name never reach a mod.
- Phase one includes a status line through $.ui.status. Every such line starts with a forced "⚠ flow-viewer:" prefix. This is not the statusLine setting, which a plugin cannot supply.
- Phase one stays a pane mod, not a plain status-line command.
- Test runner: `claude plugin test`, with no TypeScript install in this repo. Phase one has no type-checking against the API types.
- Esc: the pane's open call includes `closeOnEscape: true`, so Esc closes the pane as well as Ctrl+X then X.
- Status line: always on, from session start, whether or not the pane is open.
- Status line text: "agent <label> · session <name>" when a custom name is set; "agent <label> · session id <first 8 characters of the id>" otherwise. The engine adds the "⚠ flow-viewer:" prefix. The 8-character length is pinned by B-18.
- Root agent label: "(no agent)" when neither agent_type nor $.session.info().agentType is set.
- Phase one stores the captured session name and root agent in $.state. It writes nothing to $.store. The toggle keeps no stored flag.
- Command name: `/agentflow-kenobi`, replacing `/flow`. The user chose it so the command won't collide with a built-in or another plugin's command. The pane id stays `flow`. Check the name in the command typeahead before the build.

## Candidate view mockups

Labels used in the mockups:
- **ILLUSTRATIVE**: invented sample values.
- **SCREENSHOT CLAIM**: taken from `/Users/kenobi/Desktop/Screenshot 2026-10-21 at 10.33.02 PM.png`, unverified.
- `file:line`: a rule in this repo.

Every agent id, slice ID, task slug, timestamp, and label in these mockups is ILLUSTRATIVE unless marked otherwise. Role names, report first lines, and the `BLOCKED:` and `SLICE:` formats come from the repo.

Mockup (a) is the long-range target. Phase three draws part of it: agent cards on gutter lines with ▶ and ◀ markers, with no slice, attempt, worktree or session-log rows (section 4). Mockups (b) and (c) are later-phase work (flow-viewer-later-phases-2026-12-06.md).

### (a) What is running now: live subagent tree (fully supported by the API)

```
+-- Pipeline flow : what is running now ----------------------------------+
| plan  <repo> | flow-viewer                                (ILLUSTRATIVE) |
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
 endedAt per advisor call (claude-code.d.ts:22114-22140 in 2.1.339, moved from 22017-22043); no advice text,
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
2. **Where it lives.** In this repo, under `mods/flow-viewer/`. The branch name `flow-viewer-mod` points to this repo. It loads with `claude --plugin-dir <repo>/mods/flow-viewer` or `CLAUDE_CODE_PLUGIN_DIRS`, and both hot-reload (plugin-authoring `reference.md:43`). `scripts/sync-claude-config.sh` links only `agents/*.md` and `hooks/*.sh` (`scripts/sync-claude-config.sh:51-64`). It is not extended in this work.
3. **Question it answers at a glance: (a) What is running now** (mockup a). Only (a) is fully observable. (b) and (c) appear as annotations, each limited to what the data supports:
   - (b) **when** the advisor was called, and **which boss checkpoint** it most likely served. That checkpoint is inferred and labelled as inferred. The advice text is not shown.
   - (c) **which lead retried or stopped which slice**, as in the lower half of mockup c. No fork layer with scores exists to render.
4. **Stable structure.** Phase three keys each card on its agent id (`agentId` from `agent.spawn`, `id` from `$.agent.list()`). The later phases key nodes on role and slice ID, never on agent name, and each attempt on its own `agentId` (flow-viewer-later-phases-2026-12-06.md, section 1).
5. **Phases.** Phase one shipped (0f9ec21): the toggle, the session name and root agent rows, and the identity status line. Phase two round A shipped (da7a161, after the WIP commit 47b796b): the Boss card, flat agent cards and the pane_columns setting; 2337112 then indented child cards one level. Phase three, this run, is the agent tree of section 4. Later phases are in flow-viewer-later-phases-2026-12-06.md.

## 1. What the screenshot shows versus what exists

| Graphic element | Real counterpart | Rendered? |
|---|---|---|
| Lead box ("main session") | The main loop, which is `boss` here (`.claude/settings.json:5`) | Yes: the Boss card (phase two) |
| Subagents with done/running | `agent.spawn` / `agent.report` / `$.agent.list()` | Yes, as cards with type, status, description and the last message (phase three). No % bar: the API has no progress percentage. |
| Lines between agents, messages flowing | `agent.spawn` `parentAgentId` and `prompt`; `agent.report` `text` | Yes, as gutter lines with ▶ (sent down) and ◀ (reported up) markers (phase three). No animation. |
| "runs in a worktree" | `AgentInfo.cwd` | Later phase |
| Advisor "before a plan / same error x2 / before done" | This pipeline defines only blocked-slice and before-done checkpoints (`agents/boss.md:125-126`), and explicitly no before-plan checkpoint (`agents/boss.md:128`) | Later phase: markers with inferred reasons |
| Advisor "last advice", "tokens read 766k" | Not in the verified types (2.3) | No |
| "JEV fork layer", forks, scores, sharp/split | No counterpart. Retry or stop is decided in prose by the leads (`agents/coding-lead.md:49-57`, `agents/test-lead.md:182-198`) | No. Later phase: retry/stop annotations on slices. |
| Session log | Built from the events in 2.3 | Later phase |
| Bottom status bar | `$.ui.status(text)` | Yes, identity only (phase one). Counts are a later phase. |

## 2. Data sources (grounded)

### 2.1 What this repo produces at run time: nothing renderable
- `hooks/agent-allowlist-guard.sh` writes no log. It allows silently or prints a deny JSON (`hooks/agent-allowlist-guard.sh:34-52`).
- `hooks/pre-handback-architect-gate.sh` keeps only per-agent deny counters in `$TMPDIR/claude-architect-gate/*.denies`, and deletes them on success (`hooks/pre-handback-architect-gate.sh:108-132`).
- `hooks/post-edit-format.sh` is a formatter (`.claude/settings.json:7-17`).
- Boss's task list holds one task per implementation run, with subject `impl: <absolute repo path> | <task slug> | <subagent_type> "<name>"` (`agents/boss.md:61-63`). It is opt-in and lives only in the session (AGENTS.md "Task Tools Are Opt-In").

### 2.2 Hand-back formats parsed (first lines or line prefixes only)
Used only by the later phases.
- Architect: first line `STATUS: DESIGN` or `STATUS: BLOCKED-AMBIGUOUS` (`pre-handback-architect-gate.sh:7-9,44-56`).
- Test-lead: first line `TEST-STATUS: READY|GAPS|BLOCKED`. `BLOCKED:` and `GAP:` lines count only outside fenced blocks (`pre-handback-architect-gate.sh:10-12,58-79`).
- Coding-lead: one `BLOCKED: <slice>` line per stopped slice (`agents/coding-lead.md:57,77`).
- Test-lead stopped slice: `BLOCKED:` followed by the slice ID (`agents/test-lead.md:198`).
- Test specialists: first line `SLICE: <slice id> (<your agent name>)` (`agents/test-writer.md:74`, `agents/gherkin-writer.md:76`, `agents/parameter-tester.md:81`).
- Coder: no structured slice line; its report is a free-form summary (`agents/coder.md:26`). The later-phase document, section 1, closes this gap.

### 2.3 Mod API events (claude-code.d.ts, build 2.1.339. The engine writes a copy for this mod to `mods/flow-viewer/.claude-plugin/types/claude-code/index.d.ts`, which is gitignored; the bundled-skill path changes per build and per machine. Line numbers are against that copy.)
- `agent.spawn` input (588-764): `prompt` (608), `description` (613), `subagentType` (622), `parentAgentId?` (667; absent means main), `background` (682), `fork` (689), `isTeammate?` (696), `workflow?` (708), `resume?.agentId` (735-741), `name?` (751), `cwd?` (763). Result (777-799): `model` (782), `agentId?` (790). Unchanged from 2.1.337.
- `agent.report` input: `agentId`, `parentAgentId?`, `subagentType`, `status: 'completed'|'failed'|'stopped'`, `text` (453-489). Unchanged. The mod always returns `next(e)`'s result unchanged.
- `$.agent.list()` gives `AgentInfo` (193-357; start unchanged, the type now runs past 282): `id` (202), `description` (215), `type` (222), `status` (231; `AgentStatus` 923), `parentId?` (236), `name?` (251), `kind` (256), `label` (269: the latest progress summary, else `description`), `startTime` (273), `cwd` (277), `model?` (282). It carries no prompt and no report text.
- `turn.step` result: `serverToolUses?[]` (22093, moved from 21996), each with `name` (`advisor`), `input`, `startedAt`, `endedAt?` (22114-22140, moved from 22017-22043). The step's `agentId?` is absent on main (22036, moved from 21939). There is no advice text and no advisor token count. Used only by the later phases.
- `tool.call` on `TaskCreate` in main gives the task slug (`agents/boss.md:63`). Used only by the later phases.

## 3. Placement and shape

Files:
- `mods/flow-viewer/.claude-plugin/plugin.json`: name `flow-viewer`, `"types": "./types/index.d.ts"`, `userConfig.pane_columns` (number, default 96, min 24)
- `mods/flow-viewer/hooks/hooks.json`: `{ "modules": ["./register.tsx"] }`
- `mods/flow-viewer/hooks/register.tsx`: the hooks
- `mods/flow-viewer/types/index.d.ts`: the `PluginState` contract
- `mods/flow-viewer/hooks/*.test.tsx`: run by `claude plugin test`
- `mods/flow-viewer/tsconfig.json` and `mods/flow-viewer/.claude-plugin/types/`: written by the engine; gitignored and not tracked
- `.gitignore`: ignores both
- `README.md`: the "Flow viewer (optional)" section

Surfaces:
- **Pane** `flow`, opened only by `/agentflow-kenobi` through `$.ui.open({ id: 'flow', title: 'Pipeline flow', closeOnEscape: true, columns })`. `columns` is the `pane_columns` setting: 96 by default, and 96 when the value is not a whole number of at least 24. It is never opened unasked.
- **Status line**: identity only: `agent <label> · session <name>`, or `agent <label> · session id <first 8 characters>`. The counts `running <n> . blocked <b> . advisor <k>` are a later phase.
- **Session log**: a later phase.

## 4. Agent tree (phase three)

The earlier sections 4 to 6 (the graph model with plan, role, slice and attempt keys; advisor markers; $.store persistence; the later behavioral contract and its implementation plan; and the prompt edits to agents/coding-lead.md and agents/test-lead.md) moved to flow-viewer-later-phases-2026-12-06.md. They are not built in phase three.

### 4.1 State
- `agentNodes`: `AgentNode[]` in spawn order; each node is `{ id, parentId?, type, name?, label, status, message? }`. `status` is running, waiting, idle, completed, failed or stopped. `message` is `{ dir: 'down' | 'up', text }`, with text at most 120 characters (SNIPPET).
- `droppedIds`: the ids of finished nodes the cap has dropped; the count shown is its length.
- Both live in $.state and are declared in `types/index.d.ts`. Nothing goes to $.store.

### 4.2 Sources
- `agent.spawn`, after `next(e)` gives an `agentId` (never for a teammate or a workflow agent): add the node, or refresh it on a resume; the message goes down from `prompt`.
- `agent.report`, after `next(e)`, for a known node only: the status and an up message from `text`.
- `session.start`: rebuild from `$.agent.list()` (`local_agent` entries). An unlisted finished node is kept; an unlisted running or waiting node is dropped.
- `ui.render`: a live listing overrides a stored running or waiting status.

### 4.3 Drawing
- Root column: the Session name row (when set), the Root agent row, the Boss card (unchanged), then one Box with `overflowY="scroll"` holding the agent tree and the overflow line.
- Card: 5 rows drawn in characters in a `mono` Box: the title (name, else type) on the top border, `<type> · <status>`, the description, and the message (`▶ ` prompt or `◀ ` report, first line, cut with `…`). A card narrower than 11 columns, or with text outside printable ASCII, is a Box with `borderStyle="round"` instead.
- Gutter: 3 columns per level: `│  `; then `├` or `└` (last child), the marker (▶ down, ◀ up, ─ none) and a space; then `│  ` or spaces down the rest of the subtree.
- Width: a card at depth d is `bodyColumns − 3·d` wide.
- Cap: at most 12 nodes are kept. Past that, the oldest finished node with no child is dropped; running and waiting nodes never are. The overflow line reads `… <n> finished agent(s) not shown`.

## 5. Behavioral contract (phase three)

The contract is B-38 to B-60 (B-39 changed) in the architect's report of 2026-12-09 and is not in this file. The earlier section 5 contract is in flow-viewer-later-phases-2026-12-06.md.

## 6. Implementation plan (phase three)
1. `types/index.d.ts`: add `AgentNode`, `agentNodes` and `droppedIds`.
2. `register.tsx`: atoms and constants (NODE_CAP 12, SNIPPET 120, gutter 3); pane_columns fallback 96; spawn, report and session.start hooks; the ui.render tree. Every hook returns `next(e)`'s result unchanged.
3. Tests: change B-39; add B-38 and B-40 to B-60.
4. README section, plugin.json description, `.gitignore`.
5. Run `claude plugin validate mods/flow-viewer` and `claude plugin test mods/flow-viewer`. There is no `tsc` step: this repo has no TypeScript install. `tests/hooks/run.sh` covers only the bash gate (`tests/hooks/run.sh:1-4`) and stays unchanged.
6. Commit nothing; the changes stay in the working tree for review.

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
- A timed "packet" animation along the lines.
- Status-line counts, advisor markers, the session log, slices and attempts, and $.store persistence (later phases).

## 8. Open risks
- **R1, glance question.** The user chose (a). Phase three answers it at agent level (cards and lines), not at slice or attempt level.
- **R2, width.** The pane asks for 96 columns, but the dock grants at most 45% of the terminal's columns and at least 24, and a width the person dragged wins (claude-code.d.ts:11081-11093). It reaches 96 only from about 214 terminal columns; at 160 it is 72. Cards fit any width; below 11 columns a card falls back to a bordered Box.
- **R3, glyph width.** ▶ and ◀ may be missing from, or wide in, the person's font; such a glyph keeps its own width and can shift its row (claude-code.d.ts:1472-1474). If the gutter misaligns live, switch the markers to `>` and `<`.
- **R4, text outside printable ASCII.** Such a card falls back to `borderStyle="round"`. Off the terminal a border keeps the surface's own measure (claude-code.d.ts:1469-1470), so the gutter may not line up with it there.
- **R5, API volatility.** The types are per build (2.1.339). There is no TypeScript install, so only `claude plugin validate` checks the module against the types.
- **R6, restart join.** A rebuild drops running nodes that `$.agent.list()` no longer lists and keeps finished ones. Whether the list holds agents from an earlier process has not been checked live (claude-code.d.ts:650-656).
- **R7, workflow agents.** They are left out at spawn, but `AgentInfo` has no workflow flag, so a rebuild can add them. The Boss card's rebuild (`register.tsx:150-153`) has the same limit.
- **R8, nested spawns** from leads are visible to a hook (claude-code.d.ts:643-667, 22029-22036; the second range moved from 21935-21937). This needs one live check at spawn depth 2 (`.claude/settings.json:3`).
- **R9, status between spawn and report** comes from the render-time `$.agent.list()`. When the list fails, the stored status shows.
- **R10, scrolling.** `overflowY` scrolls only in the terminal; other surfaces scroll the whole tree (claude-code.d.ts:1452).
- **R11, untracked tsconfig.json.** `mods/flow-viewer/tsconfig.json` and the file it extends are written by the engine; both are git-ignored (.gitignore) and untracked, and they stay that way, because tracking only tsconfig.json would ship an `extends` that is broken on every fresh clone.

## 9. Practices the skill recommends

Source: the plugin-authoring skill bundled with Claude Code (SKILL.md and reference.md), build 2.1.339. The bundle path changes per build and per machine.

- Build a panel or live view as a pane mod, not a web page. Pages are for documents to read or send.
- Declare every `$.state` key in the types contract. `claude plugin validate` checks the module against it.
- Keep values a drawing reads in atoms. Writing to an atom redraws its readers.
- Pass events through with `next(e)` unless you mean to answer. Rewrite only with `next({ ...e, ... })`.
- Mind the width. `/agentflow-kenobi` opens the pane in answer to the person's command, so the engine places it at any terminal width: docked beside a fullscreen transcript from 110 columns, else inline above the prompt. The 144-column floor, and the 110-column floor for an id the person opened before and has not closed by hand, apply only to a pane a plugin opens unasked (from a timer or session.start, say); such a pane waits undrawn below the floor. This mod never opens one unasked. The open asks for `columns` (96 by default); the dock grants at most 45% of the terminal's columns and at least 24. Source: claude-code.d.ts 2.1.339, `PaneOpenArgs` (11000-11007), `columns` (11081-11093) and `UiOpenResult` (22799-22807).
- Check in this order: `claude plugin validate`, then `claude plugin test`, with tests seeded from earlier stored state. This repo has no TypeScript install, so there is no `tsc -p` step.
- Read failures in the transcript. Hot reload prints one dim line per failed hook, and `claude --debug` logs every occurrence.
- Offer to share once, after the mod has loaded and the person has seen it work. Ask whether the repository should be public or private before creating anything. Claude Code requires a .claude-plugin/marketplace.json for distribution. The secret scan is a step of the plugin-authoring skill, not a Claude Code requirement.

## 10. Phase scope

### Phases
- Phase one (shipped, 0f9ec21): /agentflow-kenobi toggles the pane; the pane shows the session name (only when a custom name is set) and the root agent; an always-on identity status line. Tests B-01 to B-19.
- Phase two, round A (shipped, da7a161; WIP 47b796b): the Boss card reads "working" or "idle", counting background agents through $.agent.list(); one flat card per active agent; the pane_columns setting (default 96, min 24). Tests B-20 to B-37. Then 2337112 indented child cards one level under their parent (B-39).
- Phase three (this run): the agent tree of section 4, replacing the flat and indented cards, and the pane_columns fallback of 96. Tests B-38 to B-60.
- Later phases: flow-viewer-later-phases-2026-12-06.md.

### In scope for phase three
- Cards for every agent of the session's tree, nested under their parent on gutter lines.
- ▶ and ◀ markers and the first line of the last prompt or report on each card.
- At most 12 kept nodes, with an overflow line; a scrolling card region.
- The pane_columns fallback of 96; the README, plugin.json and .gitignore updates.

### Out of scope for phase three
- Status-line counts (the status line stays identity only), advisor markers, the session log.
- Slices, attempts, retry and stop annotations, and $.store persistence.
- The prompt edits to agents/coding-lead.md and agents/test-lead.md.
- Animation and sharing.

### Live checks
1. With boss set only by the "agent" setting and no --agent flag, do agent_type on classic.SessionStart and $.session.info().agentType both read "boss"? Does not block the build.
2. With no agent at all, are both values absent? Then the label must be "(no agent)". Does not block the build.
3. Does classic.SessionStart give session_title after `claude -n test`? After a mid-session /rename, which event carries the new name? The bundled types also put session_title on UserPromptSubmit; test that too. Does not block the build.
4. After a hot reload, is the pane still open, and does $.ui.panes() list it? Then /agentflow-kenobi must close it. Does not block the build.
5. Does the pane survive /clear and /resume? Does not block the build.
6. Is /agentflow-kenobi already taken? Phase one shipped with this name (0f9ec21).
7. Do ▶ and ◀ draw one cell wide, with the gutter lined up with the cards (R3)? Does not block the build.
8. Does a child spawned by a lead at spawn depth 2 reach the agent.spawn hook with parentAgentId (R8)? Does not block the build.
9. Does the card region scroll with the wheel and the scroll keys in a docked pane? Does not block the build.

### Open questions
- Resolved: the status-line id length is 8 (B-18). The launch line is in README.md ("Flow viewer (optional)").
- Still open: whether a mid-session /rename refreshes the name. This waits on live check 3.

## 11. Findings

Phase one:
- Identity in $.state: classic.SessionStart does not fire on a hot reload, and module variables reset on one. So the captured session name and agent are kept in $.state.
- Esc closes a pane only when it is opened with closeOnEscape: true (claude-code.d.ts:11036-11047).
- $.ui.panes(), $.session.id(), and $.session.info().agentType are types-only. Their source is the bundled API types, not the docs.

Phase two, round A:
- The main loop's turn.start and turn.complete carry no agentId; a subagent's do. The Boss card relies on this (`register.tsx:197`, `:205`; B-25).
- The test kit takes turn.start, turn.complete, agent.spawn and agent.report answers bare, and agent.list answers in { value } (`hooks/boss-row.test.tsx:104-136`, `hooks/boss-params.test.tsx:93-104`).
- register(on, options) receives userConfig values with defaults filled in and validated (claude-code.d.ts:11518-11527), so the pane_columns fallback runs only for a value that reaches the module unusable. It is now 96, the same as the manifest default.
- The dock grants at most 45% of the terminal's columns (claude-code.d.ts:11081-11093).

Phase three:
- Off the terminal a Box border keeps the surface's own measure (claude-code.d.ts:1469-1470), so cards are drawn as characters in a mono Box and the gutter lines up with them. borderStyle "round" is kept only for the fallback card.
- overflowY "scroll" works in a Pane, one to a tree, in the terminal only (claude-code.d.ts:1444-1457).
- AgentInfo carries no prompt or report text (claude-code.d.ts:193-357). Messages come from agent.spawn's prompt (608) and agent.report's text (488) and are kept in $.state.
- The phase-three contract (B-38 to B-60) is in the architect's report of 2026-12-09 and is not in this file.
