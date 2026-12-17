#!/usr/bin/env bash
# agent-allowlist-guard.sh: PreToolUse guard on the Agent tool for lead agents.
#
# Wired from a lead's frontmatter, with that lead's allowed specialist types as arguments:
#   command: "$HOME/.claude/hooks/agent-allowlist-guard.sh coder"
#   command: "$HOME/.claude/hooks/agent-allowlist-guard.sh gherkin-writer parameter-tester test-writer"
#
# Allow: exit 0 with no output when .tool_input.subagent_type equals one argument.
# Deny:  exit 0 with a permissionDecision "deny" JSON for every other type,
#        including a missing or empty one.
# Fail closed: exit 2 (blocks the call; stderr becomes the reason) when no types
#        or an empty type are configured, jq is missing or older than 1.6
#        (reported by name), or the input cannot be read or parsed.
#        Pair the hook entry with onFailure: "block" so a missing script, a crash,
#        or a timeout also blocks.
#
# The Agent(...) list in a subagent's tools: line is ignored at runtime; these
# arguments are the enforced allowlist. Keep the two lists identical.
set -uo pipefail

fail() {
  printf 'agent-allowlist-guard: %s; refusing this Agent call.\n' "$1" >&2
  exit 2
}

[ "$#" -ge 1 ] || fail "no allowed subagent types configured"
for allowed in "$@"; do
  case "$allowed" in
    *[![:space:]]*) ;;
    *) fail "empty allowed subagent type configured" ;;
  esac
  case "$allowed" in
    *" "*|*$'\t'*) fail "allowed subagent type contains whitespace" ;;
  esac
done
command -v jq >/dev/null 2>&1 || fail "jq not found on PATH"

input=$(cat) || fail "could not read hook input"
[ -n "$input" ] || fail "empty hook input"

if jq -e '
  if (. | type) != "object" then error("root not object")
  elif (.tool_input != null and (.tool_input | type) != "object") then error("tool_input not object")
  else (.tool_input.subagent_type | type == "string") and (.tool_input.subagent_type as $t | $ARGS.positional | index($t) != null)
  end
' --args "$@" <<<"$input" >/dev/null 2>&1; then
  exit 0
else
  rc=$?
  if [ "$rc" -ne 1 ]; then
    v=$(jq --version 2>/dev/null) || v=""
    if [[ $v =~ ^jq-([0-9]+)\.([0-9]+) ]] && (( BASH_REMATCH[1] * 100 + BASH_REMATCH[2] < 106 )); then
      fail "jq 1.6 or newer is required, found '$v'"
    fi
    fail "malformed hook input"
  fi
fi

list=""
for allowed in "$@"; do
  list="${list:+$list, }\`$allowed\`"
done

jq --arg list "$list" '
  ((.agent_type | strings | select(length > 0)) // "this agent") as $lead |
  ((.tool_input.subagent_type // "") | tostring) as $t |
  {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: ("\($lead) may dispatch only \($list); refused subagent_type=`\($t)`. Re-slice under the New Eyes protocol in your agent definition and dispatch an allowed type. Never dispatch a lead.")
    }
  }
' <<<"$input" 2>/dev/null || fail "could not build the deny response"
exit 0
