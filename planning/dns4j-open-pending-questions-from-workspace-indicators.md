---
data:
  priority: normal
  status: done
  type: task
id: dns4j
title: Open pending questions from workspace indicators
---
The sidebar, overview, and workspace header share a question link. A browser check confirmed that each opens the asking agent’s conversation and focuses an answer, including repeated keyboard navigation.

Open requests show their answer forms above the reply box. Browser stories cover keyboard focus from a question link, answering beside queued messages, keeping a draft in a second request, and displaying the submitted answer in the conversation. A multi-question request shows one question at a time and keeps choices and written answers as the person moves between steps. In a narrow pane, two open requests share the available height. Each keeps its answer controls below its scrolling choices, with a fade where more content is available. A questionnaire step brings keyboard focus into view. A reply containing only pending questions appears in the transcript once it has an answer or closes.