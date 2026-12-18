#!/usr/bin/env bash
# Fixture runner for hooks/pre-handback-architect-gate.sh and
# hooks/agent-allowlist-guard.sh.
# Each fixture is a message file under fixtures/ or built inline below; every
# gate run uses a fresh scratch state dir.
set -uo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
gate="$here/../../hooks/pre-handback-architect-gate.sh"
guard="$here/../../hooks/agent-allowlist-guard.sh"
fx="$here/fixtures"

command -v jq >/dev/null 2>&1 || { echo "jq is required" >&2; exit 2; }
[ -f "$gate" ] || { echo "gate not found: $gate" >&2; exit 2; }
[ -f "$guard" ] || { echo "guard not found: $guard" >&2; exit 2; }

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
ABODY="no questions after the status line"

# Builds the hook JSON for a message file into the global $json.
build_json() { # agent msgfile agent_id
  [ -f "$2" ] || { echo "FATAL: missing fixture file: $2" >&2; exit 2; }
  json=$(jq -n --arg a "$1" --arg id "$3" --rawfile m "$2" \
    '{hook_event_name: "PreToolUse", tool_name: "SubagentHandback", agent_type: $a, agent_id: $id, tool_input: {message: $m}}') \
    || { echo "FATAL: build_json failed for $2" >&2; exit 2; }
  [ -n "$json" ] || { echo "FATAL: build_json produced empty JSON for $2" >&2; exit 2; }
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
  local evt dec reason
  evt=$(jq -r '.hookSpecificOutput.hookEventName // empty' <<<"$out" 2>/dev/null)
  if [ "$evt" != PreToolUse ]; then why="hookEventName=\"$evt\", want PreToolUse; stdout: ${out:0:120}"; return 1; fi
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
  local id=$1 agent=$2 file=$3 kind=$4 phrase=${5:-} why="" key="" sentinel=""
  new_state
  build_json "$agent" "$file" "agent-$id"
  if [ "$kind" = allow ]; then
    case "$agent" in
      architect|*:architect|test-lead|*:test-lead)
        key=$(printf '%s' "${agent}-agent-${id}" | tr -c 'A-Za-z0-9_.-' '_')
        sentinel="$state/$key.denies"
        printf '1' > "$sentinel"
        ;;
    esac
  fi
  run_gate "$state"
  case "$kind" in
    allow)
      if check_allow; then
        if [ -n "$sentinel" ] && [ -e "$sentinel" ]; then
          record "$id" bad "gate failed open early (did not clear sentinel state file)"
        else
          record "$id" ok
        fi
      else
        record "$id" bad "$why"
      fi
      ;;
    deny) check_deny "$phrase" && record "$id" ok || record "$id" bad "$why" ;;
    *) record "$id" bad "unknown kind: $kind" ;;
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
  local id=$1 agent=$2 n=0 step file kind phrase why="" key="" sentinel=""
  shift 2
  new_state
  for step in "$@"; do
    n=$((n + 1))
    file=${step%%|*}; step=${step#*|}
    kind=${step%%|*}; phrase=${step#*|}
    build_json "$agent" "$file" "agent-$id"
    sentinel=""
    if [ "$kind" = allow ]; then
      case "$agent" in
        architect|*:architect|test-lead|*:test-lead)
          key=$(printf '%s' "${agent}-agent-${id}" | tr -c 'A-Za-z0-9_.-' '_')
          sentinel="$state/$key.denies"
          [ -e "$sentinel" ] || printf '1' > "$sentinel"
          ;;
      esac
    fi
    run_gate "$state"
    case "$kind" in
      allow)
        if ! check_allow; then
          false
        elif [ -n "$sentinel" ] && [ -e "$sentinel" ]; then
          why="gate failed open early (did not clear sentinel state file)"
          false
        fi
        ;;
      deny) check_deny "$phrase" ;;
      sysmsg) check_sysmsg "$phrase" ;;
      *) why="unknown step kind: $kind"; false ;;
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

# T26: unwritable state file fails open silently (no stdout or stderr) rather than denying forever.
new_state
mkdir -p "$state/architect-agent-T26.denies"
build_json architect "$fx/A4.txt" "agent-T26"
t26_err=$(mktemp)
out=$(printf '%s' "$json" | CLAUDE_HOOK_STATE_DIR="$state" TMPDIR="$state" bash "$gate" 2>"$t26_err")
rc=$?
why=""
if ! check_allow; then
  record T26 bad "$why"
elif [ -s "$t26_err" ]; then
  record T26 bad "stderr not empty: $(cat "$t26_err")"
else
  record T26 ok
fi
rm -f "$t26_err"

# A6: host:port, IP:port, URL:port, k8s/env suffixes, and numeric versions do not satisfy architect grounding.
a6_msg=$(mktemp)
cat > "$a6_msg" <<'EOF'
STATUS: DESIGN

Bind 127.0.0.1:8080, connect to db.internal:5432, db.prod:5432, api.test:8443,
orders.default:8080, example.test:80, and https://example.com:443, ratio 4.2:100.
EOF
single A6 architect "$a6_msg" deny "$ACIT"

# A7: dotless build filename (Makefile:12) satisfies architect grounding.
a7_msg=$(mktemp)
cat > "$a7_msg" <<'EOF'
STATUS: DESIGN

Update the build target at Makefile:12.
EOF
single A7 architect "$a7_msg" allow

# A8: dotfile (.gitignore:5) satisfies architect grounding.
a8_msg=$(mktemp)
cat > "$a8_msg" <<'EOF'
STATUS: DESIGN

Ignore scratch output in .gitignore:5.
EOF
single A8 architect "$a8_msg" allow

# A9: prefix-globbed architect status line (STATUS: DESIGNING...) is denied.
a9_msg=$(mktemp)
cat > "$a9_msg" <<'EOF'
STATUS: DESIGNING the plan; touches a.sh:3
EOF
single A9 architect "$a9_msg" deny "$ASTAT"

# A10: bare STATUS: BLOCKED-AMBIGUOUS with no questions is denied.
a10_msg=$(mktemp)
printf 'STATUS: BLOCKED-AMBIGUOUS\n' > "$a10_msg"
single A10 architect "$a10_msg" deny "$ABODY"

# A11: STATUS: BLOCKED-AMBIGUOUS with only whitespace lines after line 1 is denied.
a11_msg=$(mktemp)
printf 'STATUS: BLOCKED-AMBIGUOUS\n\n   \r\n\t\n' > "$a11_msg"
single A11 architect "$a11_msg" deny "$ABODY"

# A12: empty agent_id falls through to session_id so distinct sessions keep separate budgets.
new_state
json=$(jq -n --rawfile m "$fx/A2.txt" \
  '{hook_event_name: "PreToolUse", tool_name: "SubagentHandback", agent_type: "architect", agent_id: "", session_id: "sess-1", tool_input: {message: $m}}')
run_gate "$state"
why=""
if check_deny "$ACIT"; then
  json=$(jq -n --rawfile m "$fx/A2.txt" \
    '{hook_event_name: "PreToolUse", tool_name: "SubagentHandback", agent_type: "architect", agent_id: "", session_id: "sess-2", tool_input: {message: $m}}')
  run_gate "$state"
  if check_deny "$ACIT"; then record A12 ok; else record A12 bad "second session: $why"; fi
else
  record A12 bad "first session: $why"
fi

# T27: an h1 heading (# Appendix) ends ## Verification, so a fence inside it does not satisfy READY.
t27_msg=$(mktemp)
cat > "$t27_msg" <<'EOF'
TEST-STATUS: READY

## Verification

All slices ran and passed; output omitted.

# Appendix

```
12 passed, 0 failed
```
EOF
single T27 test-lead "$t27_msg" deny "$R5"

# T28: CommonMark 1-3 space indented ## Verification heading is recognized.
t28_msg=$(mktemp)
cat > "$t28_msg" <<'EOF'
TEST-STATUS: READY

  ## Verification

```
12 passed, 0 failed
```
EOF
single T28 test-lead "$t28_msg" allow

# T29: + BLOCKED: bullet line outside fences is counted.
t29_msg=$(mktemp)
cat > "$t29_msg" <<'EOF'
TEST-STATUS: READY

## Verification

```
12 passed, 0 failed
```

+ BLOCKED: S-1 failed twice with the same error
EOF
single T29 test-lead "$t29_msg" deny "$R1"

# T30: numbered list (1. BLOCKED:) outside fences is counted.
t30_msg=$(mktemp)
cat > "$t30_msg" <<'EOF'
TEST-STATUS: READY

## Verification

```
12 passed, 0 failed
```

1. BLOCKED: T-03 stopped at strike two
EOF
single T30 test-lead "$t30_msg" deny "$R1"

# T31: blockquoted (> GAP:) line outside fences is counted.
t31_msg=$(mktemp)
cat > "$t31_msg" <<'EOF'
TEST-STATUS: READY

## Verification

```
12 passed, 0 failed
```

> GAP: B-02 cannot be verified from outside the application
EOF
single T31 test-lead "$t31_msg" deny "$R2"

# agent-allowlist-guard.sh
run_guard() { # payload [allowed...]
  local payload=$1
  shift
  err=$(mktemp)
  out=$(printf '%s' "$payload" | PATH="${GUARD_PATH:-$PATH}" bash "$guard" "$@" 2>"$err")
  rc=$?
  errout=$(cat "$err")
  rm -f "$err"
}

check_fail_closed() { # [phrase]
  if [ "$rc" -ne 2 ]; then why="exit $rc, want 2"; return 1; fi
  if [ -n "$out" ]; then why="stdout not empty on fail-closed: ${out:0:120}"; return 1; fi
  case "$errout" in
    "agent-allowlist-guard: "*) ;;
    *) why="stderr does not start with \"agent-allowlist-guard: \"; stderr: ${errout:0:160}"; return 1 ;;
  esac
  if [ -n "${1:-}" ]; then
    case "$errout" in
      *"$1"*) ;;
      *) why="stderr lacks \"$1\"; stderr: ${errout:0:160}"; return 1 ;;
    esac
  fi
  return 0
}

# G1: allowed single type -> allow.
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder"}}' coder
why=""
check_allow && record G1 ok || record G1 bad "$why"

# G2: allowed type in multi-type allowlist -> allow.
run_guard '{"agent_type":"test-lead","tool_input":{"subagent_type":"parameter-tester"}}' gherkin-writer parameter-tester test-writer
why=""
check_allow && record G2 ok || record G2 bad "$why"

# G3: disallowed type -> deny mentioning lead and refused type.
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"architect"}}' coder
why=""
check_deny 'coding-lead may dispatch only `coder`; refused subagent_type=`architect`' && record G3 ok || record G3 bad "$why"

# G4: missing subagent_type -> deny.
run_guard '{"agent_type":"coding-lead","tool_input":{}}' coder
why=""
check_deny 'refused subagent_type=``' && record G4 ok || record G4 bad "$why"

# G5: empty agent_type falls back to "this agent" in deny message.
run_guard '{"agent_type":"","tool_input":{"subagent_type":"architect"}}' coder
why=""
check_deny 'this agent may dispatch only `coder`' && record G5 ok || record G5 bad "$why"

# G6: no allowlist arguments -> fail closed (exit 2).
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder"}}'
why=""
check_fail_closed 'no allowed subagent types configured' && record G6 ok || record G6 bad "$why"

# G7: empty stdin -> fail closed (exit 2).
run_guard '' coder
why=""
check_fail_closed 'empty hook input' && record G7 ok || record G7 bad "$why"

# G8: malformed JSON -> fail closed (exit 2).
run_guard '{"agent_type":"coding-lead","tool_input":{' coder
why=""
check_fail_closed 'malformed hook input' && record G8 ok || record G8 bad "$why"

# G9: non-object tool_input -> fail closed (exit 2).
run_guard '{"agent_type":"coding-lead","tool_input":"bad"}' coder
why=""
check_fail_closed 'malformed hook input' && record G9 ok || record G9 bad "$why"

# G10: non-string subagent_type -> deny.
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":123}}' coder
why=""
check_deny 'refused subagent_type=`123`' && record G10 ok || record G10 bad "$why"

# A13: CRLF architect report with a real citation is allowed.
a13_msg=$(mktemp)
printf 'STATUS: DESIGN\r\n\r\nTouches a.sh:3\r\n' > "$a13_msg"
single A13 architect "$a13_msg" allow

# A14: realistic citation formats (tilde, $HOME, ${HOME}, bold, trailing colon,
# file:line:col, comma list, en-dash range, table cell, Dockerfile.dev) all pass.
a14_ok=ok
a14_why=""
for cit in \
  '~/.claude/settings.json:30' \
  '$HOME/.claude/settings.json:30' \
  '${HOME}/.claude/settings.json:30' \
  '**a.sh:42**' \
  'a.sh:3:' \
  'file.ts:42:7' \
  'a.sh:3,5' \
  'a.sh:3–5' \
  '|a.sh:3|' \
  'Dockerfile.dev:12'; do
  a14_msg=$(mktemp)
  printf 'STATUS: DESIGN\n\nSee %s in the repo.\n' "$cit" > "$a14_msg"
  new_state
  build_json architect "$a14_msg" "agent-A14"
  sentinel="$state/architect-agent-A14.denies"
  printf '1' > "$sentinel"
  run_gate "$state"
  why=""
  if ! check_allow || [ -e "$sentinel" ]; then
    a14_ok=bad
    a14_why="rejected valid citation \"$cit\": ${why:-failed open early}"
    break
  fi
done
record A14 "$a14_ok" "$a14_why"

# A15: a citation appearing only inside ## Strike reset does not ground the design.
a15_msg=$(mktemp)
cat > "$a15_msg" <<'EOF'
STATUS: DESIGN

High-level plan with no codebase locations cited.

## Strike reset

ADDRESSES: S-1 (a.sh:3)
EOF
single A15 architect "$a15_msg" deny "$ACIT"

# A16: two distinct agent_ids sharing one state dir keep independent denial budgets.
new_state
build_json architect "$fx/A2.txt" "agent-one"
run_gate "$state"
why=""
if check_deny "$ACIT"; then
  build_json architect "$fx/A2.txt" "agent-two"
  run_gate "$state"
  if check_deny "$ACIT"; then
    build_json architect "$fx/A2.txt" "agent-one"
    run_gate "$state"
    if check_sysmsg architect; then
      build_json architect "$fx/A2.txt" "agent-two"
      run_gate "$state"
      if check_sysmsg architect; then record A16 ok; else record A16 bad "agent-two retry: $why"; fi
    else
      record A16 bad "agent-one retry: $why"
    fi
  else
    record A16 bad "agent-two first call: $why"
  fi
else
  record A16 bad "agent-one first call: $why"
fi

# A17: plugin-namespaced agent_type (plugin:architect) is enforced.
single A17 plugin:architect "$fx/A2.txt" deny "$ACIT"

# A18: stale state cleanup deletes only top-level *.denies files, never other files or subdirs.
new_state
mkdir -p "$state/subdir"
printf '1' > "$state/old.denies"
printf 'keep' > "$state/keep.txt"
printf '1' > "$state/subdir/nested.denies"
touch -t 202001010000 "$state/old.denies" "$state/keep.txt" "$state/subdir/nested.denies"
build_json architect "$fx/A2.txt" "agent-A18"
run_gate "$state"
why=""
if ! check_deny "$ACIT"; then
  record A18 bad "gate call: $why"
elif [ -e "$state/old.denies" ]; then
  record A18 bad "old.denies was not cleaned up"
elif [ ! -e "$state/keep.txt" ] || [ ! -e "$state/subdir/nested.denies" ]; then
  record A18 bad "non-.denies or nested file was deleted"
else
  record A18 ok
fi

# T32: bold, tight/nested blockquote, task-list, Unicode bullet, and table-cell BLOCKED: markers are caught.
t32_ok=ok
t32_why=""
for marker in \
  '**BLOCKED:** S-1 failed twice' \
  '**BLOCKED**: S-1 failed twice' \
  '>BLOCKED: S-1 failed twice' \
  '> > BLOCKED: S-1 failed twice' \
  '- [ ] BLOCKED: S-1 failed twice' \
  '• BLOCKED: S-1 failed twice' \
  '| BLOCKED: S-1 failed twice |'; do
  t32_msg=$(mktemp)
  printf 'TEST-STATUS: READY\n\n## Verification\n\n```\n12 passed, 0 failed\n```\n\n%s\n' "$marker" > "$t32_msg"
  new_state
  build_json test-lead "$t32_msg" "agent-T32"
  run_gate "$state"
  why=""
  if ! check_deny "$R1"; then
    t32_ok=bad
    t32_why="missed marker \"$marker\": $why"
    break
  fi
done
record T32 "$t32_ok" "$t32_why"

# T33: placeholder lines (BLOCKED: none, GAP: n/a, BLOCKED: -) do not force BLOCKED/GAPS.
t33_msg=$(mktemp)
cat > "$t33_msg" <<'EOF'
TEST-STATUS: READY

## Verification

```
12 passed, 0 failed
```

BLOCKED: none
BLOCKED: *none*
GAP: n/a
**GAP:** None identified.
- BLOCKED: -
| GAP: None. |
EOF
single T33 test-lead "$t33_msg" allow

# T34: an unclosed fence after ## Verification does not hide a trailing BLOCKED: line.
t34_msg=$(mktemp)
cat > "$t34_msg" <<'EOF'
TEST-STATUS: READY

## Verification

```
12 passed, 0 failed
```

```
unclosed fence
BLOCKED: S-1 failed twice
EOF
single T34 test-lead "$t34_msg" deny "$R1"

# T35: plugin-namespaced test-lead (plugin:test-lead) enforces rules with the 2-denial budget.
walk T35 plugin:test-lead \
  "$fx/T7.txt|deny|$R2" \
  "$fx/T7.txt|deny|$R2" \
  "$fx/T7.txt|sysmsg|plugin:test-lead report gate: contract still unmet after 2 denial(s)"

# G11: empty allowlist argument fails closed (exit 2) rather than allowing missing subagent_type.
run_guard '{"agent_type":"coding-lead","tool_input":{}}' ""
why=""
check_fail_closed 'empty allowed subagent type configured' && record G11 ok || record G11 bad "$why"

# G12: trailing newline in subagent_type is preserved and denied (not stripped by $()).
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder\n"}}' coder
why=""
check_deny 'may dispatch only `coder`' && record G12 ok || record G12 bad "$why"

# G13: substring and superstring subagent_type values are denied (exact match only).
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"code"}}' coder
why=""
if check_deny 'refused subagent_type=`code`'; then
  run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coders"}}' coder
  if check_deny 'refused subagent_type=`coders`'; then
    record G13 ok
  else
    record G13 bad "superstring: $why"
  fi
else
  record G13 bad "substring: $why"
fi

# A19: agent_id takes precedence over a shared session_id (kills session_id-before-agent_id mutant).
new_state
json=$(jq -n --rawfile m "$fx/A2.txt" \
  '{hook_event_name: "PreToolUse", tool_name: "SubagentHandback", agent_type: "architect", agent_id: "run-1", session_id: "shared-sess", tool_input: {message: $m}}')
run_gate "$state"
why=""
if check_deny "$ACIT"; then
  json=$(jq -n --rawfile m "$fx/A2.txt" \
    '{hook_event_name: "PreToolUse", tool_name: "SubagentHandback", agent_type: "architect", agent_id: "run-2", session_id: "shared-sess", tool_input: {message: $m}}')
  run_gate "$state"
  if check_deny "$ACIT"; then record A19 ok; else record A19 bad "second run in same session: $why"; fi
else
  record A19 bad "first run: $why"
fi

# G14: NUL byte in subagent_type (coder\u0000) is denied (not stripped by bash $()).
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder\u0000"}}' coder
why=""
check_deny 'may dispatch only `coder`' && record G14 ok || record G14 bad "$why"

# G15: numeric subagent_type does not match a numeric allowlist argument.
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":123}}' 123
why=""
check_deny 'refused subagent_type=`123`' && record G15 ok || record G15 bad "$why"

# G16: null tool_input denies, numeric agent_type falls back to "this agent", whitespace arg fails closed.
run_guard '{"agent_type":"coding-lead","tool_input":null}' coder
why=""
if check_deny 'refused subagent_type=``'; then
  run_guard '{"agent_type":42,"tool_input":{"subagent_type":"architect"}}' coder
  if check_deny 'this agent may dispatch only `coder`'; then
    run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder"}}' "   "
    if check_fail_closed 'empty allowed subagent type configured'; then
      record G16 ok
    else
      record G16 bad "whitespace allowlist arg: $why"
    fi
  else
    record G16 bad "numeric agent_type: $why"
  fi
else
  record G16 bad "null tool_input: $why"
fi

# G17: both hook scripts have the executable bit set.
if [ -x "$gate" ] && [ -x "$guard" ]; then
  record G17 ok
else
  record G17 bad "hook script missing executable bit"
fi

# G18: allowlist argument containing an interior space fails closed (it can never match one type).
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder"}}' "coder test-writer"
why=""
check_fail_closed 'whitespace' && record G18 ok || record G18 bad "$why"

# G19: allowlist argument containing an interior tab fails closed.
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder"}}' "$(printf 'coder\ttest-writer')"
why=""
check_fail_closed 'whitespace' && record G19 ok || record G19 bad "$why"

# G20: a single clean allowlist argument still allows its type.
run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder"}}' coder
why=""
check_allow && record G20 ok || record G20 bad "$why"

# G21: the deny reason lists the allowlist backtick-quoted, comma-space joined, in argument order.
run_guard '{"agent_type":"test-lead","tool_input":{"subagent_type":"coding-lead"}}' gherkin-writer parameter-tester test-writer
why=""
check_deny 'test-lead may dispatch only `gherkin-writer`, `parameter-tester`, `test-writer`; refused subagent_type=`coding-lead`' && record G21 ok || record G21 bad "$why"

# G22-G25 put a fake jq first on the guard's PATH (GUARD_PATH, read by run_guard).
g_payload='{"agent_type":"coding-lead","tool_input":{"subagent_type":"coder"}}'

# G22: a jq filter failure on a jq older than 1.6 reports the version requirement, not malformed input.
g22_dir=$(mktemp -d)
printf '#!/bin/sh\nif [ "$1" = "--version" ]; then echo jq-1.5; exit 0; fi\nexit 2\n' > "$g22_dir/jq"
chmod +x "$g22_dir/jq"
GUARD_PATH="$g22_dir:/bin:/usr/bin" run_guard "$g_payload" coder
why=""
if ! check_fail_closed 'jq 1.6 or newer'; then
  :
else
  case "$errout" in
    *"jq-1.5"*) ;;
    *) why="stderr lacks \"jq-1.5\"; stderr: ${errout:0:160}" ;;
  esac
  case "$errout" in
    *"malformed hook input"*) why="stderr still says \"malformed hook input\"; stderr: ${errout:0:160}" ;;
  esac
  case "$errout" in
    *"; refusing this Agent call.") ;;
    *) why="stderr does not end with \"; refusing this Agent call.\"; stderr: ${errout:0:160}" ;;
  esac
fi
[ -z "$why" ] && record G22 ok || record G22 bad "$why"
rm -rf "$g22_dir"

# G23: a filter failure with an unparseable --version keeps the malformed hook input message.
g23_dir=$(mktemp -d)
printf '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "not a version"; exit 0; fi\nexit 2\n' > "$g23_dir/jq"
chmod +x "$g23_dir/jq"
GUARD_PATH="$g23_dir:/bin:/usr/bin" run_guard "$g_payload" coder
why=""
check_fail_closed 'malformed hook input' && record G23 ok || record G23 bad "$why"
rm -rf "$g23_dir"

# G24: a filter failure with an empty --version keeps the malformed hook input message.
g24_dir=$(mktemp -d)
printf '#!/bin/sh\nif [ "$1" = "--version" ]; then exit 0; fi\nexit 2\n' > "$g24_dir/jq"
chmod +x "$g24_dir/jq"
GUARD_PATH="$g24_dir:/bin:/usr/bin" run_guard "$g_payload" coder
why=""
check_fail_closed 'malformed hook input' && record G24 ok || record G24 bad "$why"
rm -rf "$g24_dir"

# G25: the happy path (allow and deny) never runs `jq --version`.
real_jq=$(command -v jq)
g25_dir=$(mktemp -d)
g25_log="$g25_dir/calls.log"
: > "$g25_log"
printf '#!/bin/sh\necho "$*" >> "%s"\nexec "%s" "$@"\n' "$g25_log" "$real_jq" > "$g25_dir/jq"
chmod +x "$g25_dir/jq"
why=""
g25_ok=1
GUARD_PATH="$g25_dir:/bin:/usr/bin" run_guard "$g_payload" coder
check_allow || { g25_ok=0; why="allow call: $why"; }
GUARD_PATH="$g25_dir:/bin:/usr/bin" run_guard '{"agent_type":"coding-lead","tool_input":{"subagent_type":"architect"}}' coder
if [ "$g25_ok" -eq 1 ]; then check_deny '' || { g25_ok=0; why="deny call: $why"; }; fi
if [ "$g25_ok" -eq 1 ] && [ ! -s "$g25_log" ]; then g25_ok=0; why="wrapper jq was never invoked"; fi
if [ "$g25_ok" -eq 1 ] && grep -q -e '--version' "$g25_log"; then g25_ok=0; why="happy path ran jq --version: $(grep -e '--version' "$g25_log" | head -1)"; fi
[ "$g25_ok" -eq 1 ] && record G25 ok || record G25 bad "$why"
rm -rf "$g25_dir"

# T36: meta-test. A walk allow step must fail when the gate fails open without clearing the
# sentinel state file; a stub gate that exits 0 without touching state stands in for a broken gate.
t36_stub=$(mktemp)
printf '#!/usr/bin/env bash\nexit 0\n' > "$t36_stub"
t36_out=$( gate=$t36_stub; walk T36w test-lead "$fx/T22c.txt|allow|" )
if grep -q '^FAIL' <<<"$t36_out" && grep -q 'failed open early' <<<"$t36_out"; then
  record T36 ok
else
  record T36 bad "walk did not flag a fail-open gate; output: ${t36_out:0:160}"
fi

# A20: STATUS: BLOCKED-AMBIGUOUS followed only by a no-break space (U+00A0) line is denied.
a20_msg=$(mktemp)
printf 'STATUS: BLOCKED-AMBIGUOUS\n\302\240\n' > "$a20_msg"
single A20 architect "$a20_msg" deny "$ABODY"

# A21: STATUS: BLOCKED-AMBIGUOUS followed only by a vertical-tab line is denied.
a21_msg=$(mktemp)
printf 'STATUS: BLOCKED-AMBIGUOUS\n\v\n' > "$a21_msg"
single A21 architect "$a21_msg" deny "$ABODY"

# A22: STATUS: BLOCKED-AMBIGUOUS followed only by a form-feed line is denied.
a22_msg=$(mktemp)
printf 'STATUS: BLOCKED-AMBIGUOUS\n\f\n' > "$a22_msg"
single A22 architect "$a22_msg" deny "$ABODY"

# A23: STATUS: BLOCKED-AMBIGUOUS followed by a real question is allowed.
a23_msg=$(mktemp)
printf 'STATUS: BLOCKED-AMBIGUOUS\n1. Which database?\n' > "$a23_msg"
single A23 architect "$a23_msg" allow

# T37: an en-dash (U+2013) bullet before BLOCKED: outside any fence is counted.
t37_msg=$(mktemp)
printf 'TEST-STATUS: READY\n\n## Verification\n\n```\n12 passed, 0 failed\n```\n\n\342\200\223 BLOCKED: T-01\n' > "$t37_msg"
single T37 test-lead "$t37_msg" deny "$R1"

expected_total=85
echo "Total: $total, passed: $passed, failed: $failed"
if [ "$total" -ne "$expected_total" ]; then
  echo "FAIL: expected $expected_total cases, ran $total" >&2
  exit 1
fi
[ "$failed" -eq 0 ]
