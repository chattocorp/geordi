import { describe, expect, it } from 'vitest';
import { threadExchanges, toBlocks } from './transcript.ts';

const at = '2026-01-01T00:00:00Z';
const tool = (id: string) => ({
	kind: 'tool' as const,
	id,
	name: 'Bash',
	input: '',
	output: '',
	isError: false,
	at
});

describe('toBlocks', () => {
	it('shows the outcome of a report only when it matches the workspace that sent it', () => {
		const text = 'Your agent “Review” (child) stopped: Build failed.\n\nThe log is attached.';
		const message = { kind: 'user' as const, text, at };
		expect(
			toBlocks([{ ...message, from: 'child' }, { ...message, from: 'peer' }, message])
		).toEqual([
			{
				kind: 'user',
				from: 'child',
				senderName: 'Review',
				report: 'stopped',
				text: 'Build failed.\n\nThe log is attached.'
			},
			{ kind: 'user', from: 'peer', text },
			{ kind: 'user', text }
		]);
	});

	it('heads a report with the teammate it names, not with the title of its session', () => {
		const text = 'Your agent “Linus” (child) stopped: Claude stopped unexpectedly';
		expect(
			toBlocks([{ kind: 'user', text, at, from: 'child', senderName: 'Fix the tests' }])
		).toMatchObject([{ senderName: 'Linus', report: 'stopped' }]);
	});

	it('gives a reply what its turn used, though a compaction follows it', () => {
		const usage = { totalTokens: 10, inputTokens: 8, outputTokens: 2 };
		expect(
			toBlocks([
				{ kind: 'text', text: 'Done.', at },
				{ kind: 'compaction', id: 'a', status: 'completed', at },
				{ kind: 'turn', usage, at }
			])
		).toEqual([
			{ kind: 'agent', parts: [{ kind: 'text', text: 'Done.' }], usage, endedAt: at },
			{ kind: 'note', text: 'Compacted the conversation' }
		]);
	});

	it('says compactions in passing, between what the agent said', () => {
		const compaction = { kind: 'compaction' as const, at };
		expect(
			toBlocks([
				{ kind: 'text', text: 'Before.', at },
				{ ...compaction, id: 'a', status: 'completed', tokensBefore: 183000, tokensAfter: 21000 },
				{ ...compaction, id: 'b', status: 'completed' },
				{ ...compaction, id: 'c', status: 'failed' },
				{ ...compaction, id: 'd', status: 'running' }
			])
		).toEqual([
			{ kind: 'agent', parts: [{ kind: 'text', text: 'Before.' }] },
			{ kind: 'note', text: 'Compacted the conversation, 183k → 21k tokens' },
			{ kind: 'note', text: 'Compacted the conversation' },
			{ kind: 'note', text: 'Could not compact the conversation' },
			{ kind: 'note', text: 'Compacting the conversation', working: true }
		]);
	});

	it('groups agent output into turns and merges consecutive tool calls', () => {
		const blocks = toBlocks([
			{ kind: 'user', text: 'Do it', at },
			{ kind: 'text', text: 'On it.', at },
			tool('a'),
			tool('b'),
			{ kind: 'text', text: 'Done.', at },
			{ kind: 'user', text: 'Again', at },
			{ kind: 'error', error: 'Stopped', at }
		]);

		expect(blocks).toEqual([
			{ kind: 'user', text: 'Do it' },
			{
				kind: 'agent',
				parts: [
					{ kind: 'text', text: 'On it.' },
					{ kind: 'tools', tools: [tool('a'), tool('b')] },
					{ kind: 'text', text: 'Done.' }
				]
			},
			{ kind: 'user', text: 'Again' },
			{ kind: 'agent', parts: [{ kind: 'error', error: 'Stopped' }] }
		]);
	});

	it('keeps what is said in passing apart from what either side said', () => {
		const blocks = toBlocks([
			{ kind: 'user', text: 'Do it', at },
			{ kind: 'text', text: 'Done.', at },
			{ kind: 'note', text: 'Continued on a new branch, geordi/abc-2', at },
			{ kind: 'user', text: 'Now this', at }
		]);
		expect(blocks.map((block) => block.kind)).toEqual(['user', 'agent', 'note', 'user']);
	});

	it('ends a reply with its turn, and gives it what that turn used', () => {
		const usage = (inputTokens: number) => ({
			totalTokens: inputTokens + 10,
			inputTokens,
			outputTokens: 10
		});
		const blocks = toBlocks([
			// a turn with no reply to go with
			{ kind: 'turn', usage: usage(1), at },
			{ kind: 'user', text: 'Do it', at },
			{ kind: 'text', text: 'On it.', at },
			{ kind: 'text', text: 'Which name?', at },
			{
				kind: 'turn',
				usage: usage(5),
				startedAt: '2026-01-01T10:00:00Z',
				at: '2026-01-01T10:01:00Z'
			},
			// a turn the agent began by itself, when something in the background ended
			{ kind: 'text', text: 'The checks passed.', at },
			{
				kind: 'turn',
				usage: usage(2),
				startedAt: '2026-01-01T10:05:00Z',
				at: '2026-01-01T10:05:30Z'
			}
		]);
		expect(blocks).toEqual([
			{ kind: 'user', text: 'Do it' },
			{
				kind: 'agent',
				parts: [
					{ kind: 'text', text: 'On it.' },
					{ kind: 'text', text: 'Which name?' }
				],
				usage: usage(5),
				took: 60_000,
				endedAt: '2026-01-01T10:01:00Z'
			},
			{
				kind: 'agent',
				parts: [{ kind: 'text', text: 'The checks passed.' }],
				usage: usage(2),
				took: 30_000,
				endedAt: '2026-01-01T10:05:30Z'
			}
		]);
	});

	it('leaves the reply before it alone when a turn says nothing, but counts the turn', () => {
		const diff = { files: [{ operation: 'modify', path: 'x.ts' }], added: 1, removed: 1 };
		const later = '2026-01-01T01:00:00Z';
		const usage = { totalTokens: 10, inputTokens: 8, outputTokens: 2 };
		const answer = { kind: 'agent', parts: [{ kind: 'text', text: 'Done.' }], endedAt: at };
		expect(
			toBlocks([
				{ kind: 'text', text: 'Done.', at },
				{ kind: 'turn', at },
				{ kind: 'insert', seq: 1 },
				{ kind: 'turn', usage, startedAt: at, at: later },
				{ kind: 'turn', diff, at: later }
			])
		).toEqual([
			answer,
			{ kind: 'insert', seq: 1 },
			{ kind: 'agent', parts: [], changes: { number: 3, diff }, endedAt: later }
		]);
	});

	it('keeps a turn of only tool calls, a failed one and a running one apart', () => {
		expect(
			toBlocks([
				{ kind: 'text', text: 'Done.', at },
				// said after the answer, before its turn ended
				{ kind: 'insert', seq: 1 },
				{ kind: 'turn', at },
				tool('a'),
				{ kind: 'turn', at },
				{ kind: 'error', error: 'Stopped', at },
				{ kind: 'turn', at },
				{ kind: 'text', text: 'Looking.', at }
			])
		).toEqual([
			{ kind: 'agent', parts: [{ kind: 'text', text: 'Done.' }], endedAt: at },
			{ kind: 'insert', seq: 1 },
			{ kind: 'agent', parts: [{ kind: 'tools', tools: [tool('a')] }], endedAt: at },
			{ kind: 'agent', parts: [{ kind: 'error', error: 'Stopped' }], endedAt: at },
			{ kind: 'agent', parts: [{ kind: 'text', text: 'Looking.' }] }
		]);
	});
});

it('omits only standalone agent browser completion markers', () => {
	const marker = '::browser-complete{title="Checked browser session availability"}';
	expect(toBlocks([{ kind: 'text', text: marker, at }])).toEqual([]);
	for (const text of [`    ${marker}`, `Example: ${marker}`, '```\n' + marker + '\n```']) {
		expect(toBlocks([{ kind: 'text', text, at }])).toEqual([
			{ kind: 'agent', parts: [{ kind: 'text', text }] }
		]);
	}
	expect(toBlocks([{ kind: 'user', text: marker, at }])).toEqual([{ kind: 'user', text: marker }]);
});

it('shows only the replies to this assignment, including later messages in the same thread', () => {
	const user = (teamInput: number, threadInput?: number) => ({
		kind: 'user' as const,
		teamInput,
		threadInput,
		text: 'Check',
		at
	});
	const text = (value: string) => ({ kind: 'text' as const, text: value, at });
	const rows = threadExchanges(
		[
			user(3),
			tool('a'),
			text('The report'),
			user(4),
			text('Unrelated'),
			user(7, 3),
			text('Follow-up'),
			{ kind: 'turn', at },
			text('Background'),
			user(8, 4),
			text('Other thread'),
			user(9, 3),
			tool('b')
		],
		3,
		'The report'
	);
	expect(rows).toMatchObject([
		{ root: true, parts: [{ kind: 'tools', tools: [{ id: 'a' }] }] },
		{ root: false, request: { teamInput: 7 }, parts: [{ kind: 'text', text: 'Follow-up' }] },
		{ root: false, request: { teamInput: 9 }, parts: [{ kind: 'tools', tools: [{ id: 'b' }] }] }
	]);
});

it('counts all session turns when opening a snapshot from an assignment', () => {
	const diff = { files: [{ operation: 'modify', path: 'x.ts' }], added: 1, removed: 1 };
	const rows = threadExchanges(
		[
			{ kind: 'turn', at },
			{ kind: 'user', text: 'Task', teamInput: 2, at },
			{ kind: 'text', text: 'Done', at },
			{ kind: 'turn', diff, at },
			{ kind: 'turn', at }
		],
		2
	);
	expect(rows[0].changes).toEqual({ number: 2, diff });
});

describe('an assignment that was cut off and carried on', () => {
	const diff = (path: string) => ({ files: [{ operation: 'modify', path }], added: 1, removed: 1 });
	const start = [
		{ kind: 'turn' as const, at },
		{ kind: 'user' as const, text: 'Task', teamInput: 2, at },
		tool('edit'),
		{ kind: 'turn' as const, carriedOn: true as const, diff: diff('x.ts'), at },
		{ kind: 'note' as const, text: 'Interrupted, carried on', at },
		tool('test')
	];
	const parts = [
		{ kind: 'tools', tools: [{ id: 'edit' }] },
		{ kind: 'interruption', changes: { number: 2, diff: diff('x.ts') } },
		{ kind: 'tools', tools: [{ id: 'test' }] }
	];

	it('keeps what it changed before, when it changed nothing after', () => {
		const [exchange] = threadExchanges([...start, { kind: 'turn', at }], 2);
		expect(exchange).toMatchObject({ parts, hasFinalReply: true });
		expect(exchange.changes).toBeUndefined();
	});

	it('keeps both changes, each at its own turn', () => {
		const rows = threadExchanges(
			[
				...start,
				{ kind: 'turn', diff: diff('y.ts'), at },
				{ kind: 'user', text: 'More', teamInput: 3, threadInput: 2, at },
				{ kind: 'turn', diff: diff('z.ts'), at }
			],
			2
		);
		expect(rows).toMatchObject([
			{ parts, changes: { number: 3, diff: diff('y.ts') } },
			{ changes: { number: 4, diff: diff('z.ts') } }
		]);
	});

	it('keeps them when another message follows before the turn ends', () => {
		const [exchange] = threadExchanges([...start, { kind: 'user', text: 'Wait', at }], 2);
		expect(exchange).toMatchObject({ parts, hasFinalReply: false });
	});
});
