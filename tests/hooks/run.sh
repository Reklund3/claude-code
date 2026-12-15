#!/usr/bin/env bash
# Fixture runner for hooks/pre-handback-architect-gate.sh.
# Each fixture is a message file under fixtures/; the table below gives the
# agent and the expected result. Every gate run uses a fresh scratch state dir.
set -uo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
gate="$here/../../hooks/pre-handback-architect-gate.sh"
fx="$here/fixtures"

command -v jq >/dev/null 2>&1 || { echo "jq is required" >&2; exit 2; }
[ -f "$gate" ] || { echo "gate not found: $gate" >&2; exit 2; }

scratch_root=$(mktemp -d) || exit 2
trap 'rm -rf "$scratch_root"' EXIT
export TMPDIR=$scratch_root

total=0
passed=0
failed=0

# Key phrases of each deny rule.
R0="first line to be exactly"
R1='requires `TEST-STATUS: BLOCKED` when any'
R2='requires `TEST-STATUS: GAPS` when any'
R3="requires the first line to agree"
R4='has no `## Verification` heading'
R5="section has no fenced block"
ACIT="file_path:line_number"
ASTAT="requires the report's first line to be"

# Builds the hook JSON for a message file into the global $json.
build_json() { # agent msgfile agent_id
  json=$(jq -n --arg a "$1" --arg id "$3" --rawfile m "$2" \
    '{hook_event_name: "PreToolUse", tool_name: "SubagentHandback", agent_type: $a, agent_id: $id, tool_input: {message: $m}}')
}

# Runs the gate on $json with state dir $1; sets $out and $rc.
run_gate() {
  local state=$1
  out=$(printf '%s' "$json" | CLAUDE_HOOK_STATE_DIR="$state" TMPDIR="$state" bash "$gate" 2>/dev/null)
  rc=$?
}

new_state() {
  state=$(mktemp -d)
}

record() { # id ok detail
  total=$((total + 1))
  if [ "$2" = ok ]; then
    passed=$((passed + 1))
    echo "PASS $1"
  else
    failed=$((failed + 1))
    echo "FAIL $1: $3"
  fi
}

# Checks the current $out/$rc. Returns 0 when it matches, else sets $why.
check_allow() {
  if [ "$rc" -ne 0 ]; then why="exit $rc, want 0"; return 1; fi
  if [ -n "$out" ]; then why="stdout not empty: ${out:0:120}"; return 1; fi
  return 0
}
check_deny() { # phrase
  if [ "$rc" -ne 0 ]; then why="exit $rc, want 0"; return 1; fi
  local dec reason
  dec=$(jq -r '.hookSpecificOutput.permissionDecision // empty' <<<"$out" 2>/dev/null)
  if [ "$dec" != deny ]; then why="not a deny; stdout: ${out:0:120}"; return 1; fi
  reason=$(jq -r '.hookSpecificOutput.permissionDecisionReason // empty' <<<"$out" 2>/dev/null)
  case "$reason" in
    *"$1"*) return 0 ;;
    *) why="deny reason lacks \"$1\"; reason: ${reason:0:160}"; return 1 ;;
  esac
}
check_sysmsg() { # agent
  if [ "$rc" -ne 0 ]; then why="exit $rc, want 0"; return 1; fi
  local msg
  msg=$(jq -r '.systemMessage // empty' <<<"$out" 2>/dev/null)
  case "$msg" in
    *"$1"*) return 0 ;;
    *) why="no systemMessage containing \"$1\"; stdout: ${out:0:160}"; return 1 ;;
  esac
}

# One gate call; expectation kind: allow | deny:<phrase> .
single() { # id agent msgfile kind [phrase]
  local id=$1 agent=$2 file=$3 kind=$4 phrase=${5:-} why=""
  new_state
  build_json "$agent" "$file" "agent-$id"
  run_gate "$state"
  case "$kind" in
    allow) check_allow && record "$id" ok || record "$id" bad "$why" ;;
    deny) check_deny "$phrase" && record "$id" ok || record "$id" bad "$why" ;;
  esac
}

# Same message twice with one agent_id: first call denies, second passes with a systemMessage.
twice() { # id agent msgfile phrase
  local id=$1 agent=$2 file=$3 phrase=$4 why=""
  new_state
  build_json "$agent" "$file" "agent-$id"
  run_gate "$state"
  if ! check_deny "$phrase"; then record "$id" bad "first call: $why"; return; fi
  run_gate "$state"
  if check_sysmsg "$agent"; then record "$id" ok; else record "$id" bad "second call: $why"; fi
}

# Walks one agent_id through a sequence of calls; each step is "msgfile|kind|phrase",
# kind: allow | deny | sysmsg. A sysmsg step passes the call through with a systemMessage.
walk() { # id agent step...
  local id=$1 agent=$2 n=0 step file kind phrase why=""
  shift 2
  new_state
  for step in "$@"; do
    n=$((n + 1))
    file=${step%%|*}; step=${step#*|}
    kind=${step%%|*}; phrase=${step#*|}
    build_json "$agent" "$file" "agent-$id"
    run_gate "$state"
    case "$kind" in
      allow) check_allow ;;
      deny) check_deny "$phrase" ;;
      sysmsg) check_sysmsg "$phrase" ;;
    esac || { record "$id" bad "call $n: $why"; return; }
  done
  record "$id" ok
}

# Architect
single A1 architect "$fx/A1.txt" allow
single A2 architect "$fx/A2.txt" deny "$ACIT"
single A3 architect "$fx/A3.txt" allow
single A4 architect "$fx/A4.txt" deny "$ASTAT"
twice  A5 architect "$fx/A4.txt" "$ASTAT"

# test-lead
single T1  test-lead "$fx/T1.txt"  allow
single T2  test-lead "$fx/T2.txt"  allow
single T3  test-lead "$fx/T3.txt"  allow
single T4  test-lead "$fx/T4.txt"  allow
single T5  test-lead "$fx/T5.txt"  deny "$R1"
single T6  test-lead "$fx/T6.txt"  deny "$R1"
single T7  test-lead "$fx/T7.txt"  deny "$R2"
single T8  test-lead "$fx/T8.txt"  deny "$R2"
single T9  test-lead "$fx/T9.txt"  deny "$R3"
single T10 test-lead "$fx/T10.txt" deny "$R2"
single T11 test-lead "$fx/T11.txt" deny "$R4"
single T12 test-lead "$fx/T12.txt" deny "$R5"
single T13 test-lead "$fx/T13.txt" deny "$R5"
single T14 test-lead "$fx/T14.txt" allow
single T15 test-lead "$fx/T15.txt" allow
single T16 test-lead "$fx/T16.txt" deny "$R0"
single T21 test-lead "$fx/T21.txt" deny "$R3"

# T17: UTF-8 BOM before the first line and a CR after it, built from T1's message.
t17_msg=$(mktemp)
{ printf '\357\273\277'; head -n 1 "$fx/T1.txt" | tr -d '\n'; printf '\r\n'; tail -n +2 "$fx/T1.txt"; } > "$t17_msg"
single T17 test-lead "$t17_msg" allow

# T18: test-lead budget is two denials; the third identical call passes with a systemMessage.
walk T18 test-lead \
  "$fx/T7.txt|deny|$R2" \
  "$fx/T7.txt|deny|$R2" \
  "$fx/T7.txt|sysmsg|test-lead report gate: contract still unmet after 2 denial(s)"

# T22: interim hand-back (R0), then READY with a GAP line (R2), then a valid READY report.
walk T22 test-lead \
  "$fx/T22a.txt|deny|$R0" \
  "$fx/T22b.txt|deny|$R2" \
  "$fx/T22c.txt|allow|"

single T19 coder "$fx/T19.txt" allow

# T20: malformed JSON on stdin fails open.
new_state
json='{"hook_event_name": "PreToolUse", "agent_type": "test-lead", "tool_input": {"message": '
run_gate "$state"
why=""
if check_allow; then record T20 ok; else record T20 bad "$why"; fi

# T23: nested fences (~~~~ wrapping ``` with BLOCKED/GAP inside) are ignored,
# and a 4-backtick Verification block with matching closer is accepted.
t23_msg=$(mktemp)
cat > "$t23_msg" <<'EOF'
TEST-STATUS: READY

~~~~markdown
```
BLOCKED: S1
GAP: T1
```
~~~~

## Verification

````text
1467 pass, 0 fail
````
EOF
single T23 test-lead "$t23_msg" allow

# T24: Verification fence opened with ~~~ and closed with ``` does not close -> deny R5.
t24_msg=$(mktemp)
cat > "$t24_msg" <<'EOF'
TEST-STATUS: READY

## Verification

~~~text
1467 pass, 0 fail
```
EOF
single T24 test-lead "$t24_msg" deny "$R5"

# T25: Verification fence opened with 4 backticks and closed with only 3 -> deny R5.
t25_msg=$(mktemp)
cat > "$t25_msg" <<'EOF'
TEST-STATUS: READY

## Verification

````text
1467 pass, 0 fail
```
EOF
single T25 test-lead "$t25_msg" deny "$R5"

# T26: unwritable state file fails open rather than denying forever.
new_state
mkdir -p "$state/architect-agent-T26.denies"
build_json architect "$fx/A4.txt" "agent-T26"
run_gate "$state"
why=""
if check_allow; then record T26 ok; else record T26 bad "$why"; fi

echo "Total: $total, passed: $passed, failed: $failed"
[ "$failed" -eq 0 ]
