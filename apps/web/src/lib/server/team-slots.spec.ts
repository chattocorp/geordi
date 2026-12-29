import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentEvent, ForgeMessage } from '@geordi/protocol';
import { RESUME } from '@geordi/ui/actions';
import { describe, expect, it, vi } from 'vitest';
import { teamConversation } from '../components/workspace/team-conversation.ts';
import type { Chat } from '../components/workspace/team-work.ts';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';

/** A lead at work, and teammates of whom only two may run at a time. */
function team(
	{ lead: agent = 'claude' as const, mate = 'claude' as 'claude' | 'opencode', children = 2 } = {},
	refreshAction?: NonNullable<Parameters<typeof createWorkspaces>[3]>['refreshAction']
) {
	const path = mkdtempSync(join(tmpdir(), 'geordi-slots-'));
	execFileSync('git', ['init', '-q', path]);
	const store = new EventStore<GeordiEvent>(
		join(mkdtempSync(join(tmpdir(), 'geordi-log-')), 'e.db')
	);
	const repo = createRepos(store).register(path);
	const sent: ForgeMessage[] = [];
	/** Another forge over the same log, as after a restart. */
	const open = () =>
		createWorkspaces(store, createRepos(store), (message) => (sent.push(message), true), {
			refreshAction,
			limits: { depth: 3, children }
		});
	let w = open();
	const lead = w.create({
		repoId: repo.id,
		agent,
		teamChat: true,
		prompt: 'Go',
		roster: ['Lead', 'Ada', 'Ben', 'Cleo', 'Dan'].map((label) => ({
			name: label.toLowerCase(),
			label,
			agent: label === 'Lead' ? agent : mate,
			description: label
		}))
	});
	const [ada, ben, cleo, dan] = w
		.teamChat(lead)!
		.members.map((m) => m.id)
		.filter((id) => id !== lead);

	const told = (id: string) =>
		sent.flatMap((m) =>
			m.type === 'agent.message' && m.workspaceId === id ? [m.prompt.split('\n').at(-1)!] : []
		);
	const self = {
		store,
		sent,
		repo,
		lead,
		ada,
		ben,
		cleo,
		dan,
		told,
		get w() {
			return w;
		},
		/** A lead's agent in another repository. */
		delegate(from = lead) {
			const path = mkdtempSync(join(tmpdir(), 'geordi-slots-'));
			execFileSync('git', ['init', '-q', path]);
			const other = createRepos(store).register(path).id;
			w = open();
			return w.agents.start(from, { repository: other, worktree: 'own', prompt: 'Go' }).id;
		},
		restart() {
			w = open();
			sent.length = 0;
		},
		post: (text: string, mentions: string[], options = {}) =>
			w.agents.postMessage(lead, text, mentions, options),
		running: () =>
			w
				.teamChat(lead)!
				.members.flatMap((m) => (m.status === 'running' && m.id !== lead ? m.id : [])),
		acknowledge(id?: string) {
			for (const m of [...sent])
				if (m.type === 'agent.message' && (!id || m.workspaceId === id) && m.deliveryId)
					w.record(m.workspaceId, { kind: 'message.received', id: m.deliveryId });
		},
		/** Ends a turn whose agent has read all it was told. */
		end(id: string, event: AgentEvent = { kind: 'turn.completed' }) {
			self.acknowledge(id);
			w.record(id, event);
		},
		waiting: () => w.teamChat(lead)!.waiting?.map((item) => [item.session, item.index]) ?? [],
		/** Fills both slots. */
		fill() {
			self.post('Work', [ada, ben]);
			expect(self.running()).toEqual([ada, ben]);
		}
	};
	return self;
}
const interrupted: AgentEvent = { kind: 'turn.failed', error: 'Cut off', interrupted: true };
const refusal = (message: RegExp) =>
	expect.objectContaining({
		body: expect.objectContaining({ message: expect.stringMatching(message) })
	});

describe('team messages at the limit of running agents', () => {
	it.each<[string, (t: ReturnType<typeof team>) => void]>([
		['completed', (t) => t.end(t.ada)],
		['failed', (t) => t.end(t.ada, { kind: 'turn.failed', error: 'Usage limit' })],
		['stopped', (t) => t.end(t.ada, { kind: 'turn.failed', error: 'Stopped' })]
	])('delivers when a turn %s', (_, free) => {
		const t = team();
		t.fill();
		expect(t.post('Review', [t.cleo])).toMatchObject({ pinged: [], waiting: ['Cleo'] });
		expect(t.w.teamChat(t.lead)!.posts.at(-1)).toMatchObject({ text: 'Review' });
		expect(t.told(t.cleo)).toEqual([]);
		expect(t.waiting()).toEqual([[t.cleo, 0]]);
		free(t);
		expect(t.told(t.cleo)).toEqual(['Review']);
		expect(t.running()).toEqual([t.ben, t.cleo]);
		expect(t.waiting()).toEqual([]);
	});

	it('delivers once an interrupted agent is archived, or its lead is at work again', () => {
		for (const free of [
			(t: ReturnType<typeof team>) => {
				const release = t.w.hold([t.ada], 'being archived', [t.ada]);
				t.w.archive(t.ada);
				expect(t.told(t.cleo)).toEqual([]);
				release();
			},
			(t: ReturnType<typeof team>) => {
				t.w.postToTeam(t.lead, 'Carry on without Ada', []);
				t.post('Also this', [t.dan]);
				expect(t.waiting()).toEqual([[t.dan, 0]]);
			}
		]) {
			const t = team();
			t.fill();
			t.post('Review', [t.cleo]);
			t.end(t.ada, interrupted);
			expect(t.told(t.cleo)).toEqual([]);
			free(t);
			expect(t.told(t.cleo)).toEqual(['Review']);
			expect(t.running()).toEqual([t.ben, t.cleo]);
		}
	});

	it('starts what waits as soon as the lead has new input after an interruption', () => {
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		for (const id of [t.ada, t.ben, t.lead]) t.end(id, interrupted);
		expect(t.told(t.cleo)).toEqual([]);
		t.w.postToTeam(t.lead, 'Carry on', []);
		expect(t.told(t.cleo)).toEqual(['Review']);
	});

	it('lets nobody overtake into the slot of an interrupted agent, which can resume in it', () => {
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		t.post('Docs', [t.dan]);
		t.end(t.ada, interrupted);
		expect(t.post('More docs', [t.dan])).toMatchObject({ waiting: ['Dan'] });
		expect(t.running()).toEqual([t.ben]);
		t.end(t.ben);
		expect(t.running()).toEqual([t.cleo]);
		expect(t.w.postToTeam(t.lead, RESUME.prompt, [t.ada], { action: 'retry' })).toMatchObject({
			pinged: ['Ada']
		});
		expect(t.running()).toEqual([t.ada, t.cleo]);
	});

	it('has the person’s word start an agent though all slots are those of interrupted ones', () => {
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		for (const id of [t.ada, t.ben]) t.end(id, interrupted);
		const posted = t.w.postToTeam(t.lead, 'Do this instead', [t.dan]);
		expect(posted).toMatchObject({ pinged: ['Dan'] });
		expect(posted).not.toHaveProperty('waiting');
		expect(t.running()).toEqual([t.cleo, t.dan]);
	});

	it('fills a slot that freed while the lead was held', () => {
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		const release = t.w.hold([t.lead], 'being restored');
		t.end(t.ada);
		expect(t.told(t.cleo)).toEqual([]);
		release();
		expect(t.told(t.cleo)).toEqual(['Review']);
	});

	it('keeps the slot of an agent whose archiving is refused, for what it has queued', () => {
		const t = team();
		const [own] = t.post('Second PR', [t.ada], { worktree: 'own' }).sessions!;
		t.post('Work', [t.ben]);
		t.w.agents.send(t.lead, own, 'Follow-up', false);
		for (const id of [t.cleo, t.dan]) t.post('Review', [id]);
		const release = t.w.hold([own], 'being archived', [own]);
		t.end(own);
		t.end(t.ben);
		expect(t.told(t.cleo)).toEqual(['Review']);
		expect(t.told(t.dan)).toEqual([]);
		release();
		expect(t.told(own)).toEqual(['Second PR', 'Follow-up']);
		expect(t.told(t.dan)).toEqual([]);
	});

	it('shows a reply that waits for the agent that assigned the work', () => {
		const t = team();
		t.fill();
		t.w.agents.postMessage(t.ada, 'Check this', [t.ben]);
		t.post('Review', [t.cleo]);
		t.end(t.ada);
		t.w.agents.postMessage(t.ben, 'Checked', [t.ada]);
		const chat = t.w.teamChat(t.lead)! as unknown as Chat;
		const post = chat.posts.at(-1)!.seq;
		expect(chat.waiting).toMatchObject([{ post, session: t.ada }]);
		expect(teamConversation(t.lead, [], chat).entries.has(post)).toBe(true);
	});

	it('keeps the slot of an agent that goes on with its queue, though its report wakes the lead', () => {
		const t = team();
		const other = t.delegate();
		t.post('Work', [t.ben]);
		t.end(t.lead);
		t.w.agents.send(t.lead, other, 'Second', false);
		t.post('Review', [t.cleo]);
		t.end(other);
		expect(t.told(other)).toEqual(['Go', 'Second']);
		expect(t.running()).toEqual([t.ben, other]);
		expect(t.told(t.cleo)).toEqual([]);
	});

	it('has an agent that a report wakes wait for a slot, too', () => {
		const t = team();
		t.fill();
		const other = t.delegate(t.ada);
		t.post('Review', [t.cleo]);
		t.end(t.ada);
		t.end(other);
		expect(t.running().sort()).toEqual([t.ben, t.cleo].sort());
		// It is Geordi's own notice, not an assignment to show or withdraw.
		expect(t.w.teamChat(t.lead)!.waiting).toBeUndefined();
		t.end(t.ben);
		expect(t.w.get(t.ada).status).toBe('running');
	});

	it('tells an agent of a question once there is a slot, and only while it is open', () => {
		for (const closed of [false, true]) {
			const t = team();
			t.fill();
			const other = t.delegate(t.ada);
			t.post('Review', [t.cleo]);
			t.end(t.ada);
			const heard = t.told(t.ada).length;
			const questions = [{ question: 'Choose', multiSelect: false, options: [] }];
			t.w.record(other, { kind: 'question', id: 'Q', questions });
			expect(t.running().sort()).toEqual([t.ben, t.cleo, other].sort());
			expect(() => t.delegate()).toThrow(refusal(/already running/));
			// It is still to be told after a restart, which tells it nothing by itself.
			t.restart();
			t.w.reconcile([t.lead, t.ben, t.cleo, other]);
			expect(t.told(t.ada)).toEqual([]);
			if (closed) t.w.record(other, { kind: 'question.closed', id: 'Q' });
			t.end(t.ben);
			expect(t.told(t.ada)).toHaveLength(closed ? 0 : 1);
			expect(heard).toBe(1);
			if (closed) continue;
			expect(t.sent.at(-1)).toMatchObject({ prompt: expect.stringContaining('request Q') });
			t.end(t.ada);
			t.w.reconcile([t.lead, t.cleo, other]);
			expect(t.told(t.ada)).toHaveLength(1);
		}
	});

	const ask = (t: ReturnType<typeof team>, agent: string, id: string) =>
		t.w.record(agent, {
			kind: 'question',
			id,
			questions: [{ question: `Choose ${id}`, multiSelect: false, options: [] }]
		});

	it.each([interrupted, { kind: 'turn.failed', error: 'Stopped' } satisfies AgentEvent])(
		'starts nobody for a question asked before a turn was cut off, even at the same time ($error)',
		(end) => {
			vi.useFakeTimers({ toFake: ['Date'] });
			try {
				const t = team();
				t.post('Work', [t.ada]);
				const other = t.delegate(t.ada);
				ask(t, other, 'Q1');
				t.end(t.ada, end);
				const before = t.told(t.ada).length;
				expect(t.w.get(t.ada).status).toBe('idle');
				t.restart();
				t.w.reconcile([other]);
				expect(t.told(t.ada)).toEqual([]);
				expect(before).toBe(1);
				// What is asked from then on does, also where the older question is still open.
				ask(t, other, 'Q2');
				expect(t.sent.at(-1)).toMatchObject({ prompt: expect.stringContaining('request Q2') });
			} finally {
				vi.useRealTimers();
			}
		}
	);

	it('hands a question to the person when the agent it would start is stopped', () => {
		const t = team();
		t.fill();
		const other = t.delegate(t.ada);
		t.post('Review', [t.cleo]);
		t.end(t.ada);
		ask(t, other, 'Q');
		t.post('More', [t.ada]);
		t.w.agents.stop(t.lead, t.ada);
		expect(t.w.forwardedQuestions(t.ada)).toMatchObject([{ id: 'Q', workspaceId: other }]);
		expect(t.waiting()).toEqual([]);
		t.restart();
		t.w.reconcile([t.lead, t.ben, t.cleo, other]);
		t.end(t.ben);
		t.end(t.cleo);
		expect(t.told(t.ada)).toEqual([]);
		t.w.answer(other, 'Q', ['Yes']);
		expect(t.sent.at(-1)).toMatchObject({ type: 'agent.answer', workspaceId: other });
	});

	it('hands it to the person also while the stopped agent is held', () => {
		const t = team();
		const [own] = t.post('Second PR', [t.ada], { worktree: 'own' }).sessions!;
		t.post('Work', [t.ben]);
		const other = t.delegate(own);
		t.post('Review', [t.cleo]);
		t.end(own);
		ask(t, other, 'Q');
		t.sent.length = 0;
		const release = t.w.hold([own], 'moving to a new branch');
		t.w.agents.stop(t.lead, own);
		expect(t.w.forwardedQuestions(own)).toMatchObject([{ id: 'Q' }]);
		release();
		t.end(t.ben);
		expect(t.told(own)).toEqual([]);
	});

	it('takes up an interrupted turn before it tells of an older question', () => {
		const t = team();
		t.fill();
		const other = t.delegate(t.ada);
		t.post('Review', [t.cleo]);
		t.post('Not acted on', [t.ada]);
		t.w.record(t.ada, interrupted);
		t.w.postToTeam(t.lead, 'Carry on without Ada', []);
		expect(t.running()).toContain(t.cleo);
		ask(t, other, 'Q');
		t.w.postToTeam(t.lead, RESUME.prompt, [t.ada], { action: 'retry' });
		t.sent.length = 0;
		t.end(t.ben);
		const messages = () =>
			t.sent.flatMap((m) => (m.type === 'agent.message' && m.workspaceId === t.ada ? [m] : []));
		expect(messages()).toMatchObject([{ prompt: expect.stringContaining('Not acted on') }]);
		t.end(t.ada);
		expect(messages()).toHaveLength(2);
		expect(messages()[1].prompt).toContain('request Q');
	});

	it('goes by the oldest question or message of each agent', () => {
		const t = team();
		t.fill();
		const first = t.delegate(t.ada);
		const second = t.delegate(t.ada);
		t.post('Review', [t.cleo]);
		t.end(t.ada);
		ask(t, second, 'Q1');
		t.post('For Dan', [t.dan]);
		ask(t, first, 'Q2');
		t.post('For Ada', [t.ada]);
		t.sent.length = 0;
		t.end(t.ben);
		// Ada's place is that of the first question, which she is told first.
		expect(t.told(t.dan)).toEqual([]);
		const prompts = t.sent.flatMap((m) =>
			m.type === 'agent.message' && m.workspaceId === t.ada ? [m.prompt] : []
		);
		expect(prompts).toEqual([
			expect.stringContaining('request Q1'),
			expect.stringContaining('For Ada')
		]);
		t.end(t.cleo);
		expect(t.told(t.dan)).toEqual(['For Dan']);
		t.end(t.ada);
		expect(t.sent.at(-1)).toMatchObject({ prompt: expect.stringContaining('request Q2') });
	});

	it('starts nobody elsewhere in the slot of an agent whose archiving may be refused', () => {
		const t = team();
		const [own] = t.post('Second PR', [t.ada], { worktree: 'own' }).sessions!;
		t.post('Work', [t.ben]);
		t.w.agents.send(t.lead, own, 'Follow-up', false);
		const release = t.w.hold([own], 'being archived', [own]);
		t.end(own);
		expect(() => t.delegate()).toThrow(refusal(/already running/));
		release();
	});

	it('does not let a new agent elsewhere overtake one that waits', () => {
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		t.end(t.ada, interrupted);
		expect(() => t.delegate()).toThrow(refusal(/already waiting for a free slot/));
	});

	it('gives a message for the next turn a turn of its own', () => {
		const t = team();
		t.fill();
		t.post('One', [t.cleo]);
		t.w.agents.send(t.lead, t.cleo, 'Steers');
		t.w.agents.send(t.lead, t.cleo, 'After that', false);
		t.end(t.ada);
		expect(t.told(t.cleo)).toEqual(['One', 'Steers']);
		t.end(t.cleo);
		expect(t.told(t.cleo)).toEqual(['One', 'Steers', 'After that']);
	});

	it('refuses, before anything is recorded, where no teammate may ever run', () => {
		const t = team({ children: 0 });
		const before = t.store.readAll().length;
		expect(() => t.post('Work', [t.ada], { worktree: 'own' })).toThrow(refusal(/is 0/));
		const { settings } = t.w.get(t.ada);
		for (const asked of [{}, { model: 'custom', effort: 'high' }])
			expect(() => t.w.agents.send(t.lead, t.ada, 'Work', undefined, asked)).toThrow(
				refusal(/0 agents/)
			);
		expect(t.w.get(t.ada).settings).toEqual(settings);
		expect(t.store.readAll()).toHaveLength(before);
	});

	it('releases the reserved slot when an action is obsolete before a teammate can start', async () => {
		const checked = Promise.withResolvers<{ changes: null; upstream: null }>();
		const refresh = vi.fn(() => checked.promise);
		const t = team({}, refresh);
		t.fill();
		t.w.postToTeam(t.lead, 'Fix errors', [t.cleo], {
			action: 'fix-checks',
			target: { branch: 'rooms', number: '42' }
		});
		t.post('Next', [t.dan]);
		expect(refresh).not.toHaveBeenCalled();
		t.end(t.ada);
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(t.running()).toEqual([t.ben]);
		checked.resolve({ changes: null, upstream: null });
		await vi.waitFor(() => expect(t.running()).toEqual([t.ben, t.dan]));
		expect(t.told(t.cleo)).toEqual([]);
		expect(t.waiting()).toEqual([]);
	});

	it('starts the longest waiting first, and never more than the limit', () => {
		const t = team();
		t.fill();
		t.post('Second', [t.dan]);
		t.post('Third', [t.cleo]);
		t.post('More for Dan', [t.dan]);
		t.end(t.ada);
		expect(t.running()).toEqual([t.ben, t.dan]);
		// All that waited for one session takes one slot, in order.
		expect(t.told(t.dan)).toEqual(['Second', 'More for Dan']);
		expect(t.w.get(t.dan).queue).toEqual([]);
		t.post('Again', [t.ada]);
		t.end(t.ben);
		expect(t.running()).toEqual([t.cleo, t.dan]);
		t.end(t.cleo);
		t.end(t.dan);
		expect(t.running()).toEqual([t.ada]);
	});

	it('fills two slots that free together with two agents', () => {
		const t = team();
		t.fill();
		for (const id of [t.cleo, t.dan]) t.post('Review', [id]);
		const release = t.w.hold([t.cleo, t.dan], 'moving to a new branch');
		t.end(t.ada);
		t.end(t.ben);
		expect(t.running()).toEqual([]);
		t.post('Meanwhile', [t.ada]);
		release();
		expect(t.running()).toEqual([t.ada, t.cleo]);
		t.end(t.ada);
		expect(t.running()).toEqual([t.cleo, t.dan]);
	});

	it('reaches the recipients it can, and has only the others wait', () => {
		const t = team();
		t.post('Work', [t.ada]);
		expect(t.post('All of you', [t.ada, t.ben, t.cleo])).toMatchObject({
			pinged: ['Ada', 'Ben'],
			waiting: ['Cleo']
		});
		expect(t.told(t.ada)).toEqual(['Work', 'All of you']);
		expect(t.told(t.ben)).toEqual(['All of you']);
		expect(t.running()).toEqual([t.ada, t.ben]);
	});

	it('gives a new worktree and a recruit their place at once, and starts them later', () => {
		const t = team();
		t.fill();
		const own = t.post('Second PR', [t.ada], { worktree: 'own' });
		const session = own.worktreeId!;
		expect(own).toMatchObject({ waiting: ['Ada'], sessions: [session] });
		const { added } = t.w.agents.addAgent(t.lead, 'Join us', {
			choice: { agent: 'claude' },
			offered: [{ agent: 'claude', models: [], efforts: [] }]
		} as never) as { added: { id: string } };
		// A reviewer can be sent to a worktree that is still to be made.
		t.post('Review it', [t.cleo], { worktree: session });
		expect(t.w.get(session)).toMatchObject({ worktreeId: session, status: 'idle' });
		t.end(t.ada);
		t.end(t.ben);
		expect(t.told(session)).toEqual(['Second PR']);
		expect(t.told(added.id)).toEqual(['Join us']);
	});

	it('has direct messages between members wait, and counts them when sent', () => {
		const t = team();
		t.fill();
		t.w.agents.send(t.lead, t.cleo, 'Look at this');
		expect(t.w.agents.reportWorkspace(t.lead, t.cleo)).toMatchObject({
			status: 'idle',
			waitingForSlot: true
		});
		const chat = t.w.teamChat(t.lead)!;
		expect(chat.handoffs).toMatchObject([{ text: 'Look at this', mentions: [t.cleo] }]);
		expect(chat.waiting).toMatchObject([{ post: chat.handoffs![0].seq, session: t.cleo }]);
		expect(t.w.agents.readChat(t.lead).members.find((m) => m.id === t.cleo)?.status).toBe(
			'waiting'
		);
		t.end(t.ada);
		expect(t.told(t.cleo)).toEqual(['Look at this']);
		expect(t.w.teamChat(t.lead)!.handoffs).toHaveLength(1);
	});

	it('counts towards the limit of a pair once, when submitted', () => {
		const t = team();
		t.fill();
		for (let i = 0; i < 49; i++) t.post(`Note ${i}`, [t.cleo]);
		t.w.agents.send(t.lead, t.cleo, 'The last');
		const before = t.store.readAll().length;
		expect(() => t.post('Too many', [t.cleo, t.dan])).toThrow(refusal(/Message limit reached/));
		expect(t.store.readAll()).toHaveLength(before);
		t.end(t.ada);
		expect(t.told(t.cleo)).toHaveLength(50);
		t.restart();
		expect(() => t.post('Too many', [t.cleo])).toThrow(refusal(/Message limit reached/));
		t.end(t.cleo);
		t.post('To someone else', [t.dan]);
	});

	it('has the person’s posts wait too, and lets them write to a waiting agent at once', () => {
		const t = team();
		t.fill();
		expect(t.w.postToTeam(t.lead, 'Please check', [t.cleo])).toMatchObject({ waiting: ['Cleo'] });
		t.w.steer(t.cleo, 'Right now');
		// What waited goes first.
		expect(t.told(t.cleo)).toEqual(['Please check', 'Right now']);
		expect(t.waiting()).toEqual([]);
	});

	it('still refuses an agent for another repository', () => {
		const t = team();
		t.fill();
		const path = mkdtempSync(join(tmpdir(), 'geordi-slots-'));
		execFileSync('git', ['init', '-q', path]);
		const other = createRepos(t.store).register(path);
		t.restart();
		expect(() =>
			t.w.agents.start(t.lead, { repository: other.id, worktree: 'own', prompt: 'Go' })
		).toThrow(refusal(/2 agents are already running/));
	});

	it('defers a completed turn during an archive and continues once if cancelled', () => {
		const t = team({ mate: 'opencode' });
		t.fill();
		t.post('One', [t.cleo]);
		t.post('Two', [t.cleo]);
		t.post('Later', [t.dan]);
		t.end(t.ada);
		const release = t.w.hold([t.cleo], 'being archived', [t.cleo]);
		t.end(t.cleo);
		expect(t.told(t.cleo)).toEqual(['One']);
		expect(t.told(t.dan)).toEqual([]);
		release();
		expect(t.told(t.cleo)).toEqual(['One', 'Two']);
		expect(t.told(t.dan)).toEqual([]);
		t.end(t.cleo);
		expect(t.told(t.dan)).toEqual(['Later']);
	});

	it('gives OpenCode, which can’t be steered, one message a turn', () => {
		const t = team({ mate: 'opencode' });
		t.fill();
		t.post('One', [t.cleo]);
		t.post('Two', [t.cleo]);
		t.post('Later', [t.dan]);
		t.end(t.ada);
		expect(t.told(t.cleo)).toEqual(['One']);
		t.end(t.cleo);
		// It keeps its slot for what is left.
		expect(t.told(t.cleo)).toEqual(['One', 'Two']);
		expect(t.running()).toEqual([t.ben, t.cleo]);
		t.end(t.cleo);
		expect(t.running()).toEqual([t.ben, t.dan]);
	});

	it('leaves nothing that starts an agent later once it is withdrawn, stopped or archived', () => {
		const gone: ((t: ReturnType<typeof team>) => void)[] = [
			(t) => t.w.dequeue(t.cleo, 0, t.w.get(t.cleo).queue[0]),
			(t) => t.w.agents.stop(t.lead, t.cleo),
			(t) => t.w.archive(t.cleo),
			(t) => {
				const release = t.w.hold([t.lead, t.ada, t.ben, t.cleo, t.dan], 'being archived', [
					t.dan,
					t.cleo,
					t.ben,
					t.ada,
					t.lead
				]);
				for (const id of [t.lead, t.ada, t.ben])
					t.end(id, { kind: 'turn.failed', error: 'Stopped' });
				for (const id of [t.dan, t.cleo, t.ben, t.ada, t.lead]) t.w.archive(id);
				release();
			}
		];
		for (const withdraw of gone) {
			const t = team();
			t.fill();
			t.post('Review', [t.cleo]);
			withdraw(t);
			t.end(t.ada);
			t.end(t.ben);
			t.restart();
			t.w.reconcile([]);
			expect(t.told(t.cleo)).toEqual([]);
			expect(t.w.get(t.cleo)).toMatchObject({ status: 'idle', queue: [] });
		}
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		expect(() => t.w.removeMember(t.lead, t.cleo, () => false)).toThrow(
			refusal(/Finish outstanding work/)
		);
	});

	it('takes up a failed turn before what waited for the agent', () => {
		const t = team();
		t.fill();
		t.end(t.ada, interrupted);
		t.w.postToTeam(t.lead, 'Go on', []);
		t.post('Take over', [t.cleo]);
		t.post('And then this', [t.ada]);
		t.w.postToTeam(t.lead, RESUME.prompt, [t.ada], { action: 'retry' });
		expect(t.waiting()).toHaveLength(2);
		t.end(t.ben);
		const { transcript } = t.w.get(t.ada);
		expect(transcript.filter((item) => item.kind === 'user').slice(1)).toMatchObject([
			{ resumes: true },
			{ text: expect.stringContaining('And then this') }
		]);
	});
});

describe('restarts while team messages wait', () => {
	it('keeps the next turn in its slot when the previous completion is replayed', () => {
		const t = team({ mate: 'opencode' });
		t.fill();
		t.post('One', [t.cleo]);
		t.post('Two', [t.cleo]);
		t.post('Later', [t.dan]);
		t.end(t.ada);
		t.acknowledge(t.cleo);
		t.w.record(t.cleo, { kind: 'turn.completed' }, 'cli/1');
		expect(t.told(t.cleo)).toEqual(['One', 'Two']);
		t.restart();
		t.w.reconcile([t.lead, t.ben, t.cleo]);
		t.w.record(t.cleo, { kind: 'turn.completed' }, 'cli/1');
		expect(t.told(t.cleo)).toEqual(['Two']);
		expect(t.running()).toEqual([t.ben, t.cleo]);
		expect(t.told(t.dan)).toEqual([]);
		t.end(t.cleo);
		expect(t.told(t.dan)).toEqual(['Later']);
	});

	it('fills only the completed slot when the daemon lost the other turn', () => {
		const t = team();
		t.fill();
		t.post('First', [t.cleo]);
		t.post('Second', [t.dan]);
		t.acknowledge();
		t.store.append({
			type: 'workspace.output',
			stream: `workspace:${t.ada}`,
			data: { id: t.ada, event: { kind: 'turn.completed' }, cursor: 'cli/1' }
		});
		t.restart();
		t.w.reconcile([t.lead]);
		expect(t.running()).toEqual([t.cleo]);
		expect(t.told(t.cleo)).toEqual(['First']);
		expect(t.waiting()).toEqual([[t.dan, 0]]);
		t.w.reconcile([t.lead, t.cleo]);
		expect(t.told(t.dan)).toEqual([]);
		t.end(t.cleo);
		expect(t.told(t.dan)).toEqual(['Second']);
	});

	it('delivers each once, when a slot frees after the restart', () => {
		const t = team();
		t.fill();
		t.post('First', [t.cleo]);
		t.post('Second', [t.cleo]);
		t.restart();
		expect(t.waiting()).toEqual([
			[t.cleo, 0],
			[t.cleo, 1]
		]);
		t.w.reconcile([t.lead, t.ada, t.ben]);
		expect(t.told(t.cleo)).toEqual([]);
		t.w.record(t.ada, { kind: 'turn.completed' }, 'cli/1');
		expect(t.told(t.cleo)).toEqual(['First', 'Second']);
		// The daemon says it again, and connects anew.
		t.w.record(t.ada, { kind: 'turn.completed' }, 'cli/1');
		for (const m of [...t.sent])
			if (m.type === 'agent.message')
				t.w.record(m.workspaceId, { kind: 'message.received', id: m.deliveryId! });
		t.restart();
		t.w.reconcile([t.lead, t.ben, t.cleo]);
		expect(t.told(t.cleo)).toEqual([]);
		expect(t.w.get(t.cleo).queue).toEqual([]);
	});

	it('fills a slot whose turn’s end was recorded just before the forge went away', () => {
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		t.store.append({
			type: 'workspace.output',
			stream: `workspace:${t.ada}`,
			data: { id: t.ada, event: { kind: 'turn.completed' }, cursor: 'cli/1' }
		});
		t.restart();
		t.w.reconcile([t.lead, t.ben]);
		t.w.record(t.ada, { kind: 'turn.completed' }, 'cli/1');
		expect(t.told(t.cleo)).toEqual(['Review']);
	});

	it('starts what was held when the forge went away, though its slot freed long before', () => {
		const t = team();
		t.fill();
		t.post('Review', [t.cleo]);
		t.w.hold([t.cleo], 'moving to a new branch');
		for (const id of [t.lead, t.ada, t.ben]) t.end(id);
		t.restart();
		expect(t.told(t.cleo)).toEqual([]);
		t.w.reconcile([]);
		expect(t.told(t.cleo)).toEqual(['Review']);
	});

	it('starts nobody when it opens after everything was interrupted, until the person resumes', () => {
		const t = team();
		t.fill();
		// One that completed a turn before must not look like one with a turn to follow.
		t.end(t.ben);
		t.post('Work', [t.cleo]);
		t.post('Review', [t.ben]);
		t.post('Docs', [t.dan]);
		t.restart();
		t.w.reconcile([]);
		for (const m of [t.lead, t.ada, t.cleo]) t.w.record(m, interrupted);
		expect(t.running()).toEqual([]);
		expect(t.told(t.ben)).toEqual([]);
		t.restart();
		t.w.reconcile([]);
		expect(t.running()).toEqual([]);

		t.w.postToTeam(t.lead, RESUME.prompt, [t.ada], { action: 'retry' });
		expect(t.running()).toEqual([t.ada]);
		// Cleo's slot is still Cleo's.
		t.end(t.ada);
		expect(t.running()).toEqual([t.ben]);
		expect(t.told(t.ben)).toEqual(['Review']);
	});
});
