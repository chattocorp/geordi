type Lookup = (id: string) =>
	| {
			root: string;
			archived: boolean;
			legacy: boolean;
	  }
	| undefined;

/** Older links name the checkout. The chat lives at the team root, even for
 * sessions on other branches. Keep the concrete session as the target. */
export function activityLink(id: string, agent: string | null, activity: boolean, lookup: Lookup) {
	const source = lookup(id);
	if (!source) return;
	const root = source.root;
	const target = agent ?? id;
	const session = target === id ? source : lookup(target);
	if (session?.root === root && session.archived) return { id: target };
	// A restored session can outlive its owner.
	if (source.archived || (root !== id && lookup(root)?.archived !== false)) return { id };
	if (!target || session?.root !== root) return { id: root };
	// In a classic workspace the main chat already is the owner's conversation.
	if (target === root && (source.legacy || (!activity && agent === null))) return { id: root };
	return { id: root, agent: target };
}
