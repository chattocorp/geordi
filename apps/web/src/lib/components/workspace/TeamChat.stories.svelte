<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { tick, type ComponentProps } from 'svelte';
	import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
	import TeamChat from './TeamChat.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import TeamMessages from './TeamMessages.svelte';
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
	const research = $state<ComponentProps<typeof TeamChat>['chat']>({
		...rooms.chat,
		posts: rooms.chat.posts.slice(0, 1),
		members: members.map((m, i) => ({
			...m,
			name: ['Coordinator', 'Developer', 'Reviewer'][i],
			worktreeId: 'Ada',
			title: 'Check the room picker',
			status: i === 2 ? 'running' : 'idle',
			lastTurn: i === 0 ? 'completed' : null,
			activity:
				i === 2
					? {
							note: progress,
							count: 3,
							tool: { icon: 'icon-[lucide--terminal]', label: 'Run command', failed: false }
						}
					: undefined
		})),
		work: [],
		pulls: []
	});
	const activeTeam = $state(structuredClone(parallel.chat.members));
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
							title: 'Review private room invitations',
							branch: 'geordi/invitations',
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
	const permissions = {
		...failing,
		branch: 'feat/room-permissions',
		body: 'Room admins can now assign roles in their own rooms. The room picker filters out roles for other rooms, and the server checks each assignment.',
		checks: {
			state: 'failure',
			total: 6,
			failed: 1,
			url: 'https://example.test/checks',
			counts: { failed: 1, pending: 2, passed: 2, skipped: 1 },
			items: [
				{
					id: 'unit',
					name: 'Unit tests',
					state: 'failure',
					status: 'failure',
					startedAt: Date.parse(at) - 19000,
					completedAt: Date.parse(at),
					url: 'https://example.test/checks/unit'
				},
				{
					id: 'browser',
					name: 'Browser tests',
					state: 'pending',
					status: 'in_progress',
					startedAt: Date.now() - 46000
				},
				{ id: 'preview', name: 'Deploy preview', state: 'pending', status: 'queued' },
				{ id: 'types', name: 'Type check', state: 'success', status: 'success' },
				{ id: 'lint', name: 'Lint', state: 'success', status: 'success' },
				{ id: 'mobile', name: 'Mobile tests', state: 'neutral', status: 'skipped' }
			]
		}
	} satisfies PullRequest & { branch: string };
	const permissionFiles = [
		['server/rooms/permissions.go', 32, 8],
		['server/rooms/permissions_test.go', 46, 2],
		['apps/frontend/src/lib/rooms/permissions.ts', 16, 4],
		['apps/frontend/src/lib/rooms/RolePicker.svelte', 18, 12],
		['apps/frontend/src/lib/rooms/RolePanel.svelte', 9, 5],
		['apps/frontend/src/lib/rooms/roles.test.ts', 7, 3]
	] as const;
	const overview = {
		...activeRooms,
		chat: {
			...activeRooms.chat,
			pullDetails: { ...inProgress.pullDetails, '4042': permissions },
			pulls: inProgress.pulls.map((p) =>
				p.number === '4042' ? { ...p, revision: pullRevision(permissions) } : p
			)
		},
		sections: [
			{ path: 'server', title: 'Server' },
			{ path: 'apps/frontend', title: 'Frontend' }
		],
		loadPull: (args) =>
			args.number === '4042'
				? {
						current: {
							warning: null,
							files: permissionFiles.map(([path, added, removed]) => ({
								path,
								added,
								removed,
								version: path,
								status: 'modified'
							}))
						}
					}
				: rooms.loadPull(args)
	} satisfies ComponentProps<typeof TeamChat>;
	const { Story } = defineMeta({
		parameters: { layout: 'fullscreen' },
		title: 'Workspace/Team chat',
		component: TeamChat
	});
	let linkedTeam: TeamChat;
	let starting = $state(true);
	let threadReply = $state('');
	const sendThread = fn(async ({ text, queue }: { text: string; queue: boolean }) => {
		if (!queue) threadReply = text;
	});
	let reviewPosted = $state(false);
	const reviewReply = {
		seq: 16,
		at,
		author: 'Grace',
		senderSession: 'permissions-review',
		text: 'The API enforces the same policy.',
		mentions: ['Ada']
	};
</script>

<Story
	name="Pull request overview"
	args={overview}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('button', { name: /Scoped role assignments/ }));
		const main = within(canvas.getByRole('tabpanel', { name: /#4042/ }));
		await expect(main.getByRole('heading', { name: permissions.title })).toBeVisible();
		await expect(main.getByText('Changes requested')).toBeVisible();
		await expect(main.getByText('feat/room-permissions')).toBeVisible();
		const checks = within(main.getByRole('region', { name: 'Checks' }));
		await expect(checks.getByRole('link', { name: /Unit tests/ })).toHaveAttribute(
			'href',
			'https://example.test/checks/unit'
		);
		await expect(checks.getByText('Browser tests')).toBeVisible();
		await expect(checks.getByText('Queued')).toBeVisible();
		await expect(checks.queryByText('Lint')).toBeNull();
		await expect(checks.getByRole('button', { name: 'Show all 6 checks' })).toBeVisible();
		await expect(main.getByText('6 files')).toBeVisible();
		await expect(main.getByText('Server')).toBeVisible();
		await expect(main.getByText('Frontend')).toBeVisible();
		await expect(canvas.getByTitle('Remove from message')).toHaveTextContent('#4042');
		await expect(canvas.getByRole('button', { name: '@Developer' })).toBeVisible();
	}}
/>

<Story
	name="Worktree overview"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			work: rooms.chat.work.map((tree) =>
				tree.id === 'Grace' ? { ...tree, files: 1, uncommitted: 1, added: 2, removed: 1 } : tree
			)
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('button', { name: /Room permissions/ }));
		const detail = within(canvas.getByRole('tabpanel', { name: 'feat/room-permissions' }));
		await expect(detail.getByRole('heading', { name: 'Room permissions' })).toBeVisible();
		await expect(detail.getByText('main')).toBeVisible();
		await expect(detail.queryByRole('region', { name: 'Pull request' })).toBeNull();
		await expect(detail.getByText('1 file')).toBeVisible();
		await userEvent.click(detail.getByTitle('Modified: src/permissions.ts'));
		await waitFor(() =>
			expect(canvas.getByRole('tabpanel', { name: 'permissions.ts' })).toBeVisible()
		);
		if (!toggle) await expect(canvas.getByRole('tabpanel', { name: 'Changes' })).toBeVisible();
		await userEvent.click(canvas.getAllByRole('button', { name: 'Close' }).at(-1)!);
		await expect(canvas.getByRole('tabpanel', { name: 'feat/room-permissions' })).toBeVisible();
	}}
/>

<Story
	name="Sidebar pull request link"
	asChild
	play={async ({ canvas }) => {
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await userEvent.type(editor, 'Keep this draft');
		linkedTeam.revealWork('4042');
		await tick();
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /#4042/, selected: true })).toBeVisible()
		);
		await expect(canvas.getByText('Roles now apply to a single room.')).toBeVisible();
		linkedTeam.revealWork('all');
		await tick();
		await expect(canvas.getByRole('tab', { name: 'Work', selected: true })).toBeVisible();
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
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /#4042/, selected: true })).toBeVisible()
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
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await user.click(toggle);
		const first = canvas.getByRole('button', { name: /Scoped role assignments/ });
		const blocked = within(canvas.getByRole('group', { name: 'Scoped role assignments' }));
		await expect(first).not.toHaveAttribute('aria-current');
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
		await expect(first).not.toHaveAttribute('aria-current');
		await user.click(first);
		await expect(first).toHaveAttribute('aria-current', 'true');
		await expect(canvas.getByRole('tabpanel', { name: /#4042/ })).toBeVisible();
		if (toggle) await user.click(toggle);
		await expect(blocked.getAllByRole('group', { name: 'Next steps' })).toHaveLength(1);
		await expect(canvas.getByRole('tab', { name: 'Work', selected: true })).toBeVisible();
		await user.click(canvas.getByRole('button', { name: /Optional private room names/ }));
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		await expect(main.getByRole('region', { name: 'Pull request' })).toBeVisible();
		await waitFor(() =>
			expect(main.getByRole('tab', { name: /#4050/, selected: true })).toBeVisible()
		);
		await expect(main.queryByRole('tab', { name: /#4042/ })).toBeNull();
		await expect(main.getByRole('link', { name: 'Open #4050 in repository' })).toHaveAttribute(
			'href',
			'/repos/chatto/pulls/4050'
		);
		await expect(main.getByRole('region', { name: 'Changes' })).toBeVisible();
		if (toggle) await user.click(toggle);
		await expect(first).not.toHaveAttribute('aria-current');
		await expect(blocked.getByText('Checks failing')).toBeVisible();
		const card = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		await expect(card.queryByRole('region', { name: 'Pull request' })).toBeNull();
		await expect(card.getAllByText('Optional private room names')).toHaveLength(1);
		await expect(card.getByText('Ready to merge')).toBeVisible();
		await user.click(canvas.getByRole('button', { name: 'Merge PR' }));
		await expect(run).toHaveBeenCalledWith(
			'Linus',
			expect.objectContaining({ id: 'merge-pull', pullNumber: '4050' })
		);
		const work = within(canvas.getByRole('region', { name: 'Work' }));
		await expect(canvas.queryByRole('complementary', { name: 'Team' })).toBeNull();
		await expect(work.queryByRole('button', { name: 'Fold' })).toBeNull();
		await expect(work.queryByRole('tab', { name: 'Changes' })).toBeNull();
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
		const toggle = canvas.queryByRole('button', { name: 'Work' });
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
	name="Before the first diff"
	asChild
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const picker = () => work.getByRole('group', { name: 'Check the room picker' });
		const card = () => within(picker());
		await expect(picker()).toHaveClass('edge-live');
		await expect(picker()).toHaveAttribute('data-live');
		await expect(canvas.queryByRole('tab', { name: 'Team' })).toBeNull();
		await expect(card().getByRole('button', { name: /Check the room picker/ })).toBeVisible();
		await expect(card().queryByText(/0 files/)).toBeNull();
		await expect(card().getAllByRole('link')).toHaveLength(2);
		const reviewer = card().getByRole('link', { name: 'View Reviewer activity' });
		await expect(reviewer).toHaveAttribute('href', '/workspaces/Ada?activity=1&agent=Grace');
		await expect(avatarMoves(reviewer)).toBe(motionAllowed());
		await expect(card().getByText('Run command')).toBeVisible();
		const note = card().getByText(progress).closest('[role=tooltip]')!;
		await userEvent.hover(reviewer);
		await waitFor(() => expect(note).toBeVisible());
		await expect(reviewer).toHaveAccessibleDescription(progress);
		await userEvent.unhover(reviewer);
		await waitFor(() => expect(note).not.toBeVisible());
		card().getByRole('link', { name: 'View Coordinator activity' }).focus();
		await userEvent.tab();
		await expect(reviewer).toHaveFocus();
		await waitFor(() => expect(note).toBeVisible());
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(note).not.toBeVisible());
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(canvas.getByRole('tabpanel', { name: 'Reviewer' })).toBeVisible());
		await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(card().getByRole('button', { name: /Check the room picker/ }));
		const detail = canvas.getByRole('tabpanel', { name: 'rooms' });
		await expect(within(detail).getByText('No changes yet')).toBeVisible();
		await expect(canvas.queryByRole('button', { name: 'Open combined diff' })).toBeNull();
		research.work = [
			{ ...rooms.chat.work[0], id: 'Ada', title: 'Check the room picker', branch: 'rooms' }
		];
		await tick();
		await expect(within(detail).getByTitle('Modified: src/permissions.ts')).toBeVisible();
		if (toggle) await userEvent.click(toggle);
		await expect(picker()).toHaveAttribute('data-live');
		await expect(card().getByRole('button', { name: /Branch rooms/ })).toHaveTextContent('3 files');
		await expect(card().getAllByRole('link')).toHaveLength(2);
		research.work[0].pull = '4050';
		research.pulls = [{ ...rooms.chat.pulls[0], worktreeId: 'Ada', recipientId: 'Grace' }];
		await tick();
		await expect(work.queryByRole('group', { name: 'Check the room picker' })).toBeNull();
		const pr = work.getByRole('group', { name: 'Optional private room names' });
		await expect(pr).toHaveClass('edge-live');
		await expect(pr).toHaveAttribute('data-live');
		await expect(within(pr).getByRole('link', { name: 'View Reviewer activity' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?activity=1&agent=Grace'
		);
		research.work = [];
		research.pulls = [];
		await tick();
		await expect(card().getByRole('button', { name: /Check the room picker/ })).toBeVisible();
	}}
>
	<TeamChat
		{...rooms}
		chat={research}
		agentPane={parallelPane}
		watchChanges={(key) => {
			const watched = rooms.watchChanges(key);
			return {
				get current() {
					const current = watched.current;
					return current && !research.work.length ? { ...current, files: [] } : current;
				}
			};
		}}
	/>
</Story>

<Story
	name="Finished research"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			pulls: [],
			work: [],
			members: [
				{
					...members[0],
					status: 'idle',
					lastTurn: 'completed',
					activity: undefined,
					model: 'gpt-6.3-astra'
				}
			]
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const history = canvas.getByRole('button', { name: /History/ });
		const link = canvas.getByRole('link', { name: 'View Ada activity' });
		await expect(link).toHaveAccessibleDescription(/Lead .* gpt-6.3-astra/);
		await expect(link.closest('[role=group]')).not.toHaveAttribute('data-live');
		await expect(avatarMoves(link)).toBe(false);
		await userEvent.click(history);
		await expect(link).not.toBeInTheDocument();
		await userEvent.click(history);
		await expect(canvas.getByRole('link', { name: 'View Ada activity' })).toBeVisible();
	}}
/>

<Story
	name="Rooms in progress"
	play={async ({ canvas }) => {
		run.mockClear();
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		await expect(
			card.getByRole('button', { name: /Optional private room names/ })
		).not.toHaveAttribute('aria-current');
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
	name="Active agents"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const editor = main.getByRole('combobox', { name: 'Message' });
		const chat = main.getByRole('tab', { name: 'Team Chat' });
		const show = canvas.queryByRole('button', { name: 'Work' });
		const target = '/workspaces/permissions?activity=1&agent=permissions-review';
		send.mockClear();
		revealConversation.mockClear();
		await expect(main.queryByRole('group', { name: 'Team members' })).toBeNull();
		await user.type(editor, 'Check both changes');
		if (show) await user.click(show);
		const firstCard = canvas.getByRole('group', { name: 'Optional private room names' });
		const secondCard = canvas.getByRole('group', { name: 'Scoped role assignments' });
		const first = within(firstCard);
		const second = within(secondCard);
		const developer = first.getByRole('link', { name: 'View Developer activity' });
		const otherDeveloper = second.getByRole('link', { name: 'View Developer activity' });
		const reviewer = second.getByRole('link', { name: 'View Reviewer activity' });
		for (const icon of [developer, otherDeveloper, reviewer]) {
			await expect(icon).toBeVisible();
			await expect(avatarMoves(icon)).toBe(motionAllowed());
		}
		await expect(reviewer).toHaveAttribute('href', target);
		// The reviewer is active in the second checkout, even with the first PR open.
		await user.click(first.getByRole('button', { name: /Optional private room names/ }));
		if (show) await user.click(show);
		await expect(firstCard).toHaveAttribute('data-live');
		await expect(secondCard).toHaveAttribute('data-live');
		await user.click(reviewer);
		await expect(main.getByRole('tabpanel', { name: 'Reviewer' })).toBeVisible();
		await expect(main.getByRole('link', { name: 'Open full workspace' })).toHaveAttribute(
			'href',
			target
		);
		await user.click(chat);
		await expect(editor).toHaveTextContent('Check both changes');
		if (show) await user.click(show);
		await user.click(reviewer);
		await expect(revealConversation).toHaveBeenCalledTimes(1);
		await user.click(chat);
		if (show) await user.click(show);
		// Finishing one checkout leaves both conversations available in Work.
		const session = activeTeam[1].sessions![0];
		session.status = 'idle';
		await tick();
		await expect(firstCard).not.toHaveAttribute('data-live');
		await expect(secondCard).toHaveAttribute('data-live');
		await expect(avatarMoves(developer)).toBe(false);
		await expect(avatarMoves(otherDeveloper)).toBe(motionAllowed());
		await user.click(otherDeveloper);
		await expect(main.getByRole('link', { name: 'Open full workspace' })).toHaveAttribute(
			'href',
			'/workspaces/permissions?activity=1'
		);
		session.status = 'running';
		await user.click(main.getAllByRole('button', { name: 'Close' }).at(-1)!);
		await user.click(editor);
		await user.keyboard('{Enter}');
		await expect(send).toHaveBeenCalledWith('Check both changes', []);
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
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const tile = canvas.getByRole('link', { name: 'View Reviewer activity' });
		await expect(tile.closest('[role=group]')).toHaveAttribute('data-live');
		await expect(canvas.getByRole('img', { name: 'Reviewer is working' })).toBeVisible();
		await expect(canvas.getByText('Background')).toBeVisible();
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
					worktreeId: 'Ada',
					lastTurn: 'completed' as const,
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
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const card = work.getByRole('group', { name: 'Review private room invitations' });
		await expect(within(card).getAllByRole('link')).toHaveLength(7);
		await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
		await expect(within(card).getByText('Mira · Question')).toBeVisible();
		const ask = within(card).getByRole('link', { name: 'View Mira activity' });
		await expect(ask).toHaveAccessibleDescription(/Waiting for an answer/);
		await expect(avatarMoves(ask)).toBe(false);
		const lead = within(card).getByRole('link', { name: 'View Coordinator activity' });
		await userEvent.hover(lead);
		const tip = within(card)
			.getByText(/I’ll check how private rooms/)
			.closest('[role=tooltip]')!;
		await waitFor(() => expect(tip).toBeVisible());
		await expect(tip.getBoundingClientRect().left).toBeGreaterThanOrEqual(
			card.getBoundingClientRect().left
		);
		await userEvent.unhover(lead);
	}}
/>

<Story
	name="Assignment threads"
	asChild
	play={async ({ canvas }) => {
		starting = true;
		await tick();
		const user = userEvent.setup();
		const log = within(canvas.getByRole('log'));
		const first = within(log.getByRole('button', { name: /Open thread for Coordinator/ }));
		const middle = (node: Element) => {
			const { top, height } = node.getBoundingClientRect();
			return top + height / 2;
		};
		const name = middle(first.getByText('Coordinator'));
		await expect(Math.abs(middle(first.getByText('Working')) - name)).toBeLessThan(1);
		await expect(Math.abs(middle(first.getByRole('img', { hidden: true })) - name)).toBeLessThan(1);
		starting = false;
		await tick();
		const developer = log.getByText('2 tool calls');
		const rows = log.getAllByRole('article');
		await expect(rows[1]).toHaveTextContent('Restrict invitations');
		await expect(rows[2]).toHaveTextContent('All 42 tests passed.');
		await expect(rows[3]).toHaveTextContent('The policy now covers every entry point.');
		await expect(rows).toHaveLength(5);
		await expect(log.queryByText('Checking the invitation endpoint.')).toBeNull();
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, 'Keep this draft');
		const feed = canvas.getByRole('log');
		const height = feed.offsetHeight;
		const openDeveloper = async () => {
			await user.click(developer);
			const pane = await canvas.findByRole('dialog', { name: 'Developer thread' });
			await waitFor(() => expect(pane).toBeVisible());
			return within(pane);
		};
		const pane = await openDeveloper();
		await expect(feed.offsetHeight).toBe(height);
		await expect(feed.closest('[inert]')).not.toBeNull();
		await expect(
			pane.getByText('Enforce the rule on the server and cover suspended accounts.')
		).toBeVisible();
		await expect(pane.getByText('Checking the invitation endpoint.')).toBeVisible();
		await expect(
			pane.getByText('Only admins can send invitations now. All 42 tests passed.')
		).toBeVisible();
		await expect(pane.queryByText('A later private request')).toBeNull();
		await expect(pane.queryByText('Unrelated session')).toBeNull();
		await user.type(pane.getByRole('combobox'), 'What about guests?');
		await user.keyboard('{Escape}');
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(developer.closest('button')).toHaveFocus();
		await expect(editor).toHaveTextContent('Keep this draft');
		const reopened = await openDeveloper();
		const reply = reopened.getByRole('combobox');
		await expect(reply).toHaveTextContent('What about guests?');
		await user.click(reply);
		await user.keyboard('{Enter}');
		await waitFor(() =>
			expect(sendThread).toHaveBeenCalledWith(
				expect.objectContaining({
					workspaceId: 'permissions',
					input: 7,
					text: 'What about guests?',
					queue: false
				})
			)
		);
		await expect(await reopened.findByText('Guests cannot invite anyone.')).toBeVisible();
		await expect(reopened.queryByText('A later private request')).toBeNull();
		await expect(log.queryByText('Guests cannot invite anyone.')).toBeNull();
		await expect(reply).not.toHaveTextContent('What about guests?');
		await user.click(reopened.getByText('Membership audit'));
		await expect(reopened.getByText('No invite for suspended members.')).toBeVisible();
		await user.click(reopened.getByRole('button', { name: 'Open in tab' }));
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(canvas.getByText('permissions · audit')).toBeVisible();
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		const continued = await openDeveloper();
		await expect(continued.getByText('Guests cannot invite anyone.')).toBeVisible();
		await user.click(continued.getByRole('button', { name: 'Open conversation' }));
		await expect(canvas.getByText('permissions · 7')).toBeVisible();
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		await user.click(log.getByText('1 tool call'));
		const lead = within(canvas.getByRole('dialog', { name: 'Coordinator thread' }));
		await waitFor(() => expect(lead.getByText('I’ll check the room policy.')).toBeVisible());
		await expect(lead.getByText('The policy now covers every entry point.')).toBeVisible();
		await user.click(lead.getByRole('button', { name: 'Close thread' }));
		await user.click(log.getByText('3 tool calls'));
		const review = within(canvas.getByRole('dialog', { name: 'Reviewer thread' }));
		await waitFor(() => expect(review.getByText('Unrelated session')).toBeVisible());
		await user.type(review.getByRole('combobox'), 'Test the API');
		await user.click(review.getByRole('button', { name: 'Queue' }));
		await waitFor(() =>
			expect(sendThread).toHaveBeenCalledWith(
				expect.objectContaining({
					workspaceId: 'permissions-review',
					input: 15,
					text: 'Test the API',
					queue: true
				})
			)
		);
		const top = feed.getBoundingClientRect().top;
		reviewPosted = true;
		await expect(await review.findByText(reviewReply.text)).toBeVisible();
		await user.click(canvas.getByRole('button', { name: 'Dismiss thread' }));
		await expect(feed.getBoundingClientRect().top).toBe(top);
		reviewPosted = false;
		threadReply = '';
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await user.click(canvas.getByRole('button', { name: 'Close' }));
		await expect(editor).toHaveTextContent('Keep this draft');
		// CodeMirror stores its own document. Clear the draft through the editor.
		await user.click(editor);
		await user.keyboard(
			/Mac/.test(navigator.platform)
				? '{Meta>}a{/Meta}{Backspace}'
				: '{Control>}a{/Control}{Backspace}'
		);
		await expect(editor).not.toHaveTextContent('Keep this draft');
	}}
>
	<TeamChat
		{...parallel}
		chat={{
			...parallel.chat,
			posts: [
				{
					seq: 1,
					at,
					author: null,
					text: 'Can we restrict private room invitations to admins?',
					mentions: []
				},
				{
					seq: 5,
					at,
					author: 'Ada',
					text: 'Enforce the rule on the server and cover suspended accounts.',
					summary: 'Restrict invitations to room admins',
					mentions: ['Linus'],
					recipientSessions: ['permissions']
				},
				{
					seq: 10,
					at,
					author: 'Ada',
					text: 'The policy now covers every entry point.',
					mentions: []
				},
				{
					seq: 12,
					at,
					author: 'Linus',
					senderSession: 'permissions',
					text: 'Only admins can send invitations now. All 42 tests passed.',
					summary: 'Invitation checks added. All 42 tests passed.',
					mentions: ['Ada']
				},
				{
					seq: 14,
					at,
					author: 'Ada',
					text: 'Review the private room checks for the API.',
					summary: 'Review the invitation policy',
					mentions: ['Grace'],
					recipientSessions: ['permissions-review']
				},
				...(reviewPosted ? [reviewReply] : [])
			],
			threads: [
				{
					post: 1,
					session: 'Ada',
					input: 2,
					tools: starting ? 0 : 1,
					subagents: 0,
					updates: starting ? 0 : 1,
					...(!starting && { took: 23000 })
				},
				{
					post: 5,
					session: 'permissions',
					input: 7,
					tools: 2,
					subagents: 1,
					updates: 1,
					took: 134000,
					reply: 12
				},
				{
					post: 14,
					session: 'permissions-review',
					input: 15,
					tools: 3,
					subagents: 0,
					updates: 1,
					...(reviewPosted && { reply: reviewReply.seq, took: 35000 })
				}
			]
		}}
		threadActions={{
			send: sendThread,
			stop: fn(async () => {}),
			remove: fn(async () => {}),
			files: async () => [],
			paths: async () => []
		}}
		watchThread={(key) => ({
			get current() {
				const id = key();
				if (!id) return undefined;
				const read = (file: string) => ({
					kind: 'tool' as const,
					id: file,
					at,
					name: 'Read',
					input: JSON.stringify({ file_path: file }),
					output: 'Contents',
					isError: false
				});
				const request = (teamInput: number) => ({
					kind: 'user' as const,
					teamInput,
					at,
					text: 'Check the invitation policy.'
				});
				const note = (text: string) => ({ kind: 'text' as const, text, at });
				return id === 'Ada'
					? {
							id,
							transcript: [
								request(2),
								note('I’ll check the room policy.'),
								read('src/policy.ts'),
								note('The policy now covers every entry point.'),
								{ kind: 'turn' as const, at }
							],
							aides: []
						}
					: {
							id,
							transcript: [
								request(7),
								note('Checking the invitation endpoint.'),
								read('src/rooms.ts'),
								read('src/invite.ts'),
								{
									kind: 'subagent' as const,
									id: 'audit',
									at,
									title: 'Membership audit',
									state: 'done' as const,
									items: [
										{
											kind: 'message' as const,
											id: 'result',
											incoming: false,
											text: 'No invite for suspended members.'
										}
									]
								},
								request(11),
								note('A later private request'),
								...(threadReply
									? [
											{ ...request(17), threadInput: 7, text: threadReply },
											note('Guests cannot invite anyone.')
										]
									: [])
							],
							aides: [
								{ id: 'permissions-review', transcript: [request(15), note('Unrelated session')] }
							]
						};
			}
		})}
	>
		{#snippet agentPane(member, inspect, target)}
			<button onclick={() => inspect('Ada')}>Coordinator</button>
			<p>{member.sessionId} · {target?.child ?? target?.input}</p>
		{/snippet}
	</TeamChat>
</Story>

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
			onthread={fn()}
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
		const feed = canvas.getByRole('tabpanel', { name: 'Team Chat' });
		await expect(editor).toHaveFocus();
		await expect(form).toHaveAttribute('data-live');
		const height = feed.clientHeight;
		team[1].status = 'running';
		await tick();
		await expect(canvas.queryByRole('group', { name: 'Team members' })).toBeNull();
		await expect(editor).toHaveFocus();
		await expect(offer()).toBeNull();
		const control =
			canvas.queryByRole('button', { name: 'Work' }) ?? canvas.getByRole('tab', { name: 'Work' });
		control.focus();
		team[0].status = 'idle';
		await tick();
		await expect(form).toHaveAttribute('data-live');
		await expect(offer()).toBeVisible();
		team[1].status = 'idle';
		team[1].lastTurn = 'completed';
		await tick();
		await expect(form).not.toHaveAttribute('data-live');
		await expect(feed.clientHeight).toBe(height);
		team[0].status = 'running';
		await tick();
		await expect(form).toHaveAttribute('data-live');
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
		await waitFor(() => expect(form).not.toHaveAttribute('data-live'));
		await expect(editor).toHaveFocus();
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
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await user.click(toggle);
		await expect(canvas.getByText('.context/wt-rules')).toBeVisible();
		const card = within(canvas.getByRole('group', { name: 'Scoped role assignments' }));
		await expect(card.getByText('.context/wt-roles')).toBeVisible();
		await expect(card.queryByRole('button', { name: /Branch/ })).toBeNull();
		await user.click(card.getByRole('button', { name: /Scoped role assignments/ }));
		await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
		await expect(card.queryByRole('button', { name: 'Fix errors' })).toBeNull();
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
	}}
/>

<Story
	name="Parallel branches"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const show = canvas.queryByRole('button', { name: 'Work' });
		if (show) await user.click(show);
		const inspect = (title: string, name: string) =>
			within(canvas.getByRole('group', { name: title })).getByRole('link', {
				name: 'View ' + name + ' activity'
			});
		const open = () => canvas.getByRole('link', { name: 'Open full workspace' });
		const first = 'Optional private room names';
		const second = 'Scoped role assignments';
		await expect(inspect(second, 'Developer')).toHaveAttribute(
			'href',
			'/workspaces/permissions?activity=1'
		);
		await expect(avatarMoves(inspect(first, 'Reviewer'))).toBe(false);
		await expect(avatarMoves(inspect(second, 'Reviewer'))).toBe(motionAllowed());
		await user.click(inspect(first, 'Developer'));
		await expect(open()).toHaveAttribute('href', '/workspaces/Linus?activity=1');
		await user.click(canvas.getByRole('button', { name: /Agent worktree: #4050/ }));
		await user.click(await canvas.findByRole('option', { name: /#4042/ }));
		await expect(open()).toHaveAttribute('href', '/workspaces/permissions?activity=1');
		await waitFor(() =>
			expect(canvas.getByText('The room permissions tests are running.')).toBeVisible()
		);
		if (show) await user.click(show);
		await user.click(inspect(second, 'Reviewer'));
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
		const toggle = canvas.queryByRole('button', { name: 'Work' });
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
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await user.click(toggle);
		const combined = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		const localChanges = canvas.getByRole('button', { name: /Room permissions/ });
		const recipient = (name: string) => canvas.getByRole('button', { name: '@' + name });
		await expect(combined.getByRole('link', { name: 'View Kim activity' })).toBeVisible();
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
			await user.click(localChanges);
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(submit);
			await expect(send).toHaveBeenLastCalledWith('Plan the next step', []);
			await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(canvas.getByRole('tab', { name: 'feat/room-permissions' }));
			await expect(recipient('Grace')).toBeVisible();
			await user.type(editor, 'Check permissions');
			await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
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
		await expect(canvas.getByRole('tabpanel', { name: 'rooms' })).toBeVisible();
		if (toggle) await user.click(toggle);
		await user.click(canvas.getByRole('button', { name: /1 unpushed commit/ }));
		await expect(canvas.getByRole('heading', { name: 'Unpushed commits' })).toBeVisible();
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
	}}
/>

<Story
	name="Rooms"
	args={rooms}
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		const recipient = (name: string) => canvas.getByRole('button', { name: '@' + name });
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) {
			await expect(canvas.queryByRole('separator')).toBeNull();
			await user.click(toggle);
		} else {
			const divider = canvas.getByRole('separator');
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
		await expect(canvas.getByTitle(/Update the room picker/)).toBeVisible();
		await expect(canvas.getByText('rooms.ts')).toBeVisible();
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
		await expect(combined.getByRole('button', { name: /Branch rooms/ })).toBeVisible();
		await expect(combined.getByRole('link', { name: 'View Pip activity' })).toBeVisible();
		await expect(combined.getByRole('link', { name: 'View Linus activity' })).toBeVisible();
		await expect(avatarMoves(combined.getByRole('link', { name: 'View Linus activity' }))).toBe(
			motionAllowed()
		);
		await expect(avatarMoves(combined.getByRole('link', { name: 'View Pip activity' }))).toBe(
			false
		);
		const branch = combined.getByRole('button', { name: /Branch rooms/ });
		await expect(branch).toHaveTextContent('4 files');
		await expect(branch).toHaveTextContent('+54 −18');
		await expect(combined.getAllByRole('button')).toHaveLength(4);
		const remoteCard = canvas.getByRole('group', { name: 'Scoped role assignments' });
		await expect(remoteCard).not.toHaveAttribute('data-live');
		const remote = within(remoteCard);
		await expect(avatarMoves(remote.getByRole('link', { name: 'View Ada activity' }))).toBe(false);
		await expect(remote.queryByRole('img', { name: 'Branch' })).toBeNull();
		await expect(remote.getAllByRole('button')).toHaveLength(1);
		await expect(localCard.getByRole('link', { name: 'View Grace activity' })).toBeVisible();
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
			await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
			await waitFor(() => expect(canvas.queryByRole('tab', { name: 'Changes' })).toBeNull());
		};

		await user.click(local);
		await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
		await showCombined();
		const shadow = () => canvasElement.querySelector('diffs-container')?.shadowRoot;
		const startComment = async (line: number) => {
			// A refresh can replace the diff between finding the line and hovering it.
			const button = await waitFor(
				async () => {
					const root = shadow();
					const target = root?.querySelector<HTMLElement>(
						`[data-column-number="${line}"][data-line-type="change-addition"]`
					);
					if (!target) throw new Error(`Waiting for added line ${line}`);
					await user.hover(target);
					const add = root?.querySelector<HTMLButtonElement>('[data-utility-button]');
					if (!target.isConnected || !add?.isConnected)
						throw new Error(`Waiting for the comment button on line ${line}`);
					return add;
				},
				{ timeout: 5000 }
			);
			await user.click(button);
		};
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
			await startComment(3);
			await expect(canvas.queryByRole('group', { name: 'Team members' })).toBeNull();
			await expect(
				canvas.getByRole('combobox', { name: 'Message' }).closest('form')
			).toHaveAttribute('data-live');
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
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /#4050/, selected: true })).toBeVisible()
		);
		await expect(canvas.getByRole('region', { name: 'Pull request' })).toHaveTextContent(
			'Public rooms still require one.'
		);
		await expect(shadow()).toBeUndefined();

		if (toggle) await user.click(toggle);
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
		await user.click(pull);
		await reviewChanges();
		await showCombined();
		await backToChanges();
		await changeScope('Unpushed');
		await expect(canvas.getByRole('heading', { name: 'Unpushed commits' })).toBeVisible();
		await showCombined();
		await backToChanges();
		await changeScope('Uncommitted');
		await expect(canvas.getByRole('heading', { name: 'Uncommitted changes' })).toBeVisible();
		await showCombined();
		await backToChanges();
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
			await startComment(14);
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
			await startComment(13);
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
		const selected = canvas.getByRole('button', { name: /Optional private room names/ });
		await expect(selected).toHaveAttribute('aria-current', 'true');
		await user.click(selected);
		await expect(canvas.getByRole('region', { name: 'Pull request' })).toBeVisible();
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		await expect(canvas.queryByRole('region', { name: 'Pull request' })).toBeNull();
		if (!toggle) {
			await expect(recipient('Ada')).toBeVisible();
			await user.click(canvas.getByRole('button', { name: /Scoped role/ }));
			await expect(canvas.getByRole('region', { name: 'Pull request' })).toHaveTextContent(
				'Roles now apply to a single room.'
			);
			await expect(recipient('Ada')).toBeVisible();
		} else await user.click(toggle);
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
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /#4049/, selected: true })).toBeVisible()
		);
		await expect(canvas.getByText('The pull request is unavailable.')).toBeVisible();
		await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
		if (toggle) await user.click(toggle);
		await user.click(history);
		if (toggle) await user.click(canvas.getByRole('button', { name: '#4049' }));
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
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
		await user.click(canvas.getByRole('button', { name: 'Close' }));
		await expect(canvas.getByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
	}}
/>
