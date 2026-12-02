import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import {
	checkForge,
	milestoneItems,
	repositoryList,
	repositoryMilestones,
	repositoryThread
} from '@geordi/upstream';
import { problemOf } from '#lib/problem.ts';
import { hub, removeRepository, repos, repositoryHomes } from '#lib/server/app.ts';

export const registerRepo = command(v.pipe(v.string(), v.trim(), v.nonEmpty()), (path) => {
	const { id, name } = repos().register(path);
	return { id, name };
});

export const removeRepo = command(v.string(), removeRepository);

/** Where a repository's `origin` points: a local fact, which only the daemon knows. */
const originOf = (id: string) =>
	hub().request({ kind: 'origin', repoPath: repos().get(id).path }, 30_000);

export const checkRepoForge = command(v.string(), async (id) => {
	let origin;
	try {
		origin = await originOf(id);
	} catch {
		error(503, 'Could not ask the daemon');
	}
	return checkForge(origin);
});

/** A page of a repository's pull requests or issues, read from its upstream forge. */
export const getRepositoryList = query(
	v.object({
		id: v.string(),
		kind: v.picklist(['pull', 'issue']),
		filter: v.picklist(['open', 'yours', 'closed']),
		after: v.optional(v.string()),
		/** Words to look for among the closed ones, through the forge's search. */
		search: v.optional(v.pipe(v.string(), v.maxLength(200)))
	}),
	async ({ id, kind, filter, after, search }) => {
		try {
			const { url, problem } = await originOf(id);
			if (problem) return { problem };
			if (!url) return { problem: 'This repository has no origin remote.' };
			return await repositoryList(url, kind, filter, after, search);
		} catch (cause) {
			return { problem: problemOf(cause, 'Could not read this repository upstream.') };
		}
	}
);

/** An issue or pull request with its conversation, read from the repository's upstream forge. */
export const getRepositoryThread = query(
	v.object({
		id: v.string(),
		kind: v.picklist(['pull', 'issue']),
		number: v.pipe(v.string(), v.regex(/^\d{1,10}$/))
	}),
	async ({ id, kind, number }) => {
		try {
			const { url, problem } = await originOf(id);
			if (problem) return { problem };
			if (!url) return { problem: 'This repository has no origin remote.' };
			return await repositoryThread(url, kind, number);
		} catch (cause) {
			return { problem: problemOf(cause, 'Could not read this upstream.') };
		}
	}
);

/** Where a repository's `origin` points, or why there is nothing to read upstream. */
async function remoteOf(id: string) {
	const { url, problem } = await originOf(id);
	if (problem) throw new Error(problem);
	if (!url) throw new Error('This repository has no origin remote.');
	return url;
}

/** A repository's milestones, open ones first, read from its upstream forge. */
export const getRepositoryMilestones = query(v.string(), async (id) => {
	try {
		return { milestones: await repositoryMilestones(await remoteOf(id)) };
	} catch (cause) {
		return { problem: problemOf(cause, 'Could not read the milestones upstream.') };
	}
});

/** One milestone of a repository, with all its issues and pull requests. */
export const getMilestone = query(
	v.object({ id: v.string(), milestone: v.pipe(v.string(), v.maxLength(100)) }),
	async ({ id, milestone }) => {
		try {
			const remote = await remoteOf(id);
			const found = (await repositoryMilestones(remote)).find((each) => each.id === milestone);
			if (!found) return { problem: 'There is no such milestone.' };
			return { milestone: found, ...(await milestoneItems(remote, found.title)) };
		} catch (cause) {
			return { problem: problemOf(cause, 'Could not read this milestone upstream.') };
		}
	}
);

/** Looks at a repository upstream again now, for its home page. */
export const refreshRepository = command(v.string(), async (id) => {
	repos().get(id);
	await repositoryHomes().refresh(id);
});
