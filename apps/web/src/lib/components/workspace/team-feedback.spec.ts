import { expect, it } from 'vitest';
import { teamPosts, type Feedback } from './team-feedback.ts';

function comment(id: string, pull: string, recipientId: string): Feedback {
	return {
		id,
		recipientId,
		item: { number: pull, title: 'Rooms', state: 'open' },
		ref: 'PR #' + pull,
		path: 'rooms.ts',
		range: { start: 5, end: 5 },
		quote: '+' + id,
		body: 'Check ' + id
	};
}

it('groups comments only when both the recipient and the PR match', () => {
	const posts = teamPosts(
		[
			comment('names', '1', 'Linus'),
			comment('roles', '2', 'Ada'),
			{ ...comment('labels', '1', 'Linus'), path: 'labels.ts' },
			comment('permissions', '1', 'Ada')
		],
		['Linus', 'Ada'],
		'',
		false
	);
	expect(posts).toMatchObject([
		{
			mentions: ['Linus'],
			reference: { pull: '1', path: 'rooms.ts' },
			commentIds: ['names', 'labels']
		},
		{ mentions: ['Ada'], reference: { pull: '2', path: 'rooms.ts' }, commentIds: ['roles'] },
		{ mentions: ['Ada'], reference: { pull: '1', path: 'rooms.ts' }, commentIds: ['permissions'] }
	]);
	expect(posts.map((p) => p.text.match(/Check \w+/g))).toEqual([
		['Check names', 'Check labels'],
		['Check roles'],
		['Check permissions']
	]);
	expect(posts[0].text).not.toContain('+roles');
	expect(posts[1].text).not.toContain('+names');
});

it('sends an accompanying message and attachments once, without redirecting reviews', () => {
	const reviews = [comment('roles', '2', 'Ada'), comment('names', '1', 'Linus')];
	const posts = teamPosts(reviews, ['Grace'], 'Please coordinate', true);
	expect(posts).toMatchObject([
		{ text: 'Please coordinate', mentions: ['Grace'], reference: undefined, withDraft: true },
		{ mentions: ['Ada'], withDraft: false },
		{ mentions: ['Linus'], withDraft: false }
	]);
	expect(teamPosts([reviews[0]], ['Grace'], '', true)).toMatchObject([
		{ text: '', mentions: ['Grace'], withDraft: true },
		{ mentions: ['Ada'], withDraft: false }
	]);
});

it('keeps the note with a single matching review', () => {
	expect(teamPosts([comment('roles', '2', 'Ada')], ['Ada'], 'One more thing', false)).toMatchObject(
		[
			{
				mentions: ['Ada'],
				text: expect.stringMatching(/Check roles\n\nOne more thing$/),
				withDraft: true
			}
		]
	);
});

it('keeps an existing note about a different PR separate even for the same recipient', () => {
	const posts = teamPosts(
		[comment('roles', '2', 'Ada')],
		['Ada'],
		'Check names',
		false,
		{ pull: '1' },
		'PR #1'
	);
	expect(posts).toMatchObject([
		{ text: 'PR #1 · Check names', mentions: ['Ada'], reference: { pull: '1' }, withDraft: true },
		{ reference: { pull: '2', path: 'rooms.ts' }, withDraft: false }
	]);
});
