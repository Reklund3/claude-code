#!/usr/bin/env bash
set -euo pipefail
command -v jq >/dev/null 2>&1 || { echo "architect-agent-guard.sh: jq is required; refusing the Agent call" >&2; exit 2; }
t=$(jq -r '.tool_input.subagent_type // empty' 2>/dev/null) || { echo "architect-agent-guard.sh: could not parse hook input; refusing the Agent call" >&2; exit 2; }
[ "$t" = "docs" ] && exit 0
jq -n --arg t "$t" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:("architect may dispatch only `docs`; refused subagent_type=`"+$t+"`.")}}'
