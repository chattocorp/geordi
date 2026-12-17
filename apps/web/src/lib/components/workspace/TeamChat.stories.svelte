<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { tick, type ComponentProps } from 'svelte';
	import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
	import TeamChat from './TeamChat.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import TeamMessages from './TeamMessages.svelte';
	import TeamRoster from './TeamRoster.svelte';
	import { actionsFor, standingOf } from '@geordi/ui/actions';
	import { pullRevision } from '#lib/review.ts';
	import type { PullRequest } from '@geordi/protocol';
	import { fuzzyMatch } from '@geordi/protocol/fuzzy';
	import MessageView from './MessageView.svelte';
	import type { LoadDiff } from './DiffWindow.svelte';
	const progress =
		'I found a clipboard helper. I’m checking which of the ten copy buttons can use it.';
	const send = fn(async () => {});
	const revealConversation = fn();
	const onanswer = fn(async () => {});
	const followUp = 'Run the room permission tests and summarize the results.';
	const loadStats = fn(({ number }: { number: string }) => ({
		current: number === '4042' ? { files: 6, additions: 128, deletions: 34 } : null
	}));
	let revision = $state(1);
	let pushed = $state(false);
	const refresh = fn(() => {});
	const committedName = 'export const nameOf = (room: Room) => {\n  return room.name;\n};\n';
	const loadDiff = fn(({ workspaceId, path, scope }: Parameters<LoadDiff>[0]) => ({
		loading: false,
		refresh,
		get current() {
			if (workspaceId === 'Linus' && path === 'src/room-name.ts' && scope === 'unpushed')
				return { old: 'export const nameOf = (room: Room) => room.title;\n', new: committedName };
			if (workspaceId === 'Linus' && path === 'src/room-name.ts')
				return {
					old: committedName,
					new: 'export function displayName(room: Room) {\n  const name = room.name?.trim();\n  if (name) {\n    return name;\n  }\n  if (room.private) {\n    return room.members\n      .map((member) => member.name)\n      .join(", ");\n  }\n  return room.id;\n}\n'
				};
			if (workspaceId !== 'Grace' || path !== 'src/permissions.ts')
				return { unavailable: 'No changes yet' };
			return {
				old: 'export function canInvite(room: Room, user: User) {\n  return room.owner === user.id;\n}\n',
				new:
					'export function canInvite(room: Room, user: User) {\n  if (room.owner === user.id) return true;\n  return ' +
					(revision === 1 ? 'user.isAdmin' : 'room.admins.includes(user.id)') +
					';\n}\n'
			};
		}
	}));
	const at = '2026-12-16T10:00:00Z';
	const members = ['Ada', 'Linus', 'Grace'].map((name, i) => ({
		name,
		id: name,
		worktreeId: name,
		title: ['Rooms', 'API review', 'Room permissions'][i],
		agent: i === 0 ? ('claude' as const) : ('codex' as const),
		description: ['Coordination', 'API review', 'Room permissions'][i],
		status: i !== 2 ? ('running' as const) : ('idle' as const),
		...(i === 0 && {
			activity: {
				note: '',
				count: 1,
				tool: {
					icon: 'icon-[lucide--terminal]',
					label: 'Update the room picker and run the client validation tests',
					failed: false
				}
			}
		}),
		...(i === 1 && {
			activity: {
				note: 'I’m checking the client validation against the API.',
				count: 3,
				tool: { icon: 'icon-[lucide--file-text]', label: 'Read src/rooms.ts', failed: false }
			}
		}),
		archived: false,
		lastTurn: null,
		asking: false,
		silent: false,
		branch: 'rooms'
	}));
	const team = $state<ComponentProps<typeof TeamChat>['chat']['members']>(
		members.map((member, index) => ({
			...member,
			worktreeId: 'Ada',
			status: index === 0 ? 'running' : 'idle'
		}))
	);
	const motionAllowed = () => matchMedia('(prefers-reduced-motion: no-preference)').matches;
	const avatarMoves = (element: HTMLElement) =>
		element.querySelector('svg')!.getAnimations({ subtree: true }).length > 0;
	const rooms: ComponentProps<typeof TeamChat> = {
		id: 'Ada',
		title: 'Rooms 2.0',
		repoId: 'chatto',
		loadDiff,
		watchChanges: (key) => ({
			get current() {
				const id = key();
				if (!id) return undefined;
				return {
					id,
					version: revision,
					sections: undefined,
					comparisonTarget: 'main',
					branch: id === 'Grace' ? 'feat/room-permissions' : 'rooms',
					unavailable: null,
					unpushedFiles: pushed
						? []
						: [
								{
									path: 'src/room-name.ts',
									status: 'modified' as const,
									added: 3,
									removed: 1,
									version: 'committed'
								}
							],
					uncommittedFiles: [
						{
							path: 'src/room-name.ts',
							status: 'modified' as const,
							added: 12,
							removed: 3,
							version: String(revision)
						}
					],
					files: [
						{
							path: id === 'Linus' ? 'src/room-name.ts' : 'src/permissions.ts',
							status: 'modified' as const,
							added: 2,
							removed: 1,
							version: String(revision)
						}
					]
				};
			}
		}),
		loadStats,
		sections: [
			{ path: 'src', title: 'Application' },
			{ path: 'tests', title: 'Tests' }
		],
		loadThread: ({ number }) => ({
			current:
				number === '4042'
					? {
							pull: {
								summary: {
									number: '4042',
									title: 'Scoped role assignments',
									body: 'Roles now apply to a single room.',
									state: 'open',
									draft: false,
									base: 'main',
									url: null,
									review: 'approved',
									checks: null
								}
							}
						}
					: { problem: 'The pull request is unavailable.' }
		}),
		loadPull: () => ({
			current: {
				warning: null,
				files: [
					{
						path: 'src/rooms.ts',
						version: 'rooms-1',
						status: 'modified',
						added: 2,
						removed: 1,
						patch:
							'@@ -12,4 +12,5 @@\n export function createRoom(input: RoomInput) {\n-  const name = input.name.trim();\n+  const name = input.name?.trim();\n+  if (!input.private && !name) throw new Error("Missing name");\n   return saveRoom({ ...input, name });\n }'
					},
					{
						path: 'tests/rooms.test.ts',
						status: 'added',
						added: 1,
						removed: 0,
						version: 'test-1',
						patch: '@@ -0,0 +1 @@\n+expect(createRoom({ private: true }).name).toBeUndefined();'
					}
				]
			}
		}),
		send,
		onanswer,
		chat: {
			pullDetails: {
				'4050': {
					number: '4050',
					title: 'Optional private room names',
					body: 'Private rooms can now be created without a name. Public rooms still require one.',
					state: 'open',
					draft: false,
					base: 'main',
					url: null,
					review: 'pending',
					checks: { state: 'pending', total: 3, failed: 0, url: null }
				}
			},
			posts: [
				{
					seq: 1,
					author: null,
					text: 'Can we support private rooms without a name?',
					mentions: [],
					at
				},
				{
					seq: 2,
					author: 'Ada',
					text: '@Linus, please check whether the API requires a name.',
					mentions: ['Linus'],
					at
				},
				{
					seq: 3,
					author: 'Linus',
					text: 'The API already accepts an empty name. We need to adjust the client validation.',
					mentions: [],
					at
				},
				{
					seq: 4,
					author: 'Linus',
					text: 'I’ve updated the validation for private rooms.',
					linkedPulls: ['4050'],
					mentions: [],
					at
				}
			],
			members: [
				...members,
				{
					...members[2],
					id: 'Pip',
					name: 'Pip',
					worktreeId: 'Linus',
					lastTurn: 'completed',
					description: 'Code review'
				}
			],
			work: [
				{
					...members[2],
					added: 84,
					removed: 12,
					pull: null,
					uncommitted: 3,
					unpushed: null,
					files: 3,
					branch: 'feat/room-permissions'
				},
				{
					...members[1],
					files: 4,
					added: 54,
					removed: 18,
					pull: '4050',
					uncommitted: 1,
					uncommittedStats: { added: 12, removed: 3 },
					unpushed: 2,
					unpushedStats: { files: 1, added: 3, removed: 1 }
				}
			],
			pulls: [
				{
					number: '4050',
					stats: { files: 2, additions: 3, deletions: 1 },
					recipientId: 'Linus',
					checks: 'pending',
					state: 'open',
					title: 'Optional private room names'
				},
				{
					number: '4042',
					recipientId: 'Ada',
					checks: 'success',
					state: 'open',
					title: 'Scoped role assignments'
				},
				{ number: '4049', state: 'merged', title: 'Update release notes', stats: { files: 2 } }
			]
		}
	};
	const run = fn(async () => {});
	const checking: PullRequest = {
		...rooms.chat.pullDetails['4050']!,
		autoMerge: { enabled: false, canEnable: true, canDisable: false }
	};
	const ready: PullRequest = {
		...rooms.chat.pullDetails['4050']!,
		review: 'approved',
		checks: { state: 'success', total: 8, failed: 0, url: null }
	};
	const failing: PullRequest = {
		...ready,
		number: '4042',
		title: 'Scoped role assignments',
		body: 'Roles now apply to a single room.',
		review: 'changes_requested',
		checks: { state: 'failure', total: 8, failed: 2, url: null }
	};
	function pullControls(
		chat: ComponentProps<typeof TeamChat>['chat'],
		key: () => string | undefined
	) {
		return {
			get current() {
				const tree = chat.work.find((w) => w.id === key());
				const pull = tree?.pull && chat.pullDetails[tree.pull];
				if (!tree || !pull) return undefined;
				const state = {
					changes: {
						files: [],
						uncommitted: 0,
						unpushed: 0,
						incoming: pull === checking ? { branch: 'origin/main', commits: 1 } : null
					},
					upstream: {
						pull,
						forge: 'github',
						repo: 'app/chatto',
						repoUrl: null,
						branch: tree.branch,
						pushed: true,
						createUrl: null
					}
				};
				return {
					id: tree.id,
					branch: tree.branch,
					number: pull.number,
					revision: pullRevision(pull),
					standing: standingOf(state),
					actions: actionsFor(state),
					pending: [],
					disabled: false,
					problem: undefined,
					unreachable: null
				};
			},
			dismiss: fn(),
			run
		};
	}
	const review: ComponentProps<typeof TeamChat> = {
		...rooms,
		chat: {
			...rooms.chat,
			pullDetails: { '4050': ready, '4042': failing },
			members: members.map((m) => ({ ...m, status: 'idle', activity: undefined })),
			pulls: [ready, failing].map((p) => ({
				number: p.number,
				revision: pullRevision(p),
				title: p.title,
				state: 'open',
				stats: p === ready ? { files: 4, additions: 54, deletions: 18 } : undefined,
				checks: p.checks?.state,
				recipientId: p === ready ? 'Linus' : 'Grace'
			})),
			work: rooms.chat.work.map((w) => ({
				...w,
				pull: w.id === 'Linus' ? '4050' : '4042',
				uncommitted: 0,
				unpushed: 0
			}))
		},
		watchPullActions: (key) => pullControls(review.chat, key)
	};
	const parallel: ComponentProps<typeof TeamChat> = {
		...rooms,
		chat: {
			...review.chat,
			posts: [],
			members: members.map((m, i) => {
				const name = ['Coordinator', 'Developer', 'Reviewer'][i];
				const first = {
					...m,
					name,
					worktreeId: i ? 'Linus' : 'Ada',
					status: i === 1 ? ('running' as const) : ('idle' as const),
					lastTurn: 'completed' as const,
					activity: undefined,
					model: ['Sonnet', 'gpt-6.3-astra', 'Opus'][i]
				};
				if (!i) return first;
				const second = {
					...first,
					worktreeId: 'permissions',
					sessionId: i === 1 ? 'permissions' : 'permissions-review',
					branch: 'feat/room-permissions',
					status: 'running' as const
				};
				return { ...(i === 1 ? first : second), sessions: [first, second] };
			}),
			work: review.chat.work.map((t) => ({
				...t,
				name: 'Developer',
				id: t.id === 'Linus' ? 'Linus' : 'permissions',
				recipientId: 'Linus'
			})),
			pulls: review.chat.pulls.map((p) => ({
				...p,
				recipientId: 'Linus',
				worktreeId: p.number === '4050' ? 'Linus' : 'permissions'
			}))
		}
	};
	const activeTeam = $state(structuredClone(parallel.chat.members));
	const thinking = $state(structuredClone(parallel.chat.members));
	const inProgress: ComponentProps<typeof TeamChat>['chat'] = {
		...parallel.chat,
		pullDetails: { '4050': checking, '4042': failing },
		pulls: parallel.chat.pulls.map((p) =>
			p.number === '4050' ? { ...p, checks: 'pending', revision: pullRevision(checking) } : p
		)
	};
	const activeRooms: ComponentProps<typeof TeamChat> = {
		...parallel,
		watchPullActions: (key) => pullControls(inProgress, key),
		chat: {
			...inProgress,
			posts: rooms.chat.posts.slice(0, 3),
			members: parallel.chat.members.map((m, i) =>
				i === 0
					? {
							...m,
							status: 'running',
							activity: {
								note: 'I’ll check how private rooms handle invites before we change the rules.',
								count: 2,
								tool: {
									icon: 'icon-[lucide--file-text]',
									label: 'Read src/rooms.ts',
									failed: false
								}
							}
						}
					: m
			)
		}
	};
	const { Story } = defineMeta({
		parameters: { layout: 'fullscreen' },
		title: 'Workspace/Team chat',
		component: TeamChat
	});
	let linkedTeam: TeamChat;
</script>

<Story
	name="Sidebar pull request link"
	asChild
	play={async ({ canvas }) => {
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await userEvent.type(editor, 'Keep this draft');
		linkedTeam.revealWork('4042');
		await tick();
		const card = canvas.getByRole('button', { name: /Scoped role assignments/ });
		await expect(card).toHaveAttribute('aria-expanded', 'true');
		await expect(canvas.getByText('Roles now apply to a single room.')).toBeVisible();
		linkedTeam.revealWork('all');
		await tick();
		await expect(card).toHaveAttribute('aria-expanded', 'false');
		await expect(editor).toHaveTextContent('Keep this draft');
		await userEvent.clear(editor);
	}}
>
	<TeamChat {...parallel} bind:this={linkedTeam} />
</Story>

<Story
	name="Team ribbon message"
	args={{
		...review,
		chat: {
			...review.chat,
			posts: [
				{
					seq: 1,
					at,
					author: 'Grace',
					text: 'I opened the pull request for scoped role assignments.',
					mentions: []
				},
				{
					seq: 2,
					at,
					author: null,
					mentions: ['Grace'],
					text: 'The checks on pull request #4042 are failing. Find out which and why, fix the cause, then commit and push.',
					reference: { pull: '4042', worktreeId: 'Grace' }
				}
			]
		}
	}}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
		const log = within(canvas.getByRole('log'));
		await expect(log.getByText('You')).toBeVisible();
		await expect(log.getByText('@Grace')).toBeVisible();
		await userEvent.click(log.getByRole('button', { name: '#4042' }));
		await expect(canvas.getByRole('button', { name: /Scoped role assignments/ })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		await expect(canvas.getByText('Roles now apply to a single room.')).toBeVisible();
	}}
/>

<Story
	name="Pull request actions"
	args={review}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		run.mockClear();
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) await user.click(toggle);
		const first = canvas.getByRole('button', { name: /Scoped role assignments/ });
		const blocked = within(canvas.getByRole('group', { name: 'Scoped role assignments' }));
		await expect(first).toHaveAttribute('aria-expanded', 'false');
		await expect(blocked.getByText('Checks failing')).toBeVisible();
		await expect(blocked.queryByText('Checks failed')).toBeNull();
		await expect(canvas.getByText('Ready to merge')).toBeVisible();
		await expect(canvas.queryByRole('region', { name: 'Pull request' })).toBeNull();
		await user.click(blocked.getByRole('button', { name: 'Fix errors' }));
		await expect(run).toHaveBeenCalledWith('Grace', expect.objectContaining({ id: 'fix-checks' }));
		await user.click(blocked.getByRole('button', { name: 'Address review' }));
		await expect(run).toHaveBeenCalledWith(
			'Grace',
			expect.objectContaining({ id: 'address-review' })
		);
		await expect(first).toHaveAttribute('aria-expanded', 'false');
		await user.click(first);
		await expect(first).toHaveAttribute('aria-expanded', 'true');
		await expect(blocked.getAllByRole('group', { name: 'Next steps' })).toHaveLength(1);
		await expect(canvas.getByRole('tab', { name: 'Team', selected: true })).toBeVisible();
		await user.click(canvas.getByRole('button', { name: /Optional private room names/ }));
		await expect(first).toHaveAttribute('aria-expanded', 'false');
		await expect(blocked.getByText('Checks failing')).toBeVisible();
		const card = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		await expect(card.getByRole('region', { name: 'Pull request' })).toBeVisible();
		await expect(card.getByRole('link', { name: 'Open #4050 in repository' })).toHaveAttribute(
			'href',
			'/repos/chatto/pulls/4050'
		);
		await expect(card.getAllByText('Optional private room names')).toHaveLength(1);
		await expect(card.getByText('Ready to merge')).toBeVisible();
		await user.click(canvas.getByRole('button', { name: 'Merge PR' }));
		await expect(run).toHaveBeenCalledWith(
			'Linus',
			expect.objectContaining({ id: 'merge-pull', pullNumber: '4050' })
		);
		await expect(canvas.getByRole('button', { name: 'Review changes' })).toBeVisible();
		const work = within(canvas.getByRole('region', { name: 'Work' }));
		const roster = within(canvas.getByRole('complementary', { name: 'Team' }));
		await user.click(work.getByRole('button', { name: 'Fold' }));
		await expect(work.getByRole('button', { name: 'Unfold' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await expect(work.queryByRole('tabpanel')).toBeNull();
		await user.click(roster.getByRole('button', { name: 'Fold' }));
		await expect(work.getByRole('tabpanel', { name: 'Work' })).toBeVisible();
		await expect(roster.queryByRole('tabpanel')).toBeNull();
		await user.click(roster.getByRole('tab', { name: 'Team' }));
		await expect(roster.getByRole('tabpanel', { name: 'Team' })).toBeVisible();
		await user.click(work.getByRole('tab', { name: 'Changes' }));
		await expect(work.getByRole('region', { name: 'Changes' })).toBeVisible();
		await user.click(work.getByRole('tab', { name: 'Work' }));
		await expect(card.getByRole('region', { name: 'Pull request' })).toBeVisible();
	}}
/>

<Story
	name="Outdated pull actions"
	args={{
		...review,
		chat: {
			...review.chat,
			pulls: review.chat.pulls.map((p) =>
				p.number === '4050' ? { ...p, revision: 'new head' } : p
			),
			work: review.chat.work.map((tree) =>
				tree.id === 'Grace' ? { ...tree, branch: 'new-branch' } : tree
			)
		}
	}}
	play={async ({ canvas }) => {
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) await userEvent.click(toggle);
		await expect(canvas.getByText('Checks passed')).toBeVisible();
		await expect(canvas.getByText('Checks failed')).toBeVisible();
		await expect(canvas.queryByRole('group', { name: 'Next steps' })).toBeNull();
	}}
/>

<Story name="Working avatars" asChild>
	<div class="flex w-fit max-w-full flex-wrap gap-4 sheet-quiet p-4">
		{#each ['Coordinator', 'Developer', 'Reviewer', 'Ada', 'Pip', 'Orbit', 'Linus', 'Grace'] as name (name)}
			<TeamAvatar {name} working />
		{/each}
	</div>
</Story>

<Story
	name="Idle lead"
	asChild
	play={async ({ canvas }) => {
		await document.fonts.ready;
		const lead = canvas.getByRole('img', { name: 'Lead' });
		const tile = within(canvas.getByRole('link', { name: 'View Ada activity' }));
		await expect(lead).toBeVisible();
		await expect(lead.getBoundingClientRect().bottom).toBeLessThan(
			tile.getByText('Ada').getBoundingClientRect().top
		);
		await expect(tile.getByText('gpt-6.3-astra')).toBeVisible();
	}}
>
	<div class="w-88 max-w-full sheet-quiet">
		<TeamRoster
			id="Ada"
			members={[
				{
					...members[0],
					status: 'idle',
					activity: undefined,
					description: undefined,
					model: 'gpt-6.3-astra'
				}
			]}
			inspect={fn()}
		/>
	</div>
</Story>

<Story
	name="Team at work"
	asChild
	play={async ({ canvas }) => {
		const lead = canvas.getByRole('link', { name: 'View Coordinator activity' });
		await expect(lead).toHaveAccessibleDescription(/delegates implementation/);
		await expect(lead).not.toHaveTextContent('delegates implementation');
		await expect(lead).not.toHaveTextContent('Working…');
		await expect(within(lead).getByRole('img', { name: 'Coordinator is working' })).toBeVisible();
		await expect(lead.querySelector('time')).toHaveTextContent(/\d+s/);
		await expect(
			canvas.getByRole('link', { name: 'View Developer activity' }).querySelector('time')
		).toBeNull();
	}}
>
	<div class="w-148 max-w-full sheet-quiet">
		<TeamRoster
			id="Ada"
			members={[
				{
					...members[0],
					name: 'Coordinator',
					model: 'Sonnet',
					description:
						'Plans a task, delegates implementation to the developer and review to the reviewer.',
					turnStartedAt: new Date(Date.now() - 76000).toISOString(),
					activity: { note: '', count: 0, tool: undefined }
				},
				{
					...members[2],
					name: 'Developer',
					model: 'gpt-6.3-astra',
					description: 'Implements a change and runs the tests.'
				},
				{
					...members[1],
					name: 'Reviewer',
					model: 'Opus',
					agent: 'claude',
					description: 'Reviews changes for bugs.',
					status: 'idle'
				}
			]}
			inspect={fn()}
		/>
	</div>
</Story>

<Story
	name="Team activity"
	asChild
	play={async ({ canvas }) => {
		const lead = canvas.getByRole('link', { name: 'View Coordinator activity' });
		await expect(canvas.queryByRole('button', { name: /Ping |Add agent/ })).toBeNull();
		const bubble = canvas.getByText(progress).closest('[role=tooltip]')!;
		await expect(lead).toHaveAccessibleDescription(progress);
		await expect(lead).not.toHaveTextContent(progress);
		await waitFor(() => expect(bubble).toBeVisible());
		await expect(bubble.getBoundingClientRect().bottom).toBeLessThan(
			lead.getBoundingClientRect().top
		);
		await expect(lead).toHaveTextContent('Run command');
		const idle = canvas.getByRole('link', { name: 'View Developer activity' });
		const asking = canvas.getByRole('link', { name: 'View Reviewer activity' });
		await expect(asking).toHaveTextContent('Question');
		await expect(asking).toHaveAccessibleDescription(/Waiting for an answer/);
		await expect(idle.getBoundingClientRect().top).toBe(lead.getBoundingClientRect().top);
		await expect(asking.getBoundingClientRect().left).toBeGreaterThan(
			idle.getBoundingClientRect().left
		);
		await expect(asking.querySelector('time')).toBeNull();
		await expect(avatarMoves(asking)).toBe(false);
		await expect(avatarMoves(lead)).toBe(motionAllowed());
		await expect(avatarMoves(idle)).toBe(false);
		const top = idle.getBoundingClientRect().top;
		lead.focus();
		await expect(lead).toHaveFocus();
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(bubble).not.toBeVisible());
		await expect(idle.getBoundingClientRect().top).toBe(top);
		await userEvent.hover(lead);
		await waitFor(() => expect(bubble).toBeVisible());
		await expect(lead).toHaveAccessibleDescription(progress);
		await userEvent.unhover(lead);
		await userEvent.tab();
		await userEvent.tab({ shift: true });
		await waitFor(() => expect(bubble).toBeVisible());
	}}
>
	<div class="mt-24 w-88 max-w-full sheet-quiet">
		<TeamRoster
			id="Ada"
			members={[
				{
					...members[0],
					name: 'Coordinator',
					description: 'Plans tasks and delegates work',
					turnStartedAt: new Date(Date.now() - 25000).toISOString(),
					activity: {
						note: progress,
						count: 1,
						tool: { icon: 'icon-[lucide--terminal]', label: 'Run command', failed: false }
					}
				},
				{ ...members[2], name: 'Developer', description: 'Implementation' },
				{
					...members[1],
					name: 'Reviewer',
					description: 'Code review',
					asking: true,
					turnStartedAt: at
				}
			]}
			inspect={fn()}
		/>
	</div>
</Story>

<Story
	name="Rooms in progress"
	play={async ({ canvas }) => {
		run.mockClear();
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		await expect(card.getByRole('button', { name: /Optional private room names/ })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await expect(card.getAllByText('Checks running')).toHaveLength(1);
		const actions = within(card.getByRole('group', { name: 'Actions' }));
		const sync = actions.getByRole('button', { name: 'Sync 1 incoming commit' });
		await expect(actions.getAllByRole('button')).toEqual([
			sync,
			actions.getByRole('button', { name: 'Auto-merge' })
		]);
		await userEvent.click(sync);
		await expect(run).toHaveBeenCalledWith(
			'Linus',
			expect.objectContaining({ id: 'merge-upstream', incomingCommits: 1 })
		);
		await expect(card.queryByRole('region', { name: 'Pull request' })).toBeNull();
	}}
	args={activeRooms}
/>

{#snippet parallelPane(member: (typeof parallel.chat.members)[number])}
	<MessageView
		agent={member.agent}
		blocks={[
			{
				kind: 'user',
				text:
					member.branch === 'rooms'
						? 'Check the private room picker.'
						: 'Check the permission rules.'
			},
			{
				kind: 'agent',
				parts: [
					{
						kind: 'text',
						text:
							member.branch === 'rooms'
								? 'The picker shows participant names for unnamed rooms.'
								: 'The room permissions tests are running.'
					}
				]
			}
		]}
	/>
{/snippet}

<Story
	name="Thoughts above the composer"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const row = canvas.getByRole('group', { name: 'Team members' });
		const avatars = within(row);
		const [developer, other] = avatars.getAllByRole('link', {
			name: /Open conversation with Developer/
		});
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		const top = editor.getBoundingClientRect().top;
		const [dev, parallelDev] = thinking[1].sessions!;
		parallelDev.activity = undefined;
		const first = 'I’m checking the invite form against the validation rules.';
		const second =
			'I found a test for private rooms. I’ll try it with an empty name, then check whether the room picker still shows the participants when the name is blank.';
		const bubble = (note: string) => avatars.getByText(note).closest('[role=tooltip]')!;
		dev.activity = { note: first, count: 1, tool: undefined };
		await waitFor(() => expect(bubble(first)).toBeVisible());
		await expect(developer).toHaveAccessibleDescription(/invite form/);
		await expect(bubble(first).getBoundingClientRect().bottom).toBeLessThan(
			developer.getBoundingClientRect().top
		);
		await expect(bubble(first)).toHaveStyle({ pointerEvents: 'none' });
		await expect(editor).toHaveFocus();
		parallelDev.activity = { note: second, count: 1, tool: undefined };
		await waitFor(() => expect(bubble(first)).not.toBeVisible());
		await waitFor(() => expect(bubble(second)).toBeVisible());
		await expect(other).toHaveAccessibleDescription(/private rooms/);
		await expect(editor.getBoundingClientRect().top).toBe(top);
		await expect(canvas.getByRole('log')).not.toHaveTextContent(second);
		const before = bubble(second).textContent;
		const height = bubble(second).clientHeight;
		await user.hover(other);
		await expect(bubble(second).textContent).toBe(before);
		await expect(bubble(second).clientHeight).toBe(height);
		await expect(other).toHaveAttribute(
			'title',
			'Developer · #4042 · feat/room-permissions · Working'
		);
		await user.hover(developer);
		await waitFor(() => expect(bubble(first)).toBeVisible());
		await user.unhover(developer);
		other.focus();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(bubble(second)).not.toBeVisible());
		parallelDev.activity.count++;
		await tick();
		await expect(bubble(second)).not.toBeVisible();
		await user.tab({ shift: true });
		await expect(developer).toHaveFocus();
		await waitFor(() => expect(bubble(first)).toBeVisible());
		await user.click(editor);
		const update = 'I’ll add an assertion for the placeholder.';
		dev.activity.note = update;
		await waitFor(() => expect(bubble(update)).toBeVisible());
		await expect(editor).toHaveFocus();
	}}
>
	<TeamChat
		{...activeRooms}
		chat={{ ...activeRooms.chat, members: thinking }}
		agentPane={parallelPane}
	/>
</Story>

<Story
	name="Active agents"
	asChild
	play={async ({ canvas }) => {
		const row = canvas.getByRole('group', { name: 'Team members' });
		await expect(canvas.getByRole('log')).not.toContainElement(row);
		const [lead, developer, otherDeveloper, idleReviewer, reviewer] =
			within(row).getAllByRole('link');
		await expect(lead).toHaveAccessibleName(/Open conversation with Coordinator/);
		await expect(developer).toHaveAccessibleName(
			'Open conversation with Developer · #4050 · rooms'
		);
		await expect(otherDeveloper).toHaveAccessibleName(
			'Open conversation with Developer · #4042 · feat/room-permissions'
		);
		await expect(idleReviewer).toHaveAccessibleName(/Reviewer · #4050/);
		await expect(reviewer).toHaveAccessibleName(/Reviewer · #4042/);
		await expect(within(row).queryByRole('button')).toBeNull();
		await expect(row.children).toHaveLength(5);
		for (const icon of [lead, idleReviewer]) {
			await expect(avatarMoves(icon)).toBe(false);
			await expect(Number(getComputedStyle(icon).opacity)).toBeLessThan(0.5);
		}
		for (const icon of [developer, otherDeveloper, reviewer]) {
			await expect(icon).toBeVisible();
			await expect(avatarMoves(icon)).toBe(motionAllowed());
		}

		const user = userEvent.setup();
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const editor = main.getByRole('combobox', { name: 'Message' });
		const chat = main.getByRole('tab', { name: 'Team Chat' });
		const target = '/workspaces/permissions?activity=1&agent=permissions-review';
		await expect(reviewer).toHaveAttribute('href', target);
		send.mockClear();
		revealConversation.mockClear();
		await expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			editor.getBoundingClientRect().top
		);
		await user.type(editor, 'Check both changes');
		await user.click(lead);
		await expect(main.getByRole('tabpanel', { name: 'Coordinator' })).toBeVisible();
		await expect(row).not.toBeVisible();
		await user.click(chat);
		await expect(editor).toHaveTextContent('Check both changes');
		// The reviewer is active in the second checkout, even with the first PR open.
		const other = canvas.queryByRole('button', { name: /Optional private room names/ });
		if (other) await user.click(other);
		await user.click(reviewer);
		await expect(main.getByRole('tabpanel', { name: 'Reviewer' })).toBeVisible();
		await expect(main.getByRole('link', { name: 'Open full workspace' })).toHaveAttribute(
			'href',
			target
		);
		await user.click(chat);
		await expect(editor).toHaveTextContent('Check both changes');
		await user.click(reviewer);
		await expect(revealConversation).toHaveBeenCalledTimes(1);
		await user.click(chat);
		otherDeveloper.focus();
		await user.keyboard('{Enter}');
		await expect(main.getByRole('tabpanel', { name: 'Developer' })).toBeVisible();
		await expect(main.getByRole('link', { name: 'Open full workspace' })).toHaveAttribute(
			'href',
			'/workspaces/permissions?activity=1'
		);
		await expect(main.getAllByRole('tab')).toHaveLength(2);
		await user.click(chat);
		await user.click(developer);
		await expect(main.getByRole('link', { name: 'Open full workspace' })).toHaveAttribute(
			'href',
			'/workspaces/Linus?activity=1'
		);
		await user.click(main.getByRole('button', { name: 'Close' }));
		// A completed session keeps its place and still opens its own conversation.
		const position = reviewer.getBoundingClientRect().left;
		const first = activeTeam[1].sessions![0];
		first.status = 'idle';
		first.lastTurn = 'completed';
		await tick();
		await expect(avatarMoves(developer)).toBe(false);
		await expect(avatarMoves(otherDeveloper)).toBe(motionAllowed());
		await expect(reviewer.getBoundingClientRect().left).toBe(position);
		await user.click(developer);
		await expect(main.getByRole('link', { name: 'Open full workspace' })).toHaveAttribute(
			'href',
			'/workspaces/Linus?activity=1'
		);
		first.status = 'running';
		await user.click(main.getByRole('button', { name: 'Close' }));
		await user.click(editor);
		await user.keyboard('{Enter}');
		await expect(send).toHaveBeenCalledWith('Check both changes', []);
		if (other) await user.click(other);
	}}
>
	<TeamChat
		{...parallel}
		chat={{ ...parallel.chat, members: activeTeam, posts: rooms.chat.posts.slice(0, 1) }}
		agentPane={parallelPane}
		{revealConversation}
	/>
</Story>

<Story
	name="Reviewer with a background task"
	args={{
		...review,
		chat: {
			...review.chat,
			members: review.chat.members.map((member, index) => ({
				...member,
				name: ['Coordinator', 'Developer', 'Reviewer'][index],
				lastTurn: 'completed',
				...(index === 2 && { backgroundCount: 1 })
			}))
		}
	}}
	play={async ({ canvas }) => {
		const composer = canvas.getByRole('combobox', { name: 'Message' });
		await expect(composer.closest('[data-live]')).toBeInTheDocument();
		const row = canvas.getByRole('group', { name: 'Team members' });
		const reviewer = within(row).getByRole('link', { name: /Open conversation with Reviewer/ });
		await expect(reviewer).toHaveAccessibleDescription(/Reviewer .* · Working/);
		await expect(avatarMoves(reviewer)).toBe(motionAllowed());
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) await userEvent.click(toggle);
		const tile = canvas.getByRole('link', { name: 'View Reviewer activity' });
		await expect(within(tile).getByRole('img', { name: 'Reviewer is working' })).toBeVisible();
		await expect(within(tile).getByText('Background')).toBeVisible();
		await expect(avatarMoves(tile)).toBe(motionAllowed());
		await userEvent.hover(tile);
		await waitFor(() => expect(canvas.getByText('1 background task')).toBeVisible());
		await userEvent.unhover(tile);
	}}
/>

<Story
	name="Rooms with a large team"
	args={{
		...activeRooms,
		chat: {
			...activeRooms.chat,
			members: [
				...activeRooms.chat.members,
				...['Pip', 'Atlas', 'Mira', 'Ada', 'Linus', 'Grace'].map((name, i) => ({
					...members[2],
					id: name + '-team',
					worktreeId: name + '-team',
					name,
					model: ['Sonnet', 'gpt-6.3-astra', 'Opus'][i % 3],
					agent: i % 3 === 1 ? ('codex' as const) : ('claude' as const),
					asking: i === 2,
					status: i === 1 || i === 2 ? ('running' as const) : ('idle' as const),
					activity:
						i === 1
							? {
									note: '',
									count: 1,
									tool: { icon: 'icon-[lucide--terminal]', label: 'Run tests', failed: false }
								}
							: undefined
				}))
			]
		}
	}}
	play={async ({ canvas }) => {
		const row = canvas.getByRole('group', { name: 'Team members' });
		// Five sessions in the original group, plus Atlas and Mira. The other presets have no work yet.
		await expect(row.children).toHaveLength(7);
		await expect(row.firstElementChild!.getBoundingClientRect().top).toBe(
			row.lastElementChild!.getBoundingClientRect().top
		);
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) await userEvent.click(toggle);
		const team = within(canvas.getByRole('complementary', { name: 'Team' }));
		const panel = team.getByRole('tabpanel');
		const agents = team.getAllByRole('link');
		await expect(agents).toHaveLength(9);
		await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
		await expect(agents[0].getBoundingClientRect().top).toBe(agents[1].getBoundingClientRect().top);
		await expect(agents[8].getBoundingClientRect().top).toBeGreaterThan(
			agents[0].getBoundingClientRect().top
		);
		const tip = team.getByText(/I’ll check how private rooms/).closest('[role=tooltip]')!;
		await waitFor(() => expect(tip).toBeVisible());
		await expect(tip.getBoundingClientRect().left).toBeGreaterThanOrEqual(
			panel.getBoundingClientRect().left
		);
	}}
/>

<Story
	name="Direct handoffs"
	args={{
		...parallel,
		chat: {
			...parallel.chat,
			posts: [
				{
					seq: 1,
					author: null,
					text: 'Open a separate PR for room permissions.',
					mentions: [],
					at
				},
				{
					seq: 3,
					author: 'Ada',
					text: 'The permissions work is on a separate branch. You can merge the two PRs independently.',
					mentions: [],
					at
				}
			],
			handoffs: [
				{
					seq: 2,
					author: 'Ada',
					mentions: ['Linus'],
					text: 'Check who can invite members.\n\nCover private rooms and disabled accounts in the tests.',
					at
				},
				{
					seq: 4,
					author: 'Ada',
					mentions: ['Linus'],
					text: 'Send me the test results before you push.',
					at
				}
			]
		}
	}}
	play={async ({ canvas }) => {
		const log = within(canvas.getByRole('log'));
		const entries = log.getAllByRole('article');
		await expect(entries).toHaveLength(4);
		await expect(entries[1]).toHaveTextContent('Check who can invite members.');
		await expect(entries[2]).toHaveTextContent('The permissions work');
		await expect(entries[3]).toHaveTextContent('Send me the test results');
		const brief = within(entries[1]).getByText('Check who can invite members.');
		await expect(entries[1]).not.toHaveTextContent('disabled accounts');
		await userEvent.click(brief);
		await expect(entries[1]).toHaveTextContent('disabled accounts');
		await userEvent.click(brief);
	}}
/>

<Story
	name="Team pings"
	asChild
	play={async ({ canvas }) => {
		const [request, reply, latest, continuation] = canvas.getAllByRole('article');
		const avatarBox = (post: HTMLElement) => post.querySelector('svg')!.getBoundingClientRect();
		const { width, height, left } = avatarBox(latest);
		await expect(width).toBe(24);
		await expect(height).toBe(width);
		for (const handoff of [request, reply]) {
			await expect(avatarBox(handoff)).toMatchObject({ width, height, left });
		}
		const textLeft = latest.querySelector('header')!.getBoundingClientRect().left;
		await expect(continuation.querySelector('p')!.getBoundingClientRect().left).toBe(textLeft);
		const summary = within(request).getByText('Implement the clipboard helper');
		await expect(summary).toBeVisible();
		await expect(request).not.toHaveTextContent('in this shared worktree');
		await userEvent.click(summary);
		const ping = within(request).getByText('@Developer');
		await expect(ping.closest('p')).toHaveTextContent('@Developer: please implement');
		await expect(ping).toHaveClass('badge', 'tone-accent');
		await userEvent.click(summary);
		await expect(request).not.toHaveTextContent('in this shared worktree');
		await expect(within(reply).getByText('Reviewer')).toBeVisible();
		await expect(reply).toHaveTextContent('The clipboard helper is ready.');
		await expect(latest.querySelector('summary')).toBeNull();
		await expect(avatarMoves(request)).toBe(false);
		await expect(avatarMoves(reply)).toBe(false);
		await expect(avatarMoves(latest)).toBe(motionAllowed());
		await expect(continuation.querySelector('svg')).toBeNull();
		await expect(continuation.nextElementSibling).toBeNull();
	}}
>
	<div class="max-w-xl sheet">
		<TeamMessages
			id="Ada"
			chat={{
				members: members.map((m, i) => ({
					...m,
					asking: m.id === 'Linus',
					name: ['Coordinator', 'Developer', 'Reviewer'][i]
				})),
				posts: [
					{
						seq: 1,
						author: 'Ada',
						summary: 'Implement the clipboard helper',
						text: '@Developer: please implement the clipboard helper in this shared worktree on the current branch.',
						mentions: ['Linus'],
						at
					},
					{
						seq: 2,
						author: 'Linus',
						text: 'The clipboard helper is ready. Could you review the copy buttons?',
						mentions: ['Grace'],
						at
					},
					{
						seq: 3,
						author: 'Ada',
						text: 'I’ll check the keyboard shortcuts.',
						mentions: [],
						at
					},
					{
						seq: 4,
						author: 'Ada',
						text: 'I’ll also test the context menu.',
						mentions: [],
						at
					}
				],
				work: [],
				pullDetails: {},
				pulls: []
			}}
			pending={false}
			ping={fn()}
			{onanswer}
			revisit={fn()}
		/>
	</div>
</Story>

<Story
	name="Shared worktree"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			members: members.map((m, i) => ({
				...m,
				name: ['Coordinator', 'Developer', 'Reviewer'][i],
				worktreeId: 'Ada',
				status: 'idle' as const,
				lastTurn: 'completed' as const,
				model: ['Sonnet', 'gpt-6.3-astra', 'gpt-6.2-sol'][i]
			})),
			pulls: [{ ...rooms.chat.pulls[0], recipientId: 'Ada' }],
			work: [
				{
					...rooms.chat.work[1],
					id: 'Ada',
					name: 'Coordinator',
					files: 2,
					added: 3,
					removed: 1,
					uncommitted: 0,
					unpushed: 0
				}
			],
			posts: [
				{
					seq: 1,
					at,
					author: null,
					text: 'Make names optional for private rooms. Keep them required for public rooms.',
					mentions: []
				},
				{
					seq: 2,
					at,
					author: 'Ada',
					mentions: ['Linus'],
					summary: 'Update room name validation',
					text: '@Developer, allow private rooms without a name. Keep the existing validation for public rooms. Add tests for both cases and run them.'
				},
				{
					seq: 3,
					at,
					author: 'Linus',
					mentions: ['Ada'],
					summary: 'Validation updated, both tests pass',
					text: '@Coordinator, the API already accepts an empty name. I changed the client validation and added tests for both room types. Please ask for a review.'
				},
				{
					seq: 4,
					at,
					author: 'Ada',
					mentions: ['Grace'],
					summary: 'Review the room picker',
					text: '@Reviewer, please check the change in our shared worktree. Can users still find a private room if it has no name?'
				},
				{
					seq: 5,
					at,
					author: 'Grace',
					mentions: ['Ada'],
					summary: 'Found a blank label in the picker',
					text: '@Coordinator, the room picker uses the room name as its only label. An unnamed room leaves a blank row. Use the participant names as a fallback.'
				},
				{
					seq: 6,
					at,
					author: 'Ada',
					mentions: ['Linus'],
					summary: 'Show participants for unnamed rooms',
					text: '@Developer, use the participant names in the picker when the room has no name. Add a regression test for the blank row.'
				},
				{
					seq: 7,
					at,
					author: 'Linus',
					mentions: ['Ada'],
					summary: 'Picker fixed, all three tests pass',
					text: '@Coordinator, the picker now shows participant names for unnamed rooms. I ran all three tests. Please open the pull request.'
				},
				{
					seq: 8,
					at,
					author: 'Ada',
					mentions: [],
					linkedPulls: ['4050'],
					text: 'You can now leave the name blank for a private room. The picker shows the participants instead. Public rooms still require a name.\n\nAll three tests passed. The pull request is ready for review.'
				}
			]
		}
	}}
/>

<Story
	name="Coordinator question"
	args={{
		...parallel,
		chat: {
			...parallel.chat,
			members: parallel.chat.members.map((m) =>
				m.id === 'Ada' ? { ...m, status: 'running' as const, asking: true, lastTurn: null } : m
			),
			posts: rooms.chat.posts.slice(0, 3),
			questions: [
				{
					seq: 4,
					author: 'Ada',
					workspaceId: 'Ada',
					at,
					request: {
						kind: 'question',
						id: 'name',
						at,
						open: true,
						answers: null,
						questions: [
							{
								question: 'What should we show in the sidebar for a private room without a name?',
								multiSelect: false,
								options: [
									{
										label: 'Member names (Recommended)',
										description: 'Show the first two names and a count for the rest.'
									},
									{ label: 'Private room' }
								]
							}
						]
					}
				}
			]
		}
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		send.mockClear();
		onanswer.mockClear();
		const log = within(canvas.getByRole('log'));
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, 'Keep this draft');
		const prompt = log.getByText(/What should we show/);
		await expect(prompt.closest('article')).toHaveTextContent('Coordinator');
		await expect(canvas.queryByText(/View activity/)).toBeNull();
		await user.click(log.getByRole('button', { name: /Member names/ }));
		await user.click(log.getByRole('button', { name: 'Answer' }));
		await expect(onanswer).toHaveBeenCalledWith('Ada', 'name', ['Member names (Recommended)']);
		await expect(send).not.toHaveBeenCalled();
		await expect(editor).toHaveTextContent('Keep this draft');
		await expect(canvas.getByRole('tab', { name: 'Team Chat' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await user.click(editor);
		await user.keyboard('{Enter}');
		await expect(send).toHaveBeenCalledWith('Keep this draft', []);
	}}
/>

<Story
	name="Questions across worktrees"
	args={{
		...parallel,
		chat: {
			...parallel.chat,
			posts: rooms.chat.posts.slice(0, 1),
			questions: [
				{
					seq: 2,
					author: 'Linus',
					workspaceId: 'Linus',
					at,
					request: {
						kind: 'question',
						id: 'choice',
						at,
						open: false,
						answers: ['Room admins'],
						questions: [{ question: 'Who can rename a room?', options: [], multiSelect: false }]
					}
				},
				{
					seq: 3,
					author: 'Linus',
					workspaceId: 'permissions',
					at,
					request: {
						kind: 'question',
						id: 'choice',
						at,
						open: true,
						answers: null,
						questions: [{ question: 'Who can invite guests?', options: [], multiSelect: false }]
					}
				}
			]
		}
	}}
	play={async ({ canvas }) => {
		onanswer.mockClear();
		const log = within(canvas.getByRole('log'));
		await expect(log.getByText('Room admins')).toBeVisible();
		await expect(log.getByText('Who can invite guests?').closest('article')).toHaveTextContent(
			'feat/room-permissions'
		);
		await userEvent.type(log.getByRole('textbox'), 'Everyone{Enter}');
		await expect(onanswer).toHaveBeenCalledTimes(1);
		await expect(onanswer).toHaveBeenCalledWith('permissions', 'choice', ['Everyone']);
	}}
/>

<Story
	name="Lead follow-up"
	args={{
		...rooms,
		id: 'Grace',
		leadSuggestion: followUp,
		chat: {
			...rooms.chat,
			posts: [
				{ seq: 1, at, author: null, text: 'Can guests rename a private room?', mentions: [] },
				{
					seq: 2,
					at,
					author: 'Grace',
					text: 'Only room admins can change the name now. I added a regression test for guests.',
					mentions: []
				}
			]
		}
	}}
/>

<Story
	name="Team composer"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		send.mockClear();
		await expect(canvas.getByRole('heading', { name: 'Rooms 2.0' })).toHaveAttribute(
			'title',
			'Rooms 2.0'
		);
		await expect(canvas.getByText('Chatto · Team Chat')).toBeVisible();
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		const form = editor.closest('form')!;
		const offer = () => canvas.queryByRole('button', { name: followUp });
		const row = canvas.getByRole('group', { name: 'Team members' });
		const avatars = () => within(row).getAllByRole('link');
		const working = () => within(row).queryAllByRole('link', { description: /\bWorking\b/ });
		await expect(editor).toHaveFocus();
		await expect(form).toHaveAttribute('data-live');
		await expect(avatars()).toHaveLength(1);
		await expect(avatars()[0]).toHaveAccessibleName(/Open conversation with Ada/);
		team[1].status = 'running';
		await tick();
		const agents = avatars();
		await expect(agents).toHaveLength(2);
		await waitFor(() => expect(agents[1]).toBeVisible());
		await expect(working()).toHaveLength(2);
		await expect(editor).toHaveFocus();
		await expect(offer()).toBeNull();
		const control =
			canvas.queryByRole('button', { name: 'Team & work' }) ??
			canvas.getByRole('link', { name: 'View Linus activity' });
		control.focus();
		team[0].status = 'idle';
		await tick();
		await expect(form).toHaveAttribute('data-live');
		await expect(offer()).toBeVisible();
		team[1].status = 'idle';
		team[1].lastTurn = 'completed';
		await tick();
		await expect(form).not.toHaveAttribute('data-live');
		await expect(working()).toHaveLength(0);
		await expect(row).toBeVisible();
		for (const agent of agents) {
			await expect(agent).toBeVisible();
			await expect(avatarMoves(agent)).toBe(false);
		}
		team[0].status = 'running';
		await tick();
		await expect(form).toHaveAttribute('data-live');
		await expect(working()).toEqual([agents[0]]);
		await expect(avatarMoves(agents[0])).toBe(motionAllowed());
		await expect(control).toHaveFocus();
		await expect(offer()).toBeNull();
		team[0].status = 'idle';
		team[1].status = 'running';
		await tick();
		await user.type(editor, '@Linus{Enter}');
		await expect(offer()).toBeNull();
		await expect(editor).toHaveFocus();
		await expect(canvas.getByRole('button', { name: 'Send' })).toBeDisabled();
		await user.click(canvas.getByRole('button', { name: 'Remove @Linus' }));
		await expect(offer()).toBeVisible();
		await user.click(offer()!);
		await expect(send).toHaveBeenCalledTimes(1);
		await expect(send).toHaveBeenCalledWith(followUp, []);
		await expect(offer()).toBeNull();
		team[1].archived = true;
		await tick();
		await expect(avatars()).toHaveLength(1);
		team[1].archived = false;
		team[1].status = 'idle';
		team[1].lastTurn = null;
		team[0].status = 'running';
	}}
>
	<TeamChat
		id="Ada"
		title="Rooms 2.0"
		repoId="chatto"
		repoName="Chatto"
		chat={{
			members: team,
			posts: rooms.chat.posts.slice(0, 1),
			work: [],
			pullDetails: {},
			pulls: []
		}}
		leadSuggestion={followUp}
		{loadDiff}
		{loadStats}
		loadThread={() => ({})}
		loadPull={() => ({})}
		watchChanges={() => ({})}
		{send}
		{onanswer}
	/>
</Story>

<Story
	name="Team and files"
	args={{
		...parallel,
		chat: { ...parallel.chat, posts: rooms.chat.posts.slice(0, 3) },
		files: async (query) =>
			['src/review.ts', 'src/review/Panel.svelte', 'tests/review.spec.ts', 'Developer'].flatMap(
				(path) => {
					const indices = fuzzyMatch(query, path)?.indices;
					return indices ? [{ path, indices }] : [];
				}
			)
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		send.mockClear();
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, '@');
		const menu = within(canvas.getByRole('listbox', { name: 'Team and files' }));
		await expect(menu.getAllByRole('option')).toHaveLength(3);
		await user.keyboard('rev');
		const file = await menu.findByRole('option', { name: 'src/review.ts' });
		const reviewer = menu.getByRole('option', { name: '@Reviewer' });
		await expect(reviewer).toHaveAttribute('aria-selected', 'true');
		await expect(reviewer.querySelector('svg')).toBeVisible();
		await expect(menu.getByText('Files')).toBeVisible();
		await user.keyboard('{ArrowDown}');
		await expect(file).toHaveAttribute('aria-selected', 'true');
		await user.keyboard('{Enter}check @dev{Tab}and @rev{Tab}');
		await expect(canvas.getByRole('button', { name: 'Remove @Developer' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Remove @Reviewer' })).toBeVisible();
		await user.keyboard('{Backspace}{Backspace}{Backspace}');
		await expect(canvas.queryByRole('button', { name: 'Remove @Reviewer' })).toBeNull();
		await user.keyboard(
			/Mac/.test(navigator.platform) ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}'
		);
		await expect(canvas.getByRole('button', { name: 'Remove @Reviewer' })).toBeVisible();
		await user.keyboard('{Enter}');
		await expect(send).toHaveBeenCalledWith(
			'@src/review.ts check @Developer and @Reviewer',
			['Linus', 'Grace'],
			{ pills: [{ kind: 'file', from: 0, to: '@src/review.ts'.length }] }
		);
		// The same spelling can identify a file. Picking it never wakes the developer.
		await user.type(editor, '@Dev');
		await user.click(await canvas.findByRole('option', { name: 'Developer' }));
		await user.keyboard('please check{Enter}');
		await expect(send).toHaveBeenLastCalledWith('@Developer please check', [], {
			pills: [{ kind: 'file', from: 0, to: 10 }]
		});
		await user.type(editor, '@Reviewer{Escape} in the docs{Enter}');
		await expect(send).toHaveBeenLastCalledWith('@Reviewer in the docs', []);
	}}
/>

<Story
	name="Restored recipient and file"
	args={parallel}
	beforeEach={() => {
		const key = 'geordi:draft:team:' + parallel.id;
		sessionStorage.setItem(
			key,
			JSON.stringify({
				text: 'Check @README.md',
				pills: [{ kind: 'file', from: 6, to: 16 }],
				images: [],
				mentions: ['Grace']
			})
		);
		return () => sessionStorage.removeItem(key);
	}}
	play={async ({ canvas, userEvent }) => {
		send.mockClear();
		await expect(canvas.getByRole('button', { name: 'Remove @Reviewer' })).toBeVisible();
		await expect(canvas.getByText('README.md')).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Send' }));
		await expect(send).toHaveBeenCalledWith('@Reviewer Check @README.md', ['Grace'], {
			pills: [{ kind: 'file', from: 16, to: 26 }]
		});
	}}
/>

<Story
	name="Unmanaged worktrees"
	args={{
		...review,
		chat: {
			...review.chat,
			work: review.chat.work.filter((tree) => tree.pull === '4050'),
			pulls: review.chat.pulls.map((p) =>
				p.number === '4042' ? { ...p, recipientId: undefined } : p
			),
			extraWorktrees: [
				{ path: '.context/wt-roles', branch: 'feat/room-permissions', pull: '4042' },
				{ path: '.context/wt-rules', branch: 'docs/room-rules' }
			]
		}
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) await user.click(toggle);
		await expect(canvas.getByText('.context/wt-rules')).toBeVisible();
		const card = within(canvas.getByRole('group', { name: 'Scoped role assignments' }));
		await expect(card.getByText('.context/wt-roles')).toBeVisible();
		await expect(card.queryByRole('button', { name: /Branch/ })).toBeNull();
		await user.click(card.getByRole('button', { name: /Scoped role assignments/ }));
		await expect(card.getByRole('button', { name: 'Review changes' })).toBeVisible();
		await expect(card.queryByRole('button', { name: 'Fix errors' })).toBeNull();
		await user.click(card.getByRole('button', { name: /Scoped role assignments/ }));
	}}
/>

<Story
	name="Parallel branches"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const show = canvas.queryByRole('button', { name: 'Team & work' });
		if (show) await user.click(show);
		const inspect = (name: string) =>
			canvas.getByRole('link', { name: 'View ' + name + ' activity' });
		const open = () => canvas.getByRole('link', { name: 'Open full workspace' });
		for (const title of ['Optional private room names', 'Scoped role assignments']) {
			const work = within(canvas.getByRole('group', { name: title }));
			await expect(work.getByRole('img', { name: 'Developer' })).toBeVisible();
			await expect(work.getByRole('img', { name: 'Reviewer' })).toBeVisible();
		}
		await user.click(inspect('Developer'));
		await expect(open()).toHaveAttribute('href', '/workspaces/Linus?activity=1');
		await user.click(canvas.getByRole('button', { name: /Agent worktree: #4050/ }));
		await user.click(await canvas.findByRole('option', { name: /#4042/ }));
		await expect(open()).toHaveAttribute('href', '/workspaces/permissions?activity=1');
		await waitFor(() =>
			expect(canvas.getByText('The room permissions tests are running.')).toBeVisible()
		);
		if (show) await user.click(show);
		await user.click(inspect('Reviewer'));
		await expect(open()).toHaveAttribute(
			'href',
			'/workspaces/permissions?activity=1&agent=permissions-review'
		);
		await user.click(canvas.getByRole('button', { name: /Agent worktree: #4042/ }));
		await user.click(await canvas.findByRole('option', { name: /#4050/ }));
		await expect(open()).toHaveAttribute('href', '/workspaces/Linus?activity=1&agent=Grace');
	}}
>
	<TeamChat {...parallel} agentPane={parallelPane} />
</Story>

<Story
	name="Agent conversation"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		await expect(main.getByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
		await expect(main.getByRole('tabpanel', { name: 'Team Chat' })).toBeVisible();
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		const member = (name: string) =>
			canvas.getByRole('link', { name: 'View ' + name + ' activity' });
		const editor = main.getByRole('combobox', { name: 'Message' });
		await user.type(editor, 'Keep this draft');
		if (toggle) await user.click(toggle);
		await user.click(member('Linus'));
		const panel = main.getByRole('tabpanel', { name: 'Linus' });
		await waitFor(() =>
			expect(
				within(panel).getByText('I’m checking the client validation against the API.')
			).toBeVisible()
		);
		await expect(editor).not.toBeVisible();
		await expect(main.getByRole('link', { name: 'Open full workspace' })).toHaveAttribute(
			'href',
			'/workspaces/Linus?activity=1'
		);
		if (toggle) await user.click(toggle);
		await expect(member('Linus')).toHaveAttribute('aria-current', 'true');
		await user.click(member('Ada'));
		await expect(main.getByRole('tab', { name: 'Ada' })).toHaveAttribute('aria-selected', 'true');
		await expect(main.getAllByRole('tab')).toHaveLength(2);
		await user.click(main.getByRole('tab', { name: 'Team Chat' }));
		await expect(editor).toHaveTextContent('Keep this draft');
		await user.click(editor);
		await user.keyboard('{End} @Lin{Tab}{Enter}');
		await expect(send).toHaveBeenCalledWith('Keep this draft @Linus', ['Linus']);
		await user.click(main.getByRole('tab', { name: 'Ada' }));
		await user.click(main.getByRole('button', { name: 'Close' }));
		await expect(editor).toBeVisible();
		await waitFor(() => expect(main.getAllByRole('tab')).toHaveLength(1));
		await expect(main.getByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
		await expect(main.queryByRole('button', { name: 'Close' })).toBeNull();
	}}
>
	<TeamChat
		id="Grace"
		title="Rooms 2.0"
		repoId="chatto"
		chat={{ members, posts: [], work: [], pullDetails: {}, pulls: [] }}
		{loadDiff}
		{loadStats}
		loadThread={() => ({})}
		loadPull={() => ({})}
		watchChanges={() => ({})}
		{send}
		{onanswer}
	>
		{#snippet agentPane(member)}
			<MessageView
				agent={member.agent}
				blocks={[
					{ kind: 'user', text: 'Can we support private rooms without a name?' },
					{
						kind: 'agent',
						parts: [{ kind: 'text', text: member.activity?.note || 'I’ll check with the team.' }]
					}
				]}
			/>
		{/snippet}
	</TeamChat>
</Story>

<Story
	name="Work and drafts"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			members: [
				...rooms.chat.members,
				...['Sam', 'Kim'].map((name) => ({
					...members[2],
					id: name,
					name,
					worktreeId: 'Linus',
					lastTurn: 'completed' as const
				}))
			],
			pulls: rooms.chat.pulls.slice(0, 1),
			work: [
				rooms.chat.work[0],
				{
					...members[0],
					title: 'Embeddings in Git-Worktrees',
					branch: 'geordi/d368041f',
					files: 11,
					added: 403,
					removed: 38,
					pull: null,
					uncommitted: 0,
					unpushed: 1
				},
				{ ...members[1], files: 2, added: 3, removed: 1, pull: '4050', uncommitted: 0, unpushed: 0 }
			]
		}
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) await user.click(toggle);
		const combined = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		const localAvatar = within(canvas.getByRole('group', { name: 'Room permissions' })).getByRole(
			'img',
			{ name: 'Grace' }
		);
		const recipient = (name: string) => canvas.getByRole('button', { name: '@' + name });
		await expect(combined.getByRole('img', { name: 'Kim' })).toHaveTextContent('+1');
		await expect(combined.getAllByText('2 files')).toHaveLength(1);
		await expect(combined.getByRole('button', { name: /Branch rooms/ })).not.toHaveTextContent(
			'+3'
		);
		const branch = within(canvas.getByRole('group', { name: 'Embeddings in Git-Worktrees' }));
		await expect(branch.getByRole('button', { name: /Branch geordi/ })).toHaveTextContent(
			'11 files +403 −38'
		);
		const commits = branch.getByRole('button', { name: /1 unpushed commit/ });
		await expect(commits).not.toHaveTextContent(/files|\+403|−38/);
		// Looking at another agent's work cannot redirect a message already in progress.
		if (!toggle) {
			const editor = canvas.getByRole('combobox', { name: 'Message' });
			const submit = canvas.getByRole('button', { name: 'Send' });
			await user.type(editor, 'Plan the next step');
			await user.click(localAvatar);
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(submit);
			await expect(send).toHaveBeenLastCalledWith('Plan the next step', []);
			await user.click(canvas.getByRole('tab', { name: 'Work' }));
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(canvas.getByRole('tab', { name: 'Changes' }));
			await expect(recipient('Grace')).toBeVisible();
			await user.type(editor, 'Check permissions');
			await user.click(canvas.getByRole('tab', { name: 'Work' }));
			await user.click(combined.getByRole('button', { name: /Optional private/ }));
			await expect(recipient('Grace')).toBeVisible();
			await expect(canvas.getByTitle('Remove from message')).toHaveTextContent('Grace');
			await user.click(submit);
			await expect(send).toHaveBeenLastCalledWith(
				expect.stringContaining('Check permissions'),
				['Grace'],
				{ reference: { worktree: 'Grace', branch: 'feat/room-permissions' } }
			);
			await expect(recipient('Linus')).toBeVisible();
		}
		await user.click(combined.getByRole('button', { name: /Branch rooms/ }));
		await expect(canvas.getByRole('button', { name: /Changes to show/ })).toHaveTextContent(
			'Worktree'
		);
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
		await user.click(canvas.getByRole('button', { name: /1 unpushed commit/ }));
		await expect(canvas.getByRole('heading', { name: 'Unpushed commits' })).toBeVisible();
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
	}}
/>

<Story
	name="Rooms"
	args={rooms}
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		const recipient = (name: string) => canvas.getByRole('button', { name: '@' + name });
		const toggle = canvas.queryByRole('button', { name: 'Team & work' });
		if (toggle) {
			await expect(canvas.queryByRole('separator')).toBeNull();
			await user.click(toggle);
		} else {
			const [divider, height] = canvas.getAllByRole('separator');
			await expect(height).toHaveAttribute('aria-orientation', 'horizontal');
			const work = canvas.getByRole('region', { name: 'Work' });
			const beforeHeight = work.clientHeight;
			height.focus();
			await user.keyboard(
				Number(height.getAttribute('aria-valuenow')) < 60 ? '{ArrowDown}' : '{ArrowUp}'
			);
			await expect(work.clientHeight).not.toBe(beforeHeight);
			await user.keyboard(work.clientHeight < beforeHeight ? '{ArrowDown}' : '{ArrowUp}');
			const pane = canvas.getByRole('region', { name: 'Team chat' });
			const before = pane.clientWidth;
			const widen = Number(divider.getAttribute('aria-valuenow')) < 60;
			divider.focus();
			await user.keyboard(widen ? '{ArrowRight}' : '{ArrowLeft}');
			const resized = pane.clientWidth;
			await expect(resized).not.toBe(before);
			await user.click(canvas.getByRole('button', { name: /Room permissions/ }));
			await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
			await expect(pane.clientWidth).toBe(resized);
			divider.focus();
			await user.keyboard(widen ? '{ArrowLeft}' : '{ArrowRight}');
			await user.click(canvas.getByRole('tab', { name: 'Work' }));
			await expect(pane.clientWidth).toBe(before);
		}
		await expect(canvas.getByRole('link', { name: 'View Ada activity' })).toHaveTextContent(
			'Update the room picker'
		);
		await expect(canvas.getByRole('link', { name: 'View Linus activity' })).toHaveTextContent(
			'rooms.ts'
		);
		await expect(canvas.getByRole('link', { name: 'View Linus activity' })).toHaveAttribute(
			'href',
			'/workspaces/Linus?activity=1'
		);
		revision = 1;
		const localCard = within(canvas.getByRole('group', { name: 'Room permissions' }));
		const local = localCard.getByRole('button', { name: /Room permissions/ });
		await expect(localCard.getByText('feat/room-permissions')).toBeVisible();
		await expect(localCard.queryByRole('img', { name: 'Pull request' })).toBeNull();
		const combined = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		await expect(combined.getByText('rooms')).toBeVisible();
		await expect(combined.getByRole('img', { name: 'Pip' })).toBeVisible();
		await expect(combined.getByRole('img', { name: 'Linus' })).toBeVisible();
		await expect(avatarMoves(combined.getByRole('img', { name: 'Linus' }))).toBe(motionAllowed());
		await expect(avatarMoves(combined.getByRole('img', { name: 'Pip' }))).toBe(false);
		const branch = combined.getByRole('button', { name: /Branch rooms/ });
		await expect(branch).toHaveTextContent('4 files');
		await expect(branch).toHaveTextContent('+54 −18');
		await expect(combined.getAllByRole('button')).toHaveLength(4);
		const remote = within(canvas.getByRole('group', { name: 'Scoped role assignments' }));
		await expect(avatarMoves(remote.getByRole('img', { name: 'Ada' }))).toBe(false);
		await expect(remote.queryByRole('img', { name: 'Branch' })).toBeNull();
		await expect(remote.getAllByRole('button')).toHaveLength(1);
		const localAvatar = within(local).getByRole('img', { name: 'Grace' });
		await expect(localAvatar).toHaveAttribute('title', 'Grace');
		await expect(local).not.toHaveTextContent('Grace');
		await expect(local).toHaveTextContent('3 files');
		const showCombined = async () => {
			await user.click(canvas.getByRole('button', { name: 'Open combined diff' }));
			await expect(canvas.getByRole('tab', { name: /Combined diff/ })).toHaveAttribute(
				'aria-selected',
				'true'
			);
		};
		const backToChanges = async () => {
			if (toggle) await user.click(canvas.getByRole('button', { name: 'Changes' }));
		};
		const reviewChanges = async () => {
			await expect(canvas.getByRole('region', { name: 'Pull request' })).toBeVisible();
			await user.click(canvas.getByRole('button', { name: 'Review changes' }));
			await expect(canvas.getByRole('tab', { name: 'Team', selected: true })).toBeVisible();
		};

		await user.click(localAvatar);
		await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
		await showCombined();
		const shadow = () => canvasElement.querySelector('diffs-container')?.shadowRoot;
		await waitFor(
			() => expect(shadow()?.querySelector('code')?.textContent).toContain('user.isAdmin'),
			{ timeout: 5000 }
		);
		await expect(loadDiff).toHaveBeenCalledWith({
			workspaceId: 'Grace',
			path: 'src/permissions.ts'
		});
		if (!toggle) {
			await expect(recipient('Grace')).toBeVisible();
			await expect(canvas.queryByRole('button', { name: '@Ada' })).toBeNull();
			await user.type(
				canvas.getByRole('combobox', { name: 'Message' }),
				'How does it work?{Enter}'
			);
			await expect(send).toHaveBeenCalledWith(
				'Local changes by Grace on `feat/room-permissions` · How does it work?',
				['Grace'],
				expect.objectContaining({ reference: expect.objectContaining({ worktree: 'Grace' }) })
			);
			await expect(recipient('Grace')).toBeVisible();
			const selected = shadow()!.querySelector<HTMLElement>(
				'[data-column-number="3"][data-line-type="change-addition"]'
			)!;
			await user.hover(selected);
			await user.click(shadow()!.querySelector<HTMLButtonElement>('[data-utility-button]')!);
			await expect(canvas.getByRole('group', { name: 'Team members' })).toBeVisible();
			const comment = await canvas.findByRole('textbox', { name: 'Comment' });
			await waitFor(() => expect(comment).toHaveFocus());
			await user.type(comment, 'Should this also check membership?');
			await user.click(canvas.getByRole('button', { name: 'Add comment' }));
			const pill = canvas.getByRole('button', {
				name: /Show comment on src\/permissions.ts, line 3/
			});
			const commentRecipient = canvas.getByRole('button', { name: /Recipient for Local changes/ });
			await expect(commentRecipient).toHaveTextContent('@Grace');
			await expect(canvas.getByRole('button', { name: 'Send' })).toBeEnabled();
			await user.click(commentRecipient);
			await user.click(await canvas.findByRole('option', { name: '@Linus' }));
			await expect(commentRecipient).toHaveTextContent('@Linus');
			const input = canvas.getByRole('combobox', { name: 'Message' });
			await user.type(input, 'Which admins?');
			refresh.mockClear();
			revision = 2;
			await waitFor(() =>
				expect(shadow()?.querySelector('code')?.textContent).toContain('room.admins.includes')
			);
			await expect(refresh).toHaveBeenCalled();
			await expect(pill).toHaveTextContent('Earlier version');
			await expect(input).toHaveTextContent('Which admins?');
			await user.click(canvas.getByRole('button', { name: 'Send' }));
			await expect(send).toHaveBeenCalledWith(
				expect.stringMatching(
					/Local changes by Grace on `feat\/room-permissions` .*earlier version.*src\/permissions.ts`, line 3[\s\S]*user.isAdmin[\s\S]*check membership\?[\s\S]*Which admins\?/
				),
				['Linus'],
				expect.objectContaining({ reference: expect.anything() })
			);
			revision = 1;
		}
		await backToChanges();
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
		await user.click(branch);
		await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
		await showCombined();
		await waitFor(() =>
			expect(loadDiff).toHaveBeenCalledWith({ workspaceId: 'Linus', path: 'src/room-name.ts' })
		);
		if (!toggle) await expect(recipient('Linus')).toBeVisible();
		await backToChanges();
		const changeScope = async (name: string) => {
			await user.click(canvas.getByRole('button', { name: /Changes to show/ }));
			await user.click(await canvas.findByRole('option', { name }));
		};
		await expect(canvas.getByRole('button', { name: /Changes to show/ })).toHaveTextContent(
			'Worktree'
		);
		await changeScope('PR #4050');
		await expect(canvas.getByRole('button', { name: /Changes to show/ })).toHaveTextContent(
			'PR #4050'
		);
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
		await expect(canvas.getByRole('region', { name: 'Pull request' })).toHaveTextContent(
			'Public rooms still require one.'
		);
		await expect(shadow()).toBeUndefined();

		const pending = canvas.getByRole('button', { name: /Linus · 1 uncommitted file/ });
		await expect(pending).toHaveTextContent('+12 −3');
		await expect(pending).not.toHaveTextContent('+54');
		await expect(within(pending).getByText('Linus ·')).toHaveClass('sr-only');
		await user.click(pending);
		await expect(canvas.getByRole('heading', { name: 'Uncommitted changes' })).toBeVisible();
		await expect(canvas.queryByText('src/permissions.ts')).toBeNull();
		await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
		await showCombined();
		await waitFor(() =>
			expect(loadDiff).toHaveBeenCalledWith({
				workspaceId: 'Linus',
				path: 'src/room-name.ts',
				scope: 'uncommitted'
			})
		);
		await backToChanges();
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
		const outgoing = canvas.getByRole('button', { name: /Linus · 2 unpushed commits/ });
		await expect(within(outgoing).getByText('1 file')).toBeVisible();
		await expect(outgoing).toHaveTextContent('+3 −1');
		await expect(within(outgoing).getByText('Linus ·')).toHaveClass('sr-only');
		await user.click(outgoing);
		await expect(canvas.getByRole('heading', { name: 'Unpushed commits' })).toBeVisible();
		await showCombined();
		await waitFor(() =>
			expect(shadow()?.querySelector('code')?.textContent).toContain('room.title')
		);
		await expect(shadow()?.querySelector('code')?.textContent).not.toContain('displayName');
		await expect(loadDiff).toHaveBeenCalledWith({
			workspaceId: 'Linus',
			path: 'src/room-name.ts',
			scope: 'unpushed'
		});
		if (!toggle) {
			await expect(recipient('Linus')).toBeVisible();
			await user.type(canvas.getByRole('combobox', { name: 'Message' }), 'Ready to push?{Enter}');
			await expect(send).toHaveBeenCalledWith(
				'Unpushed commits by Linus on `rooms` (PR #4050) · Ready to push?',
				['Linus'],
				expect.objectContaining({ reference: expect.anything() })
			);
		}
		pushed = true;
		await waitFor(() => expect(canvas.getByText('No file changes')).toBeVisible());
		await expect(shadow()).toBeUndefined();
		await backToChanges();
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
		pushed = false;
		const pull = canvas.getByRole('button', { name: /Optional private/ });
		await expect(pull).toHaveTextContent('2 files');
		await expect(pull).toHaveTextContent('+3 −1');
		await expect(loadStats).not.toHaveBeenCalledWith(expect.objectContaining({ number: '4050' }));
		const scoped = canvas.getByRole('button', { name: /Scoped role/ });
		await expect(scoped).toHaveTextContent('6 files');
		await expect(scoped).toHaveTextContent('+128 −34');
		const avatar = within(pull).getByRole('img', { name: 'Linus' });
		await expect(avatar).toHaveAttribute('title', 'Linus');
		await expect(
			within(canvas.getByRole('button', { name: /Scoped role/ })).getByRole('img', { name: 'Ada' })
		).toBeVisible();
		await user.click(avatar);
		await reviewChanges();
		await changeScope('Unpushed');
		await expect(canvas.getByRole('heading', { name: 'Unpushed commits' })).toBeVisible();
		await changeScope('Uncommitted');
		await expect(canvas.getByRole('heading', { name: 'Uncommitted changes' })).toBeVisible();
		await changeScope('PR #4050');
		await expect(canvas.getByRole('link', { name: 'Open #4050 in repository' })).toHaveAttribute(
			'href',
			'/repos/chatto/pulls/4050'
		);

		const changesPane = within(canvas.getByRole('region', { name: 'Changes' }));
		await expect(changesPane.getByText('Application')).toBeVisible();
		await expect(changesPane.getByText('Tests')).toBeVisible();
		await expect(shadow()).toBeUndefined();
		await user.click(changesPane.getByTitle('Modified: src/rooms.ts'));
		await expect(canvas.getByRole('tab', { name: /rooms.ts/ })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await waitFor(() =>
			expect(shadow()?.querySelector('code')?.textContent).toContain('Missing name')
		);
		await expect(
			canvas.getByRole('region', { name: 'Team chat' }).querySelector('diffs-container')
		).toBeTruthy();
		if (!toggle) {
			await expect(
				canvas.getByRole('region', { name: 'Review' }).querySelector('diffs-container')
			).toBeNull();
			await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
			await expect(canvas.getByRole('log')).toBeVisible();
			await user.click(canvas.getByRole('tab', { name: /rooms.ts/ }));
			await expect(recipient('Linus')).toBeVisible();
			await user.click(recipient('Linus'));
			await user.click(await canvas.findByRole('option', { name: '@Grace' }));
			await expect(canvas.queryByRole('button', { name: '@Linus' })).toBeNull();
			await user.keyboard('What changed?{Enter}');
			await expect(send).toHaveBeenCalledWith(
				'PR #4050 · @Grace What changed?',
				['Grace'],
				expect.objectContaining({ reference: expect.objectContaining({ pull: '4050' }) })
			);
			const diff = () => canvasElement.querySelector('diffs-container')?.shadowRoot;
			const line = () =>
				diff()?.querySelector<HTMLElement>(
					'[data-column-number="14"][data-line-type="change-addition"]'
				);
			await waitFor(() => expect(line()).toBeTruthy(), { timeout: 5000 });
			await user.hover(line()!);
			await user.click(diff()!.querySelector<HTMLButtonElement>('[data-utility-button]')!);
			await user.type(await canvas.findByRole('textbox', { name: 'Comment' }), 'Why here?');
			await user.keyboard('{Meta>}{Enter}{/Meta}');
			const pill = () =>
				canvas.getByRole('button', { name: /Show comment on src\/rooms.ts, line 14/ });
			const firstRecipient = canvas.getByRole('button', { name: /Recipient for PR #4050/ });
			await expect(firstRecipient).toHaveTextContent('@Linus');
			await user.click(canvas.getByRole('button', { name: /Switch diff/ }));
			await user.click(await canvas.findByRole('option', { name: /Scoped role/ }));
			await reviewChanges();
			await showCombined();
			await expect(pill()).toHaveTextContent('rooms.ts:14');
			await expect(firstRecipient).toHaveTextContent('@Linus');
			const otherLine = () =>
				diff()?.querySelector<HTMLElement>(
					'[data-column-number="13"][data-line-type="change-addition"]'
				);
			await waitFor(() => expect(otherLine()).toBeTruthy());
			await user.hover(otherLine()!);
			await user.click(diff()!.querySelector<HTMLButtonElement>('[data-utility-button]')!);
			await user.type(await canvas.findByRole('textbox', { name: 'Comment' }), 'Check whitespace.');
			await user.click(canvas.getByRole('button', { name: 'Add comment' }));
			await expect(firstRecipient).toHaveTextContent('@Linus');
			const secondRecipient = canvas.getByRole('button', { name: /Recipient for PR #4042/ });
			await expect(secondRecipient).toHaveTextContent('@Ada');
			await expect(canvas.getAllByRole('button', { name: /Show comment on/ })).toHaveLength(2);
			await user.click(pill());
			await expect(await canvas.findByText('Why here?')).toBeVisible();

			// A single send, even after switching back, must never share quotes across PRs.
			send.mockClear();
			send.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Offline'));
			const submit = canvas.getByRole('button', { name: 'Send' });
			await user.click(submit);
			const alert = await canvas.findByRole('alert');
			await expect(alert).toHaveTextContent('Could not send');
			await expect(submit.closest('form')).toContainElement(alert);
			await expect(send).toHaveBeenCalledTimes(2);
			await expect(send).toHaveBeenNthCalledWith(
				1,
				expect.stringMatching(
					/PR #4050, `src\/rooms.ts`, line 14[\s\S]*\+ {2}if .*Missing name[\s\S]*Why here\?$/
				),
				['Linus'],
				{ reference: { pull: '4050', path: 'src/rooms.ts' } }
			);
			await expect(send).toHaveBeenNthCalledWith(
				2,
				expect.stringMatching(/^PR #4042, [\s\S]*Check whitespace\.$/),
				['Ada'],
				{ reference: { pull: '4042', path: 'src/rooms.ts' } }
			);
			await expect(canvas.queryByRole('button', { name: /Recipient for PR #4050/ })).toBeNull();
			await expect(secondRecipient).toBeVisible();
			await user.click(submit);
			await waitFor(() =>
				expect(canvas.queryByRole('button', { name: /Show comment on/ })).toBeNull()
			);
			await expect(send).toHaveBeenCalledTimes(3);
			await expect(send).toHaveBeenLastCalledWith(
				expect.not.stringContaining('Why here?'),
				['Ada'],
				{ reference: { pull: '4042', path: 'src/rooms.ts' } }
			);
		}
		await backToChanges();
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
		const expanded = canvas.getByRole('button', { name: /Optional private room names/ });
		await expect(expanded).toHaveAttribute('aria-expanded', 'true');
		await user.click(expanded);
		await expect(canvas.queryByRole('region', { name: 'Pull request' })).toBeNull();
		if (!toggle) {
			await expect(recipient('Ada')).toBeVisible();
			await user.click(canvas.getByRole('button', { name: /Scoped role/ }));
			await expect(canvas.getByRole('region', { name: 'Pull request' })).toHaveTextContent(
				'Roles now apply to a single room.'
			);
			await expect(recipient('Ada')).toBeVisible();
			await user.click(canvas.getByRole('button', { name: /Scoped role/ }));
		}
		const history = canvas.getByRole('button', { name: /History/ });
		await expect(canvas.queryByText('Update release notes')).toBeNull();
		await expect(loadStats).not.toHaveBeenCalledWith(expect.objectContaining({ number: '4049' }));
		await user.click(history);
		await expect(canvas.getByText('Update release notes')).toBeVisible();
		await expect(canvas.getByRole('button', { name: /Update release notes/ })).toHaveTextContent(
			'2 files'
		);
		await expect(
			within(canvas.getByRole('button', { name: /Update release notes/ })).queryByRole('img', {
				name: 'Ada'
			})
		).toBeNull();
		await user.click(canvas.getByRole('button', { name: /Update release notes/ }));
		await expect(canvas.getByRole('button', { name: /Update release notes/ })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		await user.click(history);
		await expect(canvas.queryByRole('button', { name: 'Review changes' })).toBeNull();
		await user.click(within(canvas.getByRole('log')).getByRole('button', { name: 'Linus' }));
		await user.keyboard('Review this{Enter}');
		await expect(send).toHaveBeenCalledWith('@Linus Review this', ['Linus']);
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, '@Gr');
		await expect(canvas.getByRole('option', { name: '@Grace' })).toBeVisible();
		await user.keyboard('{Tab}');
		await expect(canvas.getByRole('button', { name: 'Remove @Grace' })).toBeVisible();
		await user.keyboard('One more thing{Enter}');
		await expect(send).toHaveBeenCalledWith('@Grace One more thing', ['Grace']);
		const log = within(canvas.getByRole('log'));
		await expect(log.getAllByRole('article')).toHaveLength(4);
		await expect(log.getAllByRole('button', { name: 'Linus' })).toHaveLength(1);
		await user.click(log.getByRole('button', { name: '#4050' }));
		await expect(canvas.getByRole('region', { name: 'Pull request' })).toHaveTextContent(
			'Public rooms still require one.'
		);
		await expect(shadow()).toBeUndefined();
		await reviewChanges();
		await user.click(canvas.getByRole('tab', { name: 'Work' }));
	}}
/>
