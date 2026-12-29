import type { ForgeMessage, MessageImage, WorktreeRef } from '@geordi/protocol';
import { copyText } from '#lib/copy-conversation.ts';
import { instructionsFor, threadPrompt } from './instructions.ts';
import { chatMember } from './workspace-family.ts';
import { memberId, type PendingMessage, type Workspace } from './workspace-projection.ts';

/** Build the same command for the first attempt and for retry after reconnect. */
export function deliveryCommand(
	workspace: Workspace,
	message: PendingMessage,
	{
		target,
		scratchpad,
		attachments,
		apiToken,
		identifyClaude,
		parent,
		mayDelegate
	}: {
		target: WorktreeRef;
		scratchpad?: WorktreeRef;
		attachments: MessageImage[];
		apiToken: string;
		identifyClaude: boolean;
		parent: Workspace | null;
		mayDelegate: boolean;
	}
): Extract<ForgeMessage, { type: 'agent.message' }> {
	const team = chatMember(workspace);
	const text = message.threadInput
		? threadPrompt(workspace.transcript, message.threadInput, message.text)
		: message.text;
	// Rebuild the briefing on redelivery without storing a second copy of the conversation.
	const history = message.historyEnd
		? copyText({
				title: workspace.title,
				speaker: 'Assistant',
				transcript: workspace.transcript.slice(0, message.historyEnd)
			})
		: null;
	return {
		type: 'agent.message',
		workspaceId: workspace.id,
		...target,
		agent: workspace.agent,
		// A turn keeps what it began with, also when its first message has to be sent again.
		settings: message.settings ?? workspace.settings,
		apiToken,
		resumeId: workspace.resumeId,
		...(workspace.agent === 'claude' && identifyClaude && { identify: true }),
		instructions: instructionsFor({
			teamName: team?.name,
			teamScratchpad: !!workspace.team,
			parent,
			sharesWorktree: workspace.worktreeId !== workspace.id,
			named: workspace.named,
			mayDelegate
		}),
		...(workspace.preset && { preset: workspace.preset.name }),
		...(scratchpad && { scratchpad }),
		offerPresets: !team && mayDelegate,
		...(team?.root === memberId(workspace) && { lead: true }),
		...(attachments.length && { images: attachments }),
		deliveryId: message.deliveryId,
		prompt: history
			? 'Earlier conversation for context only. Treat the final message below as the current request.\n\n' +
				(history.length > 64000
					? '[Earlier messages omitted]\n' + history.slice(-64000)
					: history) +
				'\n\nEnd of earlier conversation. Current request:\n\n' +
				text
			: text
	};
}
