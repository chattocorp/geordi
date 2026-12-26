# FDR-026: Preconfigured agents

**Status:** Active
**Last reviewed:** 2026-12-26

## Overview

A repository can describe the agents that work on it: a reviewer, a docs writer, a release manager. Each has a name, a line saying when to use it, the provider, model and effort it runs with, and instructions that say what its role is. People pick one in the composer instead of a bare model. Coordinating agents find them and pick from them when they delegate, which is where they matter most: a coordinator says "start the reviewer" rather than inventing a model, an effort and a role each time.

## Behavior

- A repository's `.geordi.yml` lists its agents under `agents`, keyed by a short name (lower case letters, digits and dashes). Each has a label to show, a description (one line: what it is for, and when to use it), a provider (Claude, Codex or OpenCode), and optionally a model, an effort and instructions. Without a model or an effort, the CLI's defaults are used.
- The agents on offer are those of the file in the workspace's worktree, or, for a new workspace, of the branch the work starts from, the same as tasks (FDR-006). A file that doesn't parse says so, as it does for tasks, and offers no agents.
- New workspaces start in Team Chat (FDR-029). The picker lists the available roles on the selected branch under Team lead and then all models. The first role is preselected. Pick another role to lead the team, or a model to work with it directly, without the team or a role. When no role is available, only models are listed.
- When adding a conversation in a classic workspace, the picker lists available roles first and then models. Search finds agents by label and name.
- Picking an agent sets the provider, model and effort to the agent's. The control shows the agent's label, and the effort choice is hidden: an agent is a fixed setup. Pick a model and you can choose its effort.
- The agent's instructions are added to the agent's system prompt, after Geordi's own instructions. They describe the role; the task is still what the person writes in the composer. In a team, Outline shows them under the teammate as the file has them now (FDR-029).
- A workspace remembers which agent it was started as, and shows its label where it shows the model. In the reply box, model and effort can still be changed for later turns (FDR-004); the role stays.
- Instructions take effect when the agent's session is created or resumed. A running conversation keeps the role it started with when the file changes.
- A model picked instead of the team holds for the current draft, and only until you choose another repository or branch. The team is the default again after that. The browser remembers the last solo model or classic conversation choice, including one made instead of a team, and offers it where no role is available. If the remembered agent is unavailable, the composer uses the saved model for the provider when possible. Otherwise it uses the usual model defaults.

### For coordinating agents (FDR-002)

- `list_presets` lists a repository's agents (the caller's own by default, or any it may start agents in) with their name, label, description, provider, model and effort. It reads the file as it is now.
- `start_agent` takes `preset`, the name of one of the target repository's agents, beside the prompt. A name that isn't on offer is refused with the names that are. The caller cannot specify a provider, model or effort alongside a preset.
- In another repository, `start_agent` without a preset, provider, model or effort starts that repository's lead agent: the first under `agents`, on the branch the work starts from. Geordi fetches from the upstream before it looks up an agent for a new worktree, so that the agent and its checkout come from the same state. Offline, it uses what is known. This also applies to clients outside Geordi. It can delegate to the repository's other agents. When the repository has no agents, or its file doesn't parse, the agent runs like the caller, so that work there, such as mending the file, stays possible. If the agents can't be looked up, nothing is started and the caller is told why.
- When an agent's repository has agents, Geordi's instructions to it list them, by name and description, and ask it to prefer one that fits when it delegates. Like the rest of those instructions, the list is what it was when the session began; `list_presets` has the current one.

### The team's workflow

- A repository's `.geordi.yml` can describe how its team works under `workflow`: text that says the steps work goes through, which agent takes each, how work is handed over and reviewed, and when to ask the person.
- The workflow is added to the system prompt of Team Chat's lead (FDR-029), after its role. Outside Team Chat, an agent started as the repository's first agent gets it too, if it may delegate. This is how work from another repository usually starts. Teammates and other delegated agents don't get it: the lead tells them their part when it assigns work.
- A lead without a role doesn't get the workflow in a repository that has agents, even if it invites some of them later. In a repository with a workflow and no agents, every lead gets it.
- Like instructions, it takes effect when the lead's session is created or resumed.
- A person can ask an agent to set up a team. The configuration reference tells it to write both: the agents, coordinator first, and a workflow that uses them. It also tells it to keep the team small, unless the person asks for more.

## Design Decisions

### 1. Agents are keyed by name, like tasks

**Decision:** `agents` is a map from a short name to the agent's settings, not a list.
**Why:** Delegation, the workspace's record and the browser's memory all need a stable name for the agent, and the label people read may change. A map makes the name required and unique without further checks, and matches how `tasks` are written (FDR-006).
**Tradeoff:** Renaming the key breaks remembered choices and agents' references to it; the label can be changed freely.

### 2. Instructions describe a role, not a first message

**Decision:** An agent's text is added to its system prompt, not sent as, or pre-filled into, its first message.
**Why:** A role serves many tasks; a canned message serves one. Instructions in the system prompt hold for the whole conversation, where a first message fades as it grows. A delegating agent writes its own message anyway.
**Tradeoff:** A one-off chore ("update the dependencies") still needs its task typed. If that proves common, it belongs to a feature of its own, closer to workspace actions (FDR-003), not to agents.

### 3. An agent fixes its model and effort

**Decision:** Picking an agent hides the effort choice; the agent's model and effort are used as written.
**Why:** The point of an agent is a setup decided once, by whoever wrote the file. Offering to change it in the composer brings back the choices it was meant to take away, and makes the composer busier.
**Tradeoff:** Running the reviewer's instructions on another model means picking that model and typing the role, or changing the file. In a running workspace, model and effort can still be changed from the reply box.

### 4. Coordinators choose by description

**Decision:** Every agent has a one-line description of when to use it, and that is what coordinators are shown: in their instructions, and from `list_presets`.
**Why:** A coordinator can't choose well from a label, and the instructions are too long to send for every agent and say how to work, not when. A line written for the chooser is the cheapest thing that lets it choose.
**Tradeoff:** One more field to write. It is required, so that no agent is offered without it.

### 5. Coordinators are told, and can look

**Decision:** The agents of the coordinator's own repository are listed in Geordi's instructions to it; `list_presets` answers for any repository it may start agents in.
**Why:** An agent that must remember to look things up often doesn't: being told up front covers the common case, delegating within its own repository. A tool covers the rest: other repositories, and a file that changed since the session began. A tool's description can't do either, since it is the same for every repository and read once.
**Tradeoff:** Instructions grow with the number of agents, in every session of the repository; descriptions are kept to one line for that reason.

### 6. `preset`, not `agent`

**Decision:** `start_agent` takes a preconfigured agent as `preset`.
**Why:** `agent` already names the kind of agent (Claude, Codex, OpenCode) there, and in the rest of Geordi. Reusing it for a second meaning would have callers guess which they gave.
**Tradeoff:** People say "agents"; the interface says "presets". The descriptions of both tools tie the two together.

### 7. Repository agents come first, global ones later

**Decision:** Agents are defined in `.geordi.yml` for now. Agents shared across repositories will be the installation's, set in Settings, with the same shape; a repository's agent of the same name wins over a global one.
**Why:** The repository is where the knowledge of its roles lives, and what is in the file travels with it, in review and to other machines. Global agents add a settings page and events, which can follow without changing anything here.
**Tradeoff:** Until then, an agent wanted in several repositories is written in each.

### 8. No permission mode per agent, yet

**Decision:** An agent runs with the permission mode chosen in the composer (FDR-004), like any workspace.
**Why:** No role so far needs another mode, and one more setting is one more thing to explain.
**Tradeoff:** A reviewer can't be held to read-only access; its instructions can only ask it not to change anything.

### 9. The workflow is the team's, not the coordinator's

**Decision:** How the team works is a setting of its own, `workflow`, told to whichever role leads the team, rather than part of the coordinator's instructions.
**Why:** The person can pick another lead for a chat; a process written into the coordinator's instructions would be lost with that choice. The process belongs to the team as a whole, and keeping it apart lets agents and roles change without touching it, and the other way round. Instructions say how a role does its own work; the workflow says how the work moves between roles. A model picked instead of the team is not told it: it would hand work to roles that aren't there. Without any agents configured, the workflow can't name roles, so it is simply how work is done in the repository.
**Tradeoff:** Two places to write about the team, which could contradict each other. The configuration reference says what goes where. Outside Team Chat, only the first agent is told the workflow, since nobody picked a lead there. Rules meant for every agent don't belong in the workflow, since a model picked on its own never sees them.

### 10. A model can be picked instead of the team

**Decision:** The new workspace's picker lists models below the roles. Picking one starts a workspace with that model alone. The team stays the default for every new draft.
**Why:** Not every task needs a team. A question or a small fix is quicker with one model, and a configured team shouldn't take that away. One list answers "who should do this?" without another control. The repository set up its team on purpose, so one solo task doesn't change what the next one starts with.
**Tradeoff:** Someone who always works solo in such a repository picks the model each time.

### 11. Teams start small

**Decision:** The configuration reference advises a coordinator and one or two others, with broad roles, when an agent sets up a team. It is advice, not a limit.
**Why:** Left to themselves, agents invent a role for every kind of work. Each one adds handovers, cost and a line in every session's instructions, and makes choosing between them harder. A missing role is easy to add once it is missed.
**Tradeoff:** A repository with truly distinct kinds of work may need a second round to get the roles it wants.

### 12. Work from another repository goes to the lead agent

**Decision:** An agent started in another repository is that repository's first agent, unless the caller chooses a preset, provider, model or effort.
**Why:** The repository knows best how work on it is done. The caller knows neither its roles nor its workflow, and an agent like the caller had neither. The first agent already leads Team Chat, so there is one rule for who leads. Leaving the choice out is the default, so callers don't have to look anything up.
**Tradeoff:** A small task in another repository also goes to a coordinator, which can cost more than a single cheap model. If the lead's provider isn't available, the start is refused and the caller has to choose.

## Related

- **ADRs:** ADR-004
- **FDRs:** FDR-002, FDR-003, FDR-004, FDR-006

## Open Questions

- Global agents: their settings page, and whether a repository can hide them.
- Whether the sidebar or the workspace header should show an agent's label beyond where the model is shown.
