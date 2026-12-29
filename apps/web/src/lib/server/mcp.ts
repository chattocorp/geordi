import { todoInputs } from '#lib/todo.ts';
import { error, isHttpError } from '@sveltejs/kit';
import {
	AGENTS,
	CONFIG_FILE,
	CONFIG_NAME,
	CONFIG_SETTINGS,
	SPARE_PORTS,
	MODEL_SETTING,
	SETTING,
	WORKTREE_MODES,
	type Changes,
	type DaemonResults,
	type Harness,
	type Preset,
	type RepoConfig,
	type Upstream
} from '@geordi/protocol';
import { toJsonSchema } from '@valibot/to-json-schema';
import * as v from 'valibot';
import { actionsFor, standingOf } from '@geordi/ui/actions';
import type { createJobs } from './jobs.ts';
import { isExternal } from './agent-access.ts';
import type { createWorkspaces } from './workspaces.ts';
import type { LinkedIssue } from './linked-issues.ts';

/**
 * Geordi's agent API (ADR-004, FDR-002) as a Model Context Protocol server: the tools that
 * let agents work with Geordi workspaces. Stateless JSON-RPC over HTTP.
 */

/** What the tools work with: the agents API, and archiving (which needs a daemon). */
type Agents = Omit<ReturnType<typeof createWorkspaces>['agents'], 'linkedIssues'> & {
	/** The issues linked to a workspace's team, as far as its forge has said how they stand. */
	linkedIssues(caller: string, id?: string): LinkedIssue[];
	/** Links an issue to the caller's team, or takes the link away (FDR-031). */
	linkIssue(caller: string, url: string): Promise<void>;
	unlinkIssue(caller: string, url: string): Promise<void>;
	jobs: Pick<ReturnType<typeof createJobs>, 'list' | 'run' | 'wait' | 'stop'>;
	/** Archives a workspace on the caller's behalf. Never discards uncommitted work. */
	archive(caller: string, id: string): Promise<void>;
	/** What the repository's configuration says for the caller's workspace, as a daemon reads it. */
	configuration(caller: string): Promise<RepoConfig>;
	/** How a worktree's work stands, as a daemon says. Rejects if none can. */
	standing(worktreeId: string): Promise<{ changes: Changes; upstream: Upstream | null }>;
	/** The models and effort levels on offer, per agent; `null` while no daemon is connected. */
	harnesses(): Harness[] | null;
	/** Moves the caller's own worktree onto a fresh branch. */
	continueWorkspace(caller: string): Promise<DaemonResults['continueWorktree']>;
	/** Measures the caller's work against another branch (`null`: the repository's main one). */
	setBase(caller: string, base: string | null): Promise<void>;
	/**
	 * The repository's agents (FDR-026) for a new workspace off `base`, as a daemon reads them;
	 * `fresh`: as the upstream has them now.
	 */
	presets(
		repoId: string,
		base?: string,
		fresh?: boolean
	): Promise<{ presets: Preset[]; problem: string | null }>;
};

/** What `start_agent` can be asked to run, as the daemon offers it. */
export const offersOf = (harnesses: Harness[] | null) =>
	harnesses
		? [
				'On offer (pass a model by its id, and one of its effort levels):',
				...harnesses.map(({ agent, models, efforts }) =>
					[
						`- ${agent}:`,
						...(models.length > 0
							? models.map(
									(model) =>
										`  - ${model.id} (${model.name}): ${model.efforts.join(', ') || 'no choice of effort'}`
								)
							: [`  - no models to choose from; effort: ${efforts.join(', ') || 'no choice'}`])
					].join('\n')
				)
			].join('\n')
		: 'What models and effort levels are on offer is not known right now: no daemon is connected.';

/**
 * How to configure a repository for Geordi (FDR-006), for an agent about to do so. Made
 * from the settings' one definition, so that it can't say anything else than what the
 * daemon accepts.
 */
export const configurationReference = () =>
	[
		`# ${CONFIG_FILE}`,
		`A repository tells Geordi how it wants to be treated in a file called \`${CONFIG_FILE}\`, at its top level. It is YAML. Settings Geordi doesn't know are ignored. (\`run\`, \`jobs\`, \`urls\`, \`default\` and \`ports\`, and a \`.geordi.toml\`, are no longer read: move what they say into \`tasks\` in \`${CONFIG_FILE}\`.)`,
		`Every workspace also has ${SPARE_PORTS} spare ports of its own, for anything an agent or a terminal starts: \`GEORDI_PORT\` is the first and \`GEORDI_PORTS\` says how many. Never hard-code a port: two workspaces would collide.`,
		'## Settings',
		...Object.entries(CONFIG_SETTINGS).map(
			([key, { does, example }]) => `### \`${key}\`\n\n${does}\n\n\`\`\`yaml\n${example}\n\`\`\``
		),
		'## Which file applies',
		`The \`${CONFIG_FILE}\` in a workspace's own directory, if it has one; otherwise the one on the branch work starts from (the upstream default branch, or the repository HEAD if there is no usable upstream default). The two are not merged. So you can try a change out in your workspace right away, and it applies to everyone once it is merged. The file is read again whenever it changes: nothing needs restarting.`,
		'## Checking',
		`After changing the file, call \`check_configuration\`: it reads the file the way Geordi does, and reports the effective settings. A parse error in the fallback file is treated as no applicable file.`
	].join('\n\n');

/**
 * What in the repository's agents won't run as written, as far as what is on offer can say:
 * a provider not available, a model or effort not offered. `null` while no daemon can say.
 */
export function presetProblems(presets: Preset[], offered: Harness[] | null): string[] | null {
	if (!offered) return null;
	return presets.flatMap(({ name, agent, model, effort }) => {
		const harness = offered.find((one) => one.agent === agent);
		if (!harness) return [`agents.${name}: ${agent} is not available on this computer`];
		const listed = model ? harness.models.find((one) => one.id === model) : undefined;
		if (model && !listed && harness.models.length > 0)
			return [
				`agents.${name}.model: ${agent} offers no model ${model}; it offers ${harness.models.map((one) => one.id).join(', ')}`
			];
		const efforts = listed?.efforts ?? harness.efforts;
		if (effort && efforts.length > 0 && !efforts.includes(effort))
			return [
				`agents.${name}.effort: ${model ?? agent} offers no effort ${effort}; it offers ${efforts.join(', ')}`
			];
		return [];
	});
}

type CallerKind = 'repository' | 'external';

const introduction = {
	repository:
		'You are running in a Geordi repository workspace. Use list_workspaces to discover workspaces you can read. If an external client started you or an ancestor, you inherit its repository access.',
	external:
		'You are connected to Geordi with a grant for selected repositories. Use list_repositories to find them. Agents you start inherit this access.'
};

const reportGuide =
	'An agent report gives the workspace id, parentId, agent kind, title, branch, path (its worktree’s directory: run git there to read its changes) and sharesWorktree flag. Read status (running or idle), reply (its latest message in the current or last turn: its answer once the turn is over), and error (the latest reported error, or null). For its pull request and checks, call workspace_status.';

/** What a sender has to know of a message that could not be handed over yet. */
const WAITING =
	'At the limit of running agents, idle recipients are listed in waiting instead of pinged. Geordi delivers the message to each when an agent is free, so do not send it again.';
const controlledTarget = 'an agent that reports to you, directly or through another agent';

const MAX_WAIT_SECONDS = 45;
const waitSeconds = v.pipe(
	v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(600)), MAX_WAIT_SECONDS),
	v.description(
		'Seconds to wait. Zero returns immediately. The default and effective maximum are 45 seconds. Values through 600 are accepted and capped at 45.'
	)
);
// Leave room for the tool reply before agent CLIs time out after a minute.
const waitMs = (seconds: number) => Math.min(seconds, MAX_WAIT_SECONDS) * 1000;

const repositoryId = v.pipe(v.string(), v.description('Repository ID from list_repositories.'));
const workspaceId = v.pipe(v.string(), v.description('Workspace ID from list_workspaces.'));
const startFields = {
	prompt: v.pipe(
		v.string(),
		v.minLength(1),
		v.description(
			'The task and all the context the new agent needs. It starts a separate conversation.'
		)
	),
	agent: v.pipe(v.optional(v.picklist(AGENTS)), v.description('Which coding agent to run.')),
	model: v.pipe(
		v.optional(v.pipe(v.string(), v.regex(MODEL_SETTING, 'That is not a model'))),
		v.description('A model ID offered for the selected agent.')
	),
	effort: v.pipe(
		v.optional(v.pipe(v.string(), v.regex(SETTING, 'That is not an effort level'))),
		v.description('An effort level offered for the selected model.')
	),
	title: v.pipe(
		v.optional(v.pipe(v.string(), v.maxLength(80))),
		v.description('A short name for the task, shown in the workspace list.')
	),
	preset: v.pipe(
		v.optional(v.pipe(v.string(), v.regex(CONFIG_NAME, 'That is not the name of an agent'))),
		v.description(
			'One of the repository’s preconfigured agents, by name (list_presets). It decides agent, model and effort, so give none of those with it.'
		)
	)
};
const worktreeMode = v.optional(v.picklist(WORKTREE_MODES), 'own');
const base = v.pipe(
	v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(255))),
	v.description(
		"A branch for the new worktree to start from, such as your own to build on your committed work, or to stack a further pull request on top of yours. Its changes are shown against this branch until it has a pull request. Omit it to start from the repository's base."
	)
);
const startInput = v.strictObject({
	...startFields,
	repository: v.optional(repositoryId),
	worktree: worktreeMode,
	base,
	workspace: v.optional(workspaceId)
});

// Advertise the useful inputs for this caller. Keep parsing older calls with the full
// schema so the domain can still explain an invalid target or combination.
function startCatalogInput(kind: CallerKind, team: boolean) {
	if (kind === 'external' || team)
		return v.strictObject({
			...startFields,
			repository: repositoryId,
			worktree: v.optional(v.literal('own'), 'own'),
			base
		});
	return startInput;
}

const startLocation = {
	repository:
		'For code review, always start the reviewer in the existing worktree so they see the current files, including uncommitted changes. Set worktree to "shared" for your own worktree, or pass the target workspace ID as workspace for a workspace you started directly or indirectly. The workspace argument shares the target’s files and branch regardless of worktree mode. For separate implementation work, the default worktree "own" creates a new branch from the repository’s base, or from base if you pass one (your own branch, to build on what you committed; then merge its branch to bring the work back). To work in another repository, pass its ID from list_repositories and use "own".',
	external:
		'Supply repository from list_repositories. The agent gets a new worktree and branch from the repository base, or from base if you pass one.'
};

const issueInput = v.strictObject({
	url: v.pipe(
		v.string(),
		v.minLength(1),
		v.maxLength(2000),
		v.description('The full URL of the issue on its forge.')
	)
});

const taskInput = v.strictObject({
	name: v.pipe(v.string(), v.description('Task name from list_tasks.'))
});

/** Each tool: what agents are told about it, its input, and what it does for a caller. */
const tools = {
	add_agent: {
		description:
			'As team lead, recruit a new teammate and give them their first assignment. Prefer existing members from read_chat. Choose a preset from list_presets or a provider, model and effort from list_models. Omit worktree to share the lead checkout, or pass an existing team worktree ID. Returns the new member ID for post_message. ' +
			WAITING,
		input: v.strictObject({
			prompt: startFields.prompt,
			preset: startFields.preset,
			agent: startFields.agent,
			model: startFields.model,
			effort: startFields.effort,
			worktree: v.optional(v.string()),
			summary: v.optional(v.pipe(v.string(), v.maxLength(200)))
		}),
		run: async (
			agents: Agents,
			caller: string,
			{
				prompt,
				worktree,
				summary,
				...choice
			}: {
				prompt: string;
				worktree?: string;
				summary?: string;
				preset?: string;
				agent?: (typeof AGENTS)[number];
				model?: string;
				effort?: string;
			}
		) => {
			if (choice.preset && (choice.agent || choice.model || choice.effort))
				error(400, 'Choose a preset or model settings.');
			const presets = choice.preset ? (await agents.configuration(caller)).presets : undefined;
			return agents.addAgent(
				caller,
				prompt,
				{ choice, presets, offered: agents.harnesses() },
				worktree,
				summary
			);
		}
	},
	start_agent: {
		description: (kind: CallerKind, agents: Agents, team: boolean) =>
			[
				'Start a coding agent and return its agent report immediately. Use wait_for_agent for the result.',
				team
					? 'In Team Chat, start_agent is only for another repository. Pass its ID from list_repositories. The agent works in its own checkout there. The person sees the assignment as a thread in this chat and its worktree in Outline. In this repository, use post_message with member IDs from read_chat for assignments and reviews. The lead can set worktree to "own" for a separate PR.'
					: startLocation[kind],
				(kind === 'external' ? 'Leave' : 'In another repository, leave') +
					' out preset, agent, model and effort: the repository’s lead agent (the first agent configured on the branch the work starts from) then takes the task and works with its own team. Choose otherwise only if the person asked for it, or if the repository has no agents.',
				kind === 'external'
					? `In a repository without agents, the agent defaults to ${agents.harnesses()?.[0]?.agent ?? AGENTS[0]} and its provider settings. You may have up to ${agents.limits.children} direct children running at once.`
					: `${team ? 'In a repository without agents' : 'In your own repository, and in one without agents'}, the agent defaults to your kind when available and inherits your model and compatible effort. A different kind uses its provider defaults. The maximum nesting depth is ${agents.limits.depth}. You may have up to ${agents.limits.children} direct children running at once.`,
				(kind === 'external' || team
					? ''
					: 'Where your own repository has a preconfigured agent that fits the task (list_presets), pass its name as preset rather than choosing agent, model and effort. ') +
					'To choose a model or effort, call list_models for what is on offer.'
			].join('\n\n'),
		input: startInput,
		catalogInput: startCatalogInput,
		run: async (
			agents: Agents,
			caller: string,
			input: {
				prompt: string;
				repository?: string;
				worktree: 'own' | 'shared';
				base?: string;
				workspace?: string;
				agent?: (typeof AGENTS)[number];
				model?: string;
				effort?: string;
				title?: string;
				preset?: string;
			}
		) => {
			const { preset: name, ...rest } = input;
			// Work in another repository goes to its lead agent, unless the caller chose (FDR-026).
			const forLead =
				(name ?? input.agent ?? input.model ?? input.effort) === undefined &&
				input.workspace === undefined &&
				input.repository !== undefined &&
				(isExternal(caller) || input.repository !== agents.workspace(caller).repoId);
			if (name === undefined && !forLead) return agents.start(caller, rest, agents.harnesses());
			const repoId = agents.repositoryFor(caller, input, 'start_agent');
			// A new worktree starts from what the upstream has now. An existing one stays as it is,
			// and so do the agents to choose from.
			const fresh = input.workspace === undefined && input.worktree === 'own';
			const { presets, problem } = await agents.presets(repoId, input.base, fresh);
			// Without agents, or with a file that doesn't parse, there is no lead: an agent must
			// still be able to go there, if only to mend the file.
			if (forLead) return agents.start(caller, { ...rest, preset: presets[0] }, agents.harnesses());
			const preset =
				presets.find((one) => one.name === name) ??
				error(
					404,
					problem ??
						(presets.length > 0
							? `There is no agent ${name}; the repository has ${presets.map((one) => one.name).join(', ')}`
							: `There is no agent ${name}: the repository has none`)
				);
			return agents.start(caller, { ...rest, preset }, agents.harnesses());
		}
	},
	list_presets: {
		description: (_kind: CallerKind, _agents: Agents, team: boolean) =>
			team
				? 'List a repository’s preconfigured agents, its lead first. In another repository, start_agent uses the lead unless you choose, so you only need this to start a particular agent the person asked for. For this team, use read_chat to find member IDs for post_message.'
				: 'List a repository’s preconfigured agents: each with its name (pass it to start_agent as preset), label, description (when to use it), agent, model and effort. Prefer one of these over choosing a model when it fits the task. The first is the repository’s lead: start_agent uses it in another repository unless you choose. Omit repository for your own.',
		input: v.strictObject({ repository: v.optional(repositoryId) }),
		run: async (agents: Agents, caller: string, input: { repository?: string }) => {
			const { presets = [], problem } =
				agents.isLead(caller) && !input.repository
					? await agents.configuration(caller)
					: await agents.presets(agents.repositoryFor(caller, input, 'list_presets'));
			return {
				presets: presets.map(({ instructions: _, ...preset }) => preset),
				...(problem && { problem })
			};
		}
	},
	list_models: {
		description:
			'List the agent kinds, models and effort levels that start_agent and send_message accept (agent, model, effort).',
		input: v.strictObject({}),
		run: (agents: Agents) => offersOf(agents.harnesses())
	},
	post_message: {
		description: (_kind: CallerKind, agents: Agents) =>
			`Publish a message in the team chat. Only mentions (member IDs from read_chat) wake other agents. Omit mentions for a public update. The lead answers the person normally in its final message. Any two sessions can exchange ${agents.limits.pairDeliveries} messages, counting both directions and direct messages via send_message, until the person next writes or answers a question. If the limit with any recipient is reached, nobody receives the post. ${WAITING}`,
		input: v.strictObject({
			text: v.pipe(v.string(), v.regex(/\S/), v.maxLength(32000)),
			mentions: v.optional(v.array(v.string()), []),
			worktree: v.pipe(
				v.optional(v.pipe(v.string(), v.nonEmpty())),
				v.description(
					'Send the mentioned teammates to a worktreeId from read_chat. Reuses their sessions there or starts them. Omit for their original sessions. You can mention yourself to work in another worktree, but a session cannot message itself. The lead can use "own" for one other teammate to start a separate branch. Use the returned worktreeId for follow-ups and reviews.'
				)
			),
			base,
			summary: v.pipe(
				v.optional(v.pipe(v.string(), v.maxLength(140), v.regex(/^.*\S.*$/))),
				v.description(
					'For a handoff with mentions, give the person a short plain-text summary of the task or result. Omit names and @mentions. The recipients get the full text.'
				)
			),
			created_pulls: v.pipe(
				v.optional(v.array(v.pipe(v.string(), v.url()))),
				v.description(
					'Full pull request URLs you opened in this repository. Omit links you only reviewed or shared.'
				)
			)
		}),
		run: (
			agents: Agents,
			caller: string,
			input: {
				text: string;
				mentions: string[];
				summary?: string;
				created_pulls?: string[];
				worktree?: string;
				base?: string;
			}
		) =>
			agents.postMessage(caller, input.text, input.mentions, {
				summary: input.summary?.trim(),
				worktree: input.worktree,
				base: input.base,
				createdPulls: input.created_pulls
			})
	},
	read_chat: {
		description:
			'Read the latest 40 public posts and exchanges for your session. The lead also gets the person’s messages to teammates and their final answers. Use member IDs for mentions. Each member has sessions keyed by worktreeId. Sessions on the same worktreeId share files and commits. Pass before to go back.',
		input: v.strictObject({ before: v.optional(v.number()) }),
		run: (agents: Agents, caller: string, input: { before?: number }) =>
			agents.readChat(caller, input.before)
	},
	list_todos: {
		description:
			'Read the shared Todo outline of this workspace. Items have stable IDs, single-line text, optional multiline description (both Markdown), checked state and optional parentId. Everything under a checked item counts as completed, whatever its own checked state. Array order within each parent is sibling order.',
		input: v.strictObject({}),
		run: (agents: Agents, caller: string) => agents.listTodos(caller)
	},
	add_todo: {
		description:
			'Add a todo with a single-line title in text and an optional multiline description. Both are Markdown: bold, italic, strikethrough, code and web links, and in the description also lists and fenced code. Set parentId to nest it. Omit parentId for the root. Set beforeId to insert before a sibling, otherwise append.',
		input: todoInputs.add,
		run: (agents: Agents, caller: string, input: v.InferOutput<typeof todoInputs.add>) =>
			agents.changeTodo(caller, { kind: 'add', ...input })
	},
	edit_todo: {
		description:
			'Edit text (single-line title), description, or both. Omit a field to keep it. Set description to an empty string to clear it. Use previous and previousDescription to guard against concurrent edits.',
		input: todoInputs.edit,
		run: (agents: Agents, caller: string, input: v.InferOutput<typeof todoInputs.edit>) =>
			agents.changeTodo(caller, { kind: 'edit', ...input })
	},
	check_todo: {
		description:
			'Set one todo checked or unchecked. Everything under a checked item counts as completed, while children keep their own checked state for when it is unchecked.',
		input: todoInputs.check,
		run: (agents: Agents, caller: string, input: v.InferOutput<typeof todoInputs.check>) =>
			agents.changeTodo(caller, { kind: 'check', ...input })
	},
	move_todo: {
		description:
			'Move a todo and its descendants. Set parentId to nest or omit to move to the root. Set beforeId to insert before a sibling, otherwise append.',
		input: todoInputs.move,
		run: (agents: Agents, caller: string, input: v.InferOutput<typeof todoInputs.move>) =>
			agents.changeTodo(caller, { kind: 'move', ...input })
	},
	remove_todo: {
		description:
			'Remove a todo. Removing a branch requires subtree: true and removes its descendants.',
		input: todoInputs.remove,
		run: (agents: Agents, caller: string, input: v.InferOutput<typeof todoInputs.remove>) =>
			agents.changeTodo(caller, { kind: 'remove', ...input })
	},
	link_issue: {
		description:
			'Link an issue this workspace’s work is meant to address, by its full URL, so that the person sees what the work is for and finds this workspace from the issue. It must be in a repository the workspace works in. Do not link pull requests or issues that are only mentioned. Changes nothing on the issue itself, nor if it is linked already. Returns the linked issues.',
		input: issueInput,
		run: async (agents: Agents, caller: string, input: { url: string }) => {
			await agents.linkIssue(caller, input.url);
			return agents.linkedIssues(caller);
		}
	},
	unlink_issue: {
		description:
			'Take back a link to an issue this workspace’s work does not address after all, by its URL. Keep the link when the issue is done. Returns the issues still linked.',
		input: issueInput,
		run: async (agents: Agents, caller: string, input: { url: string }) => {
			await agents.unlinkIssue(caller, input.url);
			return agents.linkedIssues(caller);
		}
	},
	name_workspace: {
		description:
			'Name your workspace once. A name supplied at creation counts. Only the person can change it. Returns the saved title.',
		input: v.strictObject({ title: v.pipe(v.string(), v.minLength(1), v.maxLength(80)) }),
		run: (agents: Agents, caller: string, input: { title: string }) =>
			agents.name(caller, input.title)
	},
	continue_workspace: {
		description:
			'Start new work in your own workspace after its pull request merged or closed. Wait for other agents in this worktree to finish. Compatible local edits come along. Re-read files and use the returned baseRef and baseSha for comparisons, since the current session environment may still refer to the old branch. The workspace keeps its name.',
		input: v.strictObject({}),
		run: (agents: Agents, caller: string) => agents.continueWorkspace(caller)
	},
	set_base: {
		description:
			"Say which branch your work is compared with (what your workspace's changes are shown against). It is the branch your worktree started from. Call this after you move your branch onto another one (such as with git rebase --onto), and only then: it does not move your branch. Omit branch to compare with the repository's main branch. Once your branch has a pull request, its target branch is used instead.",
		input: v.strictObject({
			branch: v.pipe(
				v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(255))),
				v.description(
					'A branch on your repository’s upstream (push yours first), or a local one where it has no upstream.'
				)
			)
		}),
		run: async (agents: Agents, caller: string, input: { branch?: string }) => {
			await agents.setBase(caller, input.branch ?? null);
			return `Your work is now compared with ${input.branch ?? "the repository's main branch"}, until it has a pull request.`;
		}
	},
	wait_for_agent: {
		description:
			'Wait for a visible workspace to finish its current turn and return its agent report. For its pull request and checks, call workspace_status. A direct child returns early with parentQuestions when it needs your decision. If another direct child needs a decision, childrenAsking gives its workspace ID. Use list_agents to read the requests, then answer_question or forward_question. An idle report can include an error.',
		input: v.strictObject({
			workspace_id: workspaceId,
			timeout_seconds: waitSeconds
		}),
		run: (
			agents: Agents,
			caller: string,
			input: { workspace_id: string; timeout_seconds: number }
		) => agents.wait(caller, input.workspace_id, waitMs(input.timeout_seconds))
	},
	list_agents: {
		description:
			'List agent reports for your unarchived descendants, including agents started by your agents. Use list_workspaces with include_archived for archived workspaces.',
		input: v.strictObject({}),
		run: (agents: Agents, caller: string) => agents.list(caller)
	},
	list_repositories: {
		description: (kind: CallerKind) =>
			kind === 'external'
				? 'List the repositories granted to your token, with id, name and local path.'
				: 'List the repositories you can access, with id, name and local path.',
		input: v.strictObject({}),
		run: (agents: Agents, caller: string) => agents.listRepositories(caller)
	},
	list_workspaces: {
		description:
			'List visible workspaces with id, repoId, title, url, branch, status, asking and snoozedUntil (a Unix timestamp in milliseconds, `indefinitely`, or null). Only the person can set a snooze. Set include_archived to include archived entries.',
		input: v.strictObject({ include_archived: v.optional(v.boolean(), false) }),
		run: (agents: Agents, caller: string, input: { include_archived: boolean }) =>
			agents.listWorkspaces(caller, input.include_archived)
	},
	read_workspace: {
		description:
			'Read the conversation as turns, the latest page first (oldest turn first within a page), and all open questions in pendingQuestions. Each turn gives the message the agent was told (null where it began the turn itself; from names a workspace agent or named external client that sent it), its final reply, its error and the questions it asked. What it said on the way and its tool calls are left out. A page holds up to 50 turns and about 10k tokens; very long texts are cut. Pass the returned before to read the earlier page; it is null once the page reaches the start of the conversation.',
		input: v.strictObject({
			workspace_id: workspaceId,
			before: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0)))
		}),
		run: (agents: Agents, caller: string, input: { workspace_id: string; before?: number }) =>
			agents.readWorkspace(caller, input.workspace_id, input.before)
	},
	answer_question: {
		description:
			'Answer a blocking request addressed to you by your direct child, also one you forwarded to the person. Pass the request ID and one answer string per question in order. Geordi delivers your answer to the waiting child.',
		input: v.strictObject({
			workspace_id: workspaceId,
			question_id: v.string(),
			answers: v.pipe(v.array(v.pipe(v.string(), v.maxLength(10000))), v.maxLength(20))
		}),
		run: (
			agents: Agents,
			caller: string,
			input: { workspace_id: string; question_id: string; answers: string[] }
		) => {
			agents.answerQuestion(caller, input.workspace_id, input.question_id, input.answers);
			return { question_id: input.question_id, status: 'answered' };
		}
	},
	forward_question: {
		description:
			'Pass a blocking request from your direct child to the person in your workspace. Pass its existing ID. The person answers the child directly. Leave the request text out of chat. If the person answers you in chat instead, relay it with answer_question.',
		input: v.strictObject({ workspace_id: workspaceId, question_id: v.string() }),
		run: (agents: Agents, caller: string, input: { workspace_id: string; question_id: string }) => {
			agents.forwardQuestion(caller, input.workspace_id, input.question_id);
			return { question_id: input.question_id, status: 'forwarded' };
		}
	},
	send_message: {
		description: (kind: CallerKind, agents: Agents) =>
			[
				`Send a follow-up to ${
					kind === 'external'
						? 'another unarchived agent in a repository you can access'
						: 'an unarchived agent that reports to you (directly or through another agent), or to the agent you report to'
				}. An idle agent starts a turn, processing any previously queued messages first. Within a delegation, a running agent receives the message during its current turn. Set interrupt to false to queue it for the next turn. Providers without live steering queue it automatically. Pass model or effort to change what an agent you supervise works with: it keeps its conversation and worktree, and the message waits for its next turn.`,
				kind === 'external'
					? 'You may steer only your own direct or indirect descendants. Messages to other running agents are queued.'
					: '',
				kind === 'repository'
					? `Any two sessions of a team, including agents it started in other repositories, can exchange ${agents.limits.pairDeliveries} messages until the person next writes or answers a question.`
					: '',
				kind === 'repository'
					? 'At the limit of running agents, a message to an idle agent of your team waits (waitingForSlot in its report). Geordi delivers it when an agent is free, so do not send it again.'
					: '',
				'Returns the current agent report immediately. Use wait_for_agent for the reply.'
			]
				.filter(Boolean)
				.join(' '),
		input: v.strictObject({
			workspace_id: v.pipe(
				v.string(),
				v.description('A workspace ID, from start_agent or list_workspaces')
			),
			message: v.pipe(v.string(), v.minLength(1)),
			interrupt: v.pipe(
				v.optional(v.boolean()),
				v.description(
					'Set false to queue a follow-up for the next turn. Set true to steer a running agent. By default, messages steer within a delegation and queue elsewhere.'
				)
			),
			model: v.pipe(
				startFields.model,
				v.description(
					'A model ID from list_models for the agent to work with from its next turn. Only for agents that report to you.'
				)
			),
			effort: v.pipe(
				startFields.effort,
				v.description(
					'An effort level from list_models for the agent to work with from its next turn. Only for agents that report to you.'
				)
			)
		}),
		run: (
			agents: Agents,
			caller: string,
			input: {
				workspace_id: string;
				message: string;
				interrupt?: boolean;
				model?: string;
				effort?: string;
			}
		) => {
			agents.send(
				caller,
				input.workspace_id,
				input.message,
				input.interrupt,
				{ model: input.model, effort: input.effort },
				agents.harnesses()
			);
			return agents.reportWorkspace(caller, input.workspace_id);
		}
	},
	archive_agent: {
		description: [
			`Archive ${controlledTarget}. Geordi also archives agents working in its directory and the agents it started, in every repository.`,
			'An open pull request on any of a team chat’s current or earlier branches prevents archiving that chat.',
			'If any affected workspace is locked or its agent is running, the whole request fails before archiving starts. Only the person can lock or unlock a workspace. Geordi processes children first, closes the terminals of each archived workspace, and removes it from the active list. When removing a worktree, Geordi ends agent sessions there and releases its ports. A worktree still in use stays in place. Conversations and branches with unmerged work are kept. MCP archiving skips the repository teardown script.',
			'Staged changes, unstaged changes and non-ignored untracked files block removal. Git-ignored untracked files go with the directory. If removal fails partway, earlier workspaces stay archived. Resolve the problem and retry the target. On success, archived contains the target ID.'
		].join(' '),
		input: v.strictObject({ workspace_id: workspaceId }),
		run: async (agents: Agents, caller: string, input: { workspace_id: string }) => {
			const agent = agents.get(caller, input.workspace_id);
			await agents.archive(caller, agent.id);
			return { archived: agent.id };
		}
	},
	list_tasks: {
		description:
			'List the configured tasks in your current worktree, including commands, approvals, dependencies, resolved links and whether each command is running.',
		input: v.strictObject({}),
		run: (agents: Agents, caller: string) => agents.jobs.list(agents.workspace(caller).worktreeId)
	},
	run_task: {
		description:
			'Run a task from list_tasks and its dependencies in your current worktree. Commands require prior approval by the person. Returns its link when ready, or a problem or port conflict. For a command such as a test run, use wait_for_task for its exit code and final output.',
		input: taskInput,
		run: async (agents: Agents, caller: string, { name }: { name: string }) => {
			const id = agents.workspace(caller).worktreeId;
			const { tasks, problem } = await agents.configuration(id);
			if (problem) error(400, problem);
			const seen = Object.fromEntries(
				tasks.flatMap((task) => (task.command === null ? [] : [[task.name, task.command]]))
			);
			const [result] = await agents.jobs.run(id, [name], seen);
			return result;
		}
	},
	wait_for_task: {
		description:
			'Wait for a configured command in your current worktree without starting it. A finished task returns exitCode and the last lines of output while its terminal is open. If status is running, call wait_for_task again. Stopped means no run is available. Use run_task for server readiness.',
		input: v.strictObject({ ...taskInput.entries, timeout_seconds: waitSeconds }),
		run: (agents: Agents, caller: string, input: { name: string; timeout_seconds: number }) =>
			agents.jobs.wait(
				agents.workspace(caller).worktreeId,
				input.name,
				waitMs(input.timeout_seconds)
			)
	},
	stop_task: {
		description:
			'Stop a configured task in your current worktree and any running tasks that depend on it.',
		input: taskInput,
		run: async (agents: Agents, caller: string, { name }: { name: string }) => {
			const id = agents.workspace(caller).worktreeId;
			const { tasks, problem } = await agents.configuration(id);
			if (problem) error(400, problem);
			if (!tasks.some((task) => task.name === name)) error(404, 'Unknown task');
			await agents.jobs.stop(id, name);
			return { stopped: name };
		}
	},
	configuration_reference: {
		description: `How to configure this repository for Geordi, in its ${CONFIG_FILE}: the settings there are and what they do. Read this before creating or changing that file.`,
		input: v.strictObject({}),
		run: () => configurationReference()
	},
	check_configuration: {
		description: `Read this workspace's ${CONFIG_FILE} the way Geordi does, and say which file applies, what it sets (including default tasks shown in Outline), and any problem in the workspace file. A parse error in the fallback file on the base branch is reported as no applicable file. Call this after changing the file.`,
		input: v.strictObject({}),
		run: async (agents: Agents, caller: string) => {
			const { tasks, source, file, problem, ports, setup, teardown, sections, presets } =
				await agents.configuration(caller);
			const agentProblems = presetProblems(presets ?? [], agents.harnesses());
			const commands = [
				...tasks.filter((task) => task.command !== null),
				...(setup ? [setup] : []),
				...(teardown ? [teardown] : [])
			];
			return {
				applies:
					source === 'workspace'
						? `the ${file ?? CONFIG_FILE} in your working directory`
						: source === 'base'
							? `the ${CONFIG_FILE} on the branch work starts from (your working directory has none)`
							: `none: there is no ${CONFIG_FILE}`,
				tasks: tasks.map(({ name, label, command, ports, href, needs, default: selected }) => ({
					name,
					label,
					command,
					ports,
					url: href,
					needs,
					default: selected
				})),
				problem,
				spare_ports: ports,
				setup: setup?.command ?? null,
				teardown: teardown?.command ?? null,
				...(sections?.length && { sections }),
				...(presets?.length && {
					agents: presets.map(({ instructions, agent, ...preset }) => ({
						...preset,
						provider: agent,
						instructions: instructions ? `${instructions.length} characters` : null
					}))
				}),
				...(agentProblems?.length && { agent_problems: agentProblems }),
				...(commands.some((command) => !command.approved) && {
					note: 'Nobody has agreed to run some of these commands yet. The person is shown them and asked before they first run; you cannot agree on their behalf.'
				})
			};
		}
	},
	workspace_status: {
		description: (kind: CallerKind) =>
			`Read Git changes, pull request, checks, linked issues and suggested next steps for a visible repository worktree. ${kind === 'repository' ? 'Omit workspace_id for your own worktree.' : 'Supply the repository workspace ID as workspace_id.'} snoozedUntil is a Unix timestamp in milliseconds, "indefinitely", or null. Upstream data can be absent or come from the last successful refresh, with no age bound. A step with a prompt can be sent to the workspace agent. Other steps are available to the person.`,
		input: v.strictObject({
			workspace_id: v.optional(workspaceId)
		}),
		catalogInput: (kind: CallerKind) =>
			v.strictObject({
				workspace_id: kind === 'repository' ? v.optional(workspaceId) : workspaceId
			}),
		run: async (agents: Agents, caller: string, input: { workspace_id?: string }) => {
			const workspace = agents.workspace(caller, input.workspace_id);
			const { changes, upstream } = await agents.standing(workspace.worktreeId);
			const state = {
				changes,
				upstream,
				failed: workspace.lastTurn === 'failed',
				interrupted: workspace.interrupted,
				child: !!workspace.parentId,
				locked: workspace.locked
			};
			const pull = upstream?.pull;
			return {
				id: workspace.id,
				title: workspace.title,
				status: workspace.status,
				snoozedUntil: workspace.snoozedUntil,
				inactive: workspace.snoozedUntil !== null,
				branch: changes.branch,
				standing: standingOf(state)?.label ?? null,
				changes: {
					files: changes.files.length,
					uncommitted: changes.uncommitted,
					unpushed: changes.unpushed,
					landed: changes.landed,
					incoming: changes.incoming ?? null
				},
				upstream: upstream && {
					repo: upstream.repo,
					pushed: upstream.pushed,
					pull: pull && {
						number: pull.number,
						title: pull.title,
						url: pull.url,
						state: pull.state,
						draft: pull.draft,
						base: pull.base,
						checks: pull.checks && {
							state: pull.checks.state,
							...(pull.checks.counts ?? { total: pull.checks.total, failed: pull.checks.failed })
						},
						review: pull.review,
						conflicts: pull.conflicts ?? null
					}
				},
				issues: agents.linkedIssues(caller, workspace.id),
				next: actionsFor(state)
					.filter((action) => !workspace.team || action.id !== 'archive')
					.map(({ id, label, prompt }) => ({
						id,
						label,
						...(prompt && { prompt })
					}))
			};
		}
	},
	stop_agent: {
		description: `Request a stop of the current turn of ${controlledTarget}. An idle agent stays idle, and messages waiting to start it are withdrawn. Questions waiting to start it go to the person. Returns its agent report immediately, which can still say running. Use wait_for_agent to confirm the turn ended.`,
		input: v.strictObject({ workspace_id: workspaceId }),
		run: (agents: Agents, caller: string, input: { workspace_id: string }) => {
			agents.stop(caller, input.workspace_id);
			return agents.get(caller, input.workspace_id);
		}
	}
};

type Request = { jsonrpc: '2.0'; id?: string | number; method: string; params?: unknown };

const result = (id: Request['id'], value: unknown) => ({ jsonrpc: '2.0', id, result: value });
const failure = (id: Request['id'], code: number, message: string) => ({
	jsonrpc: '2.0',
	id,
	error: { code, message }
});

/** A tool's outcome, as text for the model. Failures are results the agent can act on. */
const content = (text: string, isError = false) => ({ content: [{ type: 'text', text }], isError });

/** What only an agent in a workspace can use: it is about that workspace. */
const workspaceTools = new Set([
	'continue_workspace',
	'set_base',
	'configuration_reference',
	'check_configuration',
	'list_tasks',
	'run_task',
	'wait_for_task',
	'stop_task',
	'answer_question',
	'forward_question',
	'list_todos',
	'add_todo',
	'edit_todo',
	'check_todo',
	'move_todo',
	'remove_todo',
	'link_issue',
	'unlink_issue',
	'name_workspace'
]);
const available = (kind: CallerKind, name: string, team: boolean, lead: boolean) =>
	name === 'add_agent'
		? lead
		: name === 'post_message' || name === 'read_chat'
			? team
			: kind === 'repository' || !workspaceTools.has(name);

/**
 * What is wrong with a tool call, by parameter name. An unknown parameter is a mistake (a
 * misspelt `agent`, say), never something to ignore.
 */
function describeIssue(issue: v.BaseIssue<unknown>) {
	const name = issue.path?.map((item) => item.key).join('.');
	if (issue.type === 'strict_object')
		return issue.expected === 'never' ? `Unknown parameter ${name}` : `Missing parameter ${name}`;
	return name ? `${name}: ${issue.message}` : issue.message;
}

async function callTool(agents: Agents, caller: string, kind: CallerKind, params: unknown) {
	const { name, arguments: args = {} } = (params ?? {}) as { name?: string; arguments?: unknown };
	const tool = name && Object.hasOwn(tools, name) ? tools[name as keyof typeof tools] : null;
	if (!name || !tool || !available(kind, name, agents.inTeam(caller), agents.isLead(caller)))
		return content(`Unknown tool: ${name}`, true);

	const input = v.safeParse(tool.input, args);
	if (!input.success)
		return content(`Invalid input: ${input.issues.map(describeIssue).join('; ')}`, true);

	try {
		const run = tool.run as (agents: Agents, caller: string, input: unknown) => unknown;
		const result = await run(agents, caller, input.output);
		// text is for reading as it is; everything else is data
		return content(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
	} catch (error) {
		// Domain errors (limits, unknown agents) are for the agent; anything else is a bug.
		if (isHttpError(error)) return content(error.body.message, true);
		throw error;
	}
}

/**
 * Answers one JSON-RPC message from the agent of the workspace `caller`. Returns `null`
 * for notifications, which get no answer.
 */
export async function handleMcp(agents: Agents, caller: string, message: Request) {
	// one request object at a time: no batches, nothing else
	if (typeof message !== 'object' || message === null || Array.isArray(message))
		return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
	const { id, method, params } = message;
	if (id === undefined) return null;

	const kind: CallerKind = isExternal(caller) ? 'external' : 'repository';
	switch (method) {
		case 'initialize': {
			const requested = (params as { protocolVersion?: string } | undefined)?.protocolVersion;
			return result(id, {
				protocolVersion: requested ?? '2025-06-18',
				capabilities: { tools: {} },
				serverInfo: { name: 'geordi', version: '1' },
				instructions: [
					introduction[kind],
					reportGuide,
					agents.inTeam(caller)
						? 'Use read_chat for context and post_message for team updates and assignments in this repository. Team members do not automatically report their final replies. Use start_agent only for another repository.'
						: 'Call start_agent to delegate work and wait_for_agent with the returned id to follow its turn. When an agent you started ends a turn you are not waiting for, you get a message with its reply; a long task needs no repeated waits. A direct child can return parentQuestions. Use answer_question or forward_question. If the forge restarts, reconnect and continue waiting. Agents keep running.'
				].join(' ')
			});
		}
		case 'ping':
			return result(id, {});
		case 'tools/list': {
			const team = agents.inTeam(caller);
			return result(id, {
				tools: Object.entries(tools)
					.filter(([name]) => available(kind, name, team, agents.isLead(caller)))
					.map(([name, tool]) => ({
						name,
						description:
							typeof tool.description === 'function'
								? tool.description(kind, agents, team)
								: tool.description,
						// The draft the Claude API asks for. It rejects some of our patterns as draft-07,
						// and OpenCode passes the schemas on as they are.
						inputSchema: toJsonSchema(
							'catalogInput' in tool ? tool.catalogInput(kind, team) : tool.input,
							{ target: 'draft-2020-12' }
						)
					}))
			});
		}
		case 'tools/call':
			return result(id, await callTool(agents, caller, kind, params));
		default:
			return failure(id, -32601, `Method not found: ${method}`);
	}
}
