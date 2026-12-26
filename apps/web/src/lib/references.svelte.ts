import { threadTitle, provideReferences, type Reference } from '@geordi/ui/references';
import { matching, type Completion } from '@geordi/ui/completions';
import { follow } from './live.svelte.ts';
import type { Navigation } from './server/views.ts';
import { findReferences } from '../routes/repos.remote';

export const memberHref = (id: string, member: string) =>
	'/workspaces/' + encodeURIComponent(id) + '?agent=' + encodeURIComponent(member);

export function workspaceReferences(
	repo: () => string | undefined,
	team?: () => {
		id: string;
		members: { id: string; name: string; archived?: boolean }[];
		pulls: Reference[];
		commands?: Completion[];
	}
) {
	const navigation = follow<Navigation>('navigation');
	return provideReferences({
		local(prefix, query) {
			const current = team?.();
			if (prefix === '$') {
				const nav = navigation.current;
				return matching(
					(nav?.workspaces ?? []).map((w) => ({
						text: '$' + w.title,
						description: nav?.repos.find((r) => r.id === w.repoId)?.name,
						href: '/workspaces/' + encodeURIComponent(w.id)
					})),
					query
				).slice(0, 12);
			}
			if (!current) return [];
			if (prefix === '#')
				return current.pulls
					.filter(
						(p) =>
							p.text.includes('#' + query) ||
							p.description?.toLowerCase().includes(query.toLowerCase())
					)
					.slice(0, 12);
			if (prefix === '@')
				return matching(
					current.members
						.filter((m) => !m.archived)
						.map((m) => ({
							text: '@' + m.name,
							href: memberHref(current.id, m.id)
						})),
					query
				);
			return matching(current.commands ?? [], query).map((command) => ({
				...command,
				href:
					'/workspaces/' +
					encodeURIComponent(current.id) +
					'?skill=' +
					encodeURIComponent(command.text.slice(1))
			}));
		},
		async search(text) {
			const id = repo();
			if (!id || text.length > 200) return [];
			const items = await findReferences({ id, text });
			return items.map((item) => ({
				text: '#' + item.number,
				title: threadTitle(item.kind, item.state, item.title),
				description: (item.kind === 'pull' ? 'PR' : 'Issue') + ' · ' + item.title,
				href: item.url
			}));
		}
	});
}
