---
data:
  priority: normal
  status: done
  tags:
    - ui
  type: bug
id: k2b9t
title: Align nested corners across Geordi
---
Follow-up to kbx0e. Row highlights, diff sections, palette previews, and window previews use corner radii that follow their insets. Raised list cards give the highlight a slightly rounder corner, with a 14 px highlight radius inside a 16 px card with 4 px padding. The composer activity outline follows the composer edge. Verified in Chromium in light and dark mode, with a browser test for a single milestone and a story for collapsible file diffs.