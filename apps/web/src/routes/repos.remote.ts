import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import {
	referenceItems,
	checkForge,
	milestoneItems,
	pullFiles,
	pullFileText,
	repositoryMilestones,
	repositoryThread
} from '@geordi/upstream';
import { problemOf } from '#lib/problem.ts';
import { hub, removeRepository, repos, repositoryHomes, repositoryLists } from '#lib/server/app.ts';
import { listRequest } from '#lib/server/repository-lists.ts';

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

/** Fetches the visible pages of a repository's Issues or Pull requests list again. */
export const refreshRepositoryList = command(listRequest, async (request) => {
	await repositoryLists().refresh(request);
});

/** An issue or pull request with its conversation, read from the repository's upstream forge. */
export const getRepositoryThread = query(
	v.object({
		id: v.string(),
		kind: v.picklist(['pull', 'issue']),
		number: v.pipe(v.string(), v.regex(/^\d{1,10}$/)),
		/** The commit a pull request is known to be at: read anew for another one. */
		head: v.optional(v.pipe(v.string(), v.maxLength(64)))
	}),
	async ({ id, kind, number, head }) => {
		try {
			const { url, problem } = await originOf(id);
			if (problem) return { problem };
			if (!url) return { problem: 'This repository has no origin remote.' };
			return await repositoryThread(url, kind, number, head);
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

const comparison = v.object({
	id: v.string(),
	number: v.pipe(v.string(), v.regex(/^\d{1,10}$/)),
	revision: v.string()
});

// Only Git objects named by the upstream file list may be read. Keep references
// bounded and fetch the actual text only for files the reader reaches.
const contexts = new Map<
	string,
	{ id: string; number: string; revision: string; path: string; blob: string }
>();

/** The files and patches for this upstream PR. The revision distinguishes cached comparisons. */
export const getPullFiles = query(comparison, async ({ id, number, revision }) => {
	try {
		return await pullFiles(await remoteOf(id), number, revision, (version, path, blob) => {
			const key = JSON.stringify([id, number, path, version]);
			contexts.delete(key);
			contexts.set(key, { id, number, revision, path, blob });
			if (contexts.size > 10000) contexts.delete(contexts.keys().next().value!);
			return key;
		});
	} catch (cause) {
		return { problem: problemOf(cause, 'Could not load the pull request changes.') };
	}
});

export const getPullContext = query(v.string(), async (key) => {
	const file = contexts.get(key);
	if (!file) return null;
	const { id, number, revision, path, blob } = file;
	try {
		const text = await hub().request({
			kind: 'turnFile',
			repoPath: repos().get(id).path,
			blobs: { old: null, new: blob }
		});
		if (text) return typeof text.new === 'string' ? text.new : null;
		return await pullFileText(await remoteOf(id), number, revision, path, blob);
	} catch {
		return null;
	}
});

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

export const findReferences = query(
	v.object({
		id: v.string(),
		text: v.pipe(v.string(), v.maxLength(200)),
		/** Only issues, or only pull requests. */
		kind: v.optional(v.picklist(['issue', 'pull']))
	}),
	async ({ id, text, kind }) => {
		const { url } = await originOf(id);
		return url ? referenceItems(url, text, kind) : [];
	}
);
