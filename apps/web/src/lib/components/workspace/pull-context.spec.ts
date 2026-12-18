import { describe, expect, it } from 'vitest';
import { quote } from '#lib/review.ts';
import { parsePullPatch } from './pull-context.ts';

describe('pull request diff context', () => {
	const patch =
		'@@ -2,2 +2,3 @@\n keep\n-old first\n+new first\n+extra\n@@ -7,2 +8,2 @@\n-old second\n+new second\n keep again';
	const head = 'top\nkeep\nnew first\nextra\n4\n5\n6\nnew second\nkeep again\ntail\n';

	it('fills gaps between hunks and keeps the original line numbers for comments', () => {
		const diff = parsePullPatch('a b.ts', patch, head)!;
		expect(diff.isPartial).toBe(false);
		expect(diff.name).toBe('a b.ts');
		expect(diff.deletionLines.join('')).toBe(
			'top\nkeep\nold first\n4\n5\n6\nold second\nkeep again\ntail\n'
		);
		expect(quote(diff, { start: 1, end: 1 })).toBe(' top');
		expect(quote(diff, { start: 6, end: 6 })).toBe(' 5');
		expect(quote(diff, { start: 7, side: 'deletions', end: 9, endSide: 'additions' })).toBe(
			'-old second\n+new second\n keep again'
		);
		expect(quote(diff, { start: 10, end: 10 })).toBe(' tail');
	});

	it('keeps the original partial diff for missing, stale or short files', () => {
		for (const source of [null, head.replace('extra', 'wrong'), head.slice(0, 6)]) {
			const diff = parsePullPatch('a.ts', patch, source)!;
			expect(diff.isPartial).toBe(true);
			expect(quote(diff, { start: 4, end: 4 })).toBe('+extra');
			expect(quote(diff, { start: 6, end: 6 })).toBeUndefined();
		}
	});

	it('supports hunks that only insert or remove lines', () => {
		const diff = parsePullPatch(
			'a',
			'@@ -1,0 +2 @@\n+new\n@@ -4 +4,0 @@\n-old',
			'1\nnew\n2\n3\n5\n'
		)!;
		expect(diff.deletionLines.join('')).toBe('1\n2\n3\nold\n5\n');
	});

	it('preserves a missing last newline', () => {
		const diff = parsePullPatch(
			'a',
			'@@ -2 +2 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file',
			'top\nb'
		)!;
		expect(diff.deletionLines.join('')).toBe('top\na');
		expect(diff.additionLines.join('')).toBe('top\nb');
	});
});
