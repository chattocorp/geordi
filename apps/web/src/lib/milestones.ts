import type { RepositoryMilestone } from '@geordi/upstream';

const day = (iso: string) =>
	new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * When a milestone is due, in words, and whether that has passed while it is still open:
 * "Due 20 Dec 2026", "Overdue since 1 Dec 2026", "Closed", or nothing where it has no date.
 */
export function dueOf(
	milestone: Pick<RepositoryMilestone, 'state' | 'dueOn'>,
	now = Date.now()
): { text: string; overdue: boolean } | undefined {
	if (milestone.state === 'closed') return { text: 'Closed', overdue: false };
	if (!milestone.dueOn) return;
	const overdue = Date.parse(milestone.dueOn) < now;
	return { text: `${overdue ? 'Overdue since' : 'Due'} ${day(milestone.dueOn)}`, overdue };
}
