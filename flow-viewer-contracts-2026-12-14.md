# Flow Viewer contracts and decisions, 2026-12-14

This file records the Flow Viewer decisions made so far and restores the four Gherkin contracts behind them.

## Part 1: Decisions log

| Date | Decision | Decided by | Status | Built in |
| --- | --- | --- | --- | --- |
| 2026-12-14 | Effort on the cards: show each card's effort on its bottom border. The label reads the turn value after the first turn, and "set" dimmed before it. Text only. Boss card uses the requested level, before any cap. | the user, following the designs | built | commit 1e127ed |
| 2026-12-14 | Model on the cards: show the model on the left of the border, shortened by a name rule. Agent cards use the resolved model from the listing; the Boss card uses $.session.model(), never boss.md. The model drops before the effort shortens. | the user chose the resolved model; the rest were the architect's defaults (family-only tier, dropping [1m], no "model" word, a model-change redraw) | built | 46f5b8b |
| 2026-12-14 | Pipeline rows: completed rows hide (user's choice); a vanished lead's role line is marked stopped (user's choice). Architect's defaults applied: the rule covers every tracked role; a completed role with a non-passing first line stays visible; a stopped record does not revert; a plan header with no role stays visible. | user, plus architect defaults | built | e255b57 |
| 2026-12-14 | Advisor BLOCKED hold: a BLOCKED lead report stays held until the same lead reports again or a new main dispatch starts. | the user | built | eeaad29 |
| 2026-12-14 | Advisor open items, applied as defaults and not yet confirmed by the user: a running fork counts as open work; an expired card keeps its raw loop id; two blocked leads in one span is an accepted limit. | architect defaults | applied, unconfirmed | - |
| 2026-12-14 | Fork spawns are not main dispatches. | settled from the design | built | eeaad29 |
| 2026-12-14 | Fallback, model-alone rule: on a bordered fallback card, show the model alone when the model fits and the level does not. The level keeps priority over the model. | the user | not yet built (tests and code pending) | - |
| 2026-12-14 | Label wording: drop the word "effort" from every card label, so labels read "high" and "set high". | the user | not yet built | - |
| 2026-12-14 | Output changes, approved. D2: a Boss card message with CJK or combining characters falls back to the bordered box. D3: the Boss fallback dims a "set" level. D4: the Boss fallback gets a separator before the message. Each goes in its own slice after the card unification. | the user approved all three | not yet built | - |
| 2026-12-14 | Card unification: one card component, in five slices, starting with characterization tests. | - | characterization built; the rest pending | card-characterization.test.tsx, commit 6e022ca |
| 2026-12-14 | Gutter lane: 2 columns per nesting level, set in one constant, LANE. The arrow touches the card's left border. Variant A: a lane at every level. Card width is columns minus 2 times depth. Open: a depth-2 packet travels only through its own lane, not through the parent's; the user has not decided this. | the user chose Variant A | built and pushed | 6e022ca |
| 2026-12-14 | H3 and M3: a report that arrives before its spawn is kept. A resumed specialist clears its BLOCKED slice, and a resumed role drops its old first line. | the user asked for these | built and pushed | 7344abd |
| 2026-12-14 | Commit history: the e255b57 commit went out without an explicit go-ahead. The user reviewed it, found nothing unrelated, and kept it. | the user | kept | e255b57 |

## Part 2: The four restored contracts

## Effort on the cards, contract revision 2

Restored from the session transcript.

```gherkin
Feature: Effort on the Flow Viewer cards
  Every card on the Pipeline flow pane, the Boss card and each agent card,
  shows its effort on the card's bottom border: the configured level, dimmed,
  as "set" before the card's first turn, and the current turn value after.

  Background:
    Given the flow-viewer mod is started
    And the Pipeline flow pane is open

  # ---- Absence ----

  Scenario: B-163 A card with no known effort draws its bottom border unchanged
    Given agent "a-1" of type "architect" is listed with no "effort" and no "lastRequest"
    And no agent file for "architect" has an "effort:" line
    And the session runs as no agent, and no main step has carried an effort
    When the pane is drawn
    Then the bottom border of card "a-1" is "╰" followed by (width - 2) "─" and "╯"
    And the Boss card's bottom border is "╰" followed by (columns - 2) "─" and "╯"
    And no drawn text on the pane contains "effort"

  # ---- Subagent cards ----

  Scenario: B-164 A subagent card shows the effort of its latest request
    Given agent "a-1" is listed with "lastRequest" whose "effort" is "high"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort high ─╯"
    And the label is not dimmed

  Scenario: B-165 Before its first turn a subagent card shows its configured effort as set
    Given agent "a-1" is listed with "effort" "high" and no "lastRequest"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort set high ─╯"
    And the label is drawn dimmed

  Scenario: B-166 Once a turn has run, a subagent card shows only the turn value
    Given agent "a-1" is listed with "effort" "xhigh" and "lastRequest" effort "high"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort high ─╯"
    And the bottom border of card "a-1" does not contain "set"
    And the bottom border of card "a-1" does not contain "xhigh"
    And the label is not dimmed

  Scenario: B-167 The live listing wins over the stored snapshot
    Given card "a-1" holds a snapshot of turn value "medium"
    And agent "a-1" is now listed with "lastRequest" effort "high"
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort high ─╯"

  Scenario: B-168 A finished agent keeps its last turn value after it leaves the listing
    Given agent "a-1" is listed with "effort" "high" and "lastRequest" effort "high"
    When agent "a-1" reports "completed"
    And the listing no longer contains "a-1"
    And the pane is drawn while card "a-1" has not expired
    Then the bottom border of card "a-1" ends with " effort high ─╯"

  Scenario: B-169 A rebuild from the agent listing restores each card's effort
    Given the listing holds agent "a-1" with "effort" "medium" and "lastRequest" effort "medium"
    And the mod's card state is empty
    When the session starts
    And the pane is drawn
    Then the bottom border of card "a-1" ends with " effort medium ─╯"

  Scenario: B-170 A subagent's model step does not change the Boss card
    Given the session runs as agent "boss"
    When a model step runs in loop "a-1" with effort "low"
    And the pane is drawn
    Then the Boss card's label does not contain "low"

  # ---- Boss card ----

  Scenario: B-171 Before any main step the Boss card shows its configured effort as set
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "name: boss" and "effort: xhigh"
    And no main step has run
    When the pane is drawn
    Then the Boss card's bottom border ends with " effort set xhigh ─╯"
    And the label is drawn dimmed

  Scenario: B-172 A session that runs as no agent shows no configured effort on the Boss card
    Given the session runs as no agent
    And an agent file "boss.md" has "effort: xhigh"
    And no main step has run
    When the pane is drawn
    Then the Boss card's bottom border contains no "effort"

  Scenario: B-173 Once a main step has run, the Boss card shows only the level it requested
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "effort: xhigh"
    When a main-loop model step runs with effort "medium"
    And the pane is drawn
    Then the Boss card's bottom border ends with " effort medium ─╯"
    And the Boss card's bottom border does not contain "set"
    And the Boss card's bottom border does not contain "xhigh"
    And the label is not dimmed

  Scenario: B-174 A main step without an effort leaves the last shown value
    Given a main-loop model step ran with effort "high"
    When a main-loop model step runs with no effort
    And the pane is drawn
    Then the Boss card's bottom border ends with " effort high ─╯"

  # ---- Values ----

  Scenario: B-175 One agent file read gives both colour and effort
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "color: purple" and "effort: xhigh"
    When the pane is drawn three times
    Then "boss.md" was read once in each directory searched, not once per draw

  Scenario Outline: B-176 Only known levels and whole-number budgets count as effort
    Given the session runs as agent "boss"
    And the agent file "boss.md" has "effort: <raw>"
    And no main step has run
    When the pane is drawn
    Then the Boss card's label is "<label>"

    Examples:
      | raw       | label             |
      | low       | effort set low    |
      | "max"     | effort set max    |
      | 'xhigh'   | effort set xhigh  |
      | 2048      | effort set 2048   |
      | turbo     | (none)            |
      | High      | (none)            |
      | 0         | (none)            |
      | -5        | (none)            |

  Scenario: B-177 A numeric budget that ran shows as a number
    Given agent "a-1" is listed with "lastRequest" effort 4096
    When the pane is drawn
    Then the bottom border of card "a-1" ends with " effort 4096 ─╯"

  # ---- Layout ----

  Scenario Outline: B-178 The label shortens by whole words as the card narrows
    Given agent "a-1" is listed as <listing>
    When the pane is drawn with card "a-1" at <width> columns
    Then the bottom border of card "a-1" is exactly <width> columns wide
    And it ends with "<tail>"

    Examples:
      | listing                                   | width | tail                     |
      | "effort" "xhigh", "lastRequest" "high"    | 37    | " effort high ─╯"        |
      | "effort" "xhigh", "lastRequest" "high"    | 17    | " effort high ─╯"        |
      | "effort" "xhigh", "lastRequest" "high"    | 16    | " high ─╯"               |
      | "effort" "xhigh", "lastRequest" "high"    | 15    | " high ─╯"               |
      | "effort" "xhigh", "lastRequest" "high"    | 11    | " high ─╯"               |
      | "lastRequest" "xhigh"                     | 18    | " effort xhigh ─╯"       |
      | "lastRequest" "xhigh"                     | 17    | " xhigh ─╯"              |
      | "lastRequest" "xhigh"                     | 11    | " xhigh ─╯"              |
      | "lastRequest" "medium"                    | 19    | " effort medium ─╯"      |
      | "lastRequest" "medium"                    | 18    | " medium ─╯"             |
      | "lastRequest" "medium"                    | 12    | " medium ─╯"             |
      | "lastRequest" "medium"                    | 11    | "───────────╯"           |
      | "lastRequest" "low"                       | 16    | " effort low ─╯"         |
      | "lastRequest" "low"                       | 15    | " low ─╯"                |
      | "effort" "high", no "lastRequest"         | 21    | " effort set high ─╯"    |
      | "effort" "high", no "lastRequest"         | 20    | " set high ─╯"           |
      | "effort" "high", no "lastRequest"         | 14    | " set high ─╯"           |
      | "effort" "high", no "lastRequest"         | 13    | "───────────╯"           |

  Scenario: B-179 A label that cannot fit whole is left out, never cut
    Given agent "a-1" is listed with "effort" "medium" and no "lastRequest"
    When the pane is drawn with card "a-1" at 11 columns
    Then the bottom border of card "a-1" is "╰" followed by 9 "─" and "╯"

  Scenario: B-180 The label adds no row to a card
    Given agent "a-1" is listed with "lastRequest" effort "high"
    When the pane is drawn
    Then card "a-1" has 5 lines
    And the gutter beside "a-1" has 5 lines

  Scenario: B-181 A fallback agent card puts effort at the end of its first row only when it fits whole
    Given agent "a-1" is named "Résumé" and listed with "lastRequest" effort "high"
    When the pane is drawn wide enough for the first row and the effort segment
    Then card "a-1" is a bordered Box with 3 text rows
    And its first text row ends with " · effort high"
    When the pane is drawn too narrow for the segment to fit whole
    Then its first text row contains no "effort"

  Scenario: B-182 The Boss card fallback shows effort between status and message
    Given the session runs as agent "boss" and a main step ran with effort "high"
    And the Boss card is drawn as a bordered Box
    When the pane is drawn
    Then the Boss card's row reads the name, the status, " · effort high", then the message

  Scenario: B-183 An expiring card's label dims with the card
    Given card "a-1" has completed with turn value "high" and is in its last tenth of life with motion on
    When the pane is drawn
    Then the label "effort high" is inside the card's dimmed text
```

## Pipeline history rows, contract revision 2

Restored from the session transcript.

```gherkin
Feature: The pipeline section hides finished rows and settles agents that left the listing

  # Conventions:
  # - "The lead" is coding-lead "cl-1", spawned top-level with name "cl-1" and no TaskCreate,
  #   so its role key is "main|coding-lead#1". Its coders are spawned with parentAgentId "cl-1".
  # - "Hidden" or "has no node X" means the drawn pane tree has no node keyed X.
  # - "The role line" of a role node is its first Text, without the leading spaces.
  # - The agent listing names no agent unless a step says otherwise.
  # - Reconciliation runs only when a step says the session starts again (hot reload)
  #   or a main-loop turn completes (no agentId).

  Scenario: B-146 A completed attempt and its finished slice are hidden
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    When "c-1" reports completed with "done"
    Then the pane has no node "slice-main|coding-lead#1|S1" and no node "attempt-c-1"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-147 A retry after card expiry attaches to its hidden slice
    Given the lead is running, coder "a1" was dispatched as "S3: parse header" and reported completed
    And the finished lifetime has passed, so the card "card-a1" is gone
    When coder "a2" is dispatched as "S3: parse header"
    Then the slice "slice-main|coding-lead#1|S3" reads "slice S3 · retried x2"
    And it shows "#2 coder disp a2 · running"
    And it has no node "attempt-a1"
    And the card "a2" row 1 reads "coder · #2 · running"

  Scenario Outline: B-148 An unfinished attempt stays visible
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    And the agent listing names "cl-1" as running and "c-1" as <listed>
    When the session starts again (hot reload)
    Then the slice "slice-main|coding-lead#1|S1" is shown
    And it shows "#1 coder disp c-1 · <shown>"
    Examples:
      | listed  | shown   |
      | running | running |
      | waiting | waiting |
      | idle    | idle    |
      | pending | running |

  Scenario Outline: B-149 A failed or stopped attempt stays visible under a running lead
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    When "c-1" reports <status> with "error"
    Then the slice reads "slice S1 · <status>"
    And it shows "#1 coder disp c-1 · <status>"
    Examples:
      | status  |
      | failed  |
      | stopped |

  Scenario: B-150 A failed attempt stays beside its running retry
    Given test-lead "tl-1" is running, test-writer "b1" was dispatched as "T1: parse" and reported failed
    When test-writer "b2" is dispatched as "T1: parse"
    Then the slice "slice-main|test-lead#1|T1" reads "retried x2"
    And it shows "#1 test-writer disp b1 · failed" and "#2 test-writer disp b2 · running"

  Scenario: B-151 A slice whose retry completed hides with its failed attempt, and a later retry still numbers on
    Given the lead is running, coder "a1" on "S3: parse" reported failed and coder "a2" on "S3: parse" reported completed
    Then the pane has no node "slice-main|coding-lead#1|S3"
    When coder "a3" is dispatched as "S3: parse"
    Then the slice shows "#3 coder disp a3 · running" and "#1 coder disp a1 · failed"
    And it has no node "attempt-a2"

  Scenario: B-152 A blocked slice shows its line and every attempt
    Given the lead is running, coder "a1" on "S3: parse" reported completed and coder "a2" on "S3: parse" reported completed
    When the lead reports completed with "Summary\nBLOCKED: S3 - failed twice"
    Then the slice "slice-main|coding-lead#1|S3" reads "slice S3 · BLOCKED"
    And it shows "#1 coder disp a1 · superseded" and "#2 coder disp a2 · completed"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-153 When a lead completes, its slices hide unless they are blocked
    Given the lead is running with coder "c-3" on "S3: a" failed, "c-4" on "S4: b" completed and "c-5" on "S5: c" failed
    When the lead reports completed with "BLOCKED: S3"
    Then "slice-main|coding-lead#1|S3" reads "slice S3 · BLOCKED" and shows "#1 coder disp c-3 · failed"
    And the pane has no node "slice-main|coding-lead#1|S4" and no node "slice-main|coding-lead#1|S5"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-154 An attempt still running keeps its slice and its role visible after its lead completes
    Given the lead is running and coder "c-6" on "S6: d" has not reported
    When the lead reports completed with "Summary"
    Then the slice "slice-main|coding-lead#1|S6" is shown with "#1 coder disp c-6 · running"
    And the node "role-main|coding-lead#1" is shown

  Scenario: B-155 A completed lead with an unmatched BLOCKED line stays visible while its finished slices hide
    Given the lead's only coder "c-1" on "S1: work" reported completed
    When the lead reports completed with "BLOCKED: S99"
    Then "role-main|coding-lead#1" is shown with "BLOCKED (unmatched): S99"
    And the pane has no node "slice-main|coding-lead#1|S1"

  Scenario Outline: B-156 An unfinished attempt whose agent left the listing is stopped when the graph is reconciled
    Given the lead is running and coder "c-1" was dispatched as "S1: work" and never reported
    And the agent listing names "cl-1" as running and does not name "c-1"
    When <trigger>
    Then the slice reads "slice S1 · stopped"
    And it shows "#1 coder disp c-1 · stopped"
    Examples:
      | trigger                                  |
      | the session starts again (hot reload)    |
      | a main-loop turn completes (no agentId)  |

  Scenario: B-157 An attempt the listing still names as running is not stopped
    Given the lead is running and coder "c-1" was dispatched as "S1: work"
    And the agent listing names "cl-1" and "c-1" as running
    When a main-loop turn completes
    Then the slice shows "#1 coder disp c-1 · running"

  Scenario: B-158 An attempt stopped by reconciliation hides once its lead completes
    Given B-156 left "c-1" as "stopped" under a running lead
    When the lead reports completed with "Summary"
    Then the pane has no node "slice-main|coding-lead#1|S1"
    And the pane has no node "role-main|coding-lead#1"

  Scenario: B-159 A late report overrides the stopped status from reconciliation
    Given B-156 left "c-1" as "stopped" under a running lead
    When "c-1" reports completed with "SLICE: S1\ndone"
    Then the pane has no node "slice-main|coding-lead#1|S1"
    When coder "c-2" is dispatched as "S1: work"
    Then the slice shows "#2 coder disp c-2 · running" and has no node "attempt-c-1"

  Scenario Outline: B-160 attemptShown decides an attempt row from its status, its slice and its marker
    Given an attempt with status <status> in a slice whose blocked flag is <blocked>
    And the set of marked loops <marked> the attempt's agentId
    When attemptShown is evaluated
    Then it answers <shown>
    Examples:
      | status     | blocked | marked           | shown |
      | running    | false   | does not contain | true  |
      | waiting    | false   | does not contain | true  |
      | idle       | false   | does not contain | true  |
      | failed     | false   | does not contain | true  |
      | stopped    | false   | does not contain | true  |
      | completed  | false   | does not contain | false |
      | superseded | false   | does not contain | false |
      | completed  | true    | does not contain | true  |
      | superseded | true    | does not contain | true  |
      | completed  | false   | contains         | true  |
      | superseded | false   | contains         | true  |

  Scenario Outline: B-161 sliceShown decides a slice line from its attempts, its blocked flag, its role and markers
    Given a slice with attempts <attempts>, blocked <blocked>, and a role whose status is <role>
    And the marked loops are <marked>
    When sliceShown is evaluated
    Then it answers <shown>
    Examples:
      | attempts              | blocked | role      | marked             | shown |
      | completed             | false   | running   | none               | false |
      | superseded, completed | false   | running   | none               | false |
      | failed, completed     | false   | running   | none               | false |
      | failed                | false   | running   | none               | true  |
      | stopped               | false   | running   | none               | true  |
      | failed, running       | false   | running   | none               | true  |
      | failed                | false   | completed | none               | false |
      | running               | false   | completed | none               | true  |
      | completed             | true    | completed | none               | true  |
      | failed                | false   | stopped   | none               | true  |
      | (no attempt records)  | false   | running   | none               | true  |
      | completed             | false   | running   | the completed one  | true  |
      | failed, completed     | false   | completed | the failed one     | true  |
      | completed             | false   | stopped   | none               | false |
      | stopped               | false   | stopped   | none               | true  |

  Scenario: B-162 An advisor marker keeps a completed attempt row visible
    Given the lead is running and coder "c-1" was dispatched as "S3: parse"
    And a step in the loop of "c-1" lists an "advisor" server tool use
    When "c-1" reports completed with "done"
    Then the slice "slice-main|coding-lead#1|S3" is shown
    And "attempt-c-1" shows "· completed" and "advisor · unclassified"

  Scenario Outline: B-184 A completed role line hides when nothing under it is shown
    Given <setup>
    Then the pane has no node "<role node>"
    Examples:
      | setup                                                                                                             | role node               |
      | architect "arch-1" reported completed with "STATUS: DESIGN\nthe contract"                                           | role-main|architect     |
      | the lead's only coder "c-1" on "S1: work" reported completed, then the lead reported completed with "Summary"       | role-main|coding-lead#1 |
      | test-lead "tl-1" ran test-writer "w1" on "T1: parse", which reported completed, then "tl-1" reported completed with "TEST-STATUS: READY" | role-main|test-lead#1 |

  Scenario Outline: B-185 roleShown decides a role line
    Given a role with status <status>, unmatched BLOCKED <unmatched>, first-line status <statusText>
    And <marker> of its agentIds is a marked loop
    And <slice> of its slices answers sliceShown true
    When roleShown is evaluated
    Then it answers <shown>
    Examples:
      | status    | unmatched | statusText                | marker | slice | shown |
      | running   | none      | none                      | none   | none  | true  |
      | failed    | none      | none                      | none   | none  | true  |
      | stopped   | none      | none                      | none   | none  | true  |
      | completed | none      | none                      | none   | none  | false |
      | completed | S99       | none                      | none   | none  | true  |
      | completed | none      | none                      | one    | none  | true  |
      | completed | none      | none                      | none   | one   | true  |
      | completed | none      | STATUS: DESIGN            | none   | none  | false |
      | completed | none      | TEST-STATUS: READY        | none   | none  | false |
      | completed | none      | STATUS: BLOCKED-AMBIGUOUS | none   | none  | true  |
      | completed | none      | TEST-STATUS: GAPS         | none   | none  | true  |
      | completed | none      | TEST-STATUS: BLOCKED      | none   | none  | true  |
    # The last three rows encode open decision O-2's default.

  Scenario Outline: B-186 A role whose agent left the listing without a report is marked stopped
    Given main spawned <type> "<id>" with no TaskCreate, and "<id>" has not reported
    And the agent listing does not name "<id>"
    When <trigger>
    Then the role line of "<role node>" reads '<line>'
    Examples:
      | type        | id     | role node               | trigger                               | line                                    |
      | coding-lead | cl-1   | role-main|coding-lead#1 | the session starts again (hot reload) | coding-lead "cl-1" (no slug) · stopped  |
      | coding-lead | cl-1   | role-main|coding-lead#1 | a main-loop turn completes            | coding-lead "cl-1" (no slug) · stopped  |
      | test-lead   | tl-1   | role-main|test-lead#1   | a main-loop turn completes            | test-lead "tl-1" (no slug) · stopped    |
      | architect   | arch-1 | role-main|architect     | a main-loop turn completes            | architect · stopped                     |
    # The architect row holds under open decision O-1's default.

  Scenario Outline: B-187 A role that reported, or that the listing still names, is not marked stopped by absence
    Given the lead's only coder "c-1" on "S1: work" reported completed
    And <history>
    And the agent listing <listing>
    When a main-loop turn completes
    Then <outcome>
    Examples:
      | history                                    | listing                    | outcome                                                                  |
      | the lead reported completed with "Summary" | names no agent             | the pane has no node "role-main|coding-lead#1"                           |
      | the lead reported failed with "error"      | names no agent             | the role line reads 'coding-lead "cl-1" (no slug) · failed'              |
      | the lead has not reported                  | names "cl-1" as running    | the role line reads 'coding-lead "cl-1" (no slug) · running'             |
      | the lead has not reported                  | names "cl-1" as waiting    | the role line reads 'coding-lead "cl-1" (no slug) · running'             |
      | the lead has not reported                  | names "cl-1" as idle       | the role line reads 'coding-lead "cl-1" (no slug) · running'             |
      | the lead has not reported                  | names "cl-1" as completed  | the pane has no node "role-main|coding-lead#1"                           |
      | the lead has not reported                  | names "cl-1" as killed     | the role line reads 'coding-lead "cl-1" (no slug) · stopped'             |

  Scenario Outline: B-188 A late report or a resume overrides a stopped status set by absence
    Given B-186 row 2 left "role-main|coding-lead#1" as "stopped"
    When <event>
    Then <outcome>
    Examples:
      | event                                   | outcome                                                       |
      | "cl-1" reports completed with "Summary" | the pane has no node "role-main|coding-lead#1"                |
      | "cl-1" reports failed with "error"      | the role line reads 'coding-lead "cl-1" (no slug) · failed'   |
      | main resumes "cl-1"                     | the role line reads 'coding-lead "cl-1" (no slug) · running'  |

  Scenario Outline: B-189 A lead that vanished no longer silences the before-done checkpoint
    Given main is boss
    And main dispatched the lead, and its coder "c-1" on "S1: work" reported completed
    And the lead has not reported, and the agent listing names no agent
    And <reconcile>
    When a main-loop step lists an "advisor" server tool use
    Then the main loop's marker reads "<marker>"
    Examples:
      | reconcile                         | marker                                       |
      | a main-loop turn completes        | advisor · before-done checkpoint (inferred)  |
      | no main-loop turn has completed   | advisor · unclassified                       |

  Scenario Outline: B-190 A plan header hides only when every role under it is hidden
    Given TaskCreate ran with subject 'impl: /r | flow-viewer | coding-lead "cl-1"'
    And <state>
    Then the node "plan-/r|flow-viewer" is <shown>
    Examples:
      | state                                                                                                         | shown     |
      | no coding-lead has been spawned yet                                                                           | shown     |
      | coding-lead "cl-1" is running                                                                                 | shown     |
      | "cl-1" ran coder "c-1" on "S1: work", which reported completed, then "cl-1" reported completed with "Summary" | not shown |
      | "cl-1" ran coder "c-1" on "S3: parse", which reported failed, then "cl-1" reported completed with "BLOCKED: S3" | shown   |

  Scenario: B-191 A slice-mismatch flag does not keep a completed attempt visible
    Given test-lead "tl-1" is running, test-writer "w1" was dispatched as "T-02: parse" and reported failed
    And test-writer "w2" was dispatched as "T-02b: parse fix"
    When "w2" reports completed with "SLICE: T-02 (tw)"
    Then the pane has no node "slice-main|test-lead#1|T-02" and no node "slice-main|test-lead#1|T-02b"
    And the card "w2" row 1 reads "test-writer · #2 · completed"
    And the card "w2" row 2 reads "T-02 · slice mismatch (T-02b) · parse fix"

  Scenario: B-192 Leads without a plan slug follow the same rules
    Given no TaskCreate runs in the session
    And coding-lead "cl-1" ran coder "c-1" on "S1: first", "c-1" reported completed, then "cl-1" reported completed with "Summary"
    And coding-lead "cl-2" is running and coder "c-2" was dispatched under it as "S1: second"
    Then the pane has no node "role-main|coding-lead#1"
    And "role-main|coding-lead#2" contains "(no slug)" and "#1 coder disp c-2 · running"
```

## Advisor markers, contract revision 5

Restored from the session transcript.

### 3. Contract, revision 5

### Part 1. Gherkin behavioral contract

**Scenario IDs:**
- Taken by other features: B-01 to B-71, B-76, B-79 to B-94.
- Effort: B-163 to B-183.
- Pipeline rows: B-146 to B-162 and B-184 to B-192.
- Retired effort IDs, not reused: B-121 to B-143.
- Reserved: B-72, B-77, B-78.
- **This feature:** B-73 to B-75, B-95 to B-120, B-144, B-145, B-193 to B-195.

**Definitions:**
- **"Main is boss":** `classicAgentType || infoAgentType` equals `boss` (register.tsx:874).
- **"Main spawned" / "a main dispatch":** an `agent.spawn` whose result has an `agentId`, with no `parentAgentId`, no `isTeammate`, no `workflow`, `fork !== true`, and `subagentType !== "fork"`. Resumes count.
- **"Main has not spawned since":** `lastLeadReport.mainSpawnSeq === mainSpawnSeq`.
- **"A lead report":** an `agent.report` where either of these holds:
  - the graph role for `agentId` is `coding-lead` or `test-lead`;
  - there is no such role, the report is top-level, and its `subagentType` is a lead type (register.tsx:1079-1083).
- **"The held BLOCKED report":** a lead report with an unfenced `BLOCKED:` line (pipeline.ts:165-209). A later lead report does **not** replace it when all of these hold:
  - the held report is still current: main has not spawned since;
  - the new report comes from a different `agentId`;
  - the new report has no unfenced `BLOCKED:` line.
  In every other case the new report replaces it. That covers the same lead reporting again, a later BLOCKED report from any lead, and any report once main has spawned since. A conversation swap deletes it.
- **"All work is finished":** all of these hold:
  - no top-level dispatch is open (`bossAgents` is empty);
  - no attempt status is `running`, `waiting`, `idle` or `pending`;
  - no role status is `running`.
- **"A person prompt":** an accepted `prompt.submit` with all of these:
  - `origin.kind` is `composer`, `bridge` or `sdk`;
  - no `command`, no `isMeta`, no `turnId`;
  - the result beneath has no defined `drop`.

```gherkin
Feature: Flow viewer shows advisor markers

  The advisor is a server tool. The mod sees a call only in a turn.step
  result's serverToolUses. Every reason except "unclassified" is a heuristic
  and carries the word "inferred". With no advisor enabled there are no
  markers (plan risk R4). For a main-loop call by boss, the blocked-slice
  rule is checked first, then the before-done rule, else "unclassified".

  Background:
    Given the flow-viewer mod is loaded
    And the main loop is boss

  # ---- Plan scenarios, revised ----

  Scenario: B-73 An advisor call after a BLOCKED report is the blocked-slice checkpoint, even when all work is finished
    Given main spawned coding-lead "cl-1"
    And coding-lead's report contained the unfenced line "BLOCKED: S3"
    And all work is finished
    And main has not spawned since
    When a main-loop step's serverToolUses includes "advisor"
    Then the pane shows an advisor marker on "main" labelled "blocked-slice checkpoint (inferred)"

  Scenario: B-74 An advisor call with all work finished is the before-done checkpoint
    Given main dispatched coding-lead "cl-1"
    And all work is finished
    And there is no held BLOCKED report
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "before-done checkpoint (inferred)"

  Scenario: B-75 An advisor call inside a subagent is unclassified
    Given main spawned an architect attempt "arch-1"
    When a step with agentId "arch-1" includes "advisor"
    Then the marker sits on the architect node labelled "unclassified"
    And the pane shows no advisor marker on "main"

  # ---- Main-loop reason over its input space ----

  Scenario Outline: B-95 The main-loop reason follows the checkpoint rules
    Given <setup>
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "<label>"

    Examples:
      | setup                                                                                                                                                   | label                               |
      | nothing was dispatched                                                                                                                                  | unclassified                        |
      | main dispatched docs and docs reported                                                                                                                  | unclassified                        |
      | main dispatched Explore and Explore reported                                                                                                            | unclassified                        |
      | main dispatched a top-level coder and it reported                                                                                                       | before-done checkpoint (inferred)   |
      | main dispatched architect and it reported "STATUS: DESIGN"                                                                                              | before-done checkpoint (inferred)   |
      | main dispatched architect and it is still running                                                                                                       | unclassified                        |
      | architect reported "STATUS: DESIGN\nBLOCKED: S1" and nothing else ran                                                                                   | before-done checkpoint (inferred)   |
      | coding-lead reported "BLOCKED: S3" and main has not spawned since                                                                                       | blocked-slice checkpoint (inferred) |
      | coding-lead reported "BLOCKED: S99" naming no known slice, and main has not spawned since                                                               | blocked-slice checkpoint (inferred) |
      | test-lead reported "TEST-STATUS: BLOCKED\nBLOCKED: T2" and main has not spawned since                                                                   | blocked-slice checkpoint (inferred) |
      | coding-lead reported "BLOCKED: S3" while another top-level agent still runs, and main has not spawned since                                             | blocked-slice checkpoint (inferred) |
      | coding-lead reported "BLOCKED: S3" only inside a fenced block                                                                                           | before-done checkpoint (inferred)   |
      | coding-lead reported "BLOCKED: S3", then main spawned architect, which is running                                                                       | unclassified                        |
      | coding-lead reported "BLOCKED: S3", then main spawned architect, which reported                                                                         | before-done checkpoint (inferred)   |
      | coding-lead reported "BLOCKED: S3", then main resumed coding-lead "cl-1", which is running                                                              | unclassified                        |
      | main spawned test-lead "tl-1" and coding-lead "cl-1", coding-lead reported "BLOCKED: S3", then test-lead reported "TEST-STATUS: READY"                  | blocked-slice checkpoint (inferred) |
      | main dispatched coding-lead and it reported failed with empty text                                                                                      | before-done checkpoint (inferred)   |
      | coding-lead "cl-1" reported "BLOCKED: S3", then "cl-1" reported again "Summary\nAll slices done", and main has not spawned since                        | before-done checkpoint (inferred)   |
      | main spawned test-lead "tl-1" and coding-lead "cl-1", coding-lead reported "BLOCKED: S3", then main spawned architect, which reported, then test-lead reported "TEST-STATUS: READY" | before-done checkpoint (inferred)   |
      | main spawned test-lead "tl-1" and coding-lead "cl-1", test-lead reported "TEST-STATUS: BLOCKED\nBLOCKED: T2", then coding-lead reported "BLOCKED: S3", then test-lead reported again "TEST-STATUS: READY" | blocked-slice checkpoint (inferred) |

  # ---- Loop attribution ----

  Scenario: B-96 An advisor call in a lead's loop is unclassified even when the blocked-slice conditions hold for main
    Given main spawned coding-lead "cl-1" and test-lead "tl-1"
    And coding-lead's report contained "BLOCKED: S3"
    And main has not spawned since
    When a step with agentId "tl-1" includes "advisor"
    Then the test-lead role node shows "advisor · unclassified"
    And the pane shows no advisor marker on "main"

  Scenario: B-97 An advisor call in a specialist's loop marks its attempt
    Given coding-lead "cl-1" spawned a coder with description "S3: parse" and agentId "c-1"
    When a step with agentId "c-1" includes "advisor"
    Then attempt "c-1" under slice "S3" shows "advisor · unclassified"

  Scenario: B-104 An advisor call in a loop with no pipeline node gets its own line
    Given main spawned a general-purpose agent "gp-1"
    When a step with agentId "gp-1" includes "advisor"
    And a step with agentId "ghost" that no event named includes "advisor"
    Then the pane shows "advisor · agent general-purpose · unclassified"
    And the pane shows "advisor · agent ghost · unclassified"
    When "gp-1" reports and its card expires after the finished TTL
    Then the pane shows "advisor · agent gp-1 · unclassified"

  Scenario: B-194 An advisor call in a docs loop shows on the docs role and draws the pipeline section
    Given main dispatched docs "d-1" and it reported
    And no architect, lead, plan or slice exists
    When a step with agentId "d-1" includes "advisor"
    Then the pipeline section is drawn
    And the docs role node shows "advisor · unclassified"
    And the pane shows no advisor marker on "main"

  # ---- Entry shapes ----

  Scenario: B-98 An advisor entry without endedAt still marks, flagged as having no result
    Given coding-lead's report contained "BLOCKED: S3"
    And main has not spawned since
    When a main-loop step's serverToolUses includes an "advisor" entry with no endedAt
    Then the advisor marker on "main" reads "advisor · blocked-slice checkpoint (inferred) · no result"

  Scenario: B-99 Two advisor entries in one step make two markers
    Given main dispatched coding-lead and all work is finished
    When one main-loop step's serverToolUses includes "advisor" entries "adv-1" and "adv-2"
    Then the advisor marker on "main" reads "advisor x2 · before-done checkpoint (inferred)"

  Scenario Outline: B-100 A server tool use id is counted once per loop
    When <steps>
    Then <result>

    Examples:
      | steps                                                                                   | result                                                                                                  |
      | two main-loop steps both carry an "advisor" entry with id "adv-1"                       | the advisor marker on "main" reads "advisor · unclassified"                                             |
      | main spawned architect "arch-1", then a main-loop step and a step with agentId "arch-1" both carry an "advisor" entry with id "adv-1" | the marker on "main" reads "advisor · unclassified" and the architect role node shows "advisor · unclassified" |

  Scenario: B-195 A later copy of an advisor entry fills in its endedAt
    When a main-loop step carries an "advisor" entry "adv-1" with no endedAt
    And coding-lead then reported "BLOCKED: S3" and main has not spawned since
    And a later main-loop step carries "adv-1" again with endedAt set
    Then the advisor marker on "main" reads "advisor · unclassified"
    And it carries no " · no result"

  Scenario: B-145 The marker list keeps the newest 200 calls, across all loops
    When 201 main-loop steps each carry one "advisor" entry, with ids "adv-1" to "adv-201"
    Then the advisor marker on "main" reads "advisor x200 · unclassified"
    And a further step carrying "adv-1" again adds a marker, because "adv-1" was dropped as the oldest
    Given a fresh session
    When 200 main-loop steps carry ids "adv-1" to "adv-200"
    And a step with agentId "ghost" carries "adv-g"
    Then the advisor marker on "main" reads "advisor x199 · unclassified"
    And the pane shows "advisor · agent ghost · unclassified"

  Scenario Outline: B-101 No advisor entry means no marker
    When a main-loop step's result has <serverToolUses>
    Then the pane shows no advisor marker anywhere

    Examples:
      | serverToolUses               |
      | no serverToolUses field      |
      | an empty serverToolUses list |
      | one entry named "web_search" |
      | one entry named "Advisor"    |

  # ---- Pass-through ----

  Scenario: B-102 The viewer never alters a step
    When any turn.step passes through the mod, with or without advisor entries
    Then every chunk the caller receives equals the chunk from beneath, in order
    And the result the caller receives equals the result from beneath

  Scenario Outline: B-118 The viewer never alters a prompt, a refused swap, or a session start
    When <event> passes through the mod
    Then the result the caller receives equals the result from beneath

    Examples:
      | event                                                |
      | a person prompt                                      |
      | a prompt that a hook beneath drops                   |
      | a session.load that a hook beneath answers with skip |
      | a classic.SessionStart with source "clear"           |

  # ---- Identity ----

  Scenario Outline: B-103 A main loop that is not boss gets no inferred reason
    Given the session's agent type is <type>
    And coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"

    Examples:
      | type       |
      | "reviewer" |
      | unset      |

  # ---- Dispatch identity ----

  Scenario: B-193 A fork is not a main dispatch
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When main forks: an agent.spawn with fork true, subagentType "fork", and no parentAgentId
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  # ---- Request and session boundaries ----

  Scenario Outline: B-108 A person prompt after finished work starts a request with nothing dispatched
    Given main dispatched architect and it reported
    When the person submits a prompt with origin <origin> and the result beneath is <result>
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"

    Examples:
      | origin     | result                              |
      | "composer" | { text }                            |
      | "bridge"   | { text }                            |
      | "sdk"      | { text }                            |
      | "composer" | { text, drop: undefined }           |

  Scenario: B-109 A lead still running from an earlier request is unfinished, and its dispatch carries over
    Given main dispatched coding-lead "cl-1", which is still running
    When the person submits a prompt
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"
    When coding-lead "cl-1" reports "Summary\nAll slices done"
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" reads "advisor x2 · before-done checkpoint (inferred)"

  Scenario: B-110 A person prompt does not clear the blocked-slice condition
    Given coding-lead's report contained "BLOCKED: S3"
    When the person submits a prompt
    And main has not spawned since the report
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  Scenario Outline: B-111 A submission that is not a person prompt starts no request
    Given main dispatched architect and it reported
    When <submission> is submitted
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "before-done checkpoint (inferred)"

    Examples:
      | submission                                             |
      | a prompt with origin "task-notification"               |
      | a prompt with origin "peer"                            |
      | a prompt with origin "peer-send-message"               |
      | a prompt with origin "scheduled-trigger"               |
      | the slash command "/agentflow-kenobi"                  |
      | a prompt marked isMeta                                 |
      | a person prompt typed into a running turn (turnId set) |
      | a person prompt that a hook beneath drops              |

  Scenario Outline: B-112 A conversation swap announced by classic.SessionStart resets the main loop's advisor state
    Given main spawned coding-lead "cl-1" and architect "arch-1"
    And coding-lead's report contained "BLOCKED: S3"
    And a main-loop step included "advisor"
    And a step with agentId "arch-1" included "advisor" with the same id
    When a classic.SessionStart arrives with source <source>
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" reads "advisor · unclassified"
    And the architect role node still shows "advisor · unclassified"

    Examples:
      | source   |
      | "clear"  |
      | "resume" |
      | "fork"   |

  Scenario Outline: B-120 The registered session.load hook resets the advisor state on every bound swap
    Given the hook register() registers for "session.load"
    And an advisor state with lastLeadReport blocked, mainDispatched ["coding-lead"], one marker on "main" and one marker on "arch-1"
    When that hook runs with event <event> and a next that resolves <result>
    Then it returns the very object next resolved
    And the advisor state afterwards is <after>

    Examples:
      | declared meaning of the event shape | event                                  | result              | after                                                                                           |
      | clear                               | { messages: [] }                       | { id: "s2" }        | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | resume                              | { id: "s-old" }                        | { id: "s-old" }     | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | branch                              | { messages: [one kept row] }           | { id: "s3" }        | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | id and messages (declared rewind)   | { id: "s1", messages: [one kept row] } | { id: "s1" }        | no lastLeadReport, mainDispatched [], no "main" marker, the "arch-1" marker kept, requestSeq +1 |
      | vetoed                              | { messages: [] }                       | { skip: "on hold" } | unchanged                                                                                       |

  Scenario Outline: B-119 Only a bound session.load result counts as a swap
    When the session.load hook's result from beneath is <result>
    Then swapBound answers <bound>

    Examples:
      | result                        | bound |
      | { id: "s2" }                  | true  |
      | { id: "s2", skip: undefined } | true  |
      | { skip: "on hold" }           | false |
      | { id: "" }                    | false |
      | { id: 7 }                     | false |
      | {}                            | false |
      | null                          | false |

  Scenario: B-113 A dispatch after a swap counts toward the before-done checkpoint
    Given a classic.SessionStart arrived with source "clear"
    And main dispatched architect and it reported
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" reads "advisor · before-done checkpoint (inferred)"

  Scenario: B-114 A compaction resets nothing
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When a classic.SessionStart arrives with source "compact"
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  Scenario: B-115 A hot reload keeps all advisor state
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    And a step with agentId of coding-lead "cl-1" included "advisor"
    When session.start fires again, as on a hot reload, with $.state kept
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"
    And the coding-lead role node still shows "advisor · unclassified"

  Scenario: B-116 A new session starts with no advisor state
    Given a new session with empty $.state
    Then the pane shows no advisor marker anywhere
    When a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "unclassified"

  Scenario: B-117 A swap that does not happen resets nothing
    Given coding-lead's report contained "BLOCKED: S3" and main has not spawned since
    When a session.load is answered with skip beneath the mod
    And a main-loop step's serverToolUses includes "advisor"
    Then the advisor marker on "main" is labelled "blocked-slice checkpoint (inferred)"

  # ---- State shape and lifetime ----

  Scenario Outline: B-105 The mod reads and repairs its advisor key at session start
    Given <prior state>
    When the session starts
    Then during session start the mod writes the "advisor" key
    And the value written has markers [], mainSpawnSeq 0, requestSeq 0, mainDispatched [] and no lastLeadReport
    When a main-loop step includes "advisor"
    Then nothing has failed
    And the pane shows exactly one advisor marker on "main"

    Examples:
      | prior state                                                                                                                      |
      | the "advisor" key was never written                                                                                              |
      | reads of the "advisor" key answer { markers: "x", mainSpawnSeq: "y" } at the version from beneath, until the mod first writes it |
      | reads of the "advisor" key answer 42 at the version from beneath, until the mod first writes it                                  |

  Scenario Outline: B-144 ensureAdvisor keeps a valid state and repairs a broken one
    When ensureAdvisor is given <input>
    Then it returns <output>

    Examples:
      | input                                                                                                      | output                                  |
      | a valid state with 2 markers, requestSeq 3, mainSpawnSeq 4, mainDispatched ["architect"], a lastLeadReport | a value deep-equal to the input         |
      | undefined                                                                                                  | the empty state                         |
      | 42                                                                                                         | the empty state                         |
      | { markers: "x", mainSpawnSeq: "y" }                                                                        | the empty state                         |
      | a valid state whose markers hold one valid record and one with no id                                       | the state with only the valid marker    |
      | a valid state whose marker has reason "maybe"                                                              | the state with that marker removed      |
      | a valid state whose lastLeadReport has subagentType "architect"                                            | the state with no lastLeadReport        |
      | a valid state whose mainDispatched is ["coder", 5, null]                                                   | the state with mainDispatched ["coder"] |
      | a valid state with 250 valid markers                                                                       | the state with the newest 200 markers   |

  Scenario: B-106 A marker outlives its agent's card
    Given a step with agentId "arch-1" included "advisor"
    And architect "arch-1" reported
    When its card expires after the finished TTL
    Then the architect role node still shows "advisor · unclassified"

  # ---- Color ----

  Scenario Outline: B-107 The advisor marker color differs from every role color the pane draws
    Given the role colors drawn in this render are <drawn>
    When an advisor marker is drawn
    Then its color is <marker>
    And <marker> is not among the drawn role colors

    Examples:
      | drawn                                                                 | marker                    |
      | subtle (Boss, no color line), blue, green, cyan, pink, orange, yellow | purple_FOR_SUBAGENTS_ONLY |
      | subtle only                                                           | purple_FOR_SUBAGENTS_ONLY |
      | subtle, purple (a project agent colored purple), blue                 | pink_FOR_SUBAGENTS_ONLY   |
      | all eight palette keys and subtle                                     | warning                   |
```

### Part 2. Technical specification

#### 2.1 Files

| File | State at HEAD | Revision 5 change |
|---|---|---|
| `agents/boss.md` | No `color:` line (1-8). | None. |
| `mods/flow-viewer/types/index.d.ts` | `advisor: AdvisorState` (110); `AdvisorReason`, `AdvisorMarker`, `AdvisorState` (116-135). | None. |
| `mods/flow-viewer/hooks/advisor.ts` | Built. | `recordLeadReport` (83-96), `isPersonPrompt` (102), `addMarkers` (160-171). |
| `mods/flow-viewer/hooks/register.tsx` | Built. | Fork guard around `recordMainSpawn` (988-990). |
| `mods/flow-viewer/hooks/pipeline.ts` | Exports `ACTIVE_STATUSES` (62), `parseUnfencedBlockedLines` (165), `findRoleByAgentId` (258). | None. Section 5 is reported, not designed. |
| `mods/flow-viewer/hooks/advisor-*.test.tsx` | 3 files. | Stale headers; B-95 row 16 label; the new and changed rows (2.8). |

#### 2.2 Types (unchanged; types/index.d.ts:116-135)

```ts
export type AdvisorReason = 'blocked-slice checkpoint (inferred)' | 'before-done checkpoint (inferred)' | 'unclassified'
export type AdvisorMarker = { id: string; loop: string; turnId: string; stepIndex: number; requestSeq: number; reason: AdvisorReason; startedAt?: number; endedAt?: number }
export type AdvisorState = {
  markers: AdvisorMarker[]   // insertion order; newest 200 across all loops
  requestSeq: number         // +1 at each person prompt and each conversation swap
  mainSpawnSeq: number       // +1 at each main dispatch (resumes included, forks excluded); never reset
  mainDispatched: string[]   // distinct subagentType values of main dispatches in the open request span
  lastLeadReport?: { agentId: string; subagentType: 'coding-lead' | 'test-lead'; blocked: boolean; mainSpawnSeq: number }
}
```

#### 2.3 `hooks/advisor.ts`, function by function (current lines)

- `MARKER_CAP = 200` (4). `emptyAdvisor` (14-16).
- `ensureAdvisor` (40-73), with `readMarker` (22-38). Behaviour is B-144. A valid state comes back deep-equal.
- `recordMainSpawn` (75-81): `mainSpawnSeq + 1`; adds the type to `mainDispatched` once.
- **`recordLeadReport` (83-96). CHANGE (O-A).** Replace the body with:
  ```ts
  const blocked = parseUnfencedBlockedLines(report.text).length > 0
  const held = s.lastLeadReport
  if (held && held.blocked && held.mainSpawnSeq === s.mainSpawnSeq && held.agentId !== report.agentId && !blocked) return s
  return { ...s, lastLeadReport: { agentId: report.agentId, subagentType: report.subagentType, blocked, mainSpawnSeq: s.mainSpawnSeq } }
  ```
  - The `held.mainSpawnSeq === s.mainSpawnSeq` clause is required. Without it, a stale BLOCKED report would block every later report from another lead.
  - "A new dispatch starts" means a main dispatch, which bumps `mainSpawnSeq` (forks excluded).
  - "The same lead" means the same `agentId`. A resumed lead keeps its id, but a resume is itself a dispatch.
- **`isPersonPrompt` (98-104). CHANGE.** Line 102 becomes `if (isRecord(result) && result.drop !== undefined) return false`. Basis: index.d.ts:14343 (`drop?: undefined`) and 14353 (`drop: string`).
- `startRequest` (106-112): `requestSeq + 1`; clears `mainDispatched` only when all work is finished.
- `swapBound` (114-116): matches index.d.ts:17592-17604.
- `resetConversation` (118-126):
  - `requestSeq + 1`;
  - `mainDispatched = []`;
  - deletes `lastLeadReport`;
  - removes markers whose loop is `main`;
  - keeps `mainSpawnSeq` and every other loop's markers.
- `advisorUses` (128-131): entries whose `name` is exactly `advisor`.
- `allFinished` (133-138): the three clauses at 134, 135 and 136.
- `classifyAdvisor` (140-158):
  1. A loop other than `main`, or a main loop that is not boss, gives unclassified (148).
  2. **Blocked-slice first** (150), per boss.md:124.
  3. Then before-done (151-156), per boss.md:125: all work is finished and `mainDispatched` includes one of architect, test-lead, coding-lead or coder.
  4. Otherwise unclassified (157).
- **`addMarkers` (160-171). CHANGE (B-195).**
  - The key stays `loop + '\u0000' + id` (161; settled, B-100 and B-112).
  - On a seen key, `continue` (166) is replaced by: if the held marker has no `endedAt` and the incoming one has one, set `endedAt` on the held marker in place. Keep its reason, `turnId`, `stepIndex`, `requestSeq` and position.
  - This holds whether the held copy was stored earlier or earlier in the same batch.
  - Then append the unseen markers and keep the newest 200 (170).
- `markerText` (173-178):
  - one marker: `advisor · <reason>`;
  - more: `advisor x<k> · <latest reason>`;
  - either form gets ` · no result` when the latest marker has no `endedAt`.
- `advisorColor` (180-187): the first free `<c>_FOR_SUBAGENTS_ONLY` in the order at line 10, else `warning`.

#### 2.4 Hook integration (`register.tsx`, current lines)

1. **Atom** at 93. **Shared reset helper** `resetAdvisorConversation` at 101-104.
2. **`session.start`** (793-845): `update($, advisor, s => ensureAdvisor(s))` at 834-836, before `return next(e)` at 844. It never resets: it fires on every reload (index.d.ts:6758-6760), and `$.state` survives a reload (4916-4918).
3. **`classic.SessionStart`** (847-862): calls the reset helper for sources `clear`, `resume` and `fork` (858; sources at index.d.ts:18352). `compact` and `startup` reset nothing.
4. **`turn.step`**, the advisor hook (864-891):
   - an async generator, `yield* next(e)` (865);
   - `loop = e.agentId ?? 'main'` (873; index.d.ts:22077-22085);
   - one reason per step (875); markers built at 876-885; `addMarkers` at 886; invalidate at 887.
   - The effort `turn.step` hook (893-903) is separate.
5. **`prompt.submit`** (905-915).
6. **`session.load`** (917-925). It is needed because `classic.SessionStart` has no source for a rewind (index.d.ts:18352, 17563-17571, 6830-6837).
7. **`agent.spawn`** (983-1055). **CHANGE.** Inside the condition at 986, keep the `bossAgents` add (987). Call `recordMainSpawn` (989) only when `e.fork !== true && str(e.subagentType) !== 'fork'`.
   - Both checks are declared: `fork` at index.d.ts:689, and the type `fork` at 615-616 and 648.
   - The type check also covers a kit that does not set `fork`.
   - A fork still enters `bossAgents`; see O-B.
8. **`agent.report`** (1057-1117):
   - removes the agent from `bossAgents` first (1058-1060);
   - detects a lead report (1079-1083) and calls `recordLeadReport` (1084-1088);
   - returns `result` (1116).

#### 2.5 Drawing (current lines)

- **Main markers:** `<Box key="advisor-main">` after the Boss card (1255-1266), at 1267-1271.
- **Pipeline markers:** markers whose loop is a role or an attempt (1195), passed to `renderPipeline` (1275).
  - The section draws when graph data exists or a role carries a marker (485; B-194).
  - Role line: 498, 508-510. A completed role with a marker stays shown (pipeline.ts:837).
  - Attempt row: 525, 529-531.
- **Other loops:** one line per loop (1196-1206, 1276-1282): `advisor · agent <name> · <reason>`. The name comes from the node in `agentNodes`, or the raw loop id once the node has gone (1204-1205; B-104).
- **Color:** `advisorColor` over `[rootType, ...node types]`, mapped through `colors`, with `subtle` as the fallback (1192).

#### 2.6 Invariants

- Every hook calls `next(e)` once and returns its result unchanged.
- No marker exists without an entry named exactly `advisor`.
- The advisor work writes no `$.store` and uses no `lasts`.
- Every advisor write is wrapped in a `try {} catch {}` (seven sites, listed in section 2, M6). A failure leaves the event's pass-through intact.

#### 2.7 Reset table

| Boundary | Signal | `mainDispatched` | `lastLeadReport` | `mainSpawnSeq` | main markers | other markers | Scenarios |
|---|---|---|---|---|---|---|---|
| Person prompt, all work finished | `prompt.submit` | cleared | kept | kept | kept | kept | B-108 |
| Person prompt, work open | same | carried | kept | kept | kept | kept | B-109, B-110 |
| Main dispatch (resume included) | `agent.spawn` (register.tsx:986) | +type | a held BLOCKED report goes stale | +1 | kept | kept | B-95 |
| Fork | `agent.spawn` with `fork` (index.d.ts:689) | kept | kept | kept | kept | kept | B-193 |
| Lead report | `agent.report` | kept | per the O-A rule | kept | kept | kept | B-95 rows 16, 18-20 |
| Bound `session.load` | index.d.ts:6830-6837, 17563-17604 | cleared | cleared | kept | cleared | kept | B-119, B-120; Part 5 |
| `classic.SessionStart` `clear`, `resume`, `fork` | index.d.ts:18352; `/clear` raises no `session.start` (17334-17335) | cleared | cleared | kept | cleared | kept | B-112, B-113 |
| Swap answered `skip` | index.d.ts:17598-17604 | kept | kept | kept | kept | kept | B-117, B-118, B-120 |
| Compaction | source `compact` | kept | kept | kept | kept | kept | B-114 |
| Hot reload | `session.start` again (6758-6760) | kept | kept | kept | kept | kept | B-115, B-144 |
| New session | `session.start` once per process (6755-6756) | empty | empty | 0 | none | none | B-105, B-116 |

#### 2.8 Tests and commands

**Code changes, one coding slice:**
- advisor.ts:83-96, :102 and :160-171.
- register.tsx:988-990.

**Test changes:**
- **Stale headers:** advisor-markers.test.tsx:5; advisor-params.test.tsx:10; advisor-units.test.tsx:3-7. The units file's lines 13-15 already describe the built state.
- **B-95:**
  - row 16 label: advisor-params.test.tsx:273, from `BEFORE_DONE` to `BLOCKED_SLICE`;
  - rows 18-20: add to `B95_ROWS` (210-280).
- **B-100 row 2, B-104 expiry step, B-145 second part:** next to advisor-markers.test.tsx:311-320, 275-287 and 322-341. B-104 can reuse `mock.clock` as B-106 does (377-395).
- **B-108 rows 2-4:** row 1 is advisor-markers.test.tsx:397-409.
- **B-120 row 4:** relabel only (advisor-params.test.tsx:643).
- **B-193, B-194, B-195:** new. B-193 drives `$.agent.spawn({ ..., subagentType: 'fork', fork: true })`. Whether the kit passes `fork` through is NOT VERIFIED; the `subagentType` guard covers it either way.

**Commands**, from the repository root (flow-viewer-plan-2026-12-06.md:241-243):
1. `claude plugin validate mods/flow-viewer`
2. `node mods/flow-viewer/node_modules/typescript/bin/tsc -p mods/flow-viewer`
3. `claude plugin test mods/flow-viewer`

### Part 3. Live check (unchanged from revision 4 Part 5, plus three items)

Steps 1 to 10 of revision 4 Part 5 stand. That covers:
- the sync script;
- `claude --agent boss --advisor opus`;
- a three-phase request;
- the role markers;
- an optional BLOCKED run;
- `/clear`, `/resume`, `/branch`, `/rewind`;
- a run with no advisor (R4);
- notes on "no result" markers, the entry name, and hook failures.

Add:

11. Run `/btw` and `/subtask` while a BLOCKED report is held. Record whether the next Boss marker still reads "blocked-slice checkpoint (inferred)" (B-193 live).
12. Record how many `agent.report` events one lead run raises, and whether a resumed or receipt path raises a second clean one (S2).
13. Leave a lead resting as `idle` or `waiting`. Record whether a later Boss advisor call stays "unclassified" (section 5).

---



## Model on the cards, contract

The decisions were the user's choice of the resolved model source, and the architect's defaults for the rest (a family-only tier, dropping [1m], no "model" word, a model-change redraw), as listed in entry 2 of the decisions log.

```gherkin
Feature: Model on the Flow Viewer cards
  Every card shows the model it runs on, left-aligned on its bottom border,
  shortened by the name rule, and dropped before the effort label shortens.

  Background:
    Given the flow-viewer mod is started
    And the Pipeline flow pane is open

  Scenario: B-196 A card with no known model draws its border as today
    Given agent "a-1" is listed with no "model"
    And "session.model" is refused
    When the pane is drawn
    Then every bottom border equals what the effort contract B-163 to B-183 gives

  Scenario Outline: B-197 The name rule
    Given agent "a-1" is listed with "model" "<raw>" and no effort
    When the pane is drawn with card "a-1" at 40 columns
    Then the card's model label is "<label>"

    Examples:
      | raw                                          | label      |
      | claude-haiku-5-5                             | haiku 5.5  |
      | claude-sonnet-4-5-20250929                   | sonnet 4.5 |
      | claude-sonnet-4-20250929-latest              | sonnet 4   |
      | claude-sonnet-4-5-20250929-latest            | sonnet 4.5 |
      | us.anthropic.claude-sonnet-4-5-20250929-v1:0 | sonnet 4.5 |
      | claude-sonnet-4-5@20250929                   | sonnet 4.5 |
      | claude-opus-4-6[1m]                          | opus 4.6   |
      | claude-3-5-sonnet-20241022                   | sonnet 3.5 |
      | claude-3-opus-20240229                       | opus 3     |
      | haiku                                        | haiku      |
      | test-model                                   | test-model |
      | (empty)                                      | (none)     |
      | Résumé-model                                 | (none)     |
      | (65 printable characters)                    | (none)     |

  Scenario: B-198 A subagent card shows its listed model on the left
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5" and "lastRequest" effort "high"
    When the pane is drawn with card "a-1" at 37 columns
    Then its bottom border is 37 columns wide
    And it starts with "╰─ sonnet 5.5 ─"
    And it ends with " effort high ─╯"

  Scenario: B-199 The model shows before the first request and is not dimmed
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5" and no "lastRequest"
    When the pane is drawn
    Then its bottom border starts with "╰─ sonnet 5.5 ─"
    And the model label is not dimmed

  Scenario: B-200 The listing's model is shown, not the answered or spawned one
    Given the spawn answered model "test-model"
    And agent "a-1" is listed with "model" "claude-sonnet-5-5" and "lastRequest" model "test-model"
    When the pane is drawn
    Then the pane contains "sonnet 5.5" and does not contain "test-model"

  Scenario: B-201 The live listing wins over the snapshot
    Given card "a-1" holds a snapshot of model "claude-opus-5-5"
    And agent "a-1" is now listed with "model" "claude-sonnet-5-5"
    When the pane is drawn
    Then its bottom border contains "sonnet 5.5" and not "opus"

  Scenario: B-202 A finished agent keeps its model after it leaves the listing
    Given agent "a-1" was listed with "model" "claude-sonnet-5-5"
    When "a-1" reports "completed" and leaves the listing
    And the pane is drawn before card "a-1" expires
    Then its bottom border starts with "╰─ sonnet 5.5 ─"

  Scenario: B-203 A rebuild restores each card's model
    Given the listing holds "a-1" with "model" "claude-haiku-5-5"
    And the mod's card state is empty
    When the session starts and the pane is drawn
    Then card "a-1"'s bottom border starts with "╰─ haiku 5.5 ─"

  Scenario: B-204 The Boss card shows the main loop's model from the session
    Given "session.model" answers "claude-haiku-5-5"
    When the pane is drawn
    Then the Boss card's bottom border starts with "╰─ haiku 5.5 ─"

  Scenario: B-205 The Boss card never reads the model from an agent file
    Given the session runs as agent "boss"
    And "boss.md" has "model: claude-opus-5-5"
    And "session.model" answers "claude-haiku-5-5"
    When the pane is drawn
    Then the Boss card shows "haiku 5.5" and no "opus"

  Scenario: B-206 A session that runs as no agent still shows the session model
    Given the session runs as no agent
    And "session.model" answers "claude-sonnet-5-5"
    When the pane is drawn
    Then the Boss card's bottom border starts with "╰─ sonnet 5.5 ─"

  Scenario: B-207 Model steps do not change the Boss card's model
    Given "session.model" answers "claude-haiku-5-5"
    When a main-loop step runs with model "claude-opus-5-5"
    And a step in loop "a-1" runs with model "claude-opus-5-5"
    And the pane is drawn
    Then the Boss card shows "haiku 5.5"

  Scenario: B-208 A model switch redraws the pane
    Given "session.model" answers "claude-haiku-5-5"
    When "session.model" starts answering "claude-sonnet-5-5"
    And a "classic.PostModelSwitch" event fires
    Then the pane is invalidated
    And the next draw's Boss card shows "sonnet 5.5"

  Scenario Outline: B-209 The model drops before the effort shortens
    Given agent "a-1" is listed as <listing>
    When the pane is drawn with card "a-1" at <width> columns
    Then its bottom border is exactly <width> columns wide
    And it starts with "<head>"
    And it ends with "<tail>"

    Examples:
      | listing                          | width | head             | tail                |
      | sonnet-5-5, effort high          | 30    | ╰─ sonnet 5.5 ─  |  effort high ─╯     |
      | sonnet-5-5, effort high          | 29    | ╰─ sonnet ─      |  effort high ─╯     |
      | sonnet-5-5, effort high          | 26    | ╰─ sonnet ─      |  effort high ─╯     |
      | sonnet-5-5, effort high          | 25    | ╰──              |  effort high ─╯     |
      | sonnet-5-5, effort high          | 16    | ╰──              |  high ─╯            |
      | sonnet-5-5, set high, no request | 34    | ╰─ sonnet 5.5 ─  |  effort set high ─╯ |
      | sonnet-5-5, set high, no request | 13    | ╰──              | ───╯                |
      | sonnet-5-5, no effort            | 16    | ╰─ sonnet 5.5 ─╯ | ─╯                  |
      | sonnet-5-5, no effort            | 15    | ╰─ sonnet ────╯  | ─╯                  |
      | sonnet-5-5, no effort            | 11    | ╰──              | ───╯                |
      | haiku-5-5, no effort             | 11    | ╰─ haiku ─╯      | ─╯                  |
      | test-model, no effort            | 15    | ╰──              | ───╯                |

  Scenario: B-210 The effort tiers are unchanged when a model is listed
    Given each row of B-178 with "model" "claude-sonnet-5-5" added to the listing
    When the pane is drawn at that row's width
    Then the border ends with that row's tail

  Scenario: B-211 The model adds no row
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5"
    When the pane is drawn
    Then card "a-1" has 5 lines and its gutter has 5 lines

  Scenario: B-212 A fallback agent card puts the model before the effort, only when it fits whole
    Given agent "a-1" is named "Résumé" with "model" "claude-sonnet-5-5" and "lastRequest" effort "high"
    When the pane is drawn wide enough for both segments
    Then its first row ends with " · sonnet 5.5 · effort high"
    When the pane is drawn wide enough only for the effort segment
    Then its first row ends with " · effort high" and contains no "sonnet"

  Scenario: B-213 The Boss fallback reads name, status, model, effort, then message
    Given the Boss card is drawn as a bordered Box
    And "session.model" answers "claude-haiku-5-5"
    And a main step ran with effort "high"
    When the pane is drawn
    Then the row reads the name, the status, " · haiku 5.5", " · effort high", then the message

  Scenario: B-214 An expiring card's model dims with the card
    Given card "a-1" with model "claude-sonnet-5-5" is in its last tenth of life with motion on
    When the pane is drawn
    Then "sonnet 5.5" is inside the card's dimmed text

  Scenario: B-215 A dimmed "set" effort does not dim the model
    Given agent "a-1" is listed with "model" "claude-sonnet-5-5" and "effort" "high" and no "lastRequest"
    When the pane is drawn at 37 columns
    Then "effort set high" is dimmed and "sonnet 5.5" is not
```

## Same-millisecond routes and forwarding on failure, contract addendum

Two findings of the 2026-12-14 review. L5: [packetRoutes](mods/flow-viewer/hooks/packetRoutes.ts) keyed routes only by `${node.id}:${dir}:${at}`, so two messages for one node and direction stamped in the same millisecond shared a route id, and the second was swallowed as a replay in `flow.delivered`. The fix attaches an optional same-millisecond sequence number (`seq` on `AgentMessage`, tracked per current millisecond in [register.tsx](mods/flow-viewer/hooks/register.tsx) and cleared whenever the clock advances so memory stays bounded) and appends `:${seq}` in [packetRoutes](mods/flow-viewer/hooks/packetRoutes.ts) when present. True timestamps (`at`, `finishedAt`, and delivery timing) stay unchanged, and non-colliding messages keep their plain `${node.id}:${dir}:${at}` id. L2: the `turn.complete` and `agent.report` hooks ran the mod's own work unwrapped, so a failed `state.set` or `ui.invalidate` rejected the hook instead of forwarding to `next`. The fix wraps the mod's work with `optional(...)` / `try {} catch {}`, the way d86c0a6 fixed `session.start` and `classic.SessionStart`; `next(e)` runs unconditionally and next's own rejection still travels.

The numbering continues the global sequence the tests and the review already use (B-216 to B-258), not the B-215 this document ends at, so the three scenarios below take B-259 to B-261.

```gherkin
Feature: Packet routes stay unique and hooks keep forwarding
  Every message travels under a route id of its own, and a hook resolves with
  next's answer even when the mod's own work around next fails.

  Background:
    Given the flow-viewer mod is started
    And the Pipeline flow pane is open

  Scenario: B-259 A same-millisecond re-report is not swallowed as a replay
    Given motion is off and agent "a-1" reports "completed" "First" stamped at millisecond T
    When the first report is delivered under route id "a-1:up:T" and agent "a-1" re-reports "completed" "Second" stamped at the same millisecond T
    Then the re-report keeps timestamp T with sequence 1 and travels under route id "a-1:up:T:1"
    And the re-report is delivered: the root message reads "Second" after "First", not skipped as a replay

  Scenario: B-259 A same-millisecond re-report draws under its own route id
    Given motion is on and agent "a-1" reports "completed" "First" stamped at millisecond T
    When the card is drawn and agent "a-1" re-reports "completed" "Second" in the same millisecond
    Then the card's transit travels under route id "a-1:up:T:1" with timestamp T, not under "a-1:up:T"
    And the first report, superseded before it could arrive, is not delivered; the root receives "Second"

  Scenario: B-259 A re-report in a later millisecond is unchanged
    Given agent "a-1" reports "completed" "First" stamped at millisecond T
    When agent "a-1" re-reports at a later millisecond
    Then the re-report keeps its plain route id with no sequence suffix

  Scenario Outline: B-260 turn.complete forwards to next exactly once when the mod's own work fails
    Given the turn.complete event carries no agentId and "<failure>"
    When the hook runs over a next that resolves with its answer
    Then the hook resolves with next's answer
    And next is called once with the same event

    Examples:
      | failure                                      |
      | `state.set` of "bossWorking" rejects         |
      | `state.set` of "agentNodes" rejects          |
      | every `state.set` rejects                    |
      | nothing fails (regression)                   |

  Scenario: B-260 turn.complete rejects with next's own error
    Given nothing fails in the mod's own work
    And next rejects with "X: the engine beneath failed"
    When the turn.complete hook runs
    Then the hook rejects with "X: the engine beneath failed"

  Scenario Outline: B-261 agent.report forwards to next exactly once when the mod's own work fails
    Given the agent.report event carries no parentAgentId and "<failure>"
    When the hook runs over a next that resolves with its answer
    Then the hook resolves with next's answer
    And next is called once with the same event

    Examples:
      | failure                                              |
      | `state.set` of "bossAgents" rejects, before next    |
      | `state.set` of "pipeline" rejects, under next       |
      | `state.set` of "agentNodes" rejects, under next     |
      | every `state.set` rejects                            |
      | nothing fails (regression)                           |

  Scenario: B-261 agent.report rejects with next's own error
    Given nothing fails in the mod's own work
    And next rejects with "X: the engine beneath failed"
    When the agent.report hook runs
    Then the hook rejects with "X: the engine beneath failed"
```
