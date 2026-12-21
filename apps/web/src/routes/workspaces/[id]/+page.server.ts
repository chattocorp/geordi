import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { workspaces } from '#lib/server/app.ts';
import { activityLink } from '#lib/server/activity-link.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const domain = workspaces();
	// Old links can point at a teammate's checkout rather than the chat.
	const tab = url.searchParams.get('tab');
	if (
		tab === 'changes' ||
		tab === 'pr' ||
		url.searchParams.has('changes') ||
		url.searchParams.has('work')
	) {
		const source = domain.brief(params.id);
		if (!source) redirect(307, resolve('/'));
		const root = domain.teamRoot(params.id) ?? source.worktreeId;
		if (source.archivedAt || root === params.id || domain.brief(root)?.archivedAt !== null) return;
		const path = resolve('/workspaces/[id]', { id: root });
		const search = new URLSearchParams(url.search);
		if (tab === 'changes') {
			search.delete('tab');
			search.set('changes', source.worktreeId);
		}
		if (tab === 'pr') search.set('tree', source.worktreeId);
		redirect(307, path + '?' + search);
	}
	const agent = url.searchParams.get('agent');
	const activity = url.searchParams.has('activity');
	const target = activityLink(params.id, agent, activity, (id) => {
		const w = domain.brief(id);
		const root = domain.teamRoot(id);
		return w && { root: root ?? w.worktreeId, archived: !!w.archivedAt, legacy: !root };
	});
	if (!target) redirect(307, resolve('/'));
	if (target.id === params.id && !activity && (target.agent ?? null) === agent) return;
	const path = resolve('/workspaces/[id]', { id: target.id });
	redirect(307, target.agent ? path + '?agent=' + encodeURIComponent(target.agent) : path);
};
