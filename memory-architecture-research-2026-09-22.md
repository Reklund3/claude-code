# Agent Memory Architecture — Research Log (2026-09-22, updated 2026-10-03)

Purpose: durable record of the investigation into friction item #4 (no shared memory; facts get rediscovered) so work can resume in any session.

## 1. Problem
The pipeline (boss / architect / test-lead and its test specialists / coding-lead / coder) has no shared memory. Each subagent starts cold and rediscovers facts (paths, commands, quirks) that another agent already learned.

## 2. Why `memory:` frontmatter did not work
- `memory: user|project|local` namespaces storage per agent name. It never shares across agent types.
- `coder` and `test-writer` had `memory: project`; `.claude/agent-memory/coder/` exists but is empty and `test-writer` has no directory there. Agents did not record voluntarily ("Cause 4"); nothing in their prompts told them to.
- 2026-10-03 decision, since made (commit 933f9ff): switched to `memory: user` (stored under `~/.claude/agent-memory/<agent>/`); `gherkin-writer` and `parameter-tester` also have it, and each prompt now has a Memory section with an explicit save instruction (`agents/coder.md:28`). Benefit: lessons carry across projects and stay out of the repo. Caveats: still per-agent, and does not sync across devices.

## 3. Revision 2 design — Shared Facts Ledger
- Three tiers: (1) auto-loaded index, (2) individual evidence files, (3) domain docs.
- Write side: hook-based, `PostToolUse` on `SubagentHandback`, reading `.tool_input.message` (not `.last_assistant_message`).
- Read side: auto-load index, mandated live `Read` of evidence files, bounded boss relay.
- Status model: CONTESTED / ACTIVE / STALE / SUPERSEDED. Guarantee N1: never auto-resolve a contradiction.
- Objection from user: it loads the whole index into every agent's context regardless of relevance, and dispatch-time injection cannot serve mid-task lookups.

## 4. Spike findings (empirical)
- R.1: `PostToolUse`/`SubagentHandback` hooks fire reliably.
- R.2/R.3: project `.claude/rules/*.md` are a session-start snapshot, frozen in BOTH directions (new content invisible mid-session; deleted/retracted content stays visible). Most safety-critical finding: a retracted fact can still appear valid, so Tier 2 live `Read` must be the authority, not the snapshot.
- R.4: rules do load into subagents once present at session start (first spike's false negative was caused by creating the probe file after session start).
- Consent boundary: subagents refuse to create/edit `.claude/rules/`, `.claude/settings.json`, `~/.claude/agents/` (and MCP registration) on relayed instruction. Permanent design input; the user must make such edits directly. Never route around a refusal.

## 5. Rejected / evaluated alternatives
- Vector DB: no native Claude Code support, no Anthropic embedding model; embeddings (and plain BM25) are negation-blind and can merge a fact with its contradiction.
- `vault` (/home/reklund/git/hub/vault, user's Rust project): source of `<vault-context>` blocks but never functional on this machine; LLM-router call before every retrieval (slow). Not suitable as ledger backend; maybe curated cross-project context.
- Obsidian MCP: four server implementations surveyed; markdown+frontmatter matches Revision 2; write access is worse than Revision 2 (agents could edit/delete facts). Only read-only plus exact/JsonLogic search is safe.
- `SubagentStart` `additionalContext` injection: unskippable but one-shot at dispatch; task-aware injection blocked by anthropics/claude-code#87411.

## 6. Current direction (not yet designed)
A Skill wrapping a fast local MCP search tool, invocable at any point in a turn, coexisting with Revision 2, with a measured latency benchmark (e.g. SQLite FTS5 vs plain Read). Constraints: no agent self-writes Skills or permission-bearing config; recalled facts delivered as data, not instructions; agent frontmatter edits are user-only. The architect design task was interrupted and is not resumed.

## 7. Status of the seven friction items
- #4 memory: in progress (this document).
- #2 boss cannot complete a deploy: deferred by user.
- #1 partly informed by Skills research, blocked on #2.
- #3, #5, #6, #7: not designed. #5 was explained only.

## 8. Unrelated findings
- Orca silently rewrites `~/.claude/settings.json`, dropping `statusLine.type` and `promptCacheTtl`; Claude Code then discards the ENTIRE settings file on validation failure, silently dropping `"agent": "boss"` and falling back to account-default model. Mitigations: `claude --agent boss`; consider moving `agent`/`effortLevel` to `.claude/settings.local.json` (untested).
- `promptCacheTtl` valid values: "5m" / "1h". Subagents default to 5m regardless; `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL=1h` is an untaken cost lever.
- Model IDs use hyphens: `claude-opus-5-5`, `claude-sonnet-5-5` (dotted form gives model_not_found).
- Current repo state: HEAD 83daaed, no commits beyond it.
