import { describe, expect, it } from 'vitest';
import { parseDiffFromFile, parsePatchFiles } from '@pierre/diffs';
import { inOrder, quote, reviewMessage, rowsOf, whereIs, type ReviewComment } from './review.ts';

const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`);
const file = (contents: string[]) => ({ name: 'a.ts', contents: contents.join('\n') + '\n' });

const before = lines(30);
const after = [...before];
after.splice(4, 2, 'new 5', 'new 6', 'new 7'); // lines 5 and 6 become three
after.splice(25, 1); // and old line 25 goes
const diff = parseDiffFromFile(file(before), file(after));

describe('rowsOf', () => {
	it('lists every line of the file, in the unified order', () => {
		const rows = rowsOf(diff);
		expect(rows.slice(3, 9)).toEqual([
			{ old: 4, new: 4, text: 'line 4' },
			{ old: 5, text: 'line 5' },
			{ old: 6, text: 'line 6' },
			{ new: 5, text: 'new 5' },
			{ new: 6, text: 'new 6' },
			{ new: 7, text: 'new 7' }
		]);
		expect(rows.find((row) => row.old === 25)).toEqual({ old: 25, text: 'line 25' });
		expect(rows.at(-1)).toEqual({ old: 30, new: 30, text: 'line 30' });
		// lines between the hunks, and after the last, are there too
		expect(rows.filter((row) => row.old && row.new)).toHaveLength(27);
	});
});

describe('quote', () => {
	it('quotes added lines', () => {
		expect(quote(diff, { start: 5, end: 6, side: 'additions' })).toBe('+new 5\n+new 6');
	});

	it('quotes a range from removed to added lines, with what is between', () => {
		expect(quote(diff, { start: 6, side: 'deletions', end: 8, endSide: 'additions' })).toBe(
			'-line 6\n+new 5\n+new 6\n+new 7\n line 7'
		);
	});

	it('quotes unchanged lines, and ranges given backwards', () => {
		expect(quote(diff, { start: 12, end: 11 })).toBe(' line 10\n line 11');
	});

	it('trims long quotes', () => {
		const added = parseDiffFromFile(file([]), file(lines(42)));
		const long = quote(added, { start: 1, end: 42 })!.split('\n');
		expect(long).toHaveLength(41);
		expect(long[0]).toBe('+line 1');
		expect(long.at(-1)).toBe('… 2 more lines');
	});

	it('finds nothing where the diff has no such line', () => {
		expect(quote(diff, { start: 99, end: 99 })).toBeUndefined();
	});

	it('uses file line numbers across the hunks of an upstream patch', () => {
		const patch = parsePatchFiles(
			'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n' +
				'@@ -22,2 +22,3 @@\n keep\n-old first\n+new first\n+extra\n' +
				'@@ -50,2 +51,2 @@\n-old second\n+new second\n keep again\n'
		)[0].files[0];
		const range = { start: 50, side: 'deletions', end: 52, endSide: 'additions' } as const;
		expect(inOrder(patch, range)).toBe(range);
		expect(quote(patch, range)).toBe('-old second\n+new second\n keep again');
		expect(quote(patch, { start: 24, end: 24 })).toBe('+extra');
		expect(quote(patch, { start: 49, end: 49 })).toBeUndefined();
	});
});

describe('inOrder', () => {
	it('keeps a range picked downwards', () => {
		const range = { start: 3, end: 7, side: 'additions' as const };
		expect(inOrder(diff, range)).toBe(range);
	});

	it('turns a range picked upwards round, sides and all', () => {
		expect(inOrder(diff, { start: 7, side: 'additions', end: 6, endSide: 'deletions' })).toEqual({
			start: 6,
			side: 'deletions',
			end: 7,
			endSide: 'additions'
		});
	});

	it('finds nothing where the diff has no such line', () => {
		expect(inOrder(diff, { start: 99, end: 1 })).toBeUndefined();
	});
});

describe('whereIs', () => {
	it('names one line, several, and removed ones', () => {
		expect(whereIs({ start: 3, end: 3 })).toBe('line 3');
		expect(whereIs({ start: 9, end: 3 })).toBe('lines 3–9');
		expect(whereIs({ start: 3, end: 3, side: 'deletions' })).toBe('removed line 3');
	});
});

describe('reviewMessage', () => {
	const comment: ReviewComment = {
		id: '1',
		path: 'src/a.ts',
		range: { start: 5, end: 5, side: 'additions' },
		quote: '+const a = `b`;',
		body: 'Name this better.'
	};

	it('is the text alone without comments', () => {
		expect(reviewMessage([], 'Hi')).toBe('Hi');
	});

	it('quotes each comment with its place, and adds the text', () => {
		expect(reviewMessage([comment], 'Then ship it.')).toBe(
			[
				'A comment on your changes:',
				'**`src/a.ts`, line 5**',
				'```diff\n+const a = `b`;\n```',
				'Name this better.',
				'Then ship it.'
			].join('\n\n')
		);
	});

	it('fences quotes that hold fences', () => {
		const message = reviewMessage([{ ...comment, quote: '+```js' }, comment]);
		expect(message).toContain('Comments on your changes:');
		expect(message).toContain('````diff\n+```js\n````');
	});

	it('identifies each pull request in a mixed review draft', () => {
		const message = reviewMessage([
			comment,
			{ ...comment, pull: '655', pullBranch: 'geordi/fdr-diff-review' },
			{ ...comment, pull: '656' }
		]);
		expect(message).toContain('**`src/a.ts`, line 5**');
		expect(message).toContain('**PR #655 (`geordi/fdr-diff-review`), `src/a.ts`, line 5**');
		expect(message).toContain('**PR #656, `src/a.ts`, line 5**');
	});

	it('keeps backticks inside the source branch name', () => {
		const message = reviewMessage([{ ...comment, pull: '655', pullBranch: 'feat/`review`' }]);
		expect(message).toContain('PR #655 (`` feat/`review` ``)');
	});
});
