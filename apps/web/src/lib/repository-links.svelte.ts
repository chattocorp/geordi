import { resolve } from '$app/paths';
import type { RepositoryItem, RepositoryMilestone } from '@geordi/upstream';
import { follow } from '#lib/live.svelte.ts';
import type { Navigation } from '#lib/server/views.ts';
import { workspacesOn } from '#lib/workspace-links.ts';

/**
 * Where what a repository's pages list leads (FDR-013): its workspaces (from the navigation
 * view), the workspaces that work on an item, an item's and a milestone's page here,
 * and starting a workspace on an issue. Call it while a component is set up.
 */
export function repositoryLinks(repoId: () => string) {
	const nav = follow<Navigation>('navigation');
	const workspaces = $derived(
		(nav.current?.workspaces ?? [])
			.filter((workspace) => workspace.repoId === repoId())
			.map((workspace) => ({
				id: workspace.id,
				title: workspace.title,
				href: resolve('/workspaces/[id]', { id: workspace.id }),
				working: workspace.working,
				standing: workspace.standing,
				snoozedUntil: workspace.snoozedUntil
			}))
	);
	/** The workspace whose pull request an item is, or those an issue is linked to (FDR-031). */
	const workspacesOf = (item: Pick<RepositoryItem, 'kind' | 'number'>) =>
		workspacesOn(nav.current?.workspaces ?? [], repoId(), item).map(({ id, title }) => ({
			id,
			title,
			href: resolve('/workspaces/[id]', { id })
		}));
	return {
		get workspaces() {
			return workspaces;
		},
		workspacesOf,
		workspaceOf: (item: Pick<RepositoryItem, 'kind' | 'number'>) => workspacesOf(item)[0]?.href,
		/** Each item opens on a page of its own here, not on the forge. */
		hrefOf: (item: Pick<RepositoryItem, 'kind' | 'number'>) =>
			resolve('/repos/[id]/[kind=thread]/[number]', {
				id: repoId(),
				kind: item.kind === 'pull' ? 'pulls' : 'issues',
				number: item.number
			}),
		milestoneHref: (milestone: Pick<RepositoryMilestone, 'id'>) =>
			resolve('/repos/[id]/milestones/[milestone]', { id: repoId(), milestone: milestone.id }),
		startFrom: (issue: Pick<RepositoryItem, 'url' | 'title'>) =>
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a link, made once: nothing to react to
			`${resolve('/')}?${new URLSearchParams({ repo: repoId(), issue: issue.url, title: issue.title })}`
	};
}
