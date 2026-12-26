import { describe, expect, it } from 'vitest';
import { teamWork } from '#lib/server/team-work.ts';
import { memberSection, outlineWork, startsOpen, type WorkRow } from './outline-rows.ts';
import { keyOf, teamRoster, type Chat, type Pull, type Tree } from './team-work.ts';

const member = (id: string, worktreeId = id): Chat['members'][number] => ({
	id,
	name: id,
	worktreeId,
	title: 'Rooms',
	status: 'idle',
	agent: 'codex',
	archived: false,
	lastTurn: 'completed',
	asking: false,
	branch: 'rooms'
});
const local = (id: string, more: Partial<Tree> = {}): Tree => ({
	id,
	name: id,
	branch: 'rooms',
	title: 'Rooms',
	pull: null,
	files: 2,
	added: 5,
	removed: 1,
	uncommitted: 0,
	unpushed: 0,
	...more
});
const pull = (number: string, more: Partial<Pull> = {}): Pull => ({
	number,
	title: 'Pull request ' + number,
	state: 'open',
	...more
});
const detail = (number: string, branch: string, base: string) => ({
	number,
	branch,
	base,
	title: branch,
	url: null,
	state: 'open' as const,
	draft: false,
	checks: null,
	review: null
});
function outline(chat: Partial<Chat> = {}) {
	const team: Chat = {
		posts: [],
		pullDetails: {},
		members: ['Ada', 'Grace'].map((id) => member(id)),
		pulls: [],
		work: [],
		...chat
	};
	return outlineWork(teamRoster(team), team.pullDetails);
}
const shown = ({ key, pull, checkouts }: WorkRow) =>
	[key, pull && keyOf(pull), ...checkouts.map((c) => c.tree)].filter(Boolean).join(' ');

describe('the row of a worktree', () => {
	const row = ['Work', 'tree:Grace'];
	const release = [...row, 'release:Grace'];

	it('stays the same from the first change to the merge, and is a fresh one after it', () => {
		const work = [local('Grace', { pull: '7' })];
		const merged = pull('7', { state: 'merged', worktreeId: 'Grace' });
		const steps = [
			outline({ work: [local('Grace')] }),
			outline({ work, pulls: [pull('7', { worktreeId: 'Grace' })] }),
			outline({ pulls: [merged] })
		];
		for (const at of steps) {
			expect(at.rows.map(({ key }) => key)).toEqual(['tree:Ada', 'tree:Grace']);
			expect(at.treeRow('Grace')).toEqual(row);
			expect(at.treeSection('Grace', 'release')).toEqual(release);
			expect(at.done).toEqual([]);
		}
		expect(steps.map((at) => at.rows[1].pull?.state)).toEqual([undefined, 'open', 'merged']);
		expect(steps[2].pullRow(merged)).toEqual(row);

		// Continued on another branch.
		const past = pull('7', { state: 'merged' });
		const after = outline({ pulls: [past] });
		expect(after.rows.map(shown)).toEqual(['tree:Ada Ada', 'tree:Grace Grace']);
		expect(after.done.map(shown)).toEqual(['pull:#7 #7']);
		expect(after.pullRow(past)).toEqual(['Work', 'pulls:done', 'pull:#7']);
	});

	it('loses a dismissed pull request, and is where that leads', () => {
		const gone = pull('7', { state: 'merged', worktreeId: 'Grace', archived: true });
		const at = outline({ pulls: [gone] });
		expect(at.all.map(shown)).toEqual(['tree:Ada Ada', 'tree:Grace Grace']);
		expect(at.pullRow(gone)).toEqual(['Work']);
		expect(at.treeRow('Grace')).toEqual(row);
	});

	it('shows its own changes for those of its pull request', () => {
		const open = pull('7', { worktreeId: 'Grace' });
		const at = outline({ work: [local('Grace', { pull: '7' })], pulls: [open] });
		expect(at.pullSection(open, 'changes')).toEqual([...row, 'changes:Grace']);
		expect(at.pullSection(open, 'checks')).toEqual([...row, 'checks:pull:#7']);
	});
});

it('puts several worktrees on one pull request under the first of them', () => {
	const open = pull('7');
	const trees = ['Ada', 'Grace'].map((id) => local(id, { pull: '7' }));
	const at = outline({ work: trees, pulls: [open] });
	expect(at.rows.map(shown)).toEqual(['tree:Ada #7 Ada Grace']);
	expect(at.pullRow(open)).toEqual(['Work', 'tree:Ada']);
	expect(at.treeRow('Ada')).toEqual(['Work', 'tree:Ada', 'worktree:Ada']);
	expect(at.treeSection('Grace', 'tasks')).toEqual([
		'Work',
		'tree:Ada',
		'worktree:Grace',
		'tasks:Grace'
	]);
	expect(at.pullSection(open, 'changes')).toEqual(['Work', 'tree:Ada', 'changes:pull:#7']);
});

it('shows a pull request nobody has checked out after the worktrees, and a finished one in Done', () => {
	const open = pull('1', { repoId: 'website', reported: true });
	const closed = pull('1', { state: 'closed' });
	const at = outline({ pulls: [closed, open] });
	expect(at.rows.map(shown)).toEqual([
		'tree:Ada Ada',
		'tree:Grace Grace',
		'pull:website#1 website#1'
	]);
	expect(at.done.map(shown)).toEqual(['pull:#1 #1']);
	expect(at.pullSection(open, 'changes')).toEqual([
		'Work',
		'pull:website#1',
		'changes:pull:website#1'
	]);
	expect(at.pullSection(closed, 'checks')).toEqual([
		'Work',
		'pulls:done',
		'pull:#1',
		'checks:pull:#1'
	]);
});

it('shows a worktree that is not Geordi’s once: on its pull request, or by itself', () => {
	const on = { owner: 'Ada', path: '/rooms', branch: 'rooms', pull: '7' };
	const off = { owner: 'Ada', path: '/detached', branch: null };
	const at = outline({ pulls: [pull('7')], extraWorktrees: [on, off] });
	expect(at.rows.at(-1)!.extras).toMatchObject([on]);
	expect(at.extras).toMatchObject([off]);
});

describe('a stack', () => {
	it('follows the upstream branches, and keeps repositories apart', () => {
		const pullDetails = {
			'1': detail('1', 'images', 'design'),
			'2': detail('2', 'other', 'main'),
			'3': detail('3', 'design', 'main'),
			'4': detail('4', 'render', 'images'),
			'5': detail('5', 'api', 'design'),
			'other#3': detail('3', 'design', 'main')
		};
		const team = {
			members: [],
			pullDetails,
			pulls: Object.keys(pullDetails).map((key) =>
				key.includes('#') ? pull('3', { repoId: 'other' }) : pull(key, { reported: true })
			)
		};
		const keys = (rows: WorkRow[]) => rows.map(({ pull }) => keyOf(pull!));
		const find = (at: ReturnType<typeof outline>, key: string) =>
			at.all.find(({ pull }) => keyOf(pull!) === key)!;
		const at = outline(team);
		expect(keys(at.rows)).toEqual(['#2', '#3', 'other#3']);
		expect(keys(find(at, '#3').stacked)).toEqual(['#1', '#5']);
		expect(keys(find(at, '#1').stacked)).toEqual(['#4']);
		// What is above does not hide it, so there is nothing to unfold.
		expect(at.pullRow(pull('4'))).toEqual(['Work', 'pull:#4']);

		pullDetails['1'].base = 'main';
		expect(keys(outline(team).rows)).toContain('#1');
		// A cycle has no beginning.
		pullDetails['1'].base = 'render';
		expect(keys(outline(team).rows)).toContain('#4');
		// Two could be the base.
		pullDetails['2'].branch = 'design';
		expect(outline(team).rows).toHaveLength(6);
	});

	it('takes the worktree along', () => {
		const at = outline({
			work: [local('Ada', { pull: '1' }), local('Grace', { pull: '2' })],
			pulls: [pull('1', { worktreeId: 'Ada' }), pull('2', { worktreeId: 'Grace' })],
			pullDetails: { '1': detail('1', 'topics', 'rooms'), '2': detail('2', 'rooms', 'main') }
		});
		expect(at.rows.map(shown)).toEqual(['tree:Grace #2 Grace']);
		expect(at.rows[0].stacked.map(shown)).toEqual(['tree:Ada #1 Ada']);
		expect(at.treeRow('Ada')).toEqual(['Work', 'tree:Ada']);
	});
});

it('starts with the work open and the team folded, by keys that no browser has saved', () => {
	expect(memberSection('Ada', 'role')).toEqual(['section:team', 'member:Ada', 'role:member:Ada']);
	expect(startsOpen('section:team')).toBe(false);
	expect(startsOpen('Work')).toBe(true);
	// Else a section folded before they were joined would count as unfolded.
	expect(startsOpen('Worktrees')).toBe(false);
});

// From what the forge knows, not from a view made by hand: what it leaves out matters.
describe('two worktrees on the branch of one pull request', () => {
	function known(state: 'open' | 'merged' | 'closed', trees = ['Ada', 'Grace']) {
		const changes = {
			branch: 'rooms',
			files: [{ path: 'rooms.ts', added: 1, removed: 0 }],
			uncommitted: 0,
			unpushed: 0
		};
		const upstream = {
			localBranch: 'rooms',
			branch: 'rooms',
			pull: { ...detail('7', 'rooms', 'main'), state }
		};
		const chat = teamWork(
			{
				posts: [],
				replyCandidates: [],
				homeRepoId: 'chatto',
				members: ['Ada', 'Grace'].map((id) => member(id))
			},
			{
				get: (id) => (trees.includes(id) ? { changes, upstream } : null) as never,
				address: () => null,
				reported: () => null
			}
		);
		const roster = teamRoster(chat);
		return { chat, roster, ...outlineWork(roster, chat.pullDetails) };
	}

	it.each(['merged', 'closed'] as const)('stay in its row once it is %s', (state) => {
		for (const at of [known('open'), known(state)]) {
			expect(at.rows.map(shown)).toEqual(['tree:Ada #7 Ada Grace']);
			expect(at.done).toEqual([]);
			expect(at.treeRow('Grace')).toEqual(['Work', 'tree:Ada', 'worktree:Grace']);
		}
		// Nothing says in which of them to act.
		const { chat, roster } = known(state);
		expect(chat.pulls[0]).toMatchObject({ worktreeIds: ['Ada', 'Grace'] });
		expect(roster.treeFor(chat.pulls[0])).toBeUndefined();
	});

	it('leave it to the last one on it', () => {
		const at = known('merged', ['Grace']);
		expect(at.rows.map(shown)).toEqual(['tree:Ada Ada', 'tree:Grace #7 Grace']);
		expect(at.roster.treeFor(at.chat.pulls[0])).toBe('Grace');
	});
});

it('lists worktrees in the order they were made, not by teammate', () => {
	const linus = { ...member('Linus', 'Ada'), sessions: [member('Linus', 'Ada')] };
	linus.sessions.push({ ...member('Linus', 'second'), sessionId: 'second' });
	const vera = { ...member('Vera', 'Ada'), sessions: [member('Vera', 'Ada')] };
	vera.sessions.push({ ...member('Vera', 'first'), sessionId: 'first' });
	const at = outline({
		members: [member('Ada'), linus, vera],
		worktrees: ['Ada', 'first', 'second']
	});
	expect(at.rows.map(shown)).toEqual(['tree:Ada Ada', 'tree:first first', 'tree:second second']);
});
