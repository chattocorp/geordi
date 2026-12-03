---
data:
  priority: normal
  status: done
  type: bug
id: xdktd
title: Hide delegated workspace pills in the sidebar
---
Delegated workspace rows in the sidebar show the Braille working indicator while busy. Action, standing and question indicators are hidden on those rows. See kvnad and ak9qb.

Verified in the sidebar browser story with an idle ready-to-merge subagent, a failed check, a question and a busy subagent. The parent row still showed its standing. Captured the sidebar in dark mode.

Delegated workspace titles use the 15 px text size. The sidebar browser story checks that size for idle and busy subagents and 16 px for their parent.