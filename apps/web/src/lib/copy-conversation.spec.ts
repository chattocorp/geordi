import { describe, it, expect } from 'vitest';
import { conversationLabel, validPills } from '@geordi/ui/pills';
import type { TranscriptItem } from './server/workspace-projection.ts';
import { copyText } from './copy-conversation.ts';

const at = '2026-12-15T12:00:00Z';
const base = { title: 'Parser', speaker: 'Codex' };
describe('Copy conversation', () => {
	it('copies the exchange in order, preserving code and excluding progress, tools and image identifiers', () => {
		const markdown = copyText({
			...base,
			transcript: [
				{ kind: 'user', text: 'Fix the parser.', images: ['private-id'], at },
				{ kind: 'text', text: 'Looking', at },
				{
					kind: 'tool',
					id: '1',
					name: 'Read',
					input: 'hidden',
					output: 'hidden',
					isError: false,
					at
				},
				{
					kind: 'question',
					id: 'q',
					questions: [{ question: 'Which version?', multiSelect: false, options: [] }],
					answers: ['v2'],
					open: false,
					at
				},
				{ kind: 'text', text: 'Testing', at },
				{ kind: 'user', text: 'Include tests.', at },
				{ kind: 'text', text: 'Done.\n\n```sh\npnpm test\n```', at },
				{ kind: 'turn', at }
			]
		});
		expect(markdown).toBe(
			[
				'# Parser',
				'*Geordi conversation · 5 messages*',
				'## You',
				'Fix the parser.',
				'*[Image attached]*',
				'## Codex',
				'Which version?',
				'## You',
				'v2',
				'## You',
				'Include tests.',
				'## Codex',
				'Done.\n\n```sh\npnpm test\n```'
			].join('\n\n')
		);
	});
	it('keeps long messages and earlier turns even while the next reply is streaming', () => {
		const text = 'a'.repeat(50000);
		const transcript: TranscriptItem[] = [];
		for (let i = 0; i < 80; i++)
			transcript.push(
				{ kind: 'user', text: String(i), at },
				{ kind: 'text', text: i === 0 ? text : 'OK', at },
				{ kind: 'turn', at }
			);
		transcript.push({ kind: 'user', text: 'Continue', at }, { kind: 'text', text: 'Partial', at });
		const markdown = copyText({ ...base, transcript, running: true })!;
		expect(markdown).toContain(text);
		expect(markdown.endsWith('## You\n\nContinue')).toBe(true);
		expect(conversationLabel(markdown)).toEqual({ title: 'Parser', count: '161 messages' });
		expect(
			validPills([{ kind: 'conversation', from: 0, to: markdown.length }], markdown.length)
		).toBe(true);
	});
	it('distinguishes a sender from the user and leaves an empty conversation alone', () => {
		expect(copyText({ ...base, transcript: [] })).toBeNull();
		const markdown = copyText({
			...base,
			senders: { a: 'Planner' },
			transcript: [
				{ kind: 'user', text: 'Review', from: 'a', at },
				{ kind: 'text', text: 'Checking', at },
				{ kind: 'error', error: 'Stopped', at },
				{ kind: 'turn', at }
			]
		})!;
		expect(markdown.endsWith('## Planner\n\nReview')).toBe(true);
		expect(conversationLabel(markdown)?.count).toBe('1 message');
		expect(conversationLabel('# Parser\n\n## You\n\nReview')).toBeUndefined();
	});
	it('keeps both sides of a native subagent conversation', () => {
		const markdown = copyText({
			...base,
			parent: 'Lead',
			transcript: [
				{ kind: 'message', id: 'a', incoming: true, text: 'Review' },
				{ kind: 'message', id: 'b', incoming: false, text: 'Looks good' }
			]
		});
		expect(markdown).toContain('## Lead\n\nReview\n\n## Codex\n\nLooks good');
	});
});
