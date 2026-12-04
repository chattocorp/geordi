import { describe, expect, it } from 'vitest';
import type { Upstream } from '@geordi/protocol';
import { archiveConcerns } from './archiving.ts';

const file = { path: 'a.txt', status: 'modified' as const, added: 1, removed: 0 };
const upstream = (pull: Partial<NonNullable<Upstream['pull']>> | null): Upstream => ({
	forge: 'github',
	repo: 'acme/widgets',
	repoUrl: null,
	branch: 'geordi/abc',
	pushed: true,
	createUrl: null,
	pull: pull && {
		number: '7',
		title: 'A change',
		url: null,
		state: 'open',
		draft: false,
		base: 'main',
		checks: null,
		review: null,
		...pull
	}
});

describe('archiveConcerns', () => {
	it('has nothing to say about a workspace without work, or with work that has landed', () => {
		expect(
			archiveConcerns({
				changes: { files: [], uncommitted: 0, unpushed: 0 },
				upstream: upstream(null)
			})
		).toEqual([]);
		const landed = { files: [file], uncommitted: 0, unpushed: 0 };
		expect(archiveConcerns({ changes: landed, upstream: upstream({ state: 'merged' }) })).toEqual(
			[]
		);
		// nor where nobody could tell
		expect(archiveConcerns({ changes: null, upstream: null })).toEqual([]);
	});

	it('names every pull request still open on the other branches the worktree has been on', () => {
		const pushed = { files: [file], uncommitted: 0, unpushed: 0 };
		const other = (number: string, state: 'open' | 'merged') => ({
			...upstream({ number, state, title: `Part ${number}` }).pull!,
			branch: `feat/${number}`
		});
		const stack = {
			...upstream({ state: 'merged' }),
			others: [other('6', 'open'), other('5', 'merged'), other('4', 'open')]
		};
		const open = [
			'Pull request #6, “Part 6”, is still open.',
			'Pull request #4, “Part 4”, is still open.'
		];
		expect(archiveConcerns({ changes: pushed, upstream: stack })).toEqual(open);
		expect(archiveConcerns({ changes: null, upstream: stack })).toEqual(open);
	});

	it('checks pull requests and commits even with no file changes', () => {
		const clean = { files: [], uncommitted: 0, unpushed: 0 };
		expect(archiveConcerns({ changes: clean, upstream: upstream({}) })).toEqual([
			'Pull request #7, “A change”, is still open.'
		]);
		expect(archiveConcerns({ changes: clean, upstream: upstream({ state: 'closed' }) })).toEqual([
			'Pull request #7, “A change”, was closed without merging.'
		]);
		expect(archiveConcerns({ changes: { ...clean, unmerged: true } })).toEqual([
			'Branches contain unmerged commits.'
		]);
	});

	it('says what would be lost: uncommitted changes', () => {
		const concerns = archiveConcerns({
			changes: { files: [file, { ...file, path: 'b.txt' }], uncommitted: 2, unpushed: 0 },
			upstream: upstream(null)
		});
		expect(concerns).toEqual(['Uncommitted changes will be discarded.']);
	});

	it('says what is nowhere but here: commits that were not pushed', () => {
		const never = archiveConcerns({
			changes: { files: [file], uncommitted: 0, unpushed: null },
			upstream: upstream(null)
		});
		expect(never).toEqual(['Unpushed commits will stay on local branches.']);

		const some = archiveConcerns({
			changes: { files: [file], uncommitted: 0, unpushed: 1 },
			upstream: upstream({})
		});
		expect(some).toEqual([
			'Unpushed commits will stay on local branches.',
			'Pull request #7, “A change”, is still open.'
		]);
	});

	it('says what has not landed: an open pull request, or none at all', () => {
		const pushed = { files: [file], uncommitted: 0, unpushed: 0 };
		expect(archiveConcerns({ changes: pushed, upstream: upstream({}) })).toEqual([
			'Pull request #7, “A change”, is still open.'
		]);
		expect(archiveConcerns({ changes: pushed, upstream: upstream(null) })).toEqual([
			'Branches contain unmerged commits.'
		]);
		// the forge didn't answer in time: nothing is claimed about a pull request
		expect(archiveConcerns({ changes: pushed })).toEqual(['Branches contain unmerged commits.']);
		// a merged pull request with something uncommitted on top: only that is lost
		expect(
			archiveConcerns({
				changes: { files: [file], uncommitted: 1, unpushed: 0 },
				upstream: upstream({ state: 'merged' })
			})
		).toEqual([expect.stringMatching(/Uncommitted/)]);
	});
});
