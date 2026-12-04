import { describe, expect, it } from 'vitest';
import { isViewed, setViewed } from './viewed.svelte.ts';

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
});

describe('viewed marks for any path', () => {
	it('keeps paths that are names of object properties', () => {
		const file = { path: '__proto__', version: 'one' };
		setViewed('w4', file, true);
		expect(isViewed('w4', file)).toBe(true);
	});
});
