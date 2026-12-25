import { expect, it } from 'vitest';
import { wordDiff } from './word-diff.ts';

/** The diff as one line: `[-removed-]`, `{+added+}`. */
function drawn(before: string, after: string) {
	return wordDiff(before, after)
		?.parts.map(({ kind, text }) =>
			kind === 'same' ? text : kind === 'removed' ? `[-${text}-]` : `{+${text}+}`
		)
		.join('');
}

it('marks the words that changed', () => {
	expect(drawn('Invites no longer expire early.', 'Invites no longer expire too early.')).toBe(
		'Invites no longer expire {+too +}early.'
	);
	expect(drawn('Fix the crash on start.', 'Fix the hang on start.')).toBe(
		'Fix the [-crash-] {+hang+} on start.'
	);
});

it('joins changes with a single word between them', () => {
	expect(
		drawn('You can now open the old list from here.', 'You can now see the new list from here.')
	).toBe('You can now [-open the old-] {+see the new+} list from here.');
});

it('shows a rewrite as the earlier text, then the new one', () => {
	const before = 'Fix the login crash.';
	const after = 'You stay signed in when the server restarts.';
	expect(wordDiff(before, after)).toEqual({
		rewritten: true,
		parts: [
			{ kind: 'removed', text: before },
			{ kind: 'added', text: after }
		]
	});
	expect(wordDiff('', after)?.parts).toEqual([{ kind: 'added', text: after }]);
});

it('finds nothing in text that is the same or only wrapped differently', () => {
	expect(wordDiff('One two three', 'One two three')).toBeNull();
	expect(wordDiff('One two three', 'One two\nthree')).toBeNull();
});

it('gives up on long rewrites instead of comparing them to the end', () => {
	const text = (word: string) => Array.from({ length: 4000 }, (_, i) => word + i).join(' ');
	// Most words stay, so only the limit makes this a rewrite
	const kept = text('kept');
	const before = `${kept} ${text('old')}`.split(' ');
	const after = `${kept} ${text('new')}`.split(' ');
	const [from, to] = [before.slice(0, 4600).join(' '), after.slice(0, 4600).join(' ')];
	expect(wordDiff(from, to)).toEqual({
		rewritten: true,
		parts: [
			{ kind: 'removed', text: from },
			{ kind: 'added', text: to }
		]
	});
});
