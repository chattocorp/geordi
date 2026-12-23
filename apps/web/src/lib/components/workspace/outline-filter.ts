import { teamPullKey } from '#lib/review.ts';
import {
	keyOf,
	sessionsOf,
	pullLabel,
	type TeamItem,
	type Pull,
	type TeamRoster,
	type Work,
	type Chat
} from './team-work.ts';
import type { TeamComparisons } from './team-comparisons.svelte.ts';

/** Keep the path to each result. A stack is independent of its PRs' disclosure state. */
export function filterOutline(
	filter: string,
	roster: TeamRoster,
	chat: Chat,
	history: ReturnType<TeamComparisons['history']>,
	stacks: Work['pullsByBase'],
	checkoutLabel: (tree: string) => string,
	paths: (item: TeamItem) => string[] | null | undefined
) {
	const open = new Set<string>();
	const matches = (...values: (string | undefined | null)[]) =>
		values.some((value) => value?.toLowerCase().includes(filter));
	const fileMatch = (item: TeamItem) => paths(item)?.some((path) => matches(path));
	const members = [...roster.members.values()].flatMap((member) => {
		if (matches(member.name)) return [member];
		const sessions = sessionsOf(member).filter((session) => matches(roster.sessionLabel(session)));
		if (!sessions.length) return [];
		open.add('member:' + member.id);
		return [{ ...member, sessions }];
	});
	const checkouts = roster.checkouts.flatMap((checkout) => {
		const { tree, local } = checkout;
		if (matches(checkoutLabel(tree), local?.branch)) return [checkout];
		const agents = checkout.agents.filter((agent) => matches(agent.name));
		if (local && fileMatch(local)) open.add('changes:' + tree);
		else if (!agents.length) return [];
		open.add('tree:' + tree);
		return [{ ...checkout, agents }];
	});
	const extras = roster.extras.filter((extra) => matches(extra.path, extra.branch));
	const children = new Map<string, Pull[]>();
	function keep(pull: Pull): boolean {
		const key = keyOf(pull);
		const nested = stacks.get(key)?.filter(keep);
		if (nested?.length) children.set(key, nested);
		if (matches(key, pull.title, chat.pullDetails[teamPullKey(pull.number, pull.repoId)]?.branch))
			return true;
		if (!fileMatch(pull)) return !!nested?.length;
		open.add('pull:' + key);
		open.add('changes:pull:' + key);
		return true;
	}
	const roots = history.roots.filter(keep);
	const pending = history.pending.filter((r) => matches(pullLabel(r.number, r.repoId), r.url));
	return { members, checkouts, extras, roots, children, pending, open };
}
