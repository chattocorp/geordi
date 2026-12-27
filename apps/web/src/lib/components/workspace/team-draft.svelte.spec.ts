import { expect, it } from 'vitest';
import { dropComments } from '#lib/review-draft.svelte.ts';
import { createTeamDraft, type TeamDraft } from './team-draft.svelte.ts';
import { checkout, type Chat, type Member } from './team-work.ts';
import type { DiffScope } from './DiffWindow.svelte';

it.each(['uncommitted', 'unpushed'] as const)(
	'keeps classic comments on the %s comparison',
	(part) => {
		const id = crypto.randomUUID();
		const owner: Member = {
			id,
			name: 'Ada',
			worktreeId: id,
			title: 'Rooms',
			status: 'idle',
			agent: 'codex',
			archived: false,
			lastTurn: null,
			asking: false,
			branch: 'rooms'
		};
		const item = checkout(owner, owner.title);
		const chat: Chat = {
			legacy: true,
			members: [owner],
			posts: [],
			pullDetails: {},
			pulls: [],
			work: [item]
		};
		let scope = $state<DiffScope | undefined>(part);
		let draft!: TeamDraft;
		const stop = $effect.root(() => {
			draft = createTeamDraft(
				id,
				() => chat,
				() => ({ item, scope }),
				() => true,
				() => {}
			);
		});
		try {
			draft.discussion.add({
				path: 'rooms.ts',
				range: { start: 3, end: 3 },
				quote: '+rooms',
				body: 'Check this'
			});
			expect(draft.discussion.comments).toHaveLength(1);
			const key = 'geordi:review:' + id;
			window.dispatchEvent(new StorageEvent('storage', { key }));
			scope = undefined;
			expect(draft.discussion.comments).toHaveLength(0);
			scope = part;
			expect(draft.discussion.comments).toMatchObject([{ body: 'Check this' }]);
		} finally {
			dropComments(
				id,
				draft.comments.map((c) => c.id)
			);
			stop();
		}
	}
);
