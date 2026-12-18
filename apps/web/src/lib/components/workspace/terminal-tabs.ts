/** A task has the same terminal name in each checkout. The branch can change. */
export function terminalTab(workspaceId: string, terminal: string) {
	return `terminal:${workspaceId}:${terminal}`;
}

export function terminalOf(tab: string) {
	if (!tab.startsWith('terminal:')) return;
	const [, workspaceId, terminal, extra] = tab.split(':');
	if (workspaceId && terminal && extra === undefined) return { workspaceId, terminal };
}

export function newShellName() {
	// Time first, so that shells sort in the order in which they were opened.
	return `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 4)}`;
}
