# FDR-004: Choosing the agent, its model and its effort

**Status:** Active
**Last reviewed:** 2026-12-25

## Overview

When starting or continuing a workspace, people choose who does the work: which agent (Claude Code, Codex, or OpenCode), which of its models, and how hard it should think. A quick fix wants a small, fast model; a hard design problem wants the best one at full effort.

## Behavior

- The new-workspace composer has up to four quiet choices under the text, in this order: the repository (where there are several), who does the work (the agent, or one of its models), how hard it should think, and its permission mode. Each opens a list.
- The model list holds the models of every agent, as the connected daemon reports them, each with its agent's mark. There is always one chosen: at first, the first agent's first model. Typing a few letters searches the list ("g6l" finds "GPT-6-Luna", "codex" finds everything Codex can run). Select OpenCode to keep its configured model, or search its available models by display name or provider/model ID. The daemon reads each model and its reasoning variants from `opencode models --verbose`. It reads them again when the OpenCode executable changes (FDR-005). Only models with variants offer an effort choice. Once OpenCode opens or resumes the workspace session, the composer shows the model and reasoning level it reports beside the default choices. These labels update when the session reports a change. A new workspace keeps the default labels until its session starts.
- A model that is not in the list can be typed in by the name its CLI knows it by (a specific version, say): when nothing in the list matches what was typed, the list offers to use that name with each agent. Geordi can't know whether such a model exists; if not, the agent's first turn fails and says so. Its effort levels are those the agent offers in general.
- The effort list holds the levels of the model picked, which differ from model to model, and "Default effort", which leaves it to the agent's CLI. An effort the newly picked model doesn't have falls back to the default. An agent that reports no levels has no effort to choose.
- What is on offer comes from the daemon, pushed to the page: the moment a daemon connects, the choices are there. While none is connected the composer says "Waiting for the daemon" in their place, and a workspace can't be started.
- The browser remembers the choice, per agent: the next workspace starts out the way the last one was set up. A remembered model that is no longer on offer falls back to the agent's first; an effort, to the default.
- The reply box lets you change the model, effort and permission mode for the next turn. A turn under way keeps what it started with, also for messages that steer it. A queued message runs with what is chosen when it is sent, after any steering message that came too late for the turn before. While the agent or its background tasks are running, only its own models are available.
- When idle, you can choose another provider in the same list. Geordi asks before switching and explains the extra token use. The workspace keeps its conversation, branch and permission mode. Earlier replies keep their provider icons.
- An agent started by another agent (FDR-002) runs with its parent's model and effort if it is the same kind of agent, and with the defaults otherwise, unless the parent asks for a model or effort. `start_agent` lists what is on offer, per agent, in its description, and refuses an effort the model doesn't offer.

## Design Decisions

### 1. The daemon says what is on offer

**Decision:** Each agent adapter reports its CLI's models and effort levels. The daemon tells the forge when it connects and after an executable path changes. Claude's are the CLI's aliases (`fable`, `opus`, …), which always mean the latest model of their kind. Codex's are read from the list Codex keeps for its own model picker.
**Why:** Models change monthly, and what is available depends on the machine and the account. A list in Geordi's code would be wrong most of the time.
**Tradeoff:** Codex's list is a file of its own, not an interface. If it moves or changes shape, Codex offers no models to choose from until the adapter is updated; it still runs, with its configured model.

### 2. Model and effort defaults

**Decision:** Geordi passes the selected model ID. OpenCode also has an entry under its own name that uses the model configured in the CLI. For effort, "Default effort" passes nothing and leaves it to the CLI.
**Why:** "Claude Code" next to "Opus" in one list reads as two kinds of thing. Picking a model is picking the agent. OpenCode users can keep their configured model when the list of available providers changes. Effort has a sensible default per model that the CLI knows better than we do.
**Tradeoff:** For agents that start with the first listed model, Geordi overrides the model configured in the CLI until the user picks another.

### 3. Continue with a different provider

**Decision:** A provider change starts a fresh session on the next message. That message includes up to the last 64,000 characters of conversation text, including questions and answers, as in Copy conversation (FDR-028).
**Why:** Each provider owns its session (ADR-010). Sharing recent context lets you continue the same task without repeating the discussion.
**Tradeoff:** The new provider receives conversation text and may charge for it. Earlier images, tool output and progress updates are omitted. You can still read them in Geordi.

### 4. Composer controls

**Decision:** Agent and model are one choice, effort is another: short text controls that each open a list, rather than a row of chips and pills. Both are `Select` from the design system (a searchable list in a popover, with fuzzy matching).
**Why:** The composer is for saying what should be done. Who does it is set once and rarely changed, so it should take one quiet line, not compete with the text (the UI stays calm). An agent and its models are one question: "who does this?". Effort is a second one, whose answers depend on the first.
**Tradeoff:** These are controls of our own to keep accessible, where the browser's select needed no code; they build on the browser's popover, which handles the top layer, outside clicks and Escape.

### 5. Two permission modes

**Decision:** Auto Mode uses the provider's automatic review. Full Permissions lets the agent work with unrestricted access. Full Permissions (Sandboxed), the default, is the same, except that the agent can't reach drives and private folders (FDR-017). It's offered, and the default, only where the agent's computer can sandbox it. For Claude and Codex, Geordi declines requests for human tool approval in every mode. Agents can still ask task questions. For OpenCode, Configured permissions lets the CLI apply its rules and declines approval requests. Both Full Permissions modes accept one-time requests from the active session. A delegated agent inherits the parent's permission mode across providers.
**Why:** A workspace can keep working unattended. The person chooses the access level before the turn begins.
**Tradeoff:** An action that requires a person to approve it cannot proceed. If the provider cannot apply the chosen mode, the turn fails before the prompt is sent.
