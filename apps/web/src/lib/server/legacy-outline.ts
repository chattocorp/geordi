import { nested } from '#lib/family.ts';
import type { CurrentItemEvent } from './legacy.ts';

/** Historical item events. Current code writes workspace events only. */
export type LegacyItemEvent =
	| {
			type: 'item.created';
			stream: `item:${string}`;
			data: {
				id: string;
				parentId: string | null;
				before: string | null;
				text: string;
				repoId?: string;
			};
	  }
	| {
			type: 'item.moved';
			stream: `item:${string}`;
			data: { id: string; parentId: string | null; before: string | null; repoId?: string };
	  }
	| { type: 'item.deleted'; stream: `item:${string}`; data: { id: string } };

type Placement = { parentId: string | null; workspace: boolean };

/** Recover supervision and sidebar positions from former workspace and item events. */
export function outlineState() {
	const placements = new Map<string, Placement>();
	// Bottom to top. New workspaces go first, so attaching one can just append to the set.
	const order = new Set<string>();
	const hasLegacyOrder = false;
	return { placements, order, hasLegacyOrder };
}

export function legacyOutline(state: ReturnType<typeof outlineState>) {
	const { placements } = state;
	let positions: ReadonlyMap<string, number> | undefined;
	const childrenOf = (parentId: string) =>
		[...placements].filter(([, placement]) => placement.parentId === parentId);
	const foldersUnder = (id: string, acrossWorkspaces = false): string[] =>
		childrenOf(id).flatMap(([child, { workspace }]) =>
			workspace && !acrossWorkspaces
				? []
				: [...(workspace ? [] : [child]), ...foldersUnder(child, acrossWorkspaces)]
		);

	/** The nearest workspaces under this item are the ones whose supervisor can change. */
	function frontier(id: string): string[] {
		const placement = placements.get(id);
		if (!placement) return [];
		return placement.workspace ? [id] : childrenOf(id).flatMap(([child]) => frontier(child));
	}

	function place(id: string, before: string | null) {
		if (before !== null && !state.order.has(before) && state.order.has(id)) return;
		state.order.delete(id);
		const ids = [...state.order];
		const at = before === null ? 0 : ids.indexOf(before) + 1;
		ids.splice(at, 0, id);
		state.order = new Set(ids);
		positions = undefined;
	}

	function move(id: string, before: string | null, parentId?: string | null): boolean {
		const placement = placements.get(id);
		if (!placement || id === before) return false;
		if (parentId !== undefined) placement.parentId = parentId;
		state.hasLegacyOrder = true;
		positions = undefined;
		place(id, before);
		return true;
	}

	function supervisorOf(id: string): string | null {
		const seen = new Set([id]);
		let parentId = placements.get(id)?.parentId;
		while (parentId && !seen.has(parentId)) {
			seen.add(parentId);
			const parent = placements.get(parentId);
			if (parent?.workspace) return parentId;
			parentId = parent?.parentId;
		}
		return null;
	}

	function remove(ids: Iterable<string>) {
		for (const id of ids) {
			placements.delete(id);
			state.order.delete(id);
		}
		positions = undefined;
	}

	return {
		attach(id: string, parentId: string | null) {
			// A workspace could be started on an item written earlier, taking its placement.
			placements.set(id, {
				parentId: placements.has(id) ? placements.get(id)!.parentId : parentId,
				workspace: true
			});
			state.order.add(id);
			positions = undefined;
		},
		move,
		supervisorOf,
		sidebarPositions(): ReadonlyMap<string, number> | undefined {
			if (!state.hasLegacyOrder) return;
			if (positions) return positions;
			// Replay folder positions only. The sidebar builds the workspace hierarchy from
			// the supervisors it shows, and an archived supervisor cannot set a child's rank.
			const entries = [...state.order].reverse().flatMap((id) => {
				const { workspace, parentId } = placements.get(id)!;
				const supervisor = supervisorOf(id);
				if (!workspace && supervisor) return [];
				return [{ id, workspace, parentId: supervisor ? null : parentId }];
			});
			positions = new Map(
				nested(entries).flatMap(({ item }, index) => (item.workspace ? [[item.id, index]] : []))
			);
			return positions;
		},
		apply(event: CurrentItemEvent): string[] {
			const { id } = event.data;
			if (event.type === 'item.created') {
				placements.set(id, { parentId: event.data.parentId, workspace: false });
				state.hasLegacyOrder = true;
				place(id, event.data.before);
				return [];
			}
			const affected = frontier(id);
			if (event.type === 'item.moved') {
				move(id, event.data.before, event.data.parentId);
			} else if (event.type === 'item.deleted' && placements.has(id)) {
				const gone = new Set([id, ...foldersUnder(id)]);
				const parentId = placements.get(id)!.parentId;
				for (const [other, placement] of placements)
					if (placement.parentId && gone.has(placement.parentId) && !gone.has(other))
						placement.parentId = parentId;
				remove(gone);
			}
			return affected;
		},
		streamsOf(id: string): `item:${string}`[] {
			return [id, ...foldersUnder(id, true)].map((item) => `item:${item}` as const);
		},
		purge(ids: string[]) {
			const gone = ids.flatMap((id) => [id, ...foldersUnder(id, true)]);
			remove(gone);
			for (const placement of placements.values())
				if (placement.parentId && !placements.has(placement.parentId)) placement.parentId = null;
		}
	};
}
