#!/usr/bin/env bash
set -euo pipefail
command -v jq >/dev/null 2>&1 || { echo "coding-lead-agent-guard.sh: jq is required; refusing the Agent call" >&2; exit 2; }
t=$(jq -r '.tool_input.subagent_type // empty' 2>/dev/null) || { echo "coding-lead-agent-guard.sh: could not parse hook input; refusing the Agent call" >&2; exit 2; }
[ "$t" = "coder" ] && exit 0
jq -n --arg t "$t" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:("coding-lead may dispatch only `coder`; refused subagent_type=`"+$t+"`. Re-slice and dispatch a fresh coder per the New Eyes Fix Protocol in coding-lead.md.")}}'
