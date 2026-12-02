import { describe, expect, it } from 'vitest';
import { MAX_TEXT, PAGE_CHARS, pageOf, turnsOf, type Turn } from './turns.ts';
import type { TranscriptItem } from './workspace-projection.ts';

const at = '2026-11-22T00:00:00.000Z';

describe('turnsOf', () => {
	it('keeps the message and the last reply of each turn', () => {
		const transcript: TranscriptItem[] = [
			{ kind: 'user', text: 'Fix it', at, from: 'parent' },
			{ kind: 'text', text: 'Let me look', at },
			{ kind: 'tool', id: 't', name: 'Read', input: '', output: '', isError: false, at },
			{ kind: 'text', text: 'Fixed', at },
			{ kind: 'turn', at },
			{ kind: 'user', text: 'Push it', at },
			{ kind: 'error', error: 'Stopped', at },
			{ kind: 'turn', at }
		];
		expect(turnsOf(transcript)).toEqual([
			{ at, message: 'Fix it', from: 'parent', reply: 'Fixed', error: null },
			{ at, message: 'Push it', reply: '', error: 'Stopped' }
		]);
	});

	it('gives a turn the agent began itself no message', () => {
		const transcript: TranscriptItem[] = [
			{ kind: 'user', text: 'Run the tests in the background', at },
			{ kind: 'text', text: 'Started', at },
			{ kind: 'turn', at },
			{ kind: 'text', text: 'They passed', at },
			{ kind: 'turn', at }
		];
		expect(turnsOf(transcript).map((t) => [t.message, t.reply])).toEqual([
			['Run the tests in the background', 'Started'],
			[null, 'They passed']
		]);
	});
});

describe('turnsOf with summaries', () => {
	it('gives each turn what its agent summed it up as, also when said after it ended', () => {
		const transcript: TranscriptItem[] = [
			{ kind: 'user', text: 'Fix it', at },
			{ kind: 'summary', summary: 'Fixed it', attention: 'review', at },
			{ kind: 'text', text: 'Fixed', at },
			{ kind: 'turn', at },
			{ kind: 'user', text: 'Push it', at },
			{ kind: 'text', text: 'Pushed', at },
			{ kind: 'turn', at },
			{ kind: 'summary', summary: 'Pushed it', attention: 'none', at }
		];
		expect(turnsOf(transcript).map((t) => [t.summary, t.attention])).toEqual([
			['Fixed it', 'review'],
			['Pushed it', 'none']
		]);
	});
});

describe('turnsOf, whole', () => {
	it('keeps all the agent said in a turn with it, and its last words as its reply', () => {
		const transcript: TranscriptItem[] = [
			{ kind: 'user', text: 'Fix it', at },
			{ kind: 'text', text: 'The fix', at },
			{ kind: 'tool', id: 't', name: 'summarize_turn', input: '', output: '', isError: false, at },
			{ kind: 'text', text: 'Saved.', at },
			{ kind: 'turn', at }
		];
		const [whole] = turnsOf(transcript, { whole: true });
		expect(whole.reply).toBe('Saved.');
		expect(whole.items?.flatMap((item) => (item.kind === 'text' ? [item.text] : []))).toEqual([
			'The fix',
			'Saved.'
		]);
		expect(turnsOf(transcript)[0].reply).toBe('Saved.');
	});
});

describe('turnsOf, with items', () => {
	it('keeps what the agent did in each turn, in order, for the outline', () => {
		const tool = (id: string) =>
			({ kind: 'tool', id, name: 'Read', input: '', output: '', isError: false, at }) as const;
		const transcript: TranscriptItem[] = [
			{ kind: 'user', text: 'Look', at },
			{ kind: 'text', text: 'Reading', at },
			tool('a'),
			{ kind: 'text', text: 'Found it', at },
			{ kind: 'turn', at },
			tool('b'),
			{ kind: 'turn', at }
		];
		const [first, second] = turnsOf(transcript, { whole: true });
		expect(first.items?.map((item) => item.kind)).toEqual(['text', 'tool', 'text']);
		// a turn the agent began by itself, with nothing said: still a turn of its own
		expect(second).toMatchObject({ message: null, items: [{ kind: 'tool', id: 'b' }] });
		expect(turnsOf(transcript)[0].items).toBeUndefined();
	});
});

describe('turnsOf, steering', () => {
	it('keeps what was said to the agent at work in its turn, and says when a turn ended', () => {
		const transcript: TranscriptItem[] = [
			{ kind: 'user', text: 'Fix it', at: '1' },
			{ kind: 'text', text: 'Looking', at: '2' },
			{ kind: 'user', text: 'Mind the tests', at: '3' },
			{ kind: 'summary', summary: 'Fixed it', attention: 'none', at: '4' },
			{ kind: 'turn', at: '5' },
			{ kind: 'user', text: 'Push it', at: '6' }
		];
		const [fixed, push] = turnsOf(transcript, { whole: true });
		expect(fixed).toMatchObject({ message: 'Fix it', summary: 'Fixed it', ended: true });
		expect(fixed.items?.map((item) => item.kind)).toEqual(['text', 'user']);
		// one not yet answered at all is a turn of its own, and not over
		expect(push).toMatchObject({ message: 'Push it' });
		expect(push.ended).toBeUndefined();
		// also when it comes before the agent said or did anything in the turn
		const early: TranscriptItem[] = [
			{ kind: 'user', text: 'Fix it', at: '1' },
			{ kind: 'user', text: 'Mind the tests', at: '2' },
			{ kind: 'text', text: 'Fixed', at: '3' },
			{ kind: 'turn', at: '4' }
		];
		expect(turnsOf(early, { whole: true }).map((turn) => turn.message)).toEqual(['Fix it']);
		// in a turn the agent began itself (its start is before the message), the message steered it
		const woken: TranscriptItem[] = [
			{ kind: 'user', text: 'Run it in the background', at: '1' },
			{ kind: 'turn', at: '2', startedAt: '1' },
			{ kind: 'user', text: 'Also check the logs', at: '4' },
			{ kind: 'text', text: 'It finished', at: '5' },
			{ kind: 'turn', at: '6', startedAt: '3' }
		];
		const [asked, began] = turnsOf(woken, { whole: true });
		expect(asked).toMatchObject({ message: 'Run it in the background', at: '1' });
		expect(began).toMatchObject({ message: null, at: '3' });
		expect(began.items?.map((item) => item.kind)).toEqual(['user', 'text']);
		// for agents reading a workspace, every message still begins a turn
		expect(turnsOf(transcript).map((turn) => turn.message)).toEqual([
			'Fix it',
			'Mind the tests',
			'Push it'
		]);
	});
});

describe('pageOf', () => {
	const turn = (reply: string): Turn => ({ at, message: 'Go', reply, error: null });

	it('pages back from the newest turn', () => {
		const turns = Array.from({ length: 60 }, (_, i) => turn(String(i)));
		const latest = pageOf(turns);
		expect(latest.turns).toHaveLength(50);
		expect(latest.turns.at(-1)?.reply).toBe('59');
		expect(latest.before).toBe(10);
		expect(pageOf(turns, latest.before!)).toMatchObject({ before: null, turns: { length: 10 } });
	});

	it('stays within its size, but always gives one turn', () => {
		const turns = Array.from({ length: 10 }, () => turn('x'.repeat(MAX_TEXT)));
		const page = pageOf(turns);
		expect(page.turns.length).toBeLessThan(10);
		expect(JSON.stringify(page.turns).length).toBeLessThanOrEqual(PAGE_CHARS);

		const huge = pageOf([turn('y'.repeat(PAGE_CHARS * 2) + 'the end')]);
		expect(huge.turns).toHaveLength(1);
		expect(huge.turns[0].reply).toMatch(/^\(\d+ earlier characters left out\) …y+the end$/);
		expect(huge.turns[0].reply.length).toBeLessThan(MAX_TEXT + 100);
	});
});
