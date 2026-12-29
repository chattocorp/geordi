import type { WorkspaceStanding } from '@geordi/ui/actions';
import type { Navigation } from './server/views.ts';

type Row = Navigation['workspaces'][number];
export type Preview = {
	id: string;
	updatedAt: string;
	at: number;
	badge?: string;
	sign?: Pick<WorkspaceStanding, 'label' | 'icon' | 'tone'>;
};

const key = 'geordi.sidebar-preview.v1';
const day = 86_400_000;

/** Only presentation crosses a restart. No action targets, PR contents or file lists. */
export function readPreviews(now = Date.now()): Map<string, Preview> {
	const result = new Map<string, Preview>();
	try {
		const rows: Preview[] = JSON.parse(localStorage.getItem(key) ?? '[]');
		for (const row of rows) {
			if (
				!row ||
				typeof row.id !== 'string' ||
				typeof row.updatedAt !== 'string' ||
				!Number.isFinite(row.at) ||
				row.at > now ||
				now - row.at > day
			)
				continue;
			const { badge, sign } = row;
			if (badge !== undefined && (typeof badge !== 'string' || !/^(#\d+|\d+ PRs)$/.test(badge)))
				continue;
			if (
				sign &&
				(typeof sign.label !== 'string' ||
					typeof sign.icon !== 'string' ||
					!/^icon-\[(lucide|heroicons)--[a-z0-9-]+\]$/.test(sign.icon) ||
					!['danger', 'merged', 'ok', 'neutral'].includes(sign.tone))
			)
				continue;
			result.set(row.id, row);
		}
	} catch {
		/* Storage can be disabled or unreadable. */
	}
	return result;
}

export function previewFor(row: Row, previews?: ReadonlyMap<string, Preview>) {
	if (
		!row.awaitingStanding ||
		row.standing ||
		row.pull ||
		row.teamOpenPulls ||
		row.actions.length ||
		row.working ||
		row.activeAction
	)
		return;
	const saved = previews?.get(row.id);
	if (saved && saved.updatedAt === row.updatedAt) return saved;
}

export function savePreviews(rows: Row[], now = Date.now()) {
	const previous = readPreviews(now);
	const next: Preview[] = [];
	for (const row of rows) {
		if (row.awaitingStanding) {
			const saved = previous.get(row.id);
			if (saved?.updatedAt === row.updatedAt) next.push(saved);
			continue;
		}
		if (
			row.working ||
			row.activeAction ||
			row.outcome === 'failed' ||
			row.outcome === 'interrupted'
		)
			continue;
		const badge =
			row.teamOpenPulls && row.teamOpenPulls > 1
				? row.teamOpenPulls + ' PRs'
				: row.pull
					? '#' + row.pull.number
					: undefined;
		const standing = row.reviewTree
			? { label: 'Review changes', icon: 'icon-[lucide--file-diff]', tone: 'neutral' as const }
			: row.standing;
		const sign =
			standing && standing.tone !== 'accent'
				? { label: standing.label, icon: standing.icon.split(' ')[0], tone: standing.tone }
				: undefined;
		if (badge || sign) next.push({ id: row.id, updatedAt: row.updatedAt, at: now, badge, sign });
	}
	try {
		localStorage.setItem(key, JSON.stringify(next));
	} catch {
		/* Best effort only. */
	}
}
