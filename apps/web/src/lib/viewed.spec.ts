import { describe, expect, it } from 'vitest';
import { isViewed, setViewed, reviewProgress } from './viewed.svelte.ts';

describe('viewed marks', () => {
	const file = { path: 'src/a.ts', version: 'one' };

	it('holds for the version that was viewed, and no other', () => {
		expect(isViewed('w1', file)).toBe(false);
		setViewed('w1', file, true);
		expect(isViewed('w1', file)).toBe(true);
		expect(isViewed('w1', { ...file, version: 'two' })).toBe(false);
		expect(isViewed('w2', file)).toBe(false);
	});

	it('can be taken away, and never holds for a file with no version', () => {
		setViewed('w3', file, true);
		setViewed('w3', file, false);
		expect(isViewed('w3', file)).toBe(false);
		setViewed('w3', { path: 'b.ts' }, true);
		expect(isViewed('w3', { path: 'b.ts' })).toBe(false);
	});

	it('counts only current, markable files in the selected comparison', () => {
		const other = { path: 'src/b.ts', version: 'one' };
		setViewed('review', file, true, '42');
		setViewed('review', other, true, '42');
		const files = [file, { ...other, version: 'two' }, { path: 'link' }];
		expect([...reviewProgress('review', files, '42').marks]).toEqual([file.path]);
		expect(reviewProgress('review', files, '43').marks.size).toBe(0);
		expect(reviewProgress('review', files).marks.size).toBe(0);
	});

	it('resumes in file order, prioritizing changed versions over unread files', () => {
		const other = { path: 'b', version: '1' };
		const files = [{ path: 'link' }, other, file];
		const progress = () => reviewProgress('resume', files);
		expect(progress().next).toBeUndefined();
		expect(progress().firstUnread).toBe(other.path);
		setViewed('resume', { ...file, version: 'old' }, true);
		expect(progress().next).toBe(file.path);
		expect(progress().updated.has(file.path)).toBe(true);
		setViewed('resume', file, true);
		expect(progress().next).toBe(other.path);
		setViewed('resume', other, true);
		expect(progress().next).toBeUndefined();
		expect(progress().total).toBe(2);
		expect(progress().firstUnread).toBeUndefined();
		const fresh = reviewProgress('resume', [{ path: 'new', version: '1' }]);
		expect(fresh.next).toBeUndefined();
		expect(fresh.firstUnread).toBe('new');
	});

	it('does not share versions across pull requests or workspace changes', () => {
		setViewed('w5', file, true, '655');
		expect(isViewed('w5', file, '655')).toBe(true);
		expect(isViewed('w5', { ...file, version: 'two' }, '655')).toBe(false);
		expect(isViewed('w5', file, '656')).toBe(false);
		expect(isViewed('w5', file)).toBe(false);
		setViewed('w5', file, true);
		setViewed('w5', file, false, '655');
		expect(isViewed('w5', file)).toBe(true);
	});
});

describe('viewed marks for any path', () => {
	it('keeps paths that are names of object properties', () => {
		const file = { path: '__proto__', version: 'one' };
		setViewed('w4', file, true);
		expect(isViewed('w4', file)).toBe(true);
	});
});
