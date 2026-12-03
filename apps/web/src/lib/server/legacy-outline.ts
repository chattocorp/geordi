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

/** Recover supervision from former folders and todos during event replay. */
export function legacyOutline() {
	const placements = new Map<string, Placement>();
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

	function move(id: string, parentId: string | null): boolean {
		const placement = placements.get(id);
		if (!placement) return false;
		placement.parentId = parentId;
		return true;
	}

	return {
		attach(id: string, parentId: string | null) {
			// A workspace could be started on an item written earlier, taking its placement.
			placements.set(id, {
				parentId: placements.has(id) ? placements.get(id)!.parentId : parentId,
				workspace: true
			});
		},
		move,
		supervisorOf(id: string): string | null {
			const seen = new Set([id]);
			let parentId = placements.get(id)?.parentId;
			while (parentId && !seen.has(parentId)) {
				seen.add(parentId);
				const parent = placements.get(parentId);
				if (parent?.workspace) return parentId;
				parentId = parent?.parentId;
			}
			return null;
		},
		apply(event: CurrentItemEvent): string[] {
			const { id } = event.data;
			if (event.type === 'item.created') {
				placements.set(id, { parentId: event.data.parentId, workspace: false });
				return [];
			}
			const affected = frontier(id);
			if (event.type === 'item.moved' && id !== event.data.before) {
				move(id, event.data.parentId);
			} else if (event.type === 'item.deleted' && placements.has(id)) {
				const gone = new Set([id, ...foldersUnder(id)]);
				const parentId = placements.get(id)!.parentId;
				for (const [other, placement] of placements)
					if (placement.parentId && gone.has(placement.parentId) && !gone.has(other))
						placement.parentId = parentId;
				for (const folder of gone) placements.delete(folder);
			}
			return affected;
		},
		streamsOf(id: string): `item:${string}`[] {
			return [id, ...foldersUnder(id, true)].map((item) => `item:${item}` as const);
		},
		purge(ids: string[]) {
			const gone = ids.flatMap((id) => [id, ...foldersUnder(id, true)]);
			for (const id of gone) placements.delete(id);
			for (const placement of placements.values())
				if (placement.parentId && !placements.has(placement.parentId)) placement.parentId = null;
		}
	};
}
