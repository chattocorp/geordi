import { error } from '@sveltejs/kit';
import type { Question } from '@geordi/protocol';
import { questionLabel } from '#lib/question-label.ts';
import type { EventStore, GeordiEvent } from './events/index.ts';
import { questionById, waitsSince, type Workspace } from './workspace-projection.ts';
import type { Dispatch } from './workspaces.ts';

/** A child's request, as its parent is told of it: whole, so that it can decide at once. */
export function questionNotice(child: Workspace, asked: { id: string; questions: Question[] }) {
	return [
		`Your agent “${child.title}” (${child.id}) needs your decision on request ${asked.id}. Answer with answer_question, or pass it to the person with forward_question.`,
		...asked.questions.map((field, index) =>
			[
				`${index + 1}. ${field.question}`,
				...field.options.map(
					(option) => `   - ${option.label}${option.description ? `: ${option.description}` : ''}`
				),
				...(field.multiSelect ? ['   (several may be chosen, one per line)'] : [])
			].join('\n')
		)
	].join('\n\n');
}

export function routedQuestions(workspace: Workspace, route: 'parent' | 'forwarded') {
	return workspace.transcript.flatMap((item) =>
		item.kind === 'question' && item.open && item.route === route
			? [{ id: item.id, questions: item.questions }]
			: []
	);
}

export function createWorkspaceQuestions(
	store: EventStore<GeordiEvent>,
	dispatch: Dispatch,
	find: (id: string) => Workspace,
	findFor: (caller: string, id: string) => Workspace,
	childrenOf: (id: string) => Workspace[]
) {
	/**
	 * The oldest request of an idle agent's own agents that it was not told of. After a turn
	 * that failed or was stopped, only a request made since then: nothing older starts it.
	 */
	function unheardQuestion(parent: Workspace) {
		if (
			parent.status !== 'idle' ||
			parent.archivedAt ||
			(parent.queue.length && !waitsSince(parent))
		)
			return;
		const failed = parent.lastTurn === 'failed' || parent.lastTurn === 'stopped';
		const after = failed ? (parent.failedSeq ?? 0) : 0;
		return childrenOf(parent.id)
			.filter((child) => child.status === 'running')
			.flatMap((child) =>
				child.transcript.flatMap((asked) =>
					asked.kind === 'question' &&
					asked.open &&
					asked.route === 'parent' &&
					!asked.parentNotified &&
					asked.seq! > after
						? [{ child, asked }]
						: []
				)
			)
			.sort((a, b) => a.asked.seq! - b.asked.seq!)[0];
	}

	function childQuestion(caller: string, id: string, question: string) {
		const child = findFor(caller, id);
		if (child.archivedAt || child.parentId !== caller)
			error(403, 'Only the direct parent can handle this request');
		const asked = questionById(child, question);
		if (!asked?.route) error(409, 'This question was not addressed to the parent');
		return asked;
	}

	/**
	 * Answers a question the workspace's agent asked, which it waits to hear about: one
	 * answer per question, in their order.
	 */
	function answer(id: string, question: string, answers: string[], actor: string | null = null) {
		const asked = questionById(find(id), question);
		const saved = asked?.answers;
		if (
			saved &&
			asked.delivery !== 'unconfirmed' &&
			answers.length === saved.length &&
			answers.every((value, i) => value === saved[i])
		)
			return;
		if (!asked?.open) error(409, 'That question no longer waits for an answer');
		if (
			answers.length !== asked.questions.length ||
			asked.questions.some((q, i) => !q.optional && !answers[i].trim())
		)
			error(400, 'Give an answer for each required question');
		if (asked.blocking === false && !answers.some((value) => value.trim()))
			error(400, 'Give at least one answer');
		store.append(
			{
				type: 'workspace.answered',
				stream: `workspace:${id}`,
				data: { id, question, answers, pending: true }
			},
			{ actor }
		);
		dispatch({ type: 'agent.answer', workspaceId: id, questionId: question, answers });
	}

	return {
		answer,
		unheardQuestion,
		resendAnswers(workspace: Workspace) {
			for (const item of workspace.transcript)
				if (item.kind === 'question' && item.delivery === 'pending' && item.answers)
					dispatch({
						type: 'agent.answer',
						workspaceId: workspace.id,
						questionId: item.id,
						answers: item.answers
					});
		},
		forwardUnheard(workspace: Workspace) {
			// A question it was to be started for goes to the person, or its agent would wait forever.
			for (let next; (next = unheardQuestion(workspace));)
				store.append({
					type: 'workspace.questionForwarded',
					stream: `workspace:${next.child.id}`,
					data: { id: next.child.id, question: next.asked.id }
				});
		},
		answerQuestion(caller: string, id: string, question: string, answers: string[]) {
			const asked = childQuestion(caller, id, question);
			const values = answers.map((value, index) => {
				const field = asked.questions[index];
				if (!field?.options.length || asked.answers?.[index] === value) return value;
				const picks = field.multiSelect ? value.split('\n') : [value];
				const labels = picks.map((pick) => {
					if (field.options.some((option) => option.label === pick)) return pick;
					const matches = field.options.filter((option) => questionLabel(option.label) === pick);
					return matches.length === 1 ? matches[0].label : undefined;
				});
				return labels.every((label) => label !== undefined) ? labels.join('\n') : value;
			});
			answer(id, question, values, caller);
		},
		forwardQuestion(caller: string, id: string, question: string) {
			const asked = childQuestion(caller, id, question);
			if (!asked.open) error(409, 'This question is closed');
			if (asked.route === 'forwarded') return;
			store.append(
				{ type: 'workspace.questionForwarded', stream: `workspace:${id}`, data: { id, question } },
				{ actor: caller }
			);
		},
		forwardedQuestions: (id: string) =>
			childrenOf(id)
				.filter((child) => child.asking)
				.flatMap((child) =>
					routedQuestions(child, 'forwarded').map((question) => ({
						...question,
						workspaceId: child.id,
						title: child.title
					}))
				)
	};
}
