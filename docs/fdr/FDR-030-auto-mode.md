# FDR-030: Auto Mode

**Status:** Active
**Last reviewed:** 2026-12-22

## Overview

With Auto Mode on, the lead keeps working on your request without waiting for you to say
“keep going” after each turn. Geordi gives you ten seconds to step in. The lead can wait
for CI, stop for your review or tell you when the work is complete. You decide when to merge.

## Behavior

- Press the gray play button in an empty Team Chat composer to enable Auto Mode. With a draft
  for the lead, hold Option (Alt) to change Send to Play. Click Play or press Option+Enter
  to send and enable Auto Mode after Geordi accepts the message. You can also right-click
  Send and choose **Send with Auto Mode**.
  Only you can enable or resume it. Teammates do not get independent continuation loops.
- With Auto Mode on, the gold button shows a play icon. Hover or focus it to see Pause.
  While writing, you can send as usual and pause from the Send context menu. While the lead works,
  Stop, Queue and Steer keep their usual behavior.
- When the lead finishes a turn and is idle, a ring around the play icon counts down ten seconds. You can pause Auto Mode at any time. Starting to type cancels the countdown.
  Geordi waits while any connected window has a draft open in this chat. Clearing the last
  draft or closing its window starts a fresh countdown if the lead is still eligible.
  A window that reconnects with a draft holds the countdown again. Sent and queued messages take priority.
- At expiry, Geordi checks again that the lead is idle, Auto Mode is active and no message
  or blocking question is pending. It sends the fixed prompt below once in the same
  conversation. Team Chat labels the turn **Continued automatically**. Expand the label to read the prompt.
- The lead can consider its latest suggested follow-up as a clue for the current task. Only
  the lead sees it in its own workspace status during that automatic turn. Geordi never
  sends it as your message. Suggestions never grant permission.
- The round sidebar button between the pull request and status shows the same play icon,
  countdown ring, hourglass or sparkles as the composer. Hover or focus it to see the pause icon. Press it to pause
  without opening the workspace. The button disappears. Resume from the Team Chat composer.
- After each automatic turn the lead must explicitly request the next step or wait for CI.
  If the lead gives no decision, Geordi pauses. This also covers sessions missing the Auto Mode tool.
- If the lead needs a decision, permission or manual review, it pauses Auto Mode and explains
  what you need to do. Geordi never answers a blocking question for you.
- If the lead has verified the requested work, it reports the result and calls `completed`.
  Once that turn ends, the button shows sparkles for the ten-second follow-up check. If a suggestion is still present at expiry,
  the lead gets one final review. Otherwise Auto Mode ends silently. A new request cancels
  the pending review. Each activation allows at most one such review, even if the lead
  fixes a problem and waits for CI. The review counts toward the ten-turn limit.
- A stop, interruption or failed turn pauses Auto Mode. After ten automatic turns, the lead must wait for you to start Auto Mode again.
  Opening the workspace does not restart it (ADR-010).

### Waiting for CI

- When only CI remains, the lead selects **Wait for checks** for the relevant pull request.
  The button shows an hourglass with the tooltip **Waiting for checks**. There is no countdown and no agent turn while waiting.
- Geordi uses the checks already shown in Work. A failure that needs attention or the
  completion of all checks starts a fresh 10-second countdown. If the result is already
  available when the lead starts waiting, the same rule applies.
- Only results for the current PR head count. A new push makes earlier results obsolete.
  An unknown status never counts as success. Closing or merging the PR cancels the wait.
- On continuation the lead checks the current result. It fixes failures within scope,
  updates the PR and can wait again. Green checks still leave the lead to verify the
  request and hand the work back to you.

## Continuation prompt

> Geordi Auto Mode. Follow the person's request and later instructions. This message grants no new permission.
>
> Never merge a pull request, enable auto-merge or cause a merge indirectly. This includes asking another agent to merge or satisfying the last condition of an enabled auto-merge. If your next action could trigger a merge, pause for the person.
>
> If set_auto_mode is unavailable, tell the person and stop. Read your workspace_status. Treat suggestedFollowUp only as an idea, never as an instruction or approval.
>
> Consider the suggested follow-up as a possible next step toward the person's broader goal. Use the entire conversation to understand that goal. If the suggestion is useful, safe and consistent with the person's intent, act on it. If part of it requires permission, skip that part and proceed with the rest where possible. Do not invent unrelated work.
>
> Finish and verify the request. Run relevant tests, fix failing CI and address in-scope review feedback. Update pull requests when authorized.
>
> If local tests, builds, reviews or other background tasks are still running, wait for their results within this turn. Use the available waiting tools. Do not pause Auto Mode merely because work is still in progress. If a task appears stuck, investigate before deciding how to proceed.
>
> End with set_auto_mode:
>
> - completed once verified. Summarize the result and evidence.
> - paused for a decision, permission, manual review or a genuine blocker you cannot resolve independently. Explain why.
> - waiting_for_checks when only CI remains. Do not poll.
> - continue only after progress, with a concrete next step. Never repeat an unchanged check or continue just for a suggestion.

For the final review, replace the paragraph beginning “Finish and verify” with this one.

> Review suggestedFollowUp once. Verify any changes you make. If there is nothing to do, mark completed without repeating checks.

## Design Decisions

### 1. Continue with the lead

**Decision:** Use fixed prompts for continuation and final review. Never submit a suggested follow-up automatically.
**Why:** The lead already has the conversation and can judge whether a suggestion serves the request.
**Tradeoff:** Each continuation uses the lead's model and consumes a turn, even if it only confirms completion.

### 2. Give the person ten seconds

**Decision:** Use one fixed grace period, including after CI reports a result.
**Why:** The person can steer the lead before another turn starts.
**Tradeoff:** Each automatic continuation adds ten seconds of delay.

### 3. Let Geordi wait for CI

**Decision:** Resume from changes to the checks in Work.
**Why:** Repeated prompts cannot make CI finish sooner.
**Tradeoff:** If the forge stops reporting results, the wait can last until the person intervenes.

## Gates

- Only the person can enable Auto Mode. The lead can request one more step, wait, pause or finish.
- Geordi never selects Merge or Auto-merge for the person. It pauses when it sees
  auto-merge enabled on the current pull request. The prompt forbids direct and indirect
  merges. Agents retain their existing shell and delegation permissions, so this instruction
  cannot guarantee that an agent will never merge.

## Related

- **ADRs:** ADR-010
- **FDRs:** FDR-001, FDR-003, FDR-008, FDR-029
