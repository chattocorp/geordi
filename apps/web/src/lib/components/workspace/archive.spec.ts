import { error } from '@sveltejs/kit';
import { beforeEach, expect, it, vi } from 'vitest';
import { archive, archiveWithConfirmation, archiving, beingArchived } from './archive.svelte.ts';
import { archiveWorkspace, previewArchive } from '../../../routes/workspaces.remote';

vi.mock('../../../routes/workspaces.remote', () => ({
	archiveWorkspace: vi.fn(),
	previewArchive: vi.fn()
}));

beforeEach(() => vi.clearAllMocks());

it('checks once without opening a dialog and archives a clean workspace', async () => {
	vi.mocked(previewArchive).mockResolvedValueOnce({
		concerns: [],
		discard: {},
		stopAgents: false
	});
	const result = archive('w', 'Workspace');
	expect(archiving.asking).toBeNull();
	expect(await archive('w', 'Workspace')).toBe(false);
	expect(await result).toBe(true);
	expect(archiveWorkspace).toHaveBeenCalledExactlyOnceWith({
		workspaceId: 'w',
		discard: {},
		stopAgents: false
	});
});

it.each<{ confirm: boolean; discard: Record<string, string>; stopAgents: boolean }>([
	{ confirm: false, discard: { w: 'version' }, stopAgents: false },
	{ confirm: true, discard: { w: 'version' }, stopAgents: false },
	{ confirm: true, discard: {}, stopAgents: false },
	{ confirm: true, discard: {}, stopAgents: true }
])('handles confirmation with %o', async ({ confirm, discard, stopAgents }) => {
	vi.mocked(previewArchive).mockResolvedValueOnce({
		concerns: ['Unfinished work'],
		discard,
		stopAgents
	});
	const result = archive('w', 'Workspace');
	await vi.waitFor(() => expect(archiving.asking?.concerns).toEqual(['Unfinished work']));
	archiving.asking!.answer(confirm);
	expect(await result).toBe(confirm);
	if (confirm)
		expect(archiveWorkspace).toHaveBeenCalledExactlyOnceWith({
			workspaceId: 'w',
			discard,
			stopAgents
		});
	else expect(archiveWorkspace).not.toHaveBeenCalled();
});

it('starts a second clean archive while the first is pending', async () => {
	const firstArchive = Promise.withResolvers<void>();
	vi.mocked(previewArchive).mockResolvedValue({ concerns: [], discard: {}, stopAgents: false });
	vi.mocked<(input: Parameters<typeof archiveWorkspace>[0]) => Promise<void>>(
		archiveWorkspace
	).mockReturnValueOnce(firstArchive.promise);
	const first = archive('first', 'First');
	await vi.waitFor(() => expect(archiveWorkspace).toHaveBeenCalledTimes(1));
	expect(await archive('second', 'Second')).toBe(true);
	expect(await archive('first', 'First')).toBe(false);
	firstArchive.resolve();
	expect(await first).toBe(true);
});

it('keeps each confirmation until its own archive is answered', async () => {
	const flagged = { concerns: ['Unfinished work'], discard: { w: 'version' }, stopAgents: false };
	vi.mocked(previewArchive)
		.mockResolvedValueOnce(flagged)
		.mockResolvedValueOnce(flagged)
		.mockResolvedValueOnce({ concerns: [], discard: {}, stopAgents: false });
	const first = archive('first', 'First');
	const second = archive('second', 'Second');
	expect(await archive('clean', 'Clean')).toBe(true);
	expect(archiving.asking?.title).toBe('First');
	archiving.asking!.answer(false);
	expect(await first).toBe(false);
	expect(archiving.asking?.title).toBe('Second');
	archiving.asking!.answer(true);
	expect(await second).toBe(true);
	expect(archiveWorkspace).toHaveBeenLastCalledWith({
		workspaceId: 'second',
		discard: { w: 'version' },
		stopAgents: false
	});
	expect(archiving.asking).toBeNull();
});

it.each([false, true])('asks again after the preview goes stale (confirm: %s)', async (confirm) => {
	const preview = { concerns: ['Uncommitted changes will be discarded.'], stopAgents: false };
	vi.mocked(previewArchive)
		.mockResolvedValueOnce({ ...preview, discard: { w: 'original' } })
		.mockResolvedValueOnce({ ...preview, discard: { w: 'updated', sibling: 'new' } });
	vi.mocked(archiveWorkspace).mockImplementationOnce(() => error(412, 'Changed'));
	const result = archive('w', 'Workspace');
	await vi.waitFor(() => expect(archiving.asking?.title).toBe('Workspace'));
	archiving.asking!.answer(true);
	await vi.waitFor(() => expect(archiving.asking?.concerns[0]).toMatch(/Files changed/));
	expect(archiveWorkspace).toHaveBeenCalledTimes(1);
	expect(archiving.asking?.busy).toBe(false);
	archiving.asking!.answer(confirm);
	expect(await result).toBe(confirm);
	expect(archiveWorkspace).toHaveBeenCalledTimes(confirm ? 2 : 1);
	if (confirm)
		expect(archiveWorkspace).toHaveBeenLastCalledWith({
			workspaceId: 'w',
			discard: { w: 'updated', sibling: 'new' },
			stopAgents: false
		});
	expect(archiving.asking).toBeNull();
});

it.each([archive, archiveWithConfirmation])(
	'cancels a terminal-only warning without archiving via %s',
	async (start) => {
		const warning = 'Running processes will be stopped.';
		vi.mocked(previewArchive).mockResolvedValueOnce({
			concerns: [warning],
			stopProcesses: ['terminal'],
			discard: {},
			stopAgents: false
		});
		const result = start('terminal', 'Build');
		await vi.waitFor(() => expect(archiving.asking?.concerns).toEqual([warning]));
		expect(archiveWorkspace).not.toHaveBeenCalled();
		archiving.asking!.answer(false);
		expect(await result).toBe(false);
		expect(archiveWorkspace).not.toHaveBeenCalled();
		expect(beingArchived.has('terminal')).toBe(false);
		expect(archiving.asking).toBeNull();
	}
);

it('asks about a newly running command without reporting a file change', async () => {
	const preview = { discard: {}, stopAgents: false };
	const warning = 'Running processes will be stopped.';
	vi.mocked(previewArchive)
		.mockResolvedValueOnce({ ...preview, concerns: ['Unmerged commits'] })
		.mockResolvedValueOnce({ ...preview, concerns: [warning], stopProcesses: ['w'] });
	vi.mocked(archiveWorkspace).mockImplementationOnce(() => error(428, 'Terminal activity'));
	const result = archive('w', 'Build');
	await vi.waitFor(() => expect(archiving.asking?.concerns).toEqual(['Unmerged commits']));
	archiving.asking!.answer(true);
	await vi.waitFor(() => expect(archiving.asking?.concerns).toEqual([warning]));
	expect(archiveWorkspace).toHaveBeenCalledTimes(1);
	archiving.asking!.answer(true);
	expect(await result).toBe(true);
	expect(archiveWorkspace).toHaveBeenLastCalledWith({
		...preview,
		workspaceId: 'w',
		stopProcesses: ['w']
	});
});

it.each([false, true])(
	'asks before archiving clean work across repositories (confirm: %s)',
	async (confirm) => {
		const scope = [
			{ name: 'server', members: [{ id: 'a', title: 'Update API', shared: false }] },
			{ name: 'client', members: [{ id: 'b', title: 'Update client', shared: false }] }
		];
		vi.mocked(previewArchive).mockResolvedValueOnce({
			scope,
			concerns: [],
			discard: {},
			stopAgents: false
		});
		const result = archive('a', 'Update API');
		await vi.waitFor(() => expect(archiving.asking?.scope).toEqual(scope));
		expect(archiveWorkspace).not.toHaveBeenCalled();
		archiving.asking!.answer(confirm);
		expect(await result).toBe(confirm);
		if (confirm)
			expect(archiveWorkspace).toHaveBeenCalledExactlyOnceWith({
				workspaceId: 'a',
				confirmedIds: ['a', 'b'],
				discard: {},
				stopAgents: false
			});
		else expect(archiveWorkspace).not.toHaveBeenCalled();
	}
);
