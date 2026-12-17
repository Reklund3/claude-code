#!/usr/bin/env bash
# PreToolUse / SubagentHandback gate for the `architect` and `test-lead` agents
# (including plugin-namespaced forms such as `plugin:architect`).
#
# Reads the delivered report from .tool_input.message (NOT .last_assistant_message,
# which holds only the subagent's closing text on v2.1.271+) and enforces
# each agent's output contract:
#   architect (architect.md):
#     - first line is exactly `STATUS: DESIGN` or `STATUS: BLOCKED-AMBIGUOUS`
#     - a STATUS: BLOCKED-AMBIGUOUS report includes questions after the first line
#     - a STATUS: DESIGN report cites at least one file_path:line_number outside
#       any trailing `## Strike reset` section
#   test-lead (test-lead.md, Output format):
#     - first line is `TEST-STATUS: BLOCKED`, `GAPS`, or `READY`, and agrees with
#       the BLOCKED: / GAP: lines outside closed fenced blocks (BLOCKED > GAPS > READY;
#       placeholder lines such as `BLOCKED: none` do not count)
#     - a READY report has a `## Verification` section holding a fenced block
#
# Denies at most once per architect run and at most twice per test-lead run, then
# lets the hand-back through with a warning, so a report the agent cannot fix never
# costs the whole run.
# Fails open (silent exit 0) on any unexpected input or state-file error: a broken
# gate must not block valid reports or loop past its denial cap.
set -uo pipefail

MAX_DENIES=1
TEST_LEAD_MAX_DENIES=2

command -v jq >/dev/null 2>&1 || exit 0

input=$(cat) || exit 0
[ -n "$input" ] || exit 0

agent=$(jq -r '.agent_type // empty' <<<"$input" 2>/dev/null) || exit 0

max_denies=$MAX_DENIES
case "$agent" in
  test-lead|*:test-lead) max_denies=$TEST_LEAD_MAX_DENIES ;;
esac

msg=$(jq -r '.tool_input.message // empty' <<<"$input" 2>/dev/null) || exit 0
[ -n "$msg" ] || exit 0   # fail open: nothing to validate

first_line=${msg%%$'\n'*}
first_line=${first_line#$'\xef\xbb\xbf'}
first_line=${first_line%$'\r'}
first_line=${first_line%"${first_line##*[![:space:]]}"}

reason=""
case "$agent" in
  architect|*:architect)
    case "$first_line" in
      "STATUS: BLOCKED-AMBIGUOUS")
        res=$(awk 'NR > 1 { l = $0; gsub("\302\240", "", l); if (l ~ /[^ \t\r\013\014]/) { found = 1; exit 0 } } END { print (found ? "found" : "missing") }' <<<"$msg" 2>/dev/null) || exit 0
        case "$res" in
          found) ;;
          missing)
            reason="the Output format section of architect.md requires \`STATUS: BLOCKED-AMBIGUOUS\` to be followed immediately by concise, direct questions; this report has no questions after the status line. Add the clarifying questions and call SubagentHandback again with the corrected report. Do not end your turn without delivering a report."
            ;;
          *) exit 0 ;;
        esac
        ;;
      "STATUS: DESIGN")
        res=$(awk '
          NR == 1 { next }
          {
            sub(/\r$/, "")
            if (/^ ? ? ?## Strike reset[ \t]*$/) { in_reset = 1; next }
            if (/^ ? ? ?(##|#) /) { in_reset = 0 }
            if (in_reset) next
            line = $0
            gsub(/\$\{[A-Za-z_][A-Za-z0-9_]*\}/, "ENVVAR", line)
            n = split(line, toks, /[][ \t(){}<>"\047`*|]+/)
            for (i = 1; i <= n; i++) {
              tok = toks[i]
              sub(/^[,;!?]+/, "", tok)
              sub(/[.,;:!?]+$/, "", tok)
              if (tok == "" || index(tok, "://") > 0) continue
              if (tok !~ /^[~$A-Za-z0-9_.\/-]+:[1-9][0-9]*((:[1-9][0-9]*)|(-|–|,)[1-9][0-9]*)*$/) continue
              path = tok
              sub(/:[1-9][0-9]*((:[1-9][0-9]*)|(-|–|,)[1-9][0-9]*)*$/, "", path)
              base = path
              sub(/^.*\//, "", base)
              if (base ~ /^(Makefile|Dockerfile|Containerfile|Justfile|Rakefile|Gemfile|Procfile|Vagrantfile|Jenkinsfile|Brewfile|Taskfile|Caddyfile|BUILD|WORKSPACE)(\.[A-Za-z0-9_-]+)?$/) {
                found = 1; exit 0
              }
              if (base ~ /^\.[A-Za-z][A-Za-z0-9_.-]*$/ && tolower(base) !~ /^\.(com|org|net|gov|edu|io|co|uk|de|fr|jp|ai|app|dev|cloud|local|localdomain|localhost|internal|lan|corp|home|arpa|invalid|example|test|default|prod|staging|stage|svc|cluster)$/) {
                found = 1; exit 0
              }
              if (base ~ /^[A-Za-z0-9_][A-Za-z0-9_.-]*\.[A-Za-z][A-Za-z0-9]*$/) {
                ext = base
                sub(/^.*\./, "", ext)
                ext = tolower(ext)
                if (index(path, "/") == 0 && ext ~ /^(com|org|net|gov|edu|io|co|uk|de|fr|jp|ai|app|dev|cloud|local|localdomain|localhost|internal|lan|corp|home|arpa|invalid|example|test|default|prod|staging|stage|svc|cluster)$/) {
                  continue
                }
                found = 1; exit 0
              }
            }
          }
          END { print (found ? "found" : "missing") }
        ' <<<"$msg" 2>/dev/null) || exit 0
        case "$res" in
          found) ;;
          missing)
            reason="the Ground the design rule in architect.md requires citing at least one \`file_path:line_number\` the design touches; this STATUS: DESIGN report has none. Add grounding citations and call SubagentHandback again with the corrected report. Do not end your turn without delivering a report."
            ;;
          *) exit 0 ;;
        esac
        ;;
      *)
        reason="the Output format section of architect.md requires the report's first line to be exactly \`STATUS: DESIGN\` or \`STATUS: BLOCKED-AMBIGUOUS\`. Yours begins: \"${first_line:0:80}\". Call SubagentHandback again with the same report prefixed by the correct status line. Do not end your turn without delivering a report."
        ;;
    esac
    ;;
  test-lead|*:test-lead)
    counts=$(awk '
      function is_marker(line, tag,    s, rest) {
        s = line
        sub(/^[ \t]*/, "", s)
        while (sub(/^>[ \t]*/, "", s)) {}
        sub(/^(\|[ \t]*|([-*+]|•|–|[0-9]+[.)])[ \t]+(\[[ xX]\][ \t]+)?)/, "", s)
        sub(/^(\*\*|__|\*|_)/, "", s)
        if (index(s, tag) != 1) return 0
        rest = substr(s, length(tag) + 1)
        sub(/^(\*\*|__|\*|_)/, "", rest)
        if (substr(rest, 1, 1) != ":") return 0
        rest = substr(rest, 2)
        sub(/^(\*\*|__|\*|_)/, "", rest)
        sub(/[ \t]*\|[ \t]*$/, "", rest)
        sub(/^[ \t]+/, "", rest)
        sub(/[ \t]+$/, "", rest)
        sub(/^(\*\*|__|\*|_)+/, "", rest)
        sub(/(\*\*|__|\*|_)+$/, "", rest)
        sub(/^[ \t]+/, "", rest)
        sub(/[ \t]+$/, "", rest)
        if (tolower(rest) ~ /^(none([ \t]+(identified|found|detected|reported))?|n\/a|na|-|—|\(none\))\.?$/) return 0
        return 1
      }
      NR == 1 { next }
      {
        sub(/\r$/, "")
        if (fence_ch == "") {
          if (match($0, /^ ? ? ?(```(`)*|~~~(~)*)/)) {
            seq = substr($0, RSTART, RLENGTH)
            sub(/^ +/, "", seq)
            ch = substr(seq, 1, 1)
            rest = substr($0, RSTART + RLENGTH)
            if (ch == "~" || index(rest, "`") == 0) {
              fence_ch = ch
              fence_len = length(seq)
              nb_unclosed = 0
              ng_unclosed = 0
              if (insec) { fopen = 1; nonblank = 0 }
              next
            }
          }
        } else {
          if (match($0, /^ ? ? ?(```(`)*|~~~(~)*)[ \t]*$/)) {
            seq = substr($0, RSTART, RLENGTH)
            sub(/^ +/, "", seq)
            sub(/[ \t]+$/, "", seq)
            if (substr(seq, 1, 1) == fence_ch && length(seq) >= fence_len) {
              if (insec && fopen && nonblank > 0) fenced = 1
              fence_ch = ""; fence_len = 0; fopen = 0
              nb_unclosed = 0; ng_unclosed = 0
              next
            }
          }
          if (/[^ \t\r]/) nonblank++
          if (is_marker($0, "BLOCKED")) nb_unclosed++
          if (is_marker($0, "GAP")) ng_unclosed++
          next
        }
      }
      is_marker($0, "BLOCKED") { nb++ }
      is_marker($0, "GAP") { ng++ }
      /^ ? ? ?## Verification[ \t]*$/ { verif = 1; insec = 1; next }
      /^ ? ? ?(##|#) / { insec = 0 }
      END {
        if (fence_ch != "") {
          nb += nb_unclosed
          ng += ng_unclosed
        }
        printf "%d %d %d %d\n", nb, ng, verif, fenced
      }
    ' <<<"$msg" 2>/dev/null) || exit 0
    read -r nb ng verif fenced <<<"$counts"
    for n in "$nb" "$ng" "$verif" "$fenced"; do
      case "$n" in ''|*[!0-9]*) exit 0 ;; esac
    done
    tail="Call SubagentHandback again with the corrected report. Do not end your turn without delivering a report."
    case "$first_line" in
      "TEST-STATUS: BLOCKED"|"TEST-STATUS: GAPS"|"TEST-STATUS: READY")
        if [ "$nb" -gt 0 ] && [ "$first_line" != "TEST-STATUS: BLOCKED" ]; then
          reason="the status precedence in test-lead.md's Output format requires \`TEST-STATUS: BLOCKED\` when any \`BLOCKED:\` line exists; this report has $nb but begins \"${first_line:0:80}\". Change the first line to \`TEST-STATUS: BLOCKED\`. $tail"
        elif [ "$nb" -eq 0 ] && [ "$ng" -gt 0 ] && [ "$first_line" != "TEST-STATUS: GAPS" ]; then
          reason="the status precedence in test-lead.md's Output format requires \`TEST-STATUS: GAPS\` when any \`GAP:\` line exists and no \`BLOCKED:\` line does (\`GAP: PROJECT:\` counts); this report has $ng but begins \"${first_line:0:80}\". Change the first line to \`TEST-STATUS: GAPS\`. $tail"
        elif { [ "$first_line" = "TEST-STATUS: BLOCKED" ] && [ "$nb" -eq 0 ]; } || { [ "$first_line" = "TEST-STATUS: GAPS" ] && [ "$ng" -eq 0 ]; }; then
          reason="the status precedence in test-lead.md's Output format requires the first line to agree with the lines present; this report begins \"${first_line:0:80}\" but has no matching line outside fenced blocks. Add the missing \`BLOCKED:\` or \`GAP:\` line to item 6, or change the first line to \`TEST-STATUS: <expected>\`. $tail"
        elif [ "$first_line" = "TEST-STATUS: READY" ] && [ "$verif" -eq 0 ]; then
          reason="item 4 of test-lead.md's Output format requires a \`## Verification\` section with every gatekeeping command and its pasted output; this TEST-STATUS: READY report has no \`## Verification\` heading. Add it, with each slice run and the final full-suite run in fenced blocks. $tail"
        elif [ "$first_line" = "TEST-STATUS: READY" ] && [ "$fenced" -eq 0 ]; then
          reason="item 4 of test-lead.md's Output format requires pasted command output; this report's \`## Verification\` section has no fenced block. Paste each command's output inside fenced blocks. $tail"
        fi
        ;;
      *)
        reason="the Output format section of test-lead.md requires the report's first line to be exactly \`TEST-STATUS: BLOCKED\`, \`TEST-STATUS: GAPS\`, or \`TEST-STATUS: READY\`. Yours begins: \"${first_line:0:80}\". Prefix the report with the status its BLOCKED: and GAP: lines require. $tail"
        ;;
    esac
    ;;
  *)
    exit 0
    ;;
esac

state_dir=${CLAUDE_HOOK_STATE_DIR:-${TMPDIR:-/tmp}/claude-architect-gate}
agent_id=$(jq -r '(.agent_id | strings | select(length > 0)) // (.session_id | strings | select(length > 0)) // empty' <<<"$input" 2>/dev/null) || agent_id=""
[ -n "$agent_id" ] || agent_id="unknown"
key=$(printf '%s' "${agent}-${agent_id}" | tr -c 'A-Za-z0-9_.-' '_')
state_file="$state_dir/$key.denies"

if [ -z "$reason" ]; then
  rm -f "$state_file" 2>/dev/null
  exit 0
fi

mkdir -p "$state_dir" 2>/dev/null || exit 0   # fail open: no state, no gate
find "$state_dir" -maxdepth 1 -type f -name '*.denies' -mtime +1 -delete 2>/dev/null

denies=$(cat "$state_file" 2>/dev/null) || denies=0
case "$denies" in ''|*[!0-9]*) denies=0 ;; esac

if [ "$denies" -ge "$max_denies" ]; then
  rm -f "$state_file" 2>/dev/null
  jq -n --arg r "$reason" --arg n "$max_denies" --arg a "$agent" \
    '{systemMessage: ("\($a) report gate: contract still unmet after \($n) denial(s); letting the hand-back through so the run is not lost. Unmet requirement: \($r)")}'
  exit 0
fi

{ printf '%s' "$((denies + 1))" > "$state_file"; } 2>/dev/null || exit 0   # fail open: no state, no gate

jq -n --arg r "$reason" \
  '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
exit 0
