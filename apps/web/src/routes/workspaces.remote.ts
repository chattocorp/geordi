import { todoChange } from '#lib/todo.ts';
import { availablePresets, rosterFor } from '#lib/available-presets.ts';
import { validPills, offsetPills } from '@geordi/ui/pills';
import { ACTION_IDS } from '@geordi/ui/actions';
import * as v from 'valibot';
import { error, isHttpError, redirect } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import {
	AGENTS,
	PERMISSION_MODES,
	CONFIG_NAME,
	JOB_TERMINAL,
	MAX_IMAGES,
	FILE_SEARCH_TIMEOUT_MS,
	runsAsShown,
	type FileVersions
} from '@geordi/protocol';
import {
	archiveWorkspace as archive,
	branchesOf,
	changeBase,
	concernsAboutArchiving,
	continueWorkspace as carryOn,
	hub,
	jobs,
	linkedIssues,
	repos,
	prepareWorktree,
	releasePurgedTurnRefs,
	standings,
	terminals,
	workspaces
} from '#lib/server/app.ts';
import { MAX_COMMENTS, reviewComment, reviewMessage } from '#lib/review.ts';
import {
	continueTeamWork,
	dismissTeamPull,
	restoreMissingWorktree,
	requestWorkspaceAction
} from '#lib/server/workspace-actions.ts';
import { teamWork } from '#lib/server/team-work.ts';
import * as pullActions from '#lib/server/pull-actions.ts';

const reason = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** A form field holding JSON, as the hidden fields of the composer do: `[]` when empty. */
const json = v.pipe(
	v.optional(v.string(), '[]'),
	v.transform((value) => {
		try {
			return JSON.parse(value) as unknown;
		} catch {
			return null;
		}
	})
);

// A native form submits CRLF. Composer offsets count LF as one character.
const words = v.pipe(
	v.string(),
	v.transform((value) => value.replace(/\r\n?/g, '\n'))
);
function messageParts(text: string, metadata: unknown) {
	const pills = validPills(metadata, text.length) ? metadata : [];
	return { text: pills.length ? text : text.trim(), pills };
}
const imageIds = v.pipe(json, v.array(v.pipe(v.string(), v.uuid())), v.maxLength(MAX_IMAGES));

const text = v.pipe(v.string(), v.trim(), v.nonEmpty('Write something first'));

const agentSettings = {
	model: v.optional(v.string()),
	effort: v.optional(v.string()),
	permissionMode: v.optional(v.picklist(PERMISSION_MODES))
};

export const renameWorkspace = command(
	v.object({ workspaceId: v.string(), title: v.string() }),
	({ workspaceId, title }) => workspaces().rename(workspaceId, title)
);

/** Applies the workspace settings from the next turn. */
export const configureWorkspace = command(
	v.object({
		workspaceId: v.string(),
		agent: v.picklist(AGENTS),
		from: v.picklist(AGENTS),
		...agentSettings
	}),
	async ({ workspaceId, agent, from, ...settings }) => {
		const domain = workspaces();
		const current = domain.summary(workspaceId);
		if (current.agent !== from) error(409, 'The provider changed. Please select the model again.');
		if (agent !== from) {
			if (
				current.status !== 'idle' ||
				current.archivedAt ||
				!hub()
					.harnesses()
					?.some((h) => h.agent === agent)
			)
				error(409, 'Cannot switch providers now.');
			const closed = await hub().request({ kind: 'closeAgentSession', workspaceId });
			const latest = domain.summary(workspaceId);
			if (!closed || latest.agent !== from || latest.outputCursor !== current.outputCursor)
				error(409, 'Wait for the agent and its background tasks to finish.');
			hub().clearProvider(workspaceId);
		}
		domain.configure(workspaceId, settings, null, agent);
	}
);

export const replyInThread = command(
	v.object({
		workspaceId: v.string(),
		input: v.pipe(v.number(), v.integer(), v.minValue(1)),
		text: words,
		queue: v.boolean(),
		images: v.pipe(v.array(v.pipe(v.string(), v.uuid())), v.maxLength(MAX_IMAGES)),
		pills: v.unknown()
	}),
	({ workspaceId, input, text, queue, images, pills }) => {
		const parts = messageParts(text, pills);
		workspaces().replyInThread(workspaceId, input, parts.text, {
			queue,
			images,
			pills: parts.pills
		});
	}
);

export const removeTeamMember = command(
	v.object({ id: v.string(), member: v.string() }),
	({ id, member }) =>
		workspaces().removeMember(id, member, (key) => hub().background(key).length > 0)
);
export const postToTeam = command(
	v.object({
		id: v.string(),
		text: v.pipe(v.string(), v.maxLength(32000)),
		mentions: v.array(v.string()),
		invite: v.optional(
			v.object({
				name: v.pipe(v.string(), v.minLength(1)),
				agent: v.picklist(AGENTS),
				model: v.optional(v.string()),
				effort: v.optional(v.string()),
				preset: v.optional(v.pipe(v.string(), v.regex(CONFIG_NAME))),
				permissionMode: v.optional(v.picklist(PERMISSION_MODES))
			})
		),
		queue: v.optional(v.boolean()),
		images: v.optional(v.pipe(v.array(v.pipe(v.string(), v.uuid())), v.maxLength(MAX_IMAGES))),
		pills: v.optional(v.unknown()),
		reference: v.optional(
			v.union([
				v.object({
					pull: v.pipe(v.string(), v.regex(/^\d+$/)),
					repoId: v.optional(v.string()),
					worktreeId: v.optional(v.string()),
					path: v.optional(v.string())
				}),
				v.object({
					worktree: v.string(),
					branch: v.string(),
					scope: v.optional(v.picklist(['uncommitted', 'unpushed'])),
					path: v.optional(v.string())
				})
			])
		)
	}),
	async ({ id, text, mentions, invite, queue, images, pills, reference }) => {
		const parts = messageParts(text, pills);
		const domain = workspaces();
		if (domain.isLegacyOwner(id)) {
			if (!parts.text.trim() && !images?.length) error(400, 'Write something first');
			if (invite || mentions.some((member) => member !== id))
				error(409, 'Choose the current conversation.');
			if (queue) domain.send(id, parts.text, null, images, undefined, parts.pills);
			else domain.steer(id, parts.text, null, images, parts.pills);
			return;
		}
		const presets = invite?.preset
			? (await hub().request({ kind: 'config', ...domain.ref(id) })).presets
			: undefined;
		// Resolve the current head in the forge. A draft can outlive a checkout.
		let worktree: string | undefined;
		if (reference && 'pull' in reference) {
			const chat = domain.teamChat(id);
			if (chat) {
				const { pulls } = teamWork(chat, standings());
				worktree = pulls.find(
					(p) => p.number === reference.pull && p.repoId === reference.repoId
				)?.worktreeId;
			}
		}
		return domain.postToTeam(id, parts.text, mentions, {
			...(invite && { recruit: { choice: invite, presets, offered: hub().harnesses() } }),
			queue,
			worktree,
			images,
			pills: parts.pills,
			reference
		});
	}
);
export const createWorkspace = form(
	v.object({
		repoId: v.pipe(v.string(), v.minLength(1, 'Pick a repository to work in')),
		images: imageIds,
		pills: json,
		agent: v.picklist(AGENTS),
		...agentSettings,
		/** One of the repository's agents (FDR-026), by name; empty for a model without the team. */
		preset: v.optional(
			v.union([v.literal(''), v.pipe(v.string(), v.regex(CONFIG_NAME, 'That is no agent'))]),
			''
		),
		/** What that agent is called, to be shown with the workspace. */
		presetLabel: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(100)), ''),
		/** May be empty: the workspace is then there to be told what to do, and has its worktree. */
		prompt: v.optional(words, ''),
		/** The branch its worktree starts from; empty for where work in the repository starts. */
		base: v.optional(v.pipe(v.string(), v.trim()), ''),
		/** The URL of the issue it is started from (FDR-031), whatever became of it in the prompt. */
		issue: v.optional(v.pipe(v.string(), v.maxLength(2000)), ''),
		/**
		 * A workspace to start this in instead, as another conversation in it, with an agent
		 * working in its directory (FDR-002).
		 */
		alongside: v.optional(v.string())
	}),
	async ({
		model,
		effort,
		permissionMode,
		alongside,
		repoId,
		base,
		preset: name,
		presetLabel,
		issue: from,
		prompt,
		pills,
		...rest
	}) => {
		const parts = messageParts(prompt, pills);
		const data = { ...rest, prompt: parts.text, pills: parts.pills };
		const preset = name ? { preset: { name, label: presetLabel || name } } : {};
		const offered = hub().harnesses();
		if (offered && !offered.some((h) => h.agent === data.agent))
			error(409, `Provider ${data.agent} is unavailable`);
		const settings = { model, effort, permissionMode };
		if (alongside) {
			const id = workspaces().join(alongside, { ...data, settings, ...preset });
			// to the workspace it is in, and its conversation there
			const owner = workspaces().summary(id).worktreeId;
			redirect(303, `/workspaces/${owner}?agent=${id}`);
		}
		const configured = await hub().request({
			kind: 'presets',
			repoPath: repos().get(repoId).path,
			...(base && { base })
		});
		if (configured.problem) error(400, configured.problem);
		// Another repository may have been picked since: then it is not started from the issue.
		const issue = from ? await linkedIssues().forNew(repoId, from) : undefined;
		// Check the branch and provider list again before creating any sessions.
		const current = hub().harnesses() ?? [];
		if (!current.some((h) => h.agent === data.agent))
			error(409, 'The selected provider is no longer available.');
		const roster = rosterFor(availablePresets(configured.presets, current), {
			name,
			agent: data.agent
		});
		if (!roster)
			error(409, 'The available roles changed. Reload to review the team and try again.');
		const id = workspaces().create({
			roster,
			teamChat: true,
			...data,
			repoId,
			settings,
			...preset,
			...(issue && { issue }),
			...(base && { base })
		});
		// with nothing to do yet there is no turn to make its worktree for: it is made now, so
		// that there is somewhere to look around and open a terminal in
		if (!data.prompt && !data.images.length)
			prepareWorktree(id).catch((cause) => console.warn(`[worktree] ${cause?.message ?? cause}`));
		redirect(303, `/workspaces/${id}`);
	}
);

/**
 * Says something to the workspace's agent. While it is working, `steer` (the default)
 * delivers the message to its live session, and `queue` lets it finish first.
 */
export const sendMessage = form(
	v.pipe(
		v.object({
			workspaceId: v.string(),
			text: words,
			images: imageIds,
			pills: json,
			/** Comments on the workspace's changes, sent ahead of the text (FDR-023). */
			review: v.pipe(json, v.array(reviewComment), v.maxLength(MAX_COMMENTS)),
			mode: v.optional(v.picklist(['steer', 'queue']), 'steer')
		}),
		v.forward(
			v.check(
				(message) =>
					!!message.text.trim() || message.images.length > 0 || message.review.length > 0,
				'Write something or add an image first'
			),
			['text']
		)
	),
	({ workspaceId, text: raw, pills: metadata, mode, images, review }) => {
		const { text: written, pills } = messageParts(raw, metadata);
		const text = reviewMessage(review, written);
		const shifted = offsetPills(pills, text.length - written.length);
		if (mode === 'queue') workspaces().send(workspaceId, text, null, images, undefined, shifted);
		else workspaces().steer(workspaceId, text, null, images, shifted);
	}
);

const ribbonPull = v.optional(
	v.object({ number: v.nullable(v.string()), branch: v.string(), revision: v.nullable(v.string()) })
);

/** Says something to the workspace's agent without a form: what the workspace's actions do. */
export const say = command(
	v.object({
		workspaceId: v.string(),
		text,
		action: v.optional(v.picklist(ACTION_IDS)),
		pull: ribbonPull
	}),
	({ workspaceId, text, action, pull }) =>
		action
			? requestWorkspaceAction(workspaceId, text, action, pull)
			: workspaces().send(workspaceId, text)
);

/**
 * Opens Codex's browser login on the daemon's machine, for an agent whose last turn failed
 * for want of a login (FDR-030). The `codexLogin` view says how it goes.
 */
export const signInToCodex = command(v.string(), async (workspaceId) => {
	const { archivedAt, status, needsCodexLogin } = workspaces().summary(workspaceId);
	if (archivedAt || status !== 'idle' || !needsCodexLogin)
		error(409, 'This agent is no longer waiting for you to sign in.');
	await hub()
		.request({ kind: 'startCodexLogin' })
		.catch((cause) => error(502, reason(cause)));
});

/** Gives up the login with this `id`. The one Codex had stays. */
export const cancelCodexLogin = command(v.string(), async (id) => {
	await hub()
		.request({ kind: 'cancelCodexLogin', id })
		.catch((cause) => error(502, reason(cause)));
});

export const restoreWorkspace = command(v.string(), async (id) => {
	const domain = workspaces();
	const workspace = domain.summary(id);
	if (!workspace.archivedAt) return;
	if (
		!repos()
			.list()
			.some((repo) => repo.id === workspace.repoId)
	)
		error(
			409,
			'Add the original checkout in Settings → Repositories before restoring this workspace.'
		);
	const ref = domain.ref(id);
	const release = domain.hold([id, ref.worktreeId], 'being restored');
	try {
		const tree = await hub().request(
			{
				kind: 'prepareWorktree',
				...ref,
				requireBranch: !!ref.branch,
				restoreScratchpad:
					id === (workspace.team?.root ?? ref.worktreeId)
						? domain.archivedScratchpad(id)
						: undefined
			},
			90_000
		);
		domain.restore(id);
		domain.record(id, { kind: 'worktree', ...tree });
		void standings().look(ref.worktreeId);
	} catch (cause) {
		error(422, cause instanceof Error ? cause.message : 'Could not restore the workspace');
	} finally {
		release();
	}
});

/**
 * Deletes archived workspaces for good, with the agents they started (ADR-012, FDR-014).
 * Says how many went, and how many bytes the event log got smaller by.
 */
export const purgeWorkspaces = command(v.array(v.string()), (ids) => {
	const result = workspaces().purge(ids);
	void releasePurgedTurnRefs();
	return result;
});

/** Check for unfinished work without changing the workspace. */
export const previewArchive = command(v.string(), concernsAboutArchiving);

export const archiveWorkspace = command(
	v.object({
		workspaceId: v.string(),
		discard: v.record(v.string(), v.string()),
		stopProcesses: v.optional(v.array(v.string())),
		confirmedIds: v.optional(v.array(v.string())),
		stopAgents: v.optional(v.boolean(), false)
	}),
	async ({ workspaceId, discard, stopAgents, stopProcesses, confirmedIds }) => {
		await archive(workspaceId, discard, null, stopAgents, stopProcesses, confirmedIds);
	}
);

export const changeTodo = command(
	v.object({ workspaceId: v.string(), change: todoChange }),
	({ workspaceId, change }) => workspaces().changeTodo(workspaceId, change)
);

const issueLink = v.object({ workspaceId: v.string(), url: v.pipe(v.string(), v.maxLength(2000)) });

/** Links an issue to the workspace's team (FDR-031), by its URL. Linked already is fine. */
export const linkIssue = command(issueLink, ({ workspaceId, url }) =>
	linkedIssues().link(workspaceId, url, 'person')
);

/** Takes back a link to an issue. */
export const unlinkIssue = command(issueLink, ({ workspaceId, url }) =>
	linkedIssues().unlink(workspaceId, url, 'person')
);

/** Puts a finished pull request away. Its worktree stays (FDR-029). */
export const dismissPull = command(
	v.object({
		workspaceId: v.string(),
		pullNumber: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)),
		repoId: v.optional(v.string())
	}),
	({ workspaceId, pullNumber, repoId }) => dismissTeamPull(workspaceId, pullNumber, repoId)
);

/**
 * Merges the workspace's pull request on the forge it is hosted on. Geordi does this
 * itself (ADR-018), rather than asking the agent to.
 */
export const mergePull = command(
	v.object({
		workspaceId: v.string(),
		pullNumber: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)),
		confirmation: v.optional(v.string())
	}),
	({ workspaceId, pullNumber, confirmation }) =>
		pullActions
			.mergePull(workspaceId, pullNumber, confirmation)
			.catch((cause) => error(502, `Could not merge: ${reason(cause)}`))
);

export const setAutoMerge = command(
	v.object({
		workspaceId: v.string(),
		pullNumber: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)),
		enabled: v.boolean(),
		confirmation: v.optional(v.string())
	}),
	({ workspaceId, pullNumber, enabled, confirmation }) =>
		pullActions
			.setAutoMerge(workspaceId, pullNumber, enabled, confirmation)
			.catch((cause) => error(502, `Could not change auto-merge: ${reason(cause)}`))
);

export const markReady = command(
	v.object({ workspaceId: v.string(), pullNumber: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)) }),
	({ workspaceId, pullNumber }) =>
		pullActions
			.markReady(workspaceId, pullNumber)
			.catch((cause) =>
				error(502, `Could not mark the pull request ready for review: ${reason(cause)}`)
			)
);

/**
 * Brings the latest of the branch the workspace's work is based on into it. Geordi does it
 * itself where git can; where it takes judgement, the agent is asked to, with `prompt`.
 */
export const updateWorkspace = command(
	v.object({ workspaceId: v.string(), prompt: text, pull: ribbonPull }),
	({ workspaceId, prompt, pull }) =>
		requestWorkspaceAction(workspaceId, prompt, 'merge-upstream', pull)
);

/** A job's name, and each job's command as the person asking saw it (FDR-006). */
const jobName = v.pipe(v.string(), v.regex(CONFIG_NAME));
const seen = v.record(jobName, v.string());

/**
 * The person has seen these commands of the repository's jobs and agrees to run them
 * (FDR-006). The daemon keeps that, and runs no job's command without it.
 */
export const approveRun = command(
	v.object({ workspaceId: v.string(), commands: v.array(v.pipe(v.string(), v.nonEmpty())) }),
	async ({ workspaceId, commands }) => {
		const ref = workspaces().ref(workspaceId);
		try {
			await hub().request({ kind: 'approveRun', commands, ...ref });
		} catch (cause) {
			error(502, `Could not note that: ${cause instanceof Error ? cause.message : String(cause)}`);
		}
	}
);

export const editReleaseNote = command(
	v.object({ workspaceId: v.string(), path: v.string(), original: v.string(), body: v.string() }),
	async ({ workspaceId, ...edit }) => {
		try {
			await hub().request({ kind: 'editReleaseNote', ...workspaces().ref(workspaceId), ...edit });
		} catch (cause) {
			error(409, message(cause));
		}
	}
);

/**
 * Runs tasks (FDR-006), and before each what it needs; answers, for each, where its URL
 * leads once it answers, or what kept it.
 */
export const runTasks = command(
	v.object({
		workspaceId: v.string(),
		tasks: v.array(jobName),
		seen,
		confirmation: v.optional(v.string())
	}),
	({ workspaceId, tasks, seen, confirmation }) => jobs().run(workspaceId, tasks, seen, confirmation)
);

/** Runs the repository's setup script in the workspace, as the person asking saw it. */
export const runSetup = command(
	v.object({ workspaceId: v.string(), command: v.pipe(v.string(), v.nonEmpty()) }),
	({ workspaceId, command }) => jobs().setUp(workspaceId, command)
);

/** Stops a task, and the tasks that need it. */
export const stopJob = command(
	v.object({ workspaceId: v.string(), job: jobName }),
	({ workspaceId, job }) => jobs().stop(workspaceId, job)
);

/**
 * Has a workspace carry on with new work: on a new branch off the latest upstream, with its
 * conversation as it is.
 */
export const continuePull = command(
	v.object({
		workspaceId: v.string(),
		worktreeId: v.string(),
		branch: v.pipe(v.string(), v.minLength(1)),
		pullNumber: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)),
		repoId: v.optional(v.string())
	}),
	continueTeamWork
);
export const continueWorkspace = command(v.string(), (workspaceId) => carryOn(workspaceId));

/** Brings back a workspace's worktree that was removed outside Geordi, from its branch. */
export const restoreWorktree = command(v.string(), async (workspaceId) => {
	try {
		await restoreMissingWorktree(workspaceId);
	} catch (cause) {
		if (isHttpError(cause)) throw cause;
		error(
			502,
			`Could not restore the worktree: ${cause instanceof Error ? cause.message : String(cause)}`
		);
	}
});

/** Takes back a message that is waiting for the agent to finish its turn. */
export const removeQueued = command(
	v.object({
		workspaceId: v.string(),
		index: v.pipe(v.number(), v.integer(), v.minValue(0)),
		/** The message that is meant, in case the queue has moved on. */
		text: v.string(),
		images: v.optional(v.array(v.string()))
	}),
	({ workspaceId, index, text, images }) =>
		workspaces().dequeue(workspaceId, index, text, null, images)
);

/** Stops the workspace's agent, if it is working. */
/** Answers something the workspace's agent asked: one answer per question, in their order. */
export const answerQuestion = command(
	v.object({
		workspaceId: v.string(),
		question: v.string(),
		answers: v.pipe(v.array(v.pipe(v.string(), v.maxLength(10_000))), v.maxLength(20))
	}),
	({ workspaceId, question, answers }) => workspaces().answer(workspaceId, question, answers)
);

/** The person wrote in the workspace's scratchpad (FDR-021): all of its text, saved now and then. */
export const editScratchpad = command(
	v.object({
		workspaceId: v.string(),
		text: v.pipe(v.string(), v.maxLength(200_000)),
		expected: v.nullable(v.pipe(v.string(), v.maxLength(1_000_000)))
	}),
	async ({ workspaceId, text, expected }) => {
		if (workspaces().summary(workspaceId).archivedAt) error(409, 'This workspace is archived');
		try {
			return await hub().request({
				kind: 'writeScratchpad',
				...workspaces().ref(workspaceId),
				text,
				expected
			});
		} catch (cause) {
			error(409, message(cause));
		}
	}
);

export const lockWorkspace = command(
	v.object({ workspaceId: v.string(), locked: v.boolean() }),
	({ workspaceId, locked }) => workspaces().lock(workspaceId, locked)
);

export const setWorkspaceSnooze = command(
	v.object({
		workspaceId: v.string(),
		until: v.nullable(
			v.union([
				v.literal('indefinitely'),
				v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(8.64e15))
			])
		)
	}),
	({ workspaceId, until }) => workspaces().setSnooze(workspaceId, until)
);

export const stopTask = command(
	v.object({ workspaceId: v.string(), stopId: v.string() }),
	({ workspaceId, stopId }) => {
		if (!hub().stopTask(workspaceId, stopId))
			error(409, 'This background task is no longer available.');
	}
);

export const stopAgent = command(v.string(), (id) => workspaces().stop(id));

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const pastedPaths = v.pipe(v.array(v.pipe(v.string(), v.maxLength(4096))), v.maxLength(100));
export const composerPaths = command(
	v.union([
		v.object({ workspaceId: v.string(), paths: pastedPaths }),
		v.object({ repoId: v.string(), paths: pastedPaths })
	]),
	(scope) =>
		hub().request({
			kind: 'composerPaths',
			paths: scope.paths,
			...('workspaceId' in scope
				? workspaces().ref(scope.workspaceId)
				: { repoPath: repos().get(scope.repoId).path })
		})
);
// A worktree can change between keystrokes. Each search needs a fresh daemon response.
export const findFiles = command(
	v.union([
		v.object({ workspaceId: v.string(), query: v.string() }),
		v.object({ repoId: v.string(), query: v.string() })
	]),
	(scope) =>
		hub().request(
			{
				kind: 'findFiles',
				query: scope.query,
				...('workspaceId' in scope
					? workspaces().ref(scope.workspaceId)
					: { repoPath: repos().get(scope.repoId).path })
			},
			FILE_SEARCH_TIMEOUT_MS
		)
);

/**
 * The branches a new worktree in a repository may start from, the most recently committed to
 * first, and the one it starts from unless another is chosen. Asked when someone looks.
 */
export const listBranches = command(v.string(), (repoId) => branchesOf(repos().get(repoId).path));

/**
 * The repository's agents (FDR-026) a new workspace off `base` may be started as: those of
 * the file on that branch. None while no daemon can say.
 */
export const listPresets = command(
	v.object({ repoId: v.string(), base: v.optional(v.string()) }),
	({ repoId, base }) =>
		hub()
			.request({ kind: 'presets', repoPath: repos().get(repoId).path, ...(base && { base }) })
			.catch(() => ({ presets: [], problem: null }))
);

/** Measures a workspace's work against another branch (`null`: the repository's main one). */
export const setBase = command(
	v.object({ workspaceId: v.string(), base: v.nullable(v.pipe(v.string(), v.minLength(1))) }),
	({ workspaceId, base }) => changeBase(workspaceId, base)
);

/** Both versions of a changed file, for the diff viewer. */
export const getDiff = query(
	v.object({
		workspaceId: v.string(),
		path: v.string(),
		scope: v.optional(v.picklist(['uncommitted', 'unpushed']))
	}),
	async ({ workspaceId, path, scope }): Promise<FileVersions> => {
		try {
			const ref = workspaces().ref(workspaceId);
			if (scope === 'unpushed') {
				// Read the same two Git objects the daemon counted. The browser only supplies a path.
				const files = standings().state(ref.worktreeId)?.changes?.outgoing?.files;
				const blobs = files?.find((file) => file.path === path)?.blobs;
				if (!blobs) return { unavailable: 'This file has no unpushed changes.' };
				return (
					(await hub().request({ kind: 'turnFile', repoPath: ref.repoPath, blobs })) ?? {
						unavailable: 'This file is binary, too large or no longer available.'
					}
				);
			}
			return await hub().request({
				kind: 'diff',
				path,
				uncommitted: scope === 'uncommitted',
				...ref
			});
		} catch (error) {
			return { unavailable: `Could not load the file: ${message(error)}` };
		}
	}
);

/** The browser names a saved turn and file. Only the forge chooses which Git objects to read. */
export const getTurnFile = query(
	v.object({
		workspaceId: v.string(),
		turn: v.pipe(v.number(), v.integer(), v.minValue(1)),
		path: v.string()
	}),
	async ({ workspaceId, turn, path }) => {
		try {
			const blobs = await workspaces().turnBlobs(workspaceId, turn, path);
			if (!blobs) return null;
			const { repoPath } = workspaces().ref(workspaceId);
			return await hub().request({ kind: 'turnFile', repoPath, blobs });
		} catch {
			return null;
		}
	}
);

/** What a conversation leaves out of a tool call or a turn (ADR-022), once someone opens it. */
export const getDetails = query(
	v.object({
		input: v.optional(v.pipe(v.number(), v.integer())),
		output: v.optional(v.pipe(v.number(), v.integer())),
		diff: v.optional(v.pipe(v.number(), v.integer()))
	}),
	(source) => workspaces().details(source) ?? error(404, 'This is no longer available.')
);

export const getSource = query(
	v.object({ workspaceId: v.string(), path: v.string() }),
	async ({ workspaceId, path }) => {
		try {
			const content = await hub().request({
				kind: 'source',
				path,
				...workspaces().ref(workspaceId)
			});
			if (content !== null) return { content };
			return { unavailable: 'This file is missing or cannot be displayed.' };
		} catch (error) {
			return { unavailable: `Could not load the file: ${message(error)}` };
		}
	}
);

/** Which of these paths, named in a conversation, are files in the workspace's worktree, and which directories. */
export const findPaths = command(
	v.object({ workspaceId: v.string(), paths: v.pipe(v.array(v.string()), v.maxLength(100)) }),
	({ workspaceId, paths }) =>
		hub().request({ kind: 'paths', paths, ...workspaces().ref(workspaceId) })
);

/** Opens a directory in the workspace's worktree in the file manager (Finder). */
export const openFolder = command(
	v.object({ workspaceId: v.string(), path: v.string() }),
	({ workspaceId, path }) =>
		hub().request({ kind: 'openFolder', path, ...workspaces().ref(workspaceId) })
);

/** Opens an HTML file in the workspace's worktree in the browser of the daemon's machine. */
export const openPage = command(
	v.object({ workspaceId: v.string(), path: v.string(), fragment: v.optional(v.string()) }),
	({ workspaceId, path, fragment }) =>
		hub().request({ kind: 'openPage', path, fragment, ...workspaces().ref(workspaceId) })
);

/** Opens a document or media file in the workspace's worktree in the default app of the daemon's machine. */
export const openFile = command(
	v.object({ workspaceId: v.string(), path: v.string() }),
	({ workspaceId, path }) =>
		hub().request({ kind: 'openFile', path, ...workspaces().ref(workspaceId) })
);

/** Shows a worktree file or directory, or a picture or sound the workspace's agent referred to in the file manager (Finder). */
export const revealFile = command(
	v.object({ workspaceId: v.string(), path: v.string() }),
	({ workspaceId, path }) =>
		hub().request({ kind: 'reveal', path, ...workspaces().ref(workspaceId) })
);

const dimension = v.pipe(v.number(), v.integer(), v.minValue(2), v.maxValue(500));
const size = { cols: dimension, rows: dimension };
/** One of a workspace's terminals; the browser that opens a terminal names it. */
const terminal = {
	workspaceId: v.string(),
	terminal: v.pipe(v.string(), v.regex(/^[\w-]{1,40}$/))
};

/** Starts a terminal's shell. Only ever called because a person asked for a terminal. */
export const startTerminal = command(
	v.object({ ...terminal, ...size, initialCommand: v.optional(v.string()) }),
	({ cols, rows, initialCommand, ...at }) => {
		// a job's terminal runs a command of the repository's: that takes `startJobs`
		if (at.terminal.startsWith(JOB_TERMINAL)) error(400, 'That name is for a job');
		if (initialCommand !== undefined && !runsAsShown(initialCommand))
			error(400, 'That command holds characters that are not shown');
		terminals().start(at, { cols, rows, initialCommand });
	}
);

export const terminalInput = command(
	v.object({ ...terminal, data: v.string() }),
	({ data, ...at }) => terminals().input(at, data)
);

export const terminalResize = command(v.object({ ...terminal, ...size }), ({ cols, rows, ...at }) =>
	terminals().resize(at, { cols, rows })
);

export const closeTerminal = command(v.object(terminal), (at) => terminals().close(at));
