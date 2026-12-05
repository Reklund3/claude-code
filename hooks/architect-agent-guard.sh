#!/usr/bin/env bash
set -euo pipefail
t=$(jq -r '.tool_input.subagent_type // empty')
[ "$t" = "docs" ] && exit 0
jq -n --arg t "$t" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:("architect may dispatch only `docs`; refused subagent_type=`"+$t+"`.")}}'
