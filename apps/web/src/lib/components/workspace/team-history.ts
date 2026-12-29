import { readActivity, withActivity, type Activity } from './activity-location.ts';
import type { TeamItem } from './team-work.ts';

/** Closing a stack returns to its underlying chat. A direct link has no such entry. */
export function activityStep(
	search: string,
	depth: number | undefined,
	next?: Activity,
	replace = false
) {
	const current = readActivity(search);
	if (withActivity('', next) === withActivity('', current)) return;
	if (!next && depth) return { back: depth } as const;

	let overlays: number | undefined;
	if (next && replace) overlays = depth;
	else if (next && (depth || !current)) overlays = (depth ?? 0) + 1;
	return { search: withActivity(search, next), replace: replace || !next, overlays } as const;
}

/** Apply browser history without reopening the current conversation or losing its focus. */
export function restoreActivity(
	current: Activity | undefined,
	next: Activity | undefined,
	canOpen: (session: string) => boolean,
	legacyLead?: string
) {
	if (!next) return current ? 'close' : undefined;
	if (withActivity('', current) === withActivity('', next)) return;
	if ('session' in next) {
		if (!canOpen(next.session)) return;
		if (next.session === legacyLead && !next.target) return 'chat';
	}
	const { expanded, ...view } = next;
	return { expanded, view };
}

/** Back from a linked diff returns to chat. An ordinary visit preserves the saved tab. */
export function workStep(
	search: string,
	target: TeamItem | 'all' | undefined,
	linkedDiff: boolean
) {
	const params = new URLSearchParams(search);
	if (!target) return (linkedDiff && !search) || params.get('tab') === 'chat' ? 'chat' : undefined;
	if (target !== 'all' && 'id' in target)
		return { tree: target, resume: params.has('resume') } as const;
	return {
		pull: target === 'all' ? undefined : target,
		section: params.get('section') === 'pull' ? undefined : 'checks'
	} as const;
}

/** Wait for Back to finish before reading the location for the next navigation. */
export function historyQueue(workspace: () => string | undefined) {
	let pending: Promise<unknown> = Promise.resolve();
	return (run: () => unknown) => {
		const id = workspace();
		pending = pending
			.then(() => (id && workspace() === id ? run() : undefined))
			.catch((error) => console.error(error));
		return pending;
	};
}
