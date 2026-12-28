import { getContext, setContext } from 'svelte';
import { threadTitle, type PullTitle } from '@geordi/ui/references';
import { teamPullKey } from './review.ts';

/**
 * Which workspace a branch or pull request named in agent output belongs to, so that
 * `renderMarkdown` can link to it. Only workspaces that are listed (not archived) are found.
 */
export type WorkspaceLinks = {
	/** The workspace on a branch, written as code (`geordi/fix-login`). */
	branch(name: string): string | undefined;
	/** The workspace whose pull request is at this address. */
	pull(url: string): string | undefined;
	/** The workspace whose pull request has this number (`#42`), in the repository on screen. */
	number(number: string): string | undefined;
};

type Listed = {
	id: string;
	repoId: string;
	branch: string | null;
	pull: { number: string; url: string | null } | null;
};

/** A pull request's address without what may follow it: a tab (`/files`), an anchor. */
const pullAddress = (url: string) =>
	url
		.replace(/[?#].*$/, '')
		.replace(/\/+$/, '')
		.replace(/\/(files|commits|checks|changes|diffs)$/, '');

export type ReferencePull = {
	repoId: string;
	number: string;
	url?: string | null;
	state: string;
	title: string;
};

/** Index both forms of the same link. A forge URL may arrive after insertion. */
export function pullTitlesFor(pulls: readonly ReferencePull[], fallback?: PullTitle): PullTitle {
	const titles = new Map<string, string>();
	for (const { repoId, number, url, state, title } of pulls) {
		if (state === 'unknown') continue;
		const label = threadTitle('pull', state, title);
		titles.set('/repos/' + encodeURIComponent(repoId) + '/pulls/' + number, label);
		if (url) titles.set(pullAddress(url), label);
	}
	return (href) => titles.get(pullAddress(href)) ?? fallback?.(href);
}

/** Work in the open team chat takes precedence over links to other workspaces. */
export type WorkPull = {
	key: string;
	label: string;
	href: string;
	title?: string;
	description?: string;
};
export function workLinks(pulls: WorkPull[], open: (key: string) => void) {
	const byKey = new Map(pulls.map((p) => [p.key, p]));
	const byUrl = new Map(pulls.map((p) => [pullAddress(p.href), p]));
	return {
		pull: (href: string) => byUrl.get(pullAddress(href)),
		number: (number: string, repoId?: string) => byKey.get(teamPullKey(number, repoId)),
		open
	};
}
export type WorkLinks = ReturnType<typeof workLinks>;
const WORK = Symbol('work links');
type ReadWork = () => { links?: WorkLinks; repoId?: string };
export const setWorkLinks = (read: ReadWork) => setContext(WORK, read);
export const workLinksContext = () => getContext<ReadWork | undefined>(WORK);

/**
 * Looks up `workspaces` by branch and pull request. `here` is the workspace on screen: it is
 * never linked to itself, and its repository is where a bare `#42` and a branch name are
 * looked for first.
 */
export function workspaceLinks(
	workspaces: readonly Listed[],
	here?: string | null
): WorkspaceLinks {
	const others = workspaces.filter((workspace) => workspace.id !== here);
	const repoId = workspaces.find((workspace) => workspace.id === here)?.repoId;
	const local = others.filter((workspace) => repoId && workspace.repoId === repoId);
	return {
		branch(name) {
			const named = (list: Listed[]) => list.filter((workspace) => workspace.branch === name);
			const found = named(local);
			if (found.length) return found[0].id;
			// elsewhere, only where it can only mean one
			const anywhere = named(others);
			return anywhere.length === 1 ? anywhere[0].id : undefined;
		},
		pull(url) {
			const address = pullAddress(url);
			return others.find(
				(workspace) => workspace.pull?.url && pullAddress(workspace.pull.url) === address
			)?.id;
		},
		number(number) {
			return local.find((workspace) => workspace.pull?.number === number)?.id;
		}
	};
}

/** Whether an issue or pull request of this number can have a page here (FDR-013). */
export const isThreadNumber = (number: string) => /^\d{1,10}$/.test(number);

/**
 * The listed workspaces that work on an item of a repository: the one whose pull request it
 * is, or all that an issue is linked to, also from another repository (FDR-031).
 */
export function workspacesOn<
	W extends Pick<Listed, 'repoId'> & {
		pull: { number: string } | null;
		issues?: { repoId: string; number: string }[];
	}
>(workspaces: readonly W[], repoId: string, { kind, number }: { kind: string; number: string }) {
	if (kind !== 'pull')
		return workspaces.filter((workspace) =>
			workspace.issues?.some((issue) => issue.repoId === repoId && issue.number === number)
		);
	const own = workspaces.find(
		(workspace) => workspace.repoId === repoId && workspace.pull?.number === number
	);
	return own ? [own] : [];
}

const KEY = Symbol('workspace links');

/** For everything below: a getter, read when markdown is rendered. */
export const setWorkspaceLinks = (links: () => WorkspaceLinks | undefined) =>
	setContext(KEY, links);

/** Called while a component is set up; the getter it returns, whenever. */
export const workspaceLinksContext = () =>
	getContext<(() => WorkspaceLinks | undefined) | undefined>(KEY);
