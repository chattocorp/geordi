import { nextName } from '#lib/team-invite.ts';
import { threadAnswer } from '#lib/transcript.ts';
import { saysSame } from './team-threads.ts';
import type { BackgroundTask } from '@geordi/protocol';
import {
	memberId,
	waitsSince,
	type createWorkspaceProjection,
	type TeamPost,
	type Workspace
} from './workspace-projection.ts';

const received = (p: TeamPost, id: string, lead: string) =>
	p.recipientSessions?.includes(id) ?? (p.mentions.length ? p.mentions.includes(id) : id === lead);

export function createTeamChatView(
	projection: ReturnType<typeof createWorkspaceProjection>,
	find: (id: string) => Workspace,
	worktreeOf: (workspace: Workspace) => { branch: string | null }
) {
	// Presentation only. Never grant team tools or change the session's supervisor.
	function isLegacyOwner(id: string) {
		const w = projection.get().get(id);
		return !!w && !w.team && !w.archivedAt && w.worktreeId === id;
	}

	function chatView(
		id: string,
		backgroundOf: (sessionId: string) => Pick<BackgroundTask, 'type'>[],
		forPerson: boolean
	) {
		const root = find(id);
		const legacy = forPerson && isLegacyOwner(id);
		if (!legacy && root.team?.root !== id) return null;
		const posts = root.posts;
		// Reserve names in creation order, including archived siblings. Only active
		// conversations belong in the classic chat.
		const legacyNames = new Map<string, string>();
		function legacyTeam() {
			const team: Workspace[] = [];
			const names = new Set<string>();
			for (const w of projection.get().values()) {
				if (w.team || w.worktreeId !== id) continue;
				const label = w.preset?.label;
				const name = label && !names.has(label) ? label : nextName(names);
				names.add(name);
				if (!w.archivedAt) {
					legacyNames.set(w.id, name);
					team.push(w);
				}
			}
			return team;
		}
		const snapshot = (w: Workspace) => {
			const background = w.archivedAt ? [] : backgroundOf(w.id);
			const tasks = background.length;
			const subagents = background.filter((task) => task.type === 'subagent').length;
			return {
				id: memberId(w),
				...(w.repoId !== root.repoId && { repoId: w.repoId }),
				...(w.team?.memberId && { sessionId: w.id }),
				...(forPerson && w.tokenUsage && { tokenUsage: w.tokenUsage }),
				name: w.team?.name ?? legacyNames.get(w.id)!,
				...(legacy && w.id !== id && { description: w.title }),
				...(w.team?.description && { description: w.team.description }),
				...(w.settings.model && { model: w.settings.model }),
				...(w.settings.effort && { effort: w.settings.effort }),
				...(w.settings.permissionMode && { permissionMode: w.settings.permissionMode }),
				...(w.runningSettings &&
					(w.status === 'running' || tasks) && { runningSettings: w.runningSettings }),
				...(w.preset && { preset: w.preset.name }),
				agent: w.agent,
				title: w.title,
				status: w.status,
				...(tasks && { backgroundCount: tasks }),
				...(subagents && { subagentCount: subagents }),
				asking: w.asking,
				archived: !!w.archivedAt,
				lastTurn: w.lastTurn,
				...(w.failure && { failure: w.failure }),
				...(w.interrupted && { interrupted: true as const }),
				...(w.needsCodexLogin && { needsCodexLogin: w.needsCodexLogin }),
				worktreeId: w.worktreeId,
				branch: worktreeOf(w).branch ?? undefined
			};
		};
		const team = legacy
			? legacyTeam()
			: [...projection.get().values()].filter((w) => w.team?.root === id);
		// Questions and direct deliveries belong only in the person's timeline.
		const threads = team.flatMap((w) => projection.threads.read(w.id));
		const waiting = team.flatMap((w) =>
			waitsSince(w)
				? w.queuedTeam!.flatMap((queued, index) =>
						// not a report of Geordi's own
						queued.waiting && (queued.post || queued.direct)
							? [
									{
										/** The post it came with; a direct message is one of the handoffs here. */
										post: queued.post ?? queued.waiting.seq,
										session: w.id,
										index,
										text: w.queue[index],
										images: w.attachments.queue[index]
									}
								]
							: []
					)
				: []
		);
		const continuations = team.flatMap((w) => projection.continuations(w.id) ?? []);
		const handoffs = team.flatMap((w) => projection.teamHandoffs(w.id) ?? []);
		// A direct message becomes a handoff on delivery. Show one that waits, too.
		for (const w of team)
			if (waitsSince(w))
				w.queuedTeam!.forEach(({ waiting, post, direct }, index) => {
					const from = w.sentBy.queue[index];
					const sender = from && projection.get().get(from);
					if (!waiting || post || !direct || !sender) return;
					handoffs.push({
						...waiting,
						text: w.queue[index],
						author: memberId(sender),
						mentions: [memberId(w)],
						...(sender.team?.memberId && { senderSession: from }),
						...(w.team?.memberId && { recipientSessions: [w.id] })
					});
				});
		const questions = team.flatMap((w) =>
			Array.from(projection.teamQuestions(w.id) ?? [], ({ seq, request }) => ({
				seq,
				author: memberId(w),
				workspaceId: w.id,
				at: request.at,
				request
			}))
		);
		return {
			...(legacy && { legacy: true as const }),
			posts: posts?.slice() ?? [],
			...(root.todos && { todos: root.todos }),
			...(root.archivedPulls && { archivedPulls: root.archivedPulls.slice() }),
			...(root.linkedIssues?.length && { issues: root.linkedIssues.slice() }),
			// Only teamWork needs these. The live view sends transcript edits separately.
			replyCandidates: projection.replyCandidates(id),
			homeRepoId: root.repoId,
			...(threads.length && { threads }),
			...(waiting.length && { waiting }),
			...(continuations.length && { continuations }),
			...(handoffs.length && { handoffs: handoffs.sort((a, b) => a.seq - b.seq) }),
			...(questions.length && { questions: questions.sort((a, b) => a.seq - b.seq) }),
			// In the order they were made. That of `members` is another once one has several.
			...(team.some((w) => w.team?.memberId) && {
				worktrees: team.filter((w) => w.id === w.worktreeId).map((w) => w.id)
			}),
			members: [...Map.groupBy(team, memberId).values()].map((group) => {
				// Background work can outlive a turn. The session still accepts a new message.
				const sessions = group.map(snapshot);
				const current =
					sessions.find((s) => !s.archived && s.status === 'running' && !s.asking) ??
					sessions.find((s) => !s.archived && s.asking) ??
					sessions.find((s) => s.subagentCount) ??
					sessions.find((s) => s.backgroundCount) ??
					sessions.find((s) => !s.archived) ??
					sessions[0];
				return { ...current, ...(sessions.length > 1 && { sessions }) };
			})
		};
	}

	return {
		isLegacyOwner,
		teamChat: (id: string) => chatView(id, () => [], false),
		workspaceChat: (
			id: string,
			backgroundOf: (sessionId: string) => Pick<BackgroundTask, 'type'>[] = () => []
		) => chatView(id, backgroundOf, true),

		readChat(
			{
				reader,
				root,
				members
			}: { reader: Workspace; root: Workspace; members: Map<string, Workspace[]> },
			before?: number
		) {
			const id = reader.id;
			const posts = (root.posts ?? []).filter((p) => {
				if (before !== undefined && p.seq >= before) return false;
				// The person sees the whole log. Agents catch up on public discussion
				// and their own exchanges only. The lead also sees what the person asked others.
				if (p.author === null && id === root.id) return true;
				if (p.mentions.length || p.reference?.path || p.recipientSessions)
					return (p.senderSession ?? p.author) === id || received(p, id, root.id);
				return true;
			});
			// What teammates answered the person, unless they posted the same to the lead themselves.
			const team =
				id === root.id ? [...projection.get().values()].filter((w) => w.team?.root === id) : [];
			const answers = team.flatMap((w) =>
				projection.threads.read(w.id).flatMap((thread) => {
					const answer = threadAnswer(thread, memberId(w));
					if (!answer || (before !== undefined && answer.seq >= before)) return [];
					const repeats = (p: TeamPost) =>
						p.seq > thread.input && p.seq < answer.seq && saysSame(p, w.id, answer.text);
					if (posts.some(repeats)) return [];
					return [{ ...answer, answers: thread.post }];
				})
			);
			const messages = [...posts, ...answers].sort((a, b) => a.seq - b.seq);
			return {
				you: memberId(reader),
				sessionId: id,
				worktreeId: reader.worktreeId,
				lead: root.id,
				members: [...members].map(([key, sessions]) => {
					const w = sessions[0];
					return {
						id: key,
						name: w.team?.name,
						role: w.preset?.name,
						description: w.team?.description,
						worktreeId: w.worktreeId,
						branch: worktreeOf(w).branch,
						status: sessions.some((session) => session.status === 'running')
							? 'running'
							: sessions.some(waitsSince)
								? 'waiting'
								: 'idle',
						sessions: sessions.map((s) => ({
							id: s.id,
							worktreeId: s.worktreeId,
							branch: worktreeOf(s).branch,
							status: waitsSince(s) ? 'waiting' : s.status
						}))
					};
				}),
				messages: messages.slice(-40),
				before: messages.length > 40 ? messages.at(-40)?.seq : null
			};
		}
	};
}
