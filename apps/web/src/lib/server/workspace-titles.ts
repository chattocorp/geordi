import { promptTitle } from '#lib/prompt-title.ts';
import { error } from '@sveltejs/kit';
import type { EventStore, GeordiEvent } from './events/index.ts';
import type { Workspace } from './workspace-projection.ts';

/** What a workspace is called until it is told what to do, or named. */
export const UNTITLED = 'New workspace';

export const initialTitle = (prompt: string) => promptTitle(prompt) || UNTITLED;

export function createWorkspaceTitles(
	store: EventStore<GeordiEvent>,
	find: (id: string) => Workspace
) {
	/**
	 * Gives the workspace a new title. Whatever is passed is cut down to one modest line;
	 * if nothing is left of it, the title stays.
	 */
	function retitle(id: string, title: string, actor: string | null = null) {
		const clean = title
			.split('\n')[0]
			.trim()
			.replace(/^["'“‘]+|["'”’.]+$/g, '')
			.slice(0, 80)
			.trim();
		if (!clean) {
			if (actor === id)
				error(400, 'Enter a workspace name that contains more than spaces, quotes or periods.');
			return;
		}
		const workspace = find(id);
		// Choosing the current title still protects it from later session updates.
		if (!actor && clean === workspace.title) return;
		store.append(
			{ type: 'workspace.titled', stream: `workspace:${id}`, data: { id, title: clean } },
			{ actor }
		);
	}

	/**
	 * Names a workspace that was started without a word after the first thing it is told, as
	 * one started with a prompt is: its first line.
	 */
	function nameAfter(workspace: Workspace, text: string) {
		if (workspace.named || workspace.transcript.length > 0 || workspace.title !== UNTITLED) return;
		const title = promptTitle(text);
		if (title && title !== UNTITLED)
			store.append({
				type: 'workspace.titled',
				stream: `workspace:${workspace.id}`,
				data: { id: workspace.id, title }
			});
	}

	/**
	 * The first useful session title stands in until someone names the workspace (FDR-001).
	 * A title that merely repeats the start of something the agent was told is none: Codex
	 * says the prompt back until it has made one, and Claude does where it could not.
	 */
	function titleFromAgent(workspace: Workspace, title: string) {
		if (workspace.named || workspace.sessionTitleUsed) return;
		const flat = (text: string) => text.replace(/\s+/g, ' ').trim();
		const said = flat(title).replace(/…$/, '').trimEnd();
		const echo = workspace.transcript.some(
			(item) => item.kind === 'user' && flat(item.text).startsWith(said)
		);
		if (!echo) retitle(workspace.id, title);
	}

	/** A person names the workspace. */
	function rename(id: string, title: string) {
		const workspace = find(id);
		const clean = title.trim();
		if (!clean || clean.length > 80 || /[\r\n]/.test(clean))
			error(400, 'Enter a name of 1 to 80 characters on one line.');
		if (workspace.manuallyNamed && workspace.title === clean) return;
		store.append(
			{ type: 'workspace.titled', stream: `workspace:${id}`, data: { id, title: clean } },
			{ actor: 'person' }
		);
	}

	return {
		retitle,
		nameAfter,
		titleFromAgent,
		rename,
		/** A caller or the agent can choose one name per workspace. */
		name(callerId: string, title: string) {
			const workspace = find(callerId);
			if (workspace.manuallyNamed) error(409, 'The person chose this workspace name.');
			if (workspace.named)
				error(409, 'This workspace already has a name. Only the person can change it.');
			retitle(callerId, title, callerId);
			return { title: workspace.title };
		}
	};
}
