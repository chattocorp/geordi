import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentEvent, ForgeMessage } from '@geordi/protocol';
import { RESUME } from '@geordi/ui/actions';
import { describe, expect, it } from 'vitest';
import { EventStore, type GeordiEvent } from './events/index.ts';
import { createRepos } from './repos.ts';
import { createWorkspaces } from './workspaces.ts';

/** A lead at work, and teammates of whom only two may run at a time. */
function team({ lead: agent = 'claude' as const, mate = 'claude' as 'claude' | 'opencode' } = {}) {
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
			limits: { depth: 3, children: 2 }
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
		/** Ends a turn whose agent has read all it was told. */
		end(id: string, event: AgentEvent = { kind: 'turn.completed' }) {
			for (const m of [...sent])
				if (m.type === 'agent.message' && m.workspaceId === id && m.deliveryId)
					w.record(id, { kind: 'message.received', id: m.deliveryId });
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
