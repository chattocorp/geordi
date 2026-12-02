import { describe, expect, it, vi } from 'vitest';

// what the outline reads is the app's; here, only what wakes it is looked at
vi.mock('./app.ts', () => ({
	workspaces: () => ({
		parentOf: (id: string) => ({ kid: 'root' })[id],
		worktreeOf: (id: string) => ({ kid: 'kid', beside: 'root' })[id]
	})
}));
const { outline } = await import('./views.ts');

describe('outline', () => {
	it('wakes for a workspace started in its tree: by an agent in it, or beside one in its worktree', () => {
		const view = outline('root');
		const created = (data: { id: string; parentId?: string; worktreeId?: string }) =>
			view.affects({
				type: 'workspace.created',
				stream: `workspace:${data.id}`,
				data: { repoId: 'r', title: 't', agent: 'claude', ...data }
			} as never);
		expect(created({ id: 'child', parentId: 'root' })).toBe(true);
		// a second agent a person started in the workspace: no parent, its worktree
		expect(created({ id: 'beside', worktreeId: 'root' })).toBe(true);
		expect(created({ id: 'elsewhere' })).toBe(false);
	});

	it('wakes for a workspace of its tree brought back from the archive', () => {
		const view = outline('root');
		const restored = (id: string) =>
			view.affects({
				type: 'workspace.restored',
				stream: `workspace:${id}`,
				data: { id }
			} as never);
		expect(restored('kid')).toBe(true);
		expect(restored('beside')).toBe(true);
		expect(restored('stranger')).toBe(false);
	});
});
