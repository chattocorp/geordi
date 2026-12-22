import { expect, it } from 'vitest';
import { copyTeam, copyThread, teamConversation } from './team-conversation.ts';
import { teamRoster, type Chat } from './team-work.ts';
import { threadExchanges } from '#lib/transcript.ts';

const at = '2026-12-21T11:00:00Z';
const chat: Chat = {
	members: ['Ada', 'Grace'].map((name) => ({
		id: name,
		name,
		worktreeId: name,
		title: 'Rooms',
		status: 'running',
		agent: 'codex',
		archived: false,
		lastTurn: null,
		asking: false,
		branch: 'rooms'
	})),
	work: [],
	pulls: [],
	pullDetails: {},
	posts: [
		{ seq: 1, author: null, text: 'Review', mentions: [], at },
		{
			seq: 3,
			author: 'Ada',
			text: 'Internal brief',
			summary: 'Check permissions',
			mentions: ['Grace'],
			at
		},
		{ seq: 4, author: 'Grace', text: 'Checked', mentions: [], images: ['secret'], at },
		{ seq: 5, author: 'Ada', text: 'Done', mentions: [], at }
	]
};
const roster = teamRoster(chat);
it('exports the public timeline once, including summaries and completed replies', () => {
	expect(
		copyTeam(
			'Rooms',
			'Ada',
			[
				{ kind: 'user', text: 'Review', teamPost: 1, teamSeq: 2, at },
				{ kind: 'text', text: 'Done', teamSeq: 6, at },
				{ kind: 'turn', agent: 'codex', teamSeq: 7, at },
				{ kind: 'text', text: 'Still working', teamSeq: 8, at }
			],
			chat,
			roster
		)
	).toBe(
		[
			'# Rooms',
			'*Geordi conversation · 4 messages*',
			'## You',
			'Review',
			'## Ada → Grace',
			'Check permissions',
			'## Grace',
			'Checked',
			'*[Image attached]*',
			'## Ada',
			'Done'
		].join('\n\n')
	);
});
it('keeps a thread report once, without promoting earlier progress to a final reply', () => {
	const exchanges = threadExchanges(
		[
			{ kind: 'user', teamInput: 10, text: 'Envelope', at },
			{ kind: 'text', text: 'Working', at },
			{ kind: 'text', text: 'Checked', at },
			{ kind: 'turn', at },
			{ kind: 'user', teamInput: 15, threadInput: 10, text: 'Also guests?', at },
			{ kind: 'text', text: 'Checking', at }
		],
		10,
		'Checked'
	);
	expect(copyThread('Grace', roster, chat.posts[1], exchanges, [chat.posts[2]])).toBe(
		[
			'# Thread · Grace',
			'*Geordi conversation · 3 messages*',
			'## Ada',
			'Internal brief',
			'## Grace',
			'Checked',
			'*[Image attached]*',
			'## You',
			'Also guests?'
		].join('\n\n')
	);
});

it('keeps the answer before a hidden report apart from the one after it', () => {
	const { blocks } = teamConversation(
		'Ada',
		[
			{ kind: 'text', text: 'Which name should we show?', teamSeq: 2, at },
			{ kind: 'turn', teamSeq: 3, at },
			{ kind: 'user', text: 'Checked', from: 'Grace', teamPost: 4, teamSeq: 5, at },
			{ kind: 'text', text: 'The review passed.', teamSeq: 6, at },
			{ kind: 'turn', teamSeq: 7, at }
		],
		{
			...chat,
			posts: [{ seq: 4, author: 'Grace', text: 'Checked', mentions: ['Ada'], at }],
			threads: [
				{ post: 1, input: 1, session: 'Grace', tools: 0, updates: 0, subagents: 0, replies: [4] }
			]
		}
	);
	expect(blocks).toEqual([
		{
			kind: 'agent',
			parts: [{ kind: 'text', text: 'Which name should we show?' }],
			endedAt: at
		},
		{ kind: 'agent', parts: [{ kind: 'text', text: 'The review passed.' }], endedAt: at }
	]);
});

it('shows an answer once when its turn was cut off between the post and the answer', () => {
	const { blocks } = teamConversation(
		'Ada',
		[
			{ kind: 'text', text: 'Checking', teamSeq: 1, at },
			{ kind: 'turn', carriedOn: true, teamSeq: 3, at },
			{ kind: 'note', text: 'Interrupted, carried on', teamSeq: 3, at },
			{ kind: 'text', text: 'Done', teamSeq: 4, at },
			{ kind: 'turn', teamSeq: 5, at }
		],
		{
			...chat,
			posts: [{ seq: 2, author: 'Ada', text: 'Done', mentions: [], at }],
			handoffs: [],
			threads: []
		}
	);
	expect(blocks.filter((block) => block.kind === 'insert')).toEqual([]);
});
