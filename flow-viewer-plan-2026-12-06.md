# Flow Viewer: Technical Specification and Behavioral Contract

See [phase history](#10-phase-scope) for what shipped and the [later-phases backlog](flow-viewer-later-phases-2026-12-06.md) for what remains.

## Decisions recorded (user, 2026-12-06)
- Direction: the flow viewer is a Claude Code mod for now. A Rust app is parked. Panes need a mod. A status-line command or a settings hook can show session data without one.
- Glance question: (a) what is running now.
- Location: `mods/flow-viewer/` in this repo.
- Specialist dispatch descriptions start with the assigned slice ID. [Coding Lead](agents/coding-lead.md) · [Test Lead](agents/test-lead.md)
- Tests: `mods/flow-viewer/hooks/register.test.tsx` (B-01 to B-19, B-39), `boss-row.test.tsx` and `boss-params.test.tsx` (B-20 to B-37). Phase three changes B-39 and adds B-38 and B-40 to B-60.
- Phase one: a slash command toggles the pane on and off. The command is `/agentflow-kenobi` (the last item in this list); the first design used /flow.
- The phase-one pane shows two things: the current session's name, and the root agent's name. The root agent is this session's main agent.
- The phase-one toggle keeps no stored flag. `/agentflow-kenobi` closes the pane if `$.ui.panes()` lists it and opens it otherwise. This stays correct after a close by the person (Ctrl+X then X, or Esc), after a hot reload, and after /clear or /resume. The pane is not saved to `$.store`.
- Phase three added the session's other agents as a tree of cards. Later changes added slices, attempts, and advisor markers.
- The architect reviews the plan against the Claude Code docs before any build.
- Unnamed sessions: the pane shows no session row (B-12). The status line shows the first 8 characters of the session id, from $.session.id(); its source is the bundled API types only, not the docs.
- The pane shows the custom session name when one is set. It reaches a mod only as session_title at classic.SessionStart. The auto-generated title and the default display name never reach a mod.
- Phase one includes a status line through $.ui.status. Every such line starts with a forced "⚠ flow-viewer:" prefix. This is not the statusLine setting, which a plugin cannot supply.
- Phase one stays a pane mod, not a plain status-line command.
- Phase one used `claude plugin test`. The current plugin also has a pinned TypeScript check, listed in section 6.
- Esc: the pane's open call includes `closeOnEscape: true`, so Esc closes the pane as well as Ctrl+X then X.
- Status line: always on, from session start, whether or not the pane is open.
- Status line text: "agent <label> · session <name>" when a custom name is set; "agent <label> · session id <first 8 characters of the id>" otherwise. The engine adds the "⚠ flow-viewer:" prefix. The 8-character length is pinned by B-18.
- Root agent label (shown only as `agent <label>` on the status line; the pane has no Root agent row): "(no agent)" when neither agent_type nor $.session.info().agentType is set.
- Phase one stores the captured session name and root agent in $.state. It writes nothing to $.store. The toggle keeps no stored flag.
- Command name: `/agentflow-kenobi`, replacing `/flow`. The user chose it to avoid collisions. The pane id stays `flow`.

## Candidate view mockups

Labels used in the mockups:
- **ILLUSTRATIVE**: invented sample values.
- **SCREENSHOT CLAIM**: taken from `/Users/kenobi/Desktop/Screenshot 2026-10-21 at 10.33.02 PM.png`, unverified.
- `file:line`: a rule in this repo.

Every agent id, slice ID, task slug, timestamp, and label in these mockups is ILLUSTRATIVE unless marked otherwise. Role names, report first lines, and the `BLOCKED:` and `SLICE:` formats come from the repo.

Mockup (a) illustrates the information shown in the native agent tree and pipeline rows. The pane also animates prompts and reports along the tree gutters (section 4).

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
4. **Stable structure.** Cards use the agent ID (`agentId` from `agent.spawn`, `id` from `$.agent.list()`). The pipeline identifies slices within each role and keys attempts by agent ID. [Graph implementation](mods/flow-viewer/hooks/pipeline.ts)
5. **Phases.** See [phase history](#10-phase-scope) and the [remaining work](flow-viewer-later-phases-2026-12-06.md).

## 1. What the screenshot shows versus what exists

| Graphic element | Real counterpart | Rendered? |
|---|---|---|
| Lead box ("main session") | The main loop, which is `boss` here (`.claude/settings.json:5`) | Yes: the Boss card (phase two) |
| Subagents with done/running | `agent.spawn` / `agent.report` / `$.agent.list()` | Yes, as cards with type, status, description and the last message (phase three). No % bar: the API has no progress percentage. |
| Lines between agents, messages flowing | `agent.spawn` `parentAgentId` and `prompt`, plus `agent.report` `text` | Gutter packets move along the line, deliver the snippet to the receiving card, and briefly highlight its edge. |
| Session usage | `$.session.usage()` and `session.measure.rateLimits` | The header shows the higher of the available 5-hour and weekly percentages, a countdown when a valid 5-hour reset time is available and fits, and an animated ship on supported surfaces. |
| "runs in a worktree" | `AgentInfo.cwd` and VCS working-copy metadata | The card shows a distinct border and ref for a verified worktree. |
| Advisor "before a plan / same error x2 / before done" | This pipeline defines only blocked-slice and before-done checkpoints (`agents/boss.md:125-126`), and explicitly no before-plan checkpoint (`agents/boss.md:128`) | Inline markers show inferred reasons. |
| Advisor "last advice", "tokens read 766k" | Not in the verified types (2.3) | No |
| "JEV fork layer", forks, scores, sharp/split | Retry or stop is decided in prose by the leads (`agents/coding-lead.md:49-57`, `agents/test-lead.md:182-198`) | Pipeline rows show slice retries and stops. |
| Session log | Built from the events in 2.3 | Deferred to keep the pane compact. |
| Bottom status bar | `$.ui.status(text)` | Yes, identity only (phase one). Counts are a later phase. |

## 2. Data sources (grounded)

### 2.1 What this repo produces at run time: nothing renderable
- `hooks/agent-allowlist-guard.sh` writes no log. It allows silently or prints a deny JSON (`hooks/agent-allowlist-guard.sh:34-52`).
- `hooks/pre-handback-architect-gate.sh` keeps only per-agent deny counters in `$TMPDIR/claude-architect-gate/*.denies`, and deletes them on success (`hooks/pre-handback-architect-gate.sh:108-132`).
- `hooks/post-edit-format.sh` is a formatter (`.claude/settings.json:7-17`).
- Boss's task list holds one task per implementation run, with subject `impl: <absolute repo path> | <task slug> | <subagent_type> "<name>"` (`agents/boss.md:61-63`). It is opt-in and lives only in the session (AGENTS.md "Task Tools Are Opt-In").

### 2.2 Hand-back formats parsed (first lines or line prefixes only)
- Architect: first line `STATUS: DESIGN` or `STATUS: BLOCKED-AMBIGUOUS` (`pre-handback-architect-gate.sh:7-9,44-56`).
- Test-lead: first line `TEST-STATUS: READY|GAPS|BLOCKED`. `BLOCKED:` and `GAP:` lines count only outside fenced blocks (`pre-handback-architect-gate.sh:10-12,58-79`).
- Coding-lead: one `BLOCKED: <slice>` line per stopped slice (`agents/coding-lead.md:57,77`).
- Test-lead stopped slice: `BLOCKED:` followed by the slice ID (`agents/test-lead.md:198`).
- Test specialists: first line `SLICE: <slice id> (<your agent name>)` (`agents/test-writer.md:74`, `agents/gherkin-writer.md:76`, `agents/parameter-tester.md:81`).
- Coder: no structured slice line; its report is a free-form summary (`agents/coder.md:26`). The later-phase document, section 1, closes this gap.

### 2.3 Mod API events

Historical declaration line numbers below refer to build 2.1.339. The engine writes the declarations for its installed build to the gitignored `mods/flow-viewer/.claude-plugin/types/claude-code/index.d.ts`.

- `agent.spawn` input (588-764): `prompt` (608), `description` (613), `subagentType` (622), `parentAgentId?` (667; absent means main), `background` (682), `fork` (689), `isTeammate?` (696), `workflow?` (708), `resume?.agentId` (735-741), `name?` (751), `cwd?` (763). Result (777-799): `model` (782), `agentId?` (790). Unchanged from 2.1.337.
- `agent.report` input: `agentId`, `parentAgentId?`, `subagentType`, `status: 'completed'|'failed'|'stopped'`, `text` (453-489). Unchanged. The mod always returns `next(e)`'s result unchanged.
- `$.agent.list()` gives `AgentInfo` (193-357; start unchanged, the type now runs past 282): `id` (202), `description` (215), `type` (222), `status` (231; `AgentStatus` 923), `parentId?` (236), `name?` (251), `kind` (256), `label` (269: the latest progress summary, else `description`), `startTime` (273), `cwd` (277), `model?` (282). It carries no prompt and no report text.
- `turn.step` result: `serverToolUses?[]` (22093, moved from 21996), each with `name` (`advisor`), `input`, `startedAt`, `endedAt?` (22114-22140, moved from 22017-22043). The step's `agentId?` is absent on main (22036, moved from 21939). There is no advice text and no advisor token count.
- `tool.call` on `TaskCreate` in main gives the task slug (`agents/boss.md:63`).
- `$.session.usage()` seeds the usage header. `session.measure` pushes updated `five_hour` and `seven_day` windows with `percentUsed`.
- `$.clock.now()` timestamps messages and finished cards. The pane uses Client frame timers for packet motion and receives arrival and fault events through `ui.message` and `ui.fault`.

## 3. Placement and shape

Files:
- `mods/flow-viewer/.claude-plugin/plugin.json`: plugin manifest and settings `pane_columns` (default 96, minimum 24), `motion` (default on), and `finished_ttl_seconds` (default 10, minimum 1)
- `mods/flow-viewer/hooks/hooks.json`: `{ "modules": ["./register.tsx"] }`
- `mods/flow-viewer/hooks/register.tsx`: the hooks
- `mods/flow-viewer/types/index.d.ts`: the `PluginState` contract
- `mods/flow-viewer/hooks/*.test.tsx`: run by `claude plugin test`
- `mods/flow-viewer/tsconfig.json` and `mods/flow-viewer/.claude-plugin/types/`: written by the engine; gitignored and not tracked
- `.gitignore`: ignores both
- [Setup](SETUP.md#5-flow-viewer-dependencies) documents the plugin's pinned development dependencies.

Surfaces:
- **Pane** `flow`, opened only by `/agentflow-kenobi` through `$.ui.open({ id: 'flow', title: 'Pipeline flow', closeOnEscape: true, columns })`. `columns` is the `pane_columns` setting: 96 by default, and 96 when the value is not a whole number of at least 24. It is never opened unasked.
- **Status line**: identity only: `agent <label> · session <name>`, or `agent <label> · session id <first 8 characters>`. The counts `running <n> . blocked <b> . advisor <k>` are a later phase.

## 4. Native agent tree and Detailed Cards

The pane shows live agent cards and session-scoped plan, role, slice, and attempt history. See the [later-phases backlog](flow-viewer-later-phases-2026-12-06.md) for cross-session persistence and pending verification.

### 4.1 State
- `agentNodes` keeps the cards in spawn order with their agent IDs, parent IDs, type, name, description, status, and optional `message`, `received`, and `finishedAt` fields. Both message fields hold a direction, a snippet of up to 120 characters, and an optional timestamp.
- `rootMessage` holds the most recent report delivered to the root. `droppedIds` records expired agent IDs so a rebuild can skip their stale roster entries and still revive a genuinely active agent.
- These keys are declared in `types/index.d.ts` and live in `$.state` for the session. Cross-session storage is part of the later-phase plan.

### 4.2 Sources
- `agent.spawn`, after `next(e)` gives an `agentId` (never for a teammate or a workflow agent): add the node, or refresh it on a resume; the message goes down from `prompt`.
- `agent.report`, after `next(e)`, for a known node only: the status and an up message from `text`.
- `session.start`: rebuild from `$.agent.list()` using local agents. Retain unlisted finished nodes until eligible for expiry and drop unlisted unfinished nodes from the rebuild.
- `ui.render`: a live listing can override a stored running, waiting, or idle status. A listing failure uses the stored status.

### 4.3 Drawing
- The root column includes the usage header when data is available, the Session name row when set, the Boss card, and one scroll region for the agent tree. The monospaced Boss card shows the session branch beside the title, its status on the bottom-left, and one optional body row for a delivered message.
- A monospaced subagent card has five rows. The top border shows the name or type and, for a verified worktree, the ref when it fits. The description row includes the slice and attempt when known. The first line of a prompt (`▶ `) or report (`◀ `) wraps across two body rows with an indented continuation and an ellipsis when cut. Every session text the pane draws (card titles, types, descriptions, slice IDs, assignments, statuses, messages, Boss card text, pipeline and advisor rows, the Session name row, and the status line) passes through `normalizeRenderText` in `hooks/render-text.ts` when drawn. The function maps ‘’ to ', “” to ", and –— to -; stored state keeps the original text. After normalization, a card is drawn monospaced only if every drawn string consists of printable ASCII or the accented Latin letters in the allowed set (precomposed only: U+00C0-U+00D6, U+00D8-U+00F6, U+00F8-U+00FF, U+0100-U+017F, U+0180-U+024F, U+1E00-U+1EFF; the gate is `isCellText` in `hooks/render-text.ts`), and these letters are drawn as written. A card under 11 columns, or any other text (emoji, CJK, Greek, combining marks U+0300-U+036F, the signs × and ÷, and so on), uses the `borderStyle="round"` fallback. East Asian Width is not the rule: é (U+00E9), the fold marks, `·` and `…` are ambiguous width (class A), so the allowlist is the rule. Risk: in a terminal that draws ambiguous-width characters two cells wide, accented cards could misalign; width-aware cards are a separate follow-up.
- Gutter: 3 columns per level: `│  `; then `├` or `└` (last child), the marker (▶ down, ◀ up, ─ none) and a space; then `│  ` or spaces down the rest of the subtree.
- Width: a card at depth d is `bodyColumns − 3·d` wide.
- Packet motion uses 50 ms per gutter cell up to 1.5 seconds. Prompts travel down and reports travel back up. The receiving card updates at arrival and its edge flashes when the surface animates the packet. The static gutter remains available when motion is off, reduced, unsupported, or faulted.
- The monospaced bottom border uses ` · ` between labels, with the type and status on the left and the model and effort on the right. As width runs out, shorten the model to its family and then hide it. Next shorten the process status, drop the type, and shorten and then drop the effort. Process statuses such as `GAPS` or `DESIGN` stay visible when they fit. Agent event statuses drop at 11–12 columns. [Card layout](mods/flow-viewer/hooks/card-layout.ts)
- Finished cards expire after their configured lifetime. Expiry removes finished leaves from the bottom up, retaining parents with live children and deferring removal during a packet's flight. With motion enabled, completed and failed cards pulse with native dimming in the last 10% of the lifetime, bounded to two to five seconds and no longer than the TTL. This replaces the original 12-card cap and overflow line.
- The usage header keeps the higher known 5-hour or weekly reading and prefers 5-hour on a tie. Its ship recoils with directional hits as usage rises. The shield dims and contracts, warms above 75%, and flares on collapse at 80%. Later hits separate the hull. The percentage remains available as text when the terminal cannot draw the image.

## 5. Behavioral contract

The original agent-tree contract is B-38 to B-60 in the architect's report of 2026-12-09. The cap-specific assertions were retired when expiry replaced the cap. [B-80 to B-94](mods/flow-viewer/hooks/motion.test.tsx) cover native packet routing, timing, and fallbacks. B-93 checks the fault-handling helpers because the test kit does not expose the fault event for injection.

## 6. Verification

From the repository root, after installing the [pinned plugin dependencies](SETUP.md#5-flow-viewer-dependencies) and letting Claude Code generate the local declarations:

1. `claude plugin validate mods/flow-viewer`
2. `node mods/flow-viewer/node_modules/typescript/bin/tsc -p mods/flow-viewer`
3. `claude plugin test mods/flow-viewer`

Run validation and the TypeScript check after a CLI upgrade. Claude Code generates `mods/flow-viewer/tsconfig.json` and the declarations for the installed build. Both files are git-ignored.

The working tree (unstaged review fixes, shared render normalizer) passes 987 native tests across 28 files on Claude Code 2.1.345 and the TypeScript 5.9.3 check (tsc exit 0). Separate terminal probes covered usage image rendering, inline message arrival, and expiry with a live descendant. The 27 shell checks in `tests/hooks/run.sh` cover the orchestration hooks.

## 7. Out of scope
- The fork-layer view as drawn in mockup (c), top half: fork counts, scores, sharp/split routing.
- Advisor advice text and advisor token totals.
- Progress percentages.
- Effort meter glyphs. Cards show effort as text.
- Mockup model names. Cards use the engine-reported model from `AgentInfo.model` or `$.session.model()`. [Model labels](mods/flow-viewer/hooks/model.ts)
- A static diagram, an HTML report, or a published page.
- Changes to `scripts/sync-claude-config.sh`.
- Sharing the mod.
- `mutation-tester`.
- Any blocking, denying, or rewriting of tool calls, spawns, or reports.
- Status-line counts and `$.store` persistence are still in the backlog. The session log is deferred.

## 8. Open risks

Track host behavior in the [live checks](flow-viewer-later-phases-2026-12-06.md#live-checks) and code issues in the [open review findings](flow-viewer-review-2026-12-14.md).

## 9. Practices the skill recommends

Source: the plugin-authoring skill bundled with Claude Code (SKILL.md and reference.md), build 2.1.339. The bundle path changes per build and per machine.

- Build a panel or live view as a pane mod, not a web page. Pages are for documents to read or send.
- Declare every `$.state` key in the types contract. `claude plugin validate` checks the module against it.
- Keep values a drawing reads in atoms. Writing to an atom redraws its readers.
- Pass events through with `next(e)` unless you mean to answer. Rewrite only with `next({ ...e, ... })`.
- Mind the width. `/agentflow-kenobi` opens the pane in answer to the person's command, so the engine places it at any terminal width: docked beside a fullscreen transcript from 110 columns, else inline above the prompt. The 144-column floor, and the 110-column floor for an id the person opened before and has not closed by hand, apply only to a pane a plugin opens unasked (from a timer or session.start, say); such a pane waits undrawn below the floor. This mod never opens one unasked. The open asks for `columns` (96 by default); the dock grants at most 45% of the terminal's columns and at least 24. Source: claude-code.d.ts 2.1.339, `PaneOpenArgs` (11000-11007), `columns` (11081-11093) and `UiOpenResult` (22799-22807).
- Use the verification steps in section 6. Include tests seeded from earlier stored state when changing the state contract.
- Read failures in the transcript. Hot reload prints one dim line per failed hook, and `claude --debug` logs every occurrence.
- Offer to share once, after the mod has loaded and the person has seen it work. Ask whether the repository should be public or private before creating anything. Claude Code requires a .claude-plugin/marketplace.json for distribution. The secret scan is a step of the plugin-authoring skill, not a Claude Code requirement.

## 10. Phase scope

### Phases
- Phase one (shipped, 0f9ec21): /agentflow-kenobi toggles the pane; the pane shows the session name (only when a custom name is set) and the root agent; an always-on identity status line. Tests B-01 to B-19.
- Phase two, round A (shipped, da7a161; WIP 47b796b): the Boss card reads "working" or "idle", counting background agents through $.agent.list(); one flat card per active agent; the pane_columns setting (default 96, min 24). Tests B-20 to B-37. Then 2337112 indented child cards one level under their parent (B-39).
- Phase three implemented the tree of nested cards in `09b71c0` and hardened agent tracking in `2fc7e12`. The native Detailed Cards port landed in `fc9f5ef`, with the overlay fault test follow-up in `54aafff`.
- Phase four, slice and attempt tracking (shipped, f6d8427).
- Advisor markers (`82598ca`), pipeline history (`e255b57`), effort labels (`1e127ed`), and model labels (`46f5b8b`).
- The 5-hour reset countdown (`1cf07fc`), worktree indicator (`ab0ff83`), and monospaced card layout (`f9dab60`).

### Remaining work

See the [later-phases backlog](flow-viewer-later-phases-2026-12-06.md) for pending features, live checks, and decisions.

## 11. Findings

Phase one:
- Identity in $.state: classic.SessionStart does not fire on a hot reload, and module variables reset on one. So the captured session name and agent are kept in $.state.
- Esc closes a pane only when it is opened with closeOnEscape: true (claude-code.d.ts:11036-11047).
- $.ui.panes(), $.session.id(), and $.session.info().agentType are types-only. Their source is the bundled API types, not the docs.

Phase two, round A:
- The main loop's `turn.start` and `turn.complete` carry no `agentId`. A subagent's events do. The Boss card relies on this (B-25).
- The test kit takes turn.start, turn.complete, agent.spawn and agent.report answers bare, and agent.list answers in { value } (`hooks/boss-row.test.tsx:104-136`, `hooks/boss-params.test.tsx:93-104`).
- register(on, options) receives userConfig values with defaults filled in and validated (claude-code.d.ts:11518-11527), so the pane_columns fallback runs only for a value that reaches the module unusable. It is now 96, the same as the manifest default.
- The dock grants at most 45% of the terminal's columns, with a 24-column minimum. A manually dragged width takes priority. A 96-column request needs at least 214 terminal columns to fit at 45% (claude-code.d.ts:11081-11093).

Phase three:
- Off the terminal a Box border keeps the surface's own measure (claude-code.d.ts:1469-1470), so cards are drawn as characters in a mono Box and the gutter lines up with them. borderStyle "round" is kept only for the fallback card.
- overflowY "scroll" works in a Pane, one to a tree, in the terminal only (claude-code.d.ts:1444-1457).
- AgentInfo carries no prompt or report text (claude-code.d.ts:193-357). Messages come from agent.spawn's prompt (608) and agent.report's text (488) and are kept in $.state.
- The phase-three contract (B-38 to B-60) is in the architect's report of 2026-12-09 and is not in this file.
- The terminal loader rejected passing the whole `$` handle into the usage helper. The hooks now pass functions for the specific operations the helper uses (`fc9f5ef`).
