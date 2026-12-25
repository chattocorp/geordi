<script module lang="ts">
	import { applyTodo, emptyTodos, type SaveTodo } from '#lib/todo.ts';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { tick, type ComponentProps } from 'svelte';
	import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
	import HarnessPicker from './HarnessPicker.svelte';
	import ContextMeter from './ContextMeter.svelte';
	import { PERMISSION_MODES, type CodexLogin } from '@geordi/protocol';
	import { addComment, draftComments, dropComments } from '#lib/review-draft.svelte.ts';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import ConversationPage from './ConversationPage.svelte';
	import ArchivedChat from './ArchivedChat.svelte';
	import TeamChat from './TeamChat.svelte';
	import { terminalTab } from './terminal-tabs.ts';
	import type { TeamExecution } from './TeamRun.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import TeamMessages from './TeamMessages.svelte';
	import { teamRoster } from './team-work.ts';
	import { actionsFor, RESUME, RETRY, standingOf } from '@geordi/ui/actions';
	import { singleGroup, splitOf } from '#lib/layout.ts';
	import { pullRevision } from '#lib/review.ts';
	import type { PullRequest, ReleasePlan } from '@geordi/protocol';
	import { fuzzyMatch } from '@geordi/protocol/fuzzy';
	import MessageView from './MessageView.svelte';
	import type { LoadDiff } from './DiffWindow.svelte';
	const send = fn(async () => {});
	let codexLogin = $state<CodexLogin | null>(null);
	const restoreArchived = fn(async () => {
		throw new Error('The original branch is missing.');
	});
	let todoList = $state.raw(emptyTodos);
	const saveTodo: SaveTodo = async (change) => {
		const event = change.kind === 'add' ? { ...change, id: crypto.randomUUID() } : change;
		return (todoList = applyTodo(todoList, event));
	};

	const onanswer = fn(async () => {});
	const followUp = 'Run the room permission tests and summarize the results.';
	let revision = $state(1);
	let pushed = $state(false);
	let waitingForContext = $state(false);
	const scratchSource = '# Release notes\n\n- [ ] Check the **invite flow**\n';
	const revealNotes = fn(async () => {});
	let notes = $state<string | null>(null);
	let firstNotes = $state<string>();
	const saveNotes = fn(async (text: string) => {
		notes = text;
	});
	const refresh = fn(() => {});
	const permissionsCheckout = (id: string) => id === 'Grace' || id === 'permissions';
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
			if (!permissionsCheckout(workspaceId) || path !== 'src/permissions.ts')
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
	const roomTypes = `type RoomInput = {
  name?: string;
  private: boolean;
};

function saveRoom(input: RoomInput) {
  return { ...input, id: crypto.randomUUID() };
}

// Private rooms can have an empty name.

`;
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
				tool: {
					icon: 'icon-[lucide--terminal]',
					label: 'Update the room picker and run the client validation tests',
					failed: false
				}
			}
		}),
		...(i === 1 && {
			activity: {
				tool: { icon: 'icon-[lucide--file-text]', label: 'Read src/rooms.ts', failed: false }
			}
		}),
		archived: false,
		lastTurn: null,
		asking: false,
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
					comparisonTarget: id === 'Grace' ? (comparisonBase ?? 'main') : 'main',
					branch: permissionsCheckout(id) ? 'feat/room-permissions' : 'rooms',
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
		loadContext: (key) => ({
			current:
				key === 'room-source'
					? roomTypes +
						`export function createRoom(input: RoomInput) {
  const name = input.name?.trim();
  if (!input.private && !name) throw new Error("Missing name");
  return saveRoom({ ...input, name });
}
`
					: null
		}),
		loadPull: () => ({
			current: {
				warning: null,
				files: [
					{
						path: 'src/rooms.ts',
						version: 'rooms-1',
						context: 'room-source',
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
					text: 'I’ve updated the validation for private rooms in #4050.',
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
					unpushed: 2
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
					stats: { files: 6, additions: 128, deletions: 34 },
					recipientId: 'Ada',
					checks: 'success',
					state: 'open',
					title: 'Scoped role assignments'
				},
				{ number: '4049', state: 'merged', title: 'Update release notes', stats: { files: 2 } }
			]
		}
	};
	const drafts = {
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
			{ ...rooms.chat.work[0], unpushed: 2 },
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
	};
	// Worktrees with one, four and five agents: finished, at work and waiting for an answer.
	// Rhea has a session, but no work yet.
	const crewChat: ComponentProps<typeof TeamChat>['chat'] = {
		...drafts,
		members: [
			...drafts.members.map((m) => ({
				...m,
				status: m.id === 'Sam' || m.id === 'Kim' ? ('running' as const) : ('idle' as const),
				asking: m.id === 'Kim',
				lastTurn: 'completed' as const,
				activity: undefined
			})),
			{ ...members[2], id: 'Rhea', name: 'Rhea', worktreeId: 'Linus' },
			...['Mira', 'Atlas', 'Noor', 'Theo'].map((name) => ({
				...members[2],
				id: name,
				name,
				worktreeId: 'Grace',
				status: 'running' as const
			}))
		]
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
				const pull = tree?.pull ? (chat.pullDetails[tree.pull] ?? null) : null;
				if (!tree) return undefined;
				const state = {
					changes: {
						files: [],
						uncommitted: pull ? 0 : tree.uncommitted,
						unpushed: pull ? 0 : tree.unpushed,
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
					number: pull?.number ?? null,
					revision: pull ? pullRevision(pull) : null,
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
	const runningChecks = {
		...review.chat,
		pullDetails: {
			'4050': {
				...checking,
				checks: {
					state: 'pending',
					total: 8,
					failed: 0,
					url: null,
					counts: { passed: 5, skipped: 1, pending: 2, failed: 0 }
				},
				autoMerge: { enabled: true, canEnable: false, canDisable: true }
			},
			'4042': { ...checking, number: failing.number, title: failing.title }
		},
		pulls: review.chat.pulls.map((pull) => ({ ...pull, checks: 'pending' as const }))
	} satisfies ComponentProps<typeof TeamChat>['chat'];
	const withRelease: PullRequest = {
		...ready,
		checks: {
			state: 'success',
			total: 3,
			failed: 0,
			url: 'https://example.test/checks',
			counts: { passed: 2, skipped: 1, failed: 0, pending: 0 },
			items: [
				{ id: 'linux', name: 'Desktop (Linux)', state: 'success', status: 'success' },
				{ id: 'windows', name: 'Desktop (Windows)', state: 'success', status: 'success' },
				{ id: 'publish', name: 'Publish', state: 'neutral', status: 'skipped' }
			]
		},
		otherChecks: [
			{
				id: 'sign',
				name: 'Sign desktop app',
				state: 'failure',
				status: 'failure',
				url: 'https://example.test/sign'
			},
			{ id: 'release', name: 'Release', state: 'neutral', status: 'skipped' }
		]
	};
	const releaseChat = {
		...review.chat,
		pullDetails: { ...review.chat.pullDetails, '4050': withRelease },
		pulls: review.chat.pulls.map((p) =>
			p.number === '4050' ? { ...p, revision: pullRevision(withRelease) } : p
		)
	};
	const ungroupedChat = {
		...releaseChat,
		pullDetails: {
			...releaseChat.pullDetails,
			'4050': {
				...ready,
				commitChecks: [...withRelease.checks!.items!, ...withRelease.otherChecks!]
			}
		}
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
					tokenUsage:
						i === 1 ? { totalTokens: 32000, inputTokens: 30000, outputTokens: 2000 } : undefined,
					model: ['Sonnet', 'gpt-6.3-astra', 'Opus'][i]
				};
				if (!i) return first;
				const second = {
					...first,
					worktreeId: 'permissions',
					sessionId: i === 1 ? 'permissions' : 'permissions-review',
					tokenUsage:
						i === 1 ? { totalTokens: 9500, inputTokens: 8000, outputTokens: 1500 } : undefined,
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
	const permissionsReview = {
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
			{ path: 'apps/frontend', title: 'Frontend', icon: 'apps/frontend/favicon.svg' },
			{ path: 'docs', title: 'Docs', icon: 'docs/logo.svg' }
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
	// Enough files to scroll both the card and the combined diff.
	const reviewChat: ComponentProps<typeof TeamChat>['chat'] = {
		...rooms.chat,
		pulls: rooms.chat.pulls.map((p) =>
			p.number === '4050' ? { ...p, stats: { files: 14, additions: 15, deletions: 1 } } : p
		)
	};
	let outlineWorkspace = $state('Ada');
	const longOutline = {
		...rooms,
		chat: {
			...rooms.chat,
			pulls: [{ ...rooms.chat.pulls[0], stats: { files: 230 } }],
			pullDetails: { '4050': withRelease }
		},
		loadPull: () => ({
			current: {
				warning: null,
				files: Array.from({ length: 230 }, (_, i) => ({
					path:
						i === 229
							? 'tests/rooms.test.ts'
							: `src/proto/chatto/admin/v1/message_types_${i}.proto`,
					added: 1,
					removed: 0,
					status: 'modified' as const,
					version: String(i)
				}))
			}
		})
	} satisfies ComponentProps<typeof TeamChat>;
	let reportTitle = $state('Add room invitations');
	const reportThread = fn(({ number }: { number: string }) => ({
		get current() {
			return {
				pull: { summary: { ...withRelease, number, title: reportTitle, state: 'merged' as const } }
			};
		}
	}));
	let liveChat = $state.raw(reviewChat);
	let contextReady = $state(false);
	let refreshing = $state(false);
	const livePull = fn((args: Parameters<typeof rooms.loadPull>[0]) => {
		const result = rooms.loadPull(args).current;
		if (!result || !('files' in result)) return { current: result };
		const files = [
			...result.files,
			...Array.from({ length: 12 }, (_, i) => ({
				...result.files[1],
				path: 'tests/fixture-' + (i + 1) + '.ts'
			}))
		];
		if (args.revision === 'rooms-changed')
			files[0] = {
				...files[0],
				version: 'rooms-2',
				context: undefined,
				patch: files[0].patch?.replace('Missing name', 'Room name required')
			};
		if (args.revision === 'updated')
			files.push({ ...result.files[1], path: 'tests/invites.test.ts' });
		return {
			get current() {
				return refreshing && args.revision === 'updated' ? undefined : { ...result, files };
			},
			get loading() {
				return refreshing && args.revision === 'updated';
			}
		};
	});
	// What Grace's work adds to the next release.
	const gracesRelease: ReleasePlan = {
		tool: 'sweet-release',
		name: 'Sweet Release',
		problem: null,
		ask: null,
		packages: [
			{
				path: '.',
				name: 'chat',
				version: '2.3.1',
				bump: 'minor',
				nextVersion: '2.4.0',
				problems: [],
				notes: [
					{
						path: '.sweet/quiet-room-owl.md',
						type: 'feature',
						breaking: false,
						body: 'Room owners can decide who may post in a room.',
						change: { kind: 'added' }
					},
					{
						path: '.sweet/old-blue-fern.md',
						type: 'fix',
						breaking: false,
						body: 'Invites no longer expire early.',
						change: null
					}
				]
			}
		]
	};
	// Identical task names and a teammate sharing Linus's checkout.
	const runTasks = fn<TeamExecution['runTasks']>(async () => []);
	const stopJob = fn<TeamExecution['stopJob']>(async () => {});
	const startTerminal = fn<TeamExecution['startTerminal']>(async () => {});
	const closeTerminal = fn<TeamExecution['closeTerminal']>(async () => {});
	const runSetup = fn<TeamExecution['runSetup']>(async () => {});
	let comparisonBase = $state<string | null>(null);
	const listBranches = fn<TeamExecution['listBranches']>(async () => ({
		start: 'main',
		branches: ['main', 'feat/room-permissions', 'release/2', 'rooms']
	}));
	const setBase = fn(async ({ base }: { workspaceId: string; base: string | null }) => {
		comparisonBase = base;
		revision = base ? 2 : 1;
	});
	const editReleaseNote = fn<TeamExecution['editReleaseNote']>(async () => {});
	const execution: TeamExecution = {
		editReleaseNote,
		listBranches,
		setBase,
		runSetup,
		runTasks,
		stopJob,
		startTerminal,
		closeTerminal,
		approveRun: fn(async () => {}),
		watch(id) {
			const branch = id === 'Grace' ? 'feat/room-permissions' : 'rooms';
			return {
				current: {
					available: true,
					repoId: 'chatto',
					get base() {
						return id === 'Grace' ? comparisonBase : null;
					},
					get target() {
						return id === 'Grace' ? (comparisonBase ?? 'main') : 'main';
					},
					pullTarget: id === 'Linus' ? 'main' : undefined,
					root: '/wt/' + id,
					version: 1,
					paths: ['src/permissions.ts'],
					branch,
					startingJobs: [],
					finished: {},
					terminalsReady: true,
					skippedSetup: false,
					terminals: ['run-web'],
					release: id === 'Grace' ? gracesRelease : null,
					config: {
						file: '.geordi.yml',
						problem: null,
						teardown: null,
						setup: null,
						tasks: [
							{
								name: 'web',
								label: 'Web server',
								command: 'pnpm dev',
								approved: true,
								href: null,
								ports: [{ name: 'http', port: id === 'Linus' ? 20000 : 20001 }],
								needs: [],
								default: true
							},
							{
								name: 'check',
								label: 'Check',
								command: 'pnpm check',
								approved: true,
								href: null,
								ports: [],
								needs: ['web'],
								default: false
							}
						]
					}
				}
			};
		}
	};
	// Every checkout has a note, each in its own file.
	const notedExecution: TeamExecution = {
		...execution,
		watch(id) {
			const run = execution.watch(id).current!;
			if (id === 'Grace') return { current: run };
			const [pkg] = gracesRelease.packages;
			const note = {
				path: '.sweet/' + id.toLowerCase() + '-note.md',
				type: 'fix',
				breaking: false,
				body: 'You can create private rooms without a name.',
				change: { kind: 'added' as const }
			};
			return {
				current: { ...run, release: { ...gracesRelease, packages: [{ ...pkg, notes: [note] }] } }
			};
		}
	};
	const linkRooms = (pull: string | null, archived?: true) => ({
		...rooms.chat,
		work: rooms.chat.work.map((w) => (w.id === 'Linus' ? { ...w, pull } : w)),
		pulls: rooms.chat.pulls.map((p) => (p.number === '4050' ? { ...p, archived } : p))
	});
	let missingTree = $state(true);
	let teammateBusy = $state(false);
	const missingExecution: TeamExecution = {
		...execution,
		watch(id) {
			const run = execution.watch(id).current!;
			return {
				get current() {
					return id === 'Linus' && missingTree
						? {
								...run,
								available: false,
								missing: true as const,
								config: null,
								release: null,
								terminals: []
							}
						: run;
				}
			};
		}
	};
	const restoreTree = fn(async (tree: string) => {
		if (tree === 'Linus') missingTree = false;
	});
	let setupStatus = $state<'review' | 'running' | 'failed' | 'done'>('review');
	const setupExecution: TeamExecution = {
		...execution,
		approveRun: fn(async () => {}),
		runSetup: fn(async () => {
			setupStatus = 'running';
		}),
		watch(id) {
			const run = execution.watch(id).current!;
			if (id !== 'Grace' && id !== 'Linus') return { current: run };
			return {
				get current() {
					const approved = setupStatus !== 'review';
					const skippedSetup = id === 'Linus' || !approved;
					const completed = !skippedSetup && setupStatus === 'done';
					const finished: Record<string, number> = {};
					if (skippedSetup || setupStatus === 'failed') finished['run-setup'] = 1;
					return {
						...run,
						skippedSetup,
						terminals: completed ? [] : ['run-setup'],
						finished,
						config: {
							...run.config!,
							tasks: [],
							setup: { command: 'pnpm install', approved },
							teardown: { command: 'pnpm clean', approved }
						}
					};
				}
			};
		}
	};
	async function startComment(
		canvasElement: HTMLElement,
		user: ReturnType<typeof userEvent.setup>,
		line: number
	) {
		// A refresh can replace the diff between finding the line and hovering it.
		const button = await waitFor(
			async () => {
				const root = canvasElement.querySelector('diffs-container')?.shadowRoot;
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
	}
	let terminalsReady = $state(false);
	let followFailed = $state(false);
	let shells = $state<string[]>([]);
	const reconnecting: TeamExecution = {
		...execution,
		watch(id) {
			const run = execution.watch(id).current!;
			if (id !== 'Grace') return { current: run };
			return {
				get current() {
					return { ...run, terminalsReady, terminals: shells };
				},
				get error() {
					return followFailed ? { message: 'Disconnected' } : undefined;
				}
			};
		}
	};
	const { Story } = defineMeta({
		parameters: { layout: 'fullscreen' },
		title: 'Workspace/Team chat',
		component: TeamChat,
		beforeEach() {
			// These examples share their workspace IDs, but not their open windows or drafts.
			for (const id of ['Ada', 'Grace']) {
				localStorage.removeItem('geordi:team-layout:' + id);
				localStorage.removeItem('geordi:work:' + id);
				for (const key of Object.keys(localStorage)) {
					if (key.startsWith('geordi:outline:' + id)) localStorage.removeItem(key);
				}
				sessionStorage.removeItem('geordi:draft:team:' + id);
			}
		}
	});
	const leadQuestion = {
		kind: 'question' as const,
		teamSeq: 4,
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
	};
	let extraCard = $state(false);
	let linkedSearch = $state('');
	let starting = $state(true);
	let threadReply = $state('');
	const stopSession = fn(async () => {});
	const sendThread = fn(async ({ text, queue }: { text: string; queue: boolean }) => {
		if (!queue) threadReply = text;
	});
	let reviewPosted = $state(false);
	const reviewReply = {
		seq: 20,
		at,
		author: 'Grace',
		senderSession: 'permissions-review',
		text: 'The API enforces the same policy.',
		mentions: ['Ada']
	};
	let dismissed = $state<string[]>([]);
	const finishedRooms: typeof rooms.chat = {
		...rooms.chat,
		work: [rooms.chat.work[0]],
		pulls: [
			{ ...rooms.chat.pulls[0], state: 'merged', worktreeId: 'Linus', checks: undefined },
			{ ...rooms.chat.pulls[1], state: 'closed', worktreeId: 'Grace', checks: undefined },
			rooms.chat.pulls[2]
		],
		pullDetails: {
			'4050': { ...ready, state: 'merged' },
			'4042': { ...failing, state: 'closed' }
		}
	};
</script>

<Story
	name="Conversation snapshot"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const tab = canvas.getByRole('tab', { name: 'Team Chat' });
		await fireEvent.contextMenu(tab.parentElement!);
		await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Copy conversation' }));
		await canvas.findByText('Copied');
		const text = await navigator.clipboard.readText();
		expect(text).toContain('## Ada → Linus');
		expect(text).toContain('## Linus');
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.click(editor);
		await user.paste(text);
		const pill = await canvas.findByRole('button', { name: 'Rooms 2.0 · 4 messages' });
		await user.click(pill);
		const snapshot = await canvas.findByRole('tab', { name: /Rooms 2.0/ });
		expect(snapshot).toHaveAttribute('aria-selected', 'true');
		expect(canvas.queryByRole('dialog')).toBeNull();
		await user.click(canvas.getByRole('tab', { name: /Team Chat/ }));
		await user.click(await canvas.findByRole('button', { name: 'Rooms 2.0 · 4 messages' }));
		expect(canvas.getAllByRole('tab', { name: /Rooms 2.0/ })).toHaveLength(1);
		await navigator.clipboard.writeText('');
		await user.click(await canvas.findByRole('button', { name: 'Copy conversation' }));
		expect(await navigator.clipboard.readText()).toBe(text);
	}}
>
	<TeamChat {...rooms} />
	<ContextMenu />
</Story>

<Story
	name="Workspace command palette"
	asChild
	play={async ({ canvas, userEvent }) => {
		const page = within(document.body);
		const shortcut = async (code: string, altKey = false) => {
			const mac = /Mac|iPhone|iPad/.test(navigator.platform);
			await fireEvent.keyDown(document.activeElement ?? document.body, {
				code,
				metaKey: mac,
				ctrlKey: !mac,
				altKey
			});
		};
		const find = async () => {
			await shortcut('KeyK');
			return await page.findByRole('combobox', { name: 'Go to or do in this workspace' });
		};
		const work = canvas.queryByRole('button', { name: 'Work' });
		if (work) await userEvent.click(work);
		const grace = within(canvas.getByRole('group', { name: 'Room permissions' }));
		await userEvent.click(grace.getByText('Tasks'));
		await shortcut('KeyR', true);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace', tasks: ['web'] })
		);
		const search = await find();
		await expect(page.getAllByRole('option', { name: /New terminal/ })[0]).toHaveTextContent(
			'feat/room-permissions'
		);
		await userEvent.type(search, 'Run Check');
		await userEvent.click(page.getByRole('option', { name: /Run Check.*room-permissions/ }));
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace', tasks: ['check'] })
		);
		await userEvent.click(
			within(canvas.getByRole('tabpanel', { name: 'Work' })).getByText('Scoped role assignments')
		);
		runTasks.mockClear();
		await shortcut('KeyR', true);
		await expect(runTasks).not.toHaveBeenCalled();
		await userEvent.click(
			await page.findByRole('option', { name: /Run default tasks.*room-permissions/ })
		);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace' })
		);
		const files = await find();
		await userEvent.type(files, 'permissions.ts');
		await userEvent.click(page.getByRole('option', { name: /permissions.ts.*room-permissions/ }));
		await expect(await canvas.findByRole('tab', { name: /permissions.ts/ })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await shortcut('KeyR', true);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace' })
		);
		await find();
		await userEvent.click(page.getByRole('option', { name: 'Team Chat' }));
		await waitFor(() => expect(canvas.getByRole('combobox', { name: 'Message' })).toHaveFocus());
		await shortcut('KeyR', true);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Ada' })
		);
		await find();
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(canvas.getByRole('combobox', { name: 'Message' })).toHaveFocus());
		await shortcut('KeyB', true);
		await find();
		await waitFor(() =>
			expect(
				page.getByRole('option', { name: work ? /Hide right sidebar/ : /Show right sidebar/ })
			).toBeVisible()
		);
		await userEvent.keyboard('{Escape}');
		await shortcut('KeyB', true);
		await find();
		await userEvent.click(page.getByRole('option', { name: /^Grace / }));
		await waitFor(() =>
			expect(canvas.getByRole('dialog', { name: 'Grace conversation' })).toBeVisible()
		);
		await shortcut('KeyR', true);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace' })
		);
		await shortcut('Slash', true);
		await expect(startTerminal).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace' })
		);
		await find();
		await userEvent.click(page.getByRole('option', { name: 'Team Chat' }));
		await find();
		await userEvent.click(page.getByRole('option', { name: /Create PR.*room-permissions/ }));
		await expect(run).toHaveBeenCalledWith(
			'Grace',
			expect.objectContaining({ id: 'create-pull' }),
			expect.objectContaining({ branch: 'feat/room-permissions' })
		);
		await find();
		await userEvent.click(page.getByRole('option', { name: 'Team Chat' }));
	}}
>
	<TeamChat
		{...rooms}
		{execution}
		agentPane={parallelPane}
		watchPullActions={(key) => pullControls(rooms.chat, key)}
		harnesses={[
			{
				agent: 'claude',
				models: [{ id: 'opus', name: 'Opus', efforts: ['high'] }],
				efforts: ['high'],
				permissionModes: [...PERMISSION_MODES]
			}
		]}
	/>
</Story>

<Story
	name="Edit a release note"
	args={{ ...rooms, execution }}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: 'Room permissions' }));
		const section = card.getByText('Release notes');
		await userEvent.click(section);
		const edit = () => card.findByRole('button', { name: 'Edit quiet-room-owl.md' });
		await userEvent.click(await edit());
		const input = () => card.findByRole('textbox', { name: 'Change note text' });
		const save = () => card.getByRole('button', { name: 'Save' });
		await expect(save()).toBeDisabled();
		await userEvent.clear(await input());
		await expect(save()).toBeDisabled();
		const body = 'Choose who can post in your room.';
		await userEvent.type(await input(), body);
		await userEvent.click(section);
		await waitFor(() =>
			expect(card.queryByRole('textbox', { name: 'Change note text' })).toBeNull()
		);
		await userEvent.click(section);
		await expect(await input()).toHaveValue(body);
		editReleaseNote.mockRejectedValueOnce(new Error('The note changed.'));
		await userEvent.click(save());
		await expect(await card.findByText('The note changed.')).toBeVisible();
		await expect(await input()).toHaveValue(body);
		await userEvent.click(card.getByRole('button', { name: 'Cancel' }));
		await userEvent.click(await edit());
		const original = 'Room owners can decide who may post in a room.';
		await expect(await input()).toHaveValue(original);
		await userEvent.clear(await input());
		await userEvent.type(await input(), body);
		await userEvent.click(save());
		await expect(editReleaseNote).toHaveBeenLastCalledWith({
			workspaceId: 'Grace',
			path: '.sweet/quiet-room-owl.md',
			original,
			body
		});
		await expect(await edit()).toBeVisible();
	}}
/>

<Story
	name="Compare a checkout"
	args={{ ...rooms, execution }}
	play={async ({ canvas, userEvent }) => {
		comparisonBase = null;
		revision = 1;
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const grace = within(work.getByRole('group', { name: 'Room permissions' }));
		const linus = within(work.getByRole('group', { name: 'Optional private room names' }));
		await expect(linus.queryByRole('button', { name: /Compared with/ })).toBeNull();
		await expect(linus.getByTitle(/Set by the pull request/)).toBeVisible();
		await expect(
			within(work.getByRole('group', { name: 'Rooms' })).getByRole('button', {
				name: 'Compared with: main'
			})
		).toBeVisible();
		if (!toggle) {
			await userEvent.click(grace.getByText('Changes'));
			await userEvent.click(grace.getByRole('link', { name: 'Open combined diff' }));
			await userEvent.click(canvas.getByRole('tab', { name: 'Work' }));
			await userEvent.type(
				canvas.getByRole('combobox', { name: 'Message' }),
				'Check the release branch'
			);
			refresh.mockClear();
		}
		const picker = await grace.findByRole('button', { name: 'Compared with: main' });
		await expect(listBranches).not.toHaveBeenCalled();
		await userEvent.click(picker);
		const body = within(document.body);
		const release = await body.findByRole('option', { name: 'release/2' });
		await expect(listBranches).toHaveBeenCalledWith('chatto');
		await expect(body.queryByRole('option', { name: 'feat/room-permissions' })).toBeNull();
		await userEvent.click(release);
		await expect(setBase).toHaveBeenCalledWith({ workspaceId: 'Grace', base: 'release/2' });
		if (!toggle) {
			await waitFor(() => expect(refresh).toHaveBeenCalled());
			await expect(canvas.getByRole('combobox', { name: 'Message' })).toHaveTextContent(
				'Check the release branch'
			);
			await expect(
				canvas.getByRole('tab', { name: /Combined diff/, selected: true })
			).toBeVisible();
		}
		await userEvent.click(await grace.findByRole('button', { name: 'Compared with: release/2' }));
		await userEvent.click(await body.findByRole('option', { name: 'main' }));
		await expect(setBase).toHaveBeenLastCalledWith({ workspaceId: 'Grace', base: null });
		await expect(listBranches).toHaveBeenCalledTimes(2);
	}}
/>
<Story
	name="Files and turn changes"
	args={{
		...rooms,
		execution,
		navigation: {
			findPaths: async ({ paths }) => ({ files: paths, folders: [] }),
			openFolder: async () => {},
			openPage: async () => {},
			revealFile: async () => {},
			getSource: ({ workspaceId }) => ({
				current: { content: '// ' + workspaceId + '\nexport const allowed = true;' },
				refresh: async () => {}
			}),
			getTurnFile: async () => null
		},
		chat: {
			...rooms.chat,
			posts: [
				{
					seq: 1,
					author: 'Grace',
					senderSession: 'Grace',
					at,
					mentions: [],
					text: 'See `src/permissions.ts:2` for the new rule.'
				}
			]
		},
		transcript: [
			{ kind: 'user', at, teamSeq: 2, text: 'What changed in the room policy?' },
			{
				kind: 'text',
				at,
				teamSeq: 3,
				text: 'I updated the membership check in `src/permissions.ts:1`.'
			},
			{
				kind: 'turn',
				at,
				teamSeq: 4,
				diff: {
					added: 1,
					removed: 1,
					files: [{ path: 'src/permissions.ts', operation: 'modify', added: 1, removed: 1 }],
					patch:
						'diff --git a/src/permissions.ts b/src/permissions.ts\n--- a/src/permissions.ts\n+++ b/src/permissions.ts\n@@ -1 +1 @@\n-const allowed = true;\n+const allowed = isMember;\n'
				}
			}
		]
	}}
	play={async ({ canvas, userEvent }) => {
		const log = within(canvas.getByRole('log'));
		for (const [line, branch] of [
			[2, 'feat/room-permissions'],
			[1, 'rooms']
		] as const) {
			await userEvent.click(await log.findByRole('button', { name: 'src/permissions.ts:' + line }));
			await waitFor(() =>
				expect(
					canvas.getByRole('tab', {
						name: new RegExp('permissions.ts.*' + branch + '$'),
						selected: true
					})
				).toBeVisible()
			);
			await userEvent.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		}
		await userEvent.click(await log.findByRole('button', { name: /Review turn 1/ }));
		await waitFor(() =>
			expect(canvas.getByRole('heading', { name: /Ada.*Turn 1.*1 file changed/ })).toBeVisible()
		);
	}}
/>
<Story
	name="Set up tasks"
	args={{
		...rooms,
		execution: {
			...execution,
			watch(id) {
				const run = execution.watch(id).current!;
				return {
					current: { ...run, terminals: [], release: null, config: { ...run.config!, tasks: [] } }
				};
			}
		}
	}}
	play={async ({ canvas, userEvent }) => {
		send.mockClear();
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await userEvent.type(editor, 'Keep this draft');
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: 'Room permissions' }));
		const ask = () => card.queryByRole('button', { name: 'Ask agent to set up tasks' });
		if (!ask()) await userEvent.click(await card.findByText('Tasks'));
		const button = await card.findByRole('button', { name: 'Ask agent to set up tasks' });
		send.mockRejectedValueOnce(new Error('Checkout busy'));
		await userEvent.click(button);
		expect(await card.findByRole('alert')).toHaveTextContent('Checkout busy');
		await userEvent.click(button);
		expect(send).toHaveBeenLastCalledWith(expect.stringContaining('.geordi.yml'), ['Grace'], {
			reference: { worktree: 'Grace', branch: 'feat/room-permissions' }
		});
		expect(await canvas.findByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
		if (toggle) await userEvent.click(canvas.getByRole('button', { name: 'Work' }));
		const lead = within(canvas.getByRole('group', { name: 'Rooms' }));
		const setup = { name: 'Ask agent to set up tasks' };
		if (!lead.queryByRole('button', setup)) await userEvent.click(lead.getByText('Tasks'));
		await userEvent.click(await lead.findByRole('button', setup));
		expect(send).toHaveBeenLastCalledWith(expect.stringContaining('.geordi.yml'), ['Ada'], {
			queue: true,
			reference: { worktree: 'Ada', branch: 'rooms' }
		});
		expect(editor).toHaveTextContent('Keep this draft');
		await userEvent.click(editor);
		await userEvent.keyboard('{Control>}a{/Control}{Backspace}');
	}}
/>
<Story
	name="Setup in two checkouts"
	args={{ ...rooms, execution: setupExecution }}
	play={async ({ canvas, userEvent }) => {
		setupStatus = 'review';
		const reveal = async () => {
			const toggle = canvas.queryByRole('button', { name: 'Work' });
			if (toggle) await userEvent.click(toggle);
		};
		await reveal();
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const card = within(work.getByRole('group', { name: 'Room permissions' }));
		const other = within(work.getByRole('group', { name: 'Optional private room names' }));
		const review = await card.findByRole('button', { name: 'Review' });
		await userEvent.click(review);
		const body = within(document.body);
		const dialog = within(await body.findByRole('dialog'));
		await waitFor(() => expect(dialog.getByText('pnpm install')).toBeVisible());
		await expect(dialog.getByText('pnpm clean')).toBeVisible();
		await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
		await expect(setupExecution.approveRun).not.toHaveBeenCalled();
		await userEvent.click(review);
		await userEvent.click(
			within(await body.findByRole('dialog')).getByRole('button', { name: 'Run' })
		);
		await expect(setupExecution.approveRun).toHaveBeenCalledWith({
			workspaceId: 'Grace',
			commands: ['pnpm install', 'pnpm clean']
		});
		await expect(setupExecution.runSetup).toHaveBeenCalledWith({
			workspaceId: 'Grace',
			command: 'pnpm install'
		});
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /setup.*permissions/, selected: true })).toBeVisible()
		);
		await reveal();
		await expect(card.getByText('Setting up')).toBeVisible();
		await expect(other.getByRole('button', { name: 'Set up' })).toBeVisible();
		setupStatus = 'failed';
		await userEvent.click(await card.findByRole('button', { name: 'Output' }));
		await reveal();
		await userEvent.click(card.getByRole('button', { name: 'Retry' }));
		await expect(setupExecution.approveRun).toHaveBeenCalledTimes(1);
		await expect(setupExecution.runSetup).toHaveBeenCalledTimes(2);
		setupStatus = 'done';
		await waitFor(() =>
			expect(canvas.queryByRole('tab', { name: /setup.*permissions/ })).toBeNull()
		);
		await reveal();
		await expect(card.queryByRole('button', { name: 'Output' })).toBeNull();
		await expect(other.getByRole('button', { name: 'Set up' })).toBeVisible();
		setupStatus = 'review';
	}}
/>
<Story
	name="Task header status"
	globals={{ theme: 'dark' }}
	args={{
		...rooms,
		execution: {
			...execution,
			watch(id) {
				const run = execution.watch(id).current!;
				const terminals =
					id === 'Ada' ? ['run-check'] : id === 'Linus' ? ['run-check', 'run-web'] : [];
				return { current: { ...run, terminals, release: null } };
			}
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = (name: string) => within(canvas.getByRole('group', { name }));
		const run = async (name: string) =>
			(await card(name).findByRole('button', { name: 'Run Web server' })).firstElementChild;
		const busy = await run('Rooms');
		expect(busy).toHaveClass(
			'icon-[lucide--refresh-cw]',
			'text-running',
			'motion-safe:animate-checks-spin'
		);
		expect(await run('Optional private room names')).toHaveClass(
			'icon-[lucide--play]',
			'text-running'
		);
		const idle = await run('Room permissions');
		expect(idle).toHaveClass('icon-[lucide--play]');
		expect(idle).not.toHaveClass('text-running');
		await userEvent.click(card('Rooms').getByRole('button', { name: 'Run Web server' }));
		expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Ada', tasks: ['web'] })
		);
		await userEvent.click(card('Rooms').getByText('Tasks'));
	}}
/>
<Story
	name="Tasks and terminals in two checkouts"
	args={{
		...rooms,
		execution,
		chat: {
			...rooms.chat,
			posts: [
				...rooms.chat.posts,
				{
					seq: 5,
					at,
					author: 'Pip',
					senderSession: 'Pip',
					mentions: [],
					text: '```sh\ngit status\n```'
				}
			]
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const reveal = async () => {
			const toggle = canvas.queryByRole('button', { name: 'Work' });
			if (toggle) await userEvent.click(toggle);
		};
		await reveal();
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const card = within(work.getByRole('group', { name: 'Optional private room names' }));
		const remote = within(work.getByRole('group', { name: 'Scoped role assignments' }));
		await expect(remote.queryByText('Tasks')).toBeNull();
		await expect(remote.queryByRole('button', { name: 'Open terminal' })).toBeNull();
		await expect(await card.findByRole('button', { name: 'Stop all' })).toBeVisible();
		// the Tasks row runs the default tasks without opening the section
		await userEvent.click(card.getByRole('button', { name: 'Run Web server' }));
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Linus', tasks: ['web'], seen: { web: 'pnpm dev' } })
		);
		await userEvent.click(card.getByText('Tasks'));
		// Its rows reach both edges, like those of the other sections, and are square there too.
		const run = card.getByRole('button', { name: 'Run Check' });
		const row = run.parentElement!.getBoundingClientRect();
		const header = card.getByText('Tasks').closest('summary')!.getBoundingClientRect();
		await expect([row.left, row.right]).toEqual([header.left, header.right]);
		await expect(getComputedStyle(run.parentElement!).borderRadius).toBe('0px');
		await userEvent.click(run);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({
				workspaceId: 'Linus',
				tasks: ['check'],
				seen: { web: 'pnpm dev', check: 'pnpm check' }
			})
		);
		await userEvent.click(card.getByRole('button', { name: 'Show terminal of Web server' }));
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		await waitFor(() =>
			expect(main.getByRole('tab', { name: /Web server.*rooms/, selected: true })).toBeVisible()
		);
		await reveal();
		const local = within(work.getByRole('group', { name: 'Room permissions' }));
		await expect(local.getByText('1 note · 2.4.0')).toBeVisible();
		await userEvent.click(local.getByText('Release notes'));
		await expect(
			await local.findByText('Room owners can decide who may post in a room.')
		).toBeVisible();
		await expect(local.queryByText('Invites no longer expire early.')).toBeNull();
		await expect(local.getByRole('separator', { name: 'Resize Release notes' })).toBeVisible();
		await userEvent.click(local.getByText('Tasks'));
		await fireEvent.keyDown(await local.findByRole('separator', { name: 'Resize Tasks' }), {
			key: 'ArrowDown'
		});
		await waitFor(() =>
			expect(
				Object.values(JSON.parse(localStorage.getItem('geordi:work:Ada') ?? '{}')).some(
					(item) => typeof (item as Record<string, unknown>)['taskHeight:Grace'] === 'number'
				)
			).toBe(true)
		);
		await userEvent.click(local.getByRole('button', { name: 'Show terminal of Web server' }));
		await expect(main.getAllByRole('tab', { name: /Web server/ })).toHaveLength(2);
		await waitFor(() =>
			expect(
				main.getByRole('tab', { name: /Web server.*room-permissions/, selected: true })
			).toBeVisible()
		);
		await userEvent.click(main.getAllByRole('button', { name: 'Close' })[1]);
		await expect(stopJob).not.toHaveBeenCalled();
		await expect(closeTerminal).not.toHaveBeenCalled();
		await reveal();
		await userEvent.click(local.getByRole('button', { name: 'Stop Web server' }));
		await expect(stopJob).toHaveBeenCalledWith({ workspaceId: 'Grace', job: 'web' });
		await userEvent.click(card.getByRole('button', { name: 'Open terminal' }));
		await expect(startTerminal).toHaveBeenCalledWith(
			expect.objectContaining({ workspaceId: 'Linus' })
		);
		const panel = main.getByRole('tabpanel', { name: /Terminal.*rooms/ });
		await waitFor(() => expect(panel.querySelector('.xterm-helper-textarea')).toHaveFocus());
		await userEvent.click(main.getAllByRole('button', { name: 'Close' })[1]);
		await waitFor(() =>
			expect(closeTerminal).toHaveBeenCalledWith({
				workspaceId: 'Linus',
				terminal: startTerminal.mock.calls.at(-1)![0].terminal
			})
		);
		await userEvent.click(main.getByRole('tab', { name: 'Team Chat' }));
		await userEvent.click(await main.findByRole('button', { name: 'Run in a new terminal' }));
		await expect(startTerminal).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Linus', initialCommand: 'git status\n' })
		);
	}}
/>

<Story
	name="Remember work card sections"
	args={permissionsReview}
	beforeEach={() => {
		localStorage.setItem(
			'geordi:work:Ada',
			JSON.stringify({
				// The card's own sections follow its checkout. Those of the pull request follow it.
				permissions: { changes: true, height: 384 },
				'#4042': { description: true },
				'#4050': { checks: true }
			})
		);
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: permissions.title }));
		const grip = await card.findByRole('separator', { name: 'Resize Changes' });
		await waitFor(() => expect(grip).toHaveAttribute('aria-valuenow', '384'));
		await expect(card.getByText(permissions.body)).toBeVisible();
		await expect(canvas.getAllByRole('separator', { name: 'Resize Changes' })).toHaveLength(1);
		await fireEvent.keyDown(grip, { key: 'ArrowUp' });
		await userEvent.click(card.getByText('Changes'));
		const saved = () => JSON.parse(localStorage.getItem('geordi:work:Ada')!);
		await waitFor(() => expect(saved().permissions).toMatchObject({ changes: false, height: 352 }));
		await expect(saved()['#4042']).toEqual({ description: true });
		await expect(saved()['#4050']).toEqual({ checks: true });
		await userEvent.click(card.getByText('Changes'));
		await fireEvent.dblClick(await card.findByRole('separator', { name: 'Resize Changes' }));
		await waitFor(() => expect(saved().permissions.height).toBeUndefined());
	}}
/>

<Story
	name="Work card sections"
	args={permissionsReview}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: permissions.title }));
		const description = card.getByText('Pull request #4042');
		const checks = card.getByText('Checks');
		const files = card.getByText('Changes');
		await expect(card.queryByText(permissions.body)).toBeNull();
		await expect(card.queryByText('Lint')).toBeNull();
		await expect(card.queryByRole('region', { name: 'Changes' })).toBeNull();
		const icons = files.closest('summary')!.querySelectorAll('img');
		await expect(icons).toHaveLength(1);
		await expect(icons[0].getAttribute('src')).toContain('path=apps%2Ffrontend%2Ffavicon.svg');
		await userEvent.click(description);
		await userEvent.click(checks);
		await userEvent.click(files);
		await expect(card.getByText(permissions.body)).toBeVisible();
		await expect(card.getByText('Unit tests').closest('ul')!.children).toHaveLength(6);
		await expect(card.getByText('Unit tests')).toBeVisible();
		await expect(card.getByText('Mobile tests')).toBeVisible();
		await expect(card.getByTitle('Modified: server/rooms/permissions.go')).toBeVisible();
		await expect(card.getByText('Frontend')).toBeVisible();
		for (const label of [description, checks, files]) {
			const header = label.closest('summary')!;
			const body = header.nextElementSibling!;
			await expect(getComputedStyle(header.parentElement!).backgroundColor).toBe(
				'rgba(0, 0, 0, 0)'
			);
			await expect(getComputedStyle(body).borderRadius).toBe('8px');
			await expect(getComputedStyle(body).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
			await expect(body.getBoundingClientRect().left).toBe(header.getBoundingClientRect().left);
			await expect(body.getBoundingClientRect().right).toBe(header.getBoundingClientRect().right);
		}
		await expect(card.getByText('Unit tests').getBoundingClientRect().left).toBe(
			checks.getBoundingClientRect().left
		);
		// The comparison, sections and files line up with the heading: signs in one column, names in the next.
		const changes = within(card.getByRole('region', { name: 'Changes' }));
		const switcher = changes.getByRole('radiogroup', { name: 'Show the changes' });
		const toolbar = switcher.parentElement!.parentElement!;
		await expect(switcher.getBoundingClientRect().top).toBeGreaterThan(
			toolbar.getBoundingClientRect().top
		);
		const middle = (node: Element) => {
			const { left, width } = node.getBoundingClientRect();
			return left + width / 2;
		};
		for (const row of [
			changes.getByTitle(/^Compared with/),
			changes.getByText('Frontend').parentElement!,
			changes.getByTitle('Modified: server/rooms/permissions.go')
		]) {
			const [sign, name] = row.children;
			await expect(middle(sign)).toBe(middle(files.previousElementSibling!));
			await expect(name.getBoundingClientRect().left).toBe(files.getBoundingClientRect().left);
		}
		// Rows that reach both edges of the section have square corners.
		for (const row of [
			card.getByText('Unit tests').parentElement!,
			changes.getByText('Frontend').closest('.item')!,
			changes.getByTitle('Modified: server/rooms/permissions.go').parentElement!
		]) {
			await expect(getComputedStyle(row).borderRadius).toBe('0px');
		}
		const size = getComputedStyle(description).fontSize;
		for (const text of [permissions.body, 'Unit tests', 'Frontend', 'permissions.go']) {
			await expect(getComputedStyle(card.getByText(text)).fontSize).toBe(size);
		}
		await expect(canvas.queryByRole('tab', { name: /#4042/ })).toBeNull();
		await userEvent.click(checks);
		await waitFor(() => expect(card.queryByText('Unit tests')).toBeNull());
		await expect(card.getByText(permissions.body)).toBeVisible();
		await expect(card.getByRole('button', { name: 'Open combined diff' })).toBeVisible();
		await userEvent.click(checks);
		// Reverse direction without waiting for either transition to finish.
		await userEvent.keyboard('{Enter}{Enter}');
		await waitFor(() => expect(card.getByText('Unit tests')).toBeVisible());
		await expect(checks.closest('details')).toHaveAttribute('open');
	}}
/>

<Story
	name="Long check list"
	args={{
		...review,
		chat: {
			...review.chat,
			members: review.chat.members.map((member) => ({ ...member, worktreeId: 'Grace' })),
			work: review.chat.work.filter((tree) => tree.pull === '4042'),
			pulls: review.chat.pulls.filter((pull) => pull.number === '4042'),
			pullDetails: {
				'4042': {
					...permissions,
					checks: {
						...permissions.checks,
						total: 66,
						counts: { ...permissions.checks.counts, passed: 62 },
						items: [
							...permissions.checks.items,
							...Array.from({ length: 60 }, (_, i) => ({
								id: 'suite-' + i,
								name: 'Integration tests ' + (i + 1),
								state: 'success' as const,
								status: 'success'
							}))
						]
					}
				}
			}
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = canvas.getByRole('group', { name: permissions.title });
		const pane = card.closest('.scroller')!;
		await userEvent.click(within(card).getByText('Checks'));
		const checks = within(card).getByRole('list');
		await expect(checks.scrollHeight).toBeGreaterThan(checks.clientHeight);
		checks.scrollTop = checks.scrollHeight;
		await expect(checks.scrollTop).toBeGreaterThan(0);
		// The outer scroll range ends at the card, even with many offscreen status labels.
		await expect(pane.scrollHeight).toBeLessThanOrEqual(
			Math.max(pane.clientHeight, card.offsetHeight) + 1
		);
	}}
/>

<Story
	name="Review during live updates"
	asChild
	beforeEach={() => {
		liveChat = reviewChat;
		contextReady = false;
		refreshing = false;
		livePull.mockClear();
	}}
	play={async ({ canvas, canvasElement, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = canvas.getByRole('group', { name: 'Optional private room names' });
		await userEvent.click(within(card).getByText('Changes'));
		const row = within(card).getByTitle('Modified: src/rooms.ts');
		await userEvent.click(within(card).getByRole('button', { name: 'Open combined diff' }));
		// Lazy viewers can mount out of order. Track the file whose context arrives late.
		const viewer = () =>
			canvasElement
				.querySelector('summary [title="src/rooms.ts"]')
				?.closest('details')
				?.querySelector('diffs-container');
		await waitFor(() => expect(viewer()?.shadowRoot?.querySelector('code')).toBeTruthy(), {
			timeout: 5000
		});
		const diff = viewer()!;
		contextReady = true;
		const expand = await waitFor(
			() => {
				const button = viewer()?.shadowRoot?.querySelector<HTMLElement>('[data-expand-button]');
				expect(button).toBeTruthy();
				return button!;
			},
			{ timeout: 5000 }
		);
		await expect(viewer() === diff).toBe(true);
		await userEvent.click(expand);
		const folded = canvas.getByTitle('tests/rooms.test.ts').closest('details')!;
		await userEvent.click(folded.querySelector('summary')!);
		await waitFor(() =>
			expect(diff.shadowRoot?.querySelector('code')?.textContent).toContain('RoomInput =')
		);
		const list = row.closest('.scroller')!;
		if (!toggle) {
			list.scrollTop = 90;
			await expect(list.scrollTop).toBeGreaterThan(0);
		}
		const scroll = list.scrollTop;
		const review = diff.closest('.scroller')!;
		review.scrollTop = 80;
		const position = review.scrollTop;
		await expect(position).toBeGreaterThan(0);
		// Even a mounted viewer can replace its rendered lines during a refresh.
		const rendered = diff.shadowRoot!.querySelector('code');
		const stillOpen = async () => {
			await tick();
			await new Promise(requestAnimationFrame);
			await expect(row.isConnected).toBe(true);
			await expect(list.scrollTop).toBe(scroll);
			await expect(row.closest('details')!.open).toBe(true);
			await expect(viewer() === diff).toBe(true);
			await expect(diff.shadowRoot?.querySelector('code') === rendered).toBe(true);
			await expect(review.scrollTop).toBe(position);
			await expect(folded.isConnected && !folded.open).toBe(true);
			await expect(diff.shadowRoot?.querySelector('code')?.textContent).toContain('RoomInput =');
		};
		// A background refresh of the same blob must not collapse expanded context.
		contextReady = false;
		await stillOpen();
		contextReady = true;
		await stillOpen();
		// A fresh workspace snapshot changes the objects, not the comparison.
		livePull.mockClear();
		liveChat = structuredClone(liveChat);
		await stillOpen();
		liveChat = {
			...liveChat,
			pullDetails: { '4050': ready },
			pulls: liveChat.pulls.map((p) => (p.number === '4050' ? { ...p, checks: 'success' } : p))
		};
		await stillOpen();
		await expect(livePull).not.toHaveBeenCalled();
		// A push changes another file. Keep this diff while loading and after it arrives.
		refreshing = true;
		liveChat = {
			...liveChat,
			pulls: liveChat.pulls.map((p) =>
				p.number === '4050'
					? { ...p, revision: 'updated', stats: { files: 15, additions: 16, deletions: 1 } }
					: p
			)
		};
		await stillOpen();
		await expect(within(card).queryByTitle('Added: tests/invites.test.ts')).toBeNull();
		refreshing = false;
		await stillOpen();
		await expect(within(card).getByTitle('Added: tests/invites.test.ts')).toBeInTheDocument();
		// Git may stop answering for a checkout while its PR is merged: the PR still names it.
		const attached = liveChat;
		liveChat = {
			...attached,
			work: attached.work.filter((tree) => tree.pull !== '4050'),
			pulls: attached.pulls.map((p) => (p.number === '4050' ? { ...p, worktreeId: 'Linus' } : p))
		};
		await stillOpen();
		liveChat = attached;
		await stillOpen();
		liveChat = {
			...attached,
			work: attached.work.filter((tree) => tree.pull !== '4050'),
			pullDetails: { '4050': { ...ready, state: 'merged' } },
			pulls: attached.pulls.map((p) =>
				p.number === '4050' ? { ...p, state: 'merged', worktreeId: 'Linus' } : p
			)
		};
		await stillOpen();
		// A real edit to the reviewed file must still replace the previous patch.
		liveChat = {
			...attached,
			pulls: attached.pulls.map((p) =>
				p.number === '4050' ? { ...p, revision: 'rooms-changed' } : p
			)
		};
		await waitFor(() =>
			expect(viewer()?.shadowRoot?.querySelector('code')?.textContent).toContain(
				'Room name required'
			)
		);
	}}
>
	<TeamChat
		{...rooms}
		chat={liveChat}
		loadPull={livePull}
		loadContext={(key) => ({
			get current() {
				return contextReady ? rooms.loadContext!(key).current : undefined;
			}
		})}
		watchPullActions={(key) => pullControls(liveChat, key)}
	/>
</Story>

<Story
	name="Work card diffs"
	args={{
		...rooms,
		loadContext: (key) => ({
			get current() {
				return waitingForContext ? undefined : rooms.loadContext!(key).current;
			}
		}),
		loadDiff: () => ({
			loading: false,
			refresh,
			current: {
				old: roomTypes + 'export const canInvite = () => false;\n',
				new: roomTypes + 'export const canInvite = () => true;\n'
			}
		})
	}}
	play={async ({ canvas, canvasElement, userEvent }) => {
		waitingForContext = true;
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const root = () => canvasElement.querySelector('diffs-container')?.shadowRoot;
		for (const [title, path] of [
			['Optional private room names', 'src/rooms.ts'],
			['Room permissions', 'src/permissions.ts']
		]) {
			for (const combined of [false, true]) {
				const toggle = canvas.queryByRole('button', { name: 'Work' });
				if (toggle && !canvas.queryByRole('tabpanel', { name: 'Work' }))
					await userEvent.click(toggle);
				const card = within(canvas.getByRole('group', { name: title }));
				if (
					!card.queryByRole(title === 'Room permissions' ? 'link' : 'button', {
						name: 'Open combined diff'
					})
				)
					await userEvent.click(card.getByText('Changes'));
				await userEvent.click(
					combined
						? card.getByRole(title === 'Room permissions' ? 'link' : 'button', {
								name: 'Open combined diff'
							})
						: card.getByTitle('Modified: ' + path)
				);
				await expect(main.getAllByRole('tab')).toHaveLength(2);
				if (!toggle) await expect(canvas.getByRole('tabpanel', { name: 'Work' })).toBeVisible();
				if (waitingForContext) {
					await startComment(canvasElement, userEvent, 14);
					const comment = await canvas.findByRole('textbox', { name: 'Comment' });
					await userEvent.type(comment, 'Keep this check');
					waitingForContext = false;
					await tick();
					await expect(comment).toHaveValue('Keep this check');
					await userEvent.click(canvas.getByRole('button', { name: 'Add comment' }));
					await expect(
						canvas.getByRole('button', { name: /Show comment on src\/rooms.ts, line 14/ })
					).toBeVisible();
					await userEvent.click(canvas.getByTitle('Remove comment'));
				}
				const expand = await waitFor(
					() => {
						const button = root()?.querySelector<HTMLElement>('[data-expand-button]');
						expect(button).toBeTruthy();
						return button!;
					},
					{ timeout: 5000 }
				);
				await expect(root()?.querySelector('code')?.textContent).not.toContain('RoomInput =');
				await userEvent.click(expand);
				await waitFor(() =>
					expect(root()?.querySelector('code')?.textContent).toContain('RoomInput =')
				);
				if (!combined && path === 'src/rooms.ts' && !toggle) {
					await userEvent.click(main.getByRole('button', { name: 'Viewed' }));
					await expect(main.getByRole('tab', { name: /rooms.test.ts/ })).toHaveAttribute(
						'aria-selected',
						'true'
					);
					await expect(canvas.getByRole('tabpanel', { name: 'Work' })).toBeVisible();
					await userEvent.click(card.getByRole('checkbox', { name: 'Viewed: src/rooms.ts' }));
				}
				await userEvent.click(main.getByRole('tab', { name: 'Team Chat' }));
			}
		}
	}}
/>

<Story
	name="Large pull request"
	args={{
		...permissionsReview,
		chat: {
			...permissionsReview.chat,
			pulls: permissionsReview.chat.pulls.map((p) =>
				p.number === '4042' ? { ...p, stats: { files: 210, additions: 420, deletions: 210 } } : p
			),
			pullDetails: {
				...permissionsReview.chat.pullDetails,
				'4042': {
					...permissions,
					body: [
						permissions.body,
						'## How to review',
						'Start with the checks in `server/rooms/permissions.go`. The test fixtures cover each combination of room, role and membership.',
						'## Test cases',
						Array.from({ length: 32 }, (_, i) => `- Room permissions for role ${i + 1}`).join('\n')
					].join('\n\n')
				}
			}
		},
		loadPull: (args) =>
			args.number === '4042'
				? {
						current: {
							warning: null,
							files: Array.from({ length: 210 }, (_, i) => ({
								path: i ? `server/rooms/fixtures/role-${i}.json` : 'server/rooms/permissions.go',
								version: '1',
								status: 'modified',
								added: 2,
								removed: 1
							}))
						}
					}
				: permissionsReview.loadPull(args)
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: permissions.title }));
		await userEvent.click(card.getByText('Changes'));
		const files = card.getByRole('list');
		const scroll = files.closest('.scroller')!;
		await expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
		const grip = card.getByRole('separator', { name: 'Resize Changes' });
		const initial = scroll.clientHeight;
		await fireEvent.keyDown(grip, { key: 'ArrowDown' });
		await waitFor(() => expect(scroll.clientHeight).toBeGreaterThan(initial));
		await fireEvent.dblClick(grip);
		await waitFor(() => expect(scroll.clientHeight).toBe(initial));
		files.lastElementChild!.scrollIntoView({ block: 'end' });
		await waitFor(() => expect(files.children).toHaveLength(210));
		await userEvent.click(card.getByText('Changes'));
		await userEvent.click(card.getByText('Pull request #4042'));
		const body = card.getByText('How to review').closest('.scroller')!;
		await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
		await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
		await expect(canvas.queryByRole('tab', { name: /#4042/ })).toBeNull();
	}}
/>

<Story
	name="Restored diff without the old Work tab"
	args={rooms}
	beforeEach={() => {
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: splitOf('row', 0.5, singleGroup(['work']), singleGroup(['diff', 'chat'])),
				review: { worktree: 'Grace', branch: 'feat/room-permissions' },
				diff: { path: 'src/permissions.ts' }
			})
		);
	}}
	play={async ({ canvas, userEvent }) => {
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		await expect(main.getAllByRole('tab')).toHaveLength(2);
		await expect(main.queryByRole('separator')).toBeNull();
		await expect(main.getByRole('tabpanel', { name: 'permissions.ts' })).toBeVisible();
		await userEvent.click(main.getByRole('button', { name: 'Close' }));
		await waitFor(() => expect(main.getByRole('tabpanel', { name: 'Team Chat' })).toBeVisible());
	}}
/>

<Story
	name="Terminal tabs across a forge restart"
	args={{ ...rooms, execution: reconnecting }}
	beforeEach={() => {
		terminalsReady = false;
		followFailed = false;
		shells = [];
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: splitOf(
					'row',
					0.5,
					singleGroup(['chat']),
					singleGroup([terminalTab('Grace', 'first'), terminalTab('Grace', 'run-web')])
				)
			})
		);
	}}
	play={async ({ canvas }) => {
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const split = () => main.getByRole('separator');
		const job = () => main.getByRole('tab', { name: /Web server/ });
		const terminals = () => main.queryAllByRole('tab', { name: /Terminal/ });
		await tick();
		await expect(split()).toBeVisible();
		await expect(job()).toBeVisible();
		await expect(terminals()).toHaveLength(1);

		// The daemon reports a second shell that this window did not open.
		shells = ['first', 'second', 'run-web'];
		terminalsReady = true;
		await tick();
		await expect(terminals()).toHaveLength(2);
		await expect(main.getByRole('tabpanel', { name: /Team Chat/ })).toBeVisible();
		await expect(main.getByRole('tab', { name: /Terminal 1/, selected: true })).toBeVisible();
		followFailed = true;
		await tick();
		await expect(split()).toBeVisible();
		await expect(job()).toBeVisible();
		followFailed = false;
		await tick();
		await expect(terminals()).toHaveLength(2);

		// An authoritative empty list really does close the tabs.
		shells = [];
		await tick();
		await expect(main.getAllByRole('tab')).toHaveLength(1);
		await expect(main.queryByRole('separator')).toBeNull();
		shells = ['run-web'];
		await tick();
		await expect(main.queryByRole('tab', { name: /Web server/ })).toBeNull();
	}}
/>

<Story
	name="Comment on a diff beside a terminal"
	args={{ ...rooms, execution }}
	beforeEach={() => {
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: splitOf(
					'row',
					0.5,
					singleGroup([terminalTab('Grace', 'run-web'), 'chat']),
					singleGroup(['diff'])
				),
				review: { worktree: 'Grace', branch: 'feat/room-permissions' },
				diff: { path: 'src/permissions.ts' }
			})
		);
	}}
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const terminal = await main.findByRole('tab', { name: /Web server/, selected: true });
		await expect(main.queryByRole('combobox', { name: 'Message' })).toBeNull();
		await startComment(canvasElement, user, 3);
		await user.type(await main.findByRole('textbox', { name: 'Comment' }), 'Which admins?');
		await user.click(main.getByRole('button', { name: 'Add comment' }));
		await waitFor(() => expect(main.getByRole('combobox', { name: 'Message' })).toHaveFocus());
		await expect(
			main.getByRole('button', { name: /Show comment on src\/permissions.ts, line 3/ })
		).toBeVisible();
		await expect(main.getByRole('tabpanel', { name: 'permissions.ts' })).toBeVisible();
		await expect(terminal).toHaveAttribute('aria-selected', 'false');
	}}
/>

<Story
	name="Split the main area"
	args={rooms}
	play={async ({ canvas, userEvent }) => {
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const panel = (name: string) => main.getByRole('tabpanel', { name });
		const editor = () => main.getByRole('combobox', { name: 'Message' });
		const chat = 'Team Chat';
		const file = 'permissions.ts';
		const drag = async (name: string, to: HTMLElement, x: number, y: number) => {
			const dataTransfer = new DataTransfer();
			const rect = to.getBoundingClientRect();
			await fireEvent.dragStart(main.getByRole('tab', { name }), { dataTransfer });
			await fireEvent.dragOver(to, {
				dataTransfer,
				clientX: rect.left + rect.width * x,
				clientY: rect.top + rect.height * y
			});
			await fireEvent.drop(to, { dataTransfer });
			await tick();
		};

		await userEvent.type(editor(), 'Check permissions');
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: 'Room permissions' }));
		await userEvent.click(card.getByText('Changes'));
		await userEvent.click(card.getByTitle('Modified: src/permissions.ts'));
		await drag(file, panel(file), 0.95, 0.5);
		await expect(panel(file).getBoundingClientRect().left).toBeGreaterThan(
			panel(chat).getBoundingClientRect().left
		);
		await expect(panel(chat)).toBeVisible();
		await drag(file, panel(chat), 0.5, 0.95);
		await expect(panel(file).getBoundingClientRect().top).toBeGreaterThan(
			panel(chat).getBoundingClientRect().top
		);
		await expect(editor()).toHaveTextContent('Check permissions');
		await expect(main.getAllByRole('separator')).toHaveLength(1);
		await drag(file, main.getByRole('tab', { name: chat }), 0.1, 0.5);
		await expect(main.getAllByRole('tab')[0]).toHaveTextContent(file);
		await expect(main.queryByRole('separator')).toBeNull();
		const tab = main.getByRole('tab', { name: file });
		await userEvent.click(
			within(tab.closest('[draggable]') as HTMLElement).getByRole('button', { name: 'Close' })
		);
		await waitFor(() => expect(main.getAllByRole('tab')).toHaveLength(1));
		await expect(main.queryByRole('separator')).toBeNull();
		await expect(panel(chat)).toBeVisible();
		await expect(editor()).toHaveTextContent('Check permissions');
		await userEvent.clear(editor());
	}}
/>

<Story
	name="Worktree card"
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
		const detail = within(canvas.getByRole('group', { name: 'Room permissions' }));
		await userEvent.click(detail.getByText('Changes'));
		await expect(detail.getByRole('heading', { name: /Room permissions/ })).toBeVisible();
		await expect(detail.getByText('main')).toBeVisible();
		await expect(detail.queryByRole('region', { name: 'Pull request' })).toBeNull();
		await expect(detail.getByText('1 file')).toBeVisible();
		await userEvent.click(detail.getByTitle('Modified: src/permissions.ts'));
		await waitFor(() =>
			expect(canvas.getByRole('tabpanel', { name: /permissions.ts/ })).toBeVisible()
		);
		await expect(canvas.queryByRole('tab', { name: 'feat/room-permissions' })).toBeNull();
		await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
		await expect(canvas.getByRole('tabpanel', { name: 'Team Chat' })).toBeVisible();
		if (toggle) await userEvent.click(toggle);
		await expect(detail.getByTitle('Modified: src/permissions.ts')).toBeVisible();
	}}
/>

<Story
	name="Scratchpad written before the first look"
	asChild
	play={async ({ canvas }) => {
		localStorage.removeItem('geordi:team-scratchpad:Grace');
		firstNotes = undefined;
		await tick();
		await expect(canvas.queryByRole('tab', { name: 'Scratchpad' })).toBeNull();
		// The lead wrote the file before the page first heard of the worktree.
		firstNotes = '- Plan the rooms\n';
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: 'Scratchpad' })).toHaveAttribute(
				'aria-selected',
				'true'
			)
		);
	}}
>
	<TeamChat
		{...rooms}
		id="Grace"
		scratchpad={firstNotes === undefined ? undefined : { text: firstNotes, save: saveNotes }}
	/>
</Story>

<Story
	name="Team scratchpad"
	asChild
	play={async ({ canvas, userEvent }) => {
		localStorage.removeItem('geordi:team-scratchpad:Ada');
		notes = null;
		const tab = () => canvas.queryByRole('tab', { name: 'Scratchpad' });
		await expect(tab()).toBeNull();
		await userEvent.click(canvas.getByRole('button', { name: 'Open scratchpad' }));
		await waitFor(() => expect(tab()).toHaveAttribute('aria-selected', 'true'));
		const side = within(canvas.getByRole('region', { name: 'Scratchpad' }));
		await userEvent.click(side.getByRole('button', { name: 'Close' }));
		await waitFor(() => expect(tab()).toBeNull());
		// An agent writes in it: it opens again, in front.
		notes = '- [ ] Check the invite flow\n';
		await waitFor(() => expect(tab()).toHaveAttribute('aria-selected', 'true'));
		await waitFor(() => expect(canvas.getByText('Check the invite flow')).toBeVisible());

		// It can join the chat in the main area, and dock below Work in the sidebar: side by
		// side, on a wide screen.
		await import('vitest/browser')
			.then(({ page }) => page.viewport(1400, 900))
			.catch(() => undefined);
		if (!matchMedia('(min-width: 64rem)').matches) return;
		localStorage.removeItem('geordi:team-layout:Ada');
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		await main.findByRole('tabpanel', { name: 'Team Chat' });
		const drag = async (tab: HTMLElement, to: HTMLElement, y: number) => {
			const dataTransfer = new DataTransfer();
			const rect = to.getBoundingClientRect();
			await fireEvent.dragStart(tab, { dataTransfer });
			await fireEvent.dragOver(to, {
				dataTransfer,
				clientX: rect.left + rect.width / 2,
				clientY: rect.top + rect.height * y
			});
			await fireEvent.drop(to, { dataTransfer });
			await tick();
		};
		await drag(tab()!, main.getByRole('tabpanel', { name: 'Team Chat' }), 0.5);
		await waitFor(() => expect(main.getByRole('tab', { name: 'Scratchpad' })).toBeVisible());
		// The editor loads anew in its new place.
		await waitFor(() =>
			expect(main.getByRole('tabpanel', { name: 'Scratchpad' })).toHaveTextContent(
				'Check the invite flow'
			)
		);
		// Moving Scratchpad leaves Outline selected beside Work.
		await userEvent.click(canvas.getByRole('tab', { name: 'Work' }));
		// Work stays where it is.
		await drag(
			canvas.getByRole('tab', { name: 'Work' }),
			main.getByRole('tabpanel', { name: 'Scratchpad' }),
			0.5
		);
		await expect(main.queryByRole('tab', { name: 'Work' })).toBeNull();
		await drag(
			main.getByRole('tab', { name: 'Scratchpad' }),
			canvas.getByRole('tabpanel', { name: 'Work' }),
			0.95
		);
		await waitFor(() => expect(main.queryByRole('tab', { name: 'Scratchpad' })).toBeNull());
		await expect(
			canvas.getByRole('tabpanel', { name: 'Scratchpad' }).getBoundingClientRect().top
		).toBeGreaterThan(canvas.getByRole('tabpanel', { name: 'Work' }).getBoundingClientRect().top);
		await expect(canvas.getByRole('tabpanel', { name: 'Work' })).toBeVisible();
		localStorage.removeItem('geordi:team-layout:Ada');
		await import('vitest/browser')
			.then(({ page }) => page.viewport(414, 896))
			.catch(() => undefined);
	}}
>
	<TeamChat {...rooms} scratchpad={{ text: notes, save: saveNotes }} />
</Story>

<Story
	name="Copy scratchpad"
	asChild
	play={async ({ canvas }) => {
		userEvent.setup();
		const tab = await canvas.findByRole('tab', { name: 'Scratchpad' });
		await fireEvent.click(tab);
		const editor = await canvas.findByRole('textbox', { name: 'Scratchpad' });
		editor.focus();
		await fireEvent.keyDown(editor, {
			key: 'a',
			ctrlKey: !navigator.platform.includes('Mac'),
			metaKey: navigator.platform.includes('Mac')
		});
		const clipboardData = new DataTransfer();
		editor.dispatchEvent(
			new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true })
		);
		expect(clipboardData.getData('text/plain').trimEnd()).toBe(scratchSource.trimEnd());
		expect(clipboardData.getData('text/html')).toContain('<strong>');
		const choose = async (name: string) => {
			await fireEvent.contextMenu(tab);
			await fireEvent.click(await canvas.findByRole('menuitem', { name }));
		};
		await choose('Copy');
		expect((await navigator.clipboard.readText()).trimEnd()).toBe(scratchSource.trimEnd());
		await choose('Copy path');
		expect(await navigator.clipboard.readText()).toBe('/wt/Ada/.context/scratchpad.md');
		await choose('Open in Finder');
		localStorage.removeItem('geordi:team-scratchpad:Ada');
		expect(revealNotes).toHaveBeenCalledWith({
			workspaceId: 'Ada',
			path: '.context/scratchpad.md'
		});
	}}
>
	<TeamChat
		{...rooms}
		{execution}
		navigation={{
			findPaths: async () => ({ files: [], folders: [] }),
			openFolder: async () => {},
			openPage: async () => {},
			revealFile: revealNotes,
			getSource: () => ({ refresh: async () => {} }),
			getTurnFile: async () => null
		}}
		scratchpad={{ text: scratchSource, save: saveNotes }}
	/>
	<ContextMenu />
</Story>

<Story
	name="Sidebar pull request link"
	asChild
	play={async ({ canvas }) => {
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await userEvent.type(editor, 'Keep this draft');
		linkedSearch = '?work=4042';
		await tick();
		await expect(canvas.queryByRole('tab', { name: /#4042/ })).toBeNull();
		const description = await canvas.findByText('Roles now apply to a single room.');
		const section = description.closest('details')!;
		const pane = section.closest('.scroller')!;
		await waitFor(() => {
			const bottom = description.getBoundingClientRect().bottom;
			expect(bottom).toBeLessThanOrEqual(section.getBoundingClientRect().bottom);
			expect(bottom).toBeLessThanOrEqual(pane.getBoundingClientRect().bottom);
		});
		await expect(description).toBeVisible();
		linkedSearch = '?work=all';
		await tick();
		await expect(canvas.getByRole('tab', { name: 'Work', selected: true })).toBeVisible();
		await expect(editor).toHaveTextContent('Keep this draft');
		await userEvent.clear(editor);
	}}
>
	<TeamChat {...parallel} workSearch={linkedSearch} />
</Story>

<Story
	name="Inline pull request links"
	args={{
		...review,
		chat: {
			...review.chat,
			posts: [],
			pullDetails: {
				'4050': { ...ready, url: 'https://github.com/acme/chatto/pull/4050' },
				'4042': { ...failing, url: 'https://github.com/acme/chatto/pull/4042' }
			}
		},
		transcript: [
			{ kind: 'user', teamSeq: 1, at, text: 'Which changes can we merge?' },
			{
				kind: 'text',
				teamSeq: 2,
				at,
				text: 'The room changes are in two pull requests.\n\n1. https://github.com/acme/chatto/pull/4050: Allow private rooms without a name.\n2. https://github.com/acme/chatto/pull/4042: Limit role assignments to one room.\n\nYou can merge #4050 now. Two checks failed on #4042.'
			},
			{ kind: 'turn', teamSeq: 3, at }
		]
	}}
	play={async ({ canvas, userEvent }) => {
		const log = within(canvas.getByRole('log'));
		const [first] = await log.findAllByRole('link', { name: '#4050' });
		await expect(first).toHaveAttribute('href', 'https://github.com/acme/chatto/pull/4050');
		await expect(log.getAllByRole('link', { name: /^#40/ })).toHaveLength(4);
		await expect(log.queryByRole('button', { name: /^#40/ })).toBeNull();
		await userEvent.click(first.querySelector('span')!);
		await expect(canvas.getByText('Pull request #4050').closest('details')).toHaveAttribute('open');
		const back = canvas.queryByRole('button', { name: 'Team Chat' });
		if (back) await userEvent.click(back);
		const second = (
			await within(canvas.getByRole('log')).findAllByRole('link', { name: '#4042' })
		)[1];
		await waitFor(() => expect(getComputedStyle(second).pointerEvents).not.toBe('none'));
		await userEvent.click(second);
		await expect(canvas.queryByRole('tab', { name: /#4042/ })).toBeNull();
		await expect(canvas.getByText('Roles now apply to a single room.')).toBeVisible();
	}}
/>

<Story
	name="Open question before a report"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			members: rooms.chat.members.map((m) => ({
				...m,
				status: 'idle' as const,
				activity: undefined
			})),
			posts: [],
			handoffs: [
				{
					seq: 3,
					author: 'Ada',
					text: 'Check whether the API requires a room name.',
					summary: 'Check room names in the API',
					mentions: ['Linus'],
					at
				},
				{
					seq: 8,
					author: 'Linus',
					text: 'The API accepts an empty name.',
					summary: 'API accepts empty names',
					mentions: ['Ada'],
					at
				}
			],
			threads: [
				{
					post: 3,
					session: 'Linus',
					input: 4,
					tools: 2,
					updates: 1,
					subagents: 0,
					took: 42_000,
					replies: [8]
				}
			]
		},
		transcript: [
			{ kind: 'user', teamSeq: 1, at, text: 'Can we support private rooms without a name?' },
			{ kind: 'text', teamSeq: 2, at, text: 'Linus can check the API.' },
			{ kind: 'text', teamSeq: 5, at, text: 'I’m reading how the sidebar names a room.' },
			{
				kind: 'tool',
				teamSeq: 6,
				at,
				id: 'read-sidebar',
				name: 'Read',
				input: '{"file_path":"src/sidebar.ts"}',
				output: '',
				isError: false
			},
			{
				kind: 'text',
				teamSeq: 6,
				at,
				text: 'Yes. The sidebar needs something to show in place of the name:\n\n- **Member names**, such as “Mira, Jonas and 3 others”. I recommend this one.\n- **“Private room”** for all of them.\n\nWhich do you prefer?'
			},
			{
				kind: 'turn',
				teamSeq: 7,
				startedAt: '2026-12-16T09:58:00Z',
				at
			},
			// The report belongs to the thread, so the chat does not show it.
			{ kind: 'user', teamSeq: 9, teamPost: 8, from: 'Linus', at, text: 'The API accepts it.' },
			{
				kind: 'text',
				teamSeq: 10,
				at,
				text: 'The API already accepts rooms without a name. My question about the sidebar is still open.'
			},
			{
				kind: 'turn',
				teamSeq: 11,
				startedAt: '2026-12-16T10:01:00Z',
				at: '2026-12-16T10:01:12Z'
			}
		]
	}}
	play={async ({ canvas }) => {
		const log = within(canvas.getByRole('log'));
		const question = await log.findByText('Which do you prefer?');
		const update = log.getByText(/^The API already accepts/);
		const progress = log.getByText('I’m reading how the sidebar names a room.');
		const row = (element: HTMLElement) => element.closest('li');
		const dimmed = (element: HTMLElement) => element.closest('.opacity-75');
		await expect(row(progress)).toBe(row(question));
		await expect(row(update)).not.toBe(row(question));
		await expect(dimmed(progress)).not.toBeNull();
		await expect(dimmed(question)).toBeNull();
		await expect(dimmed(update)).toBeNull();
	}}
/>

<Story
	name="Team ribbon message"
	args={{
		...review,
		chat: {
			...review.chat,
			pullDetails: {
				...review.chat.pullDetails,
				'4042': { ...failing, url: 'https://github.com/acme/chatto/pull/4042' }
			},
			posts: [
				{
					seq: 1,
					at,
					author: 'Grace',
					text: 'I opened [the pull request](https://github.com/acme/chatto/pull/4042) for scoped role assignments.',
					createdPulls: ['https://github.com/acme/chatto/pull/4042'],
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
		await expect(await log.findByText('You')).toBeInTheDocument();
		await waitFor(() => expect(log.getByText('@Grace')).toBeVisible());
		await expect(log.getByRole('link', { name: 'the pull request' })).toHaveAttribute(
			'data-work-pull',
			'4042'
		);
		await expect(log.queryByRole('button', { name: '#4042' })).toBeNull();
		await userEvent.click(log.getByRole('link', { name: '#4042' }));
		await expect(canvas.queryByRole('tab', { name: /#4042/ })).toBeNull();
		await expect(canvas.getByText('Roles now apply to a single room.')).toBeVisible();
	}}
/>

<Story
	name="Commit checks without PR membership"
	args={{
		...review,
		chat: ungroupedChat,
		watchPullActions: (key) => pullControls(ungroupedChat, key)
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: withRelease.title }));
		await expect(card.getByText('Ready to merge')).toBeVisible();
		await expect(card.queryByText('Other checks')).toBeNull();
		await expect(card.queryByText('Checks')).toBeNull();
		const title = card.getByText('Commit checks');
		await userEvent.click(title);
		const list = within(title.closest('details')!);
		await expect(list.getAllByRole('listitem')).toHaveLength(5);
		await expect(list.getByRole('link', { name: /Sign desktop app/ })).toHaveAttribute(
			'href',
			'https://example.test/sign'
		);
	}}
/>

<Story
	name="Other checks"
	args={{ ...review, chat: releaseChat, watchPullActions: (key) => pullControls(releaseChat, key) }}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await expect(canvas.getByText('Ready to merge')).toBeVisible();
		const card = within(canvas.getByRole('group', { name: withRelease.title }));
		const pull = card.getByText('Pull request #4050');
		const height = pull.closest('summary')!.getBoundingClientRect().height;
		for (const section of ['Checks', 'Other checks', 'Changes']) {
			const label = card.getByText(section);
			await expect(label.closest('summary')!.getBoundingClientRect().height).toBe(height);
			await expect(label.getBoundingClientRect().left).toBe(pull.getBoundingClientRect().left);
		}
		const checks = card.getByText('Checks').closest('details')!;
		const other = card.getByText('Other checks').closest('details')!;
		await expect(checks).toHaveTextContent('2 passed');
		await expect(checks).not.toHaveTextContent('failed');
		await expect(other).toHaveTextContent('1 failed');
		await userEvent.click(card.getByText('Other checks'));
		await expect(within(other).getByRole('link', { name: /Sign desktop app/ })).toHaveAttribute(
			'href',
			'https://example.test/sign'
		);
		await expect(checks.open).toBe(false);
		await userEvent.click(card.getByText('Checks'));
		await expect(within(checks).getAllByRole('listitem')).toHaveLength(3);
		await expect(within(checks).queryByText('Sign desktop app')).toBeNull();
		await expect(within(other).getAllByRole('listitem')).toHaveLength(2);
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
		const first = canvas.getByRole('group', { name: 'Scoped role assignments' });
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
		await user.click(blocked.getByText('Pull request #4042'));
		await expect(blocked.getByText('Roles now apply to a single room.')).toBeVisible();
		await expect(blocked.getAllByRole('group', { name: 'Next steps' })).toHaveLength(1);
		await expect(canvas.getByRole('tab', { name: 'Work', selected: true })).toBeVisible();
		await expect(canvas.getByRole('link', { name: 'Open #4050 in repository' })).toHaveAttribute(
			'href',
			'/repos/chatto/pulls/4050'
		);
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
		await expect(canvas.getByText('8 passed', { selector: 'span' })).toBeVisible();
		await expect(canvas.getByText('2 of 8 failed', { selector: 'span' })).toBeVisible();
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
	name="Cross repository work"
	asChild
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = canvas.getByRole('group', { name: 'Document private rooms' });
		await expect(card).toHaveAttribute('data-live');
		await expect(card.querySelector('img[src*="/repos/chatto-docs/icon"]')).not.toBeNull();
		await expect(
			within(card).getByRole('heading', { name: /Chatto Docs.*Document private rooms/ })
		).toBeVisible();
		const pull = canvas.getByRole('group', { name: 'Optional private room names' });
		await expect(pull.querySelectorAll('img[src*="/repos/chatto/icon"]')).toHaveLength(1);
		await expect(within(card).queryByText(/0 files/)).toBeNull();
		await userEvent.click(within(card).getByRole('link', { name: 'View chatto-docs activity' }));
		const pane = within(await canvas.findByRole('dialog', { name: 'chatto-docs thread' }));
		await expect(pane.getByText('I found the room settings guide.')).toBeVisible();
		await userEvent.click(pane.getByRole('link', { name: '#4050' }));
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(canvas.queryByRole('tab', { name: /#4050/ })).toBeNull();
		await expect(
			canvas.getByText(
				'Private rooms can now be created without a name. Public rooms still require one.'
			)
		).toBeVisible();
		if (toggle) await userEvent.click(toggle);
		await expect(
			canvas.getByRole('button', { name: /Open thread for chatto-docs/ })
		).toBeInTheDocument();
	}}
>
	<TeamChat
		{...rooms}
		repos={[
			{ id: 'chatto', name: 'Chatto' },
			{ id: 'chatto-docs', name: 'Chatto Docs' }
		]}
		agentPane={parallelPane}
		chat={{
			members: [
				{
					...members[0],
					activity: undefined,
					title: 'Private room names',
					branch: 'feat/private-room-names',
					status: 'idle',
					lastTurn: 'completed'
				},
				{
					...members[1],
					name: 'chatto-docs',
					repoId: 'chatto-docs',
					title: 'Document private rooms',
					branch: 'docs/private-rooms',
					description: undefined,
					activity: {
						tool: { icon: 'icon-[lucide--file-text]', label: 'Read files', failed: false }
					}
				}
			],
			posts: [
				{
					seq: 1,
					at,
					author: null,
					text: 'Can people create a private room without a name?',
					mentions: []
				},
				{
					seq: 2,
					at,
					author: 'Ada',
					text: 'Yes. The picker shows the participants when a private room has no name. Public rooms still need a name.',
					mentions: []
				},
				{
					seq: 3,
					at,
					author: null,
					text: 'Please update the guide in chatto-docs, too.',
					mentions: []
				}
			],
			handoffs: [
				{
					seq: 4,
					at,
					author: 'Ada',
					mentions: ['Linus'],
					text: 'Document how unnamed private rooms appear in the room picker after #4050.'
				}
			],
			threads: [{ post: 4, input: 4, session: 'Linus', tools: 1, updates: 1, subagents: 0 }],
			pulls: [{ ...rooms.chat.pulls[0], worktreeId: 'Ada', recipientId: 'Ada' }],
			pullDetails: rooms.chat.pullDetails,
			work: [
				{
					...rooms.chat.work[1],
					id: 'Ada',
					name: 'Ada',
					branch: 'feat/private-room-names',
					uncommitted: 0,
					unpushed: 0,
					files: 2,
					added: 3,
					removed: 1
				}
			]
		}}
		watchThread={(key) => ({
			current: {
				id: key()!,
				aides: [],
				transcript: [
					{
						kind: 'user',
						teamInput: 4,
						at,
						text: 'Document how unnamed private rooms appear in the room picker after #4050.'
					},
					{ kind: 'text', at, text: 'I found the room settings guide.' }
				]
			}
		})}
	/>
</Story>

<Story
	name="Same pull number in two repositories"
	args={{
		...rooms,
		workSearch: '?work=4050&repo=client',
		loadPull: (args) =>
			args.id === 'client' ? rooms.loadPull(args) : { current: { problem: 'Wrong repository' } },
		chat: {
			...rooms.chat,
			posts: [
				{
					seq: 1,
					at,
					author: 'Ada',
					mentions: [],
					text: 'See #4050 and [the client change](https://github.com/acme/client/pull/4050).'
				},
				{ seq: 2, at, author: 'Linus', mentions: [], text: 'I updated #4050.' }
			],
			members: [members[0], { ...members[1], repoId: 'client' }],
			work: [],
			pulls: [
				{ ...rooms.chat.pulls[0], recipientId: 'Ada', worktreeId: 'Ada' },
				{
					...rooms.chat.pulls[0],
					repoId: 'client',
					title: 'Show private rooms',
					worktreeId: 'Linus'
				}
			],
			pullDetails: {
				...rooms.chat.pullDetails,
				'client#4050': {
					...rooms.chat.pullDetails['4050']!,
					title: 'Show private rooms',
					url: 'https://github.com/acme/client/pull/4050',
					body: 'Update the client room picker.'
				}
			}
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const log = within(canvas.getByRole('log'));
		await expect(await log.findByRole('link', { name: '#4050' })).toHaveAttribute(
			'href',
			'/repos/chatto/pulls/4050'
		);
		const client = log.getByRole('link', { name: 'the client change' });
		await expect(client).toHaveAttribute('data-work-pull', 'client#4050');
		await expect(log.getByRole('link', { name: 'client#4050' })).toHaveAttribute(
			'href',
			'https://github.com/acme/client/pull/4050'
		);
		await expect(await canvas.findByText('Update the client room picker.')).toBeVisible();
		await userEvent.click(client);
		const card = canvas.getByRole('group', { name: /Show private rooms/ });
		await expect(card.querySelector('img[src*="/repos/client/icon"]')).not.toBeNull();
		await expect(within(card).getByText('Update the client room picker.')).toBeVisible();
		await expect(
			within(card).getByRole('link', { name: 'Open #4050 in repository' })
		).toHaveAttribute('href', '/repos/client/pulls/4050');
		const other = canvas.getByRole('group', { name: 'Optional private room names' });
		await expect(
			within(other).getByText('Pull request #4050').closest('details')
		).not.toHaveAttribute('open');
		await userEvent.click(within(card).getByText('Changes'));
		await userEvent.click(within(card).getByRole('button', { name: 'Open combined diff' }));
		await expect(canvas.getByTitle('Remove from message')).toHaveTextContent('client#4050');
		await expect(canvas.getByRole('button', { name: '@Linus' })).toBeVisible();
	}}
/>

<Story
	name="Before the first diff"
	asChild
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const picker = () => work.getByRole('group', { name: 'Check the room picker' });
		const card = () => within(picker());
		await expect(picker().querySelector('img[src*="/repos/chatto/icon"]')).not.toBeNull();
		await expect(picker()).toHaveClass('edge-live');
		await expect(picker()).toHaveAttribute('data-live');
		await expect(canvas.queryByRole('tab', { name: 'Team' })).toBeNull();
		await expect(card().getByRole('heading', { name: /Check the room picker/ })).toBeVisible();
		await expect(card().queryByText(/0 files/)).toBeNull();
		await expect(card().getAllByRole('link')).toHaveLength(2);
		const reviewer = card().getByRole('link', { name: 'View Reviewer activity' });
		await expect(reviewer).toHaveAttribute('href', '/workspaces/Ada?agent=Grace');
		await expect(avatarMoves(reviewer)).toBe(motionAllowed());
		await expect(card().getByText('Run command')).toBeVisible();
		const tip = card().getByText('Reviewer').closest('[role=tooltip]')!;
		await expect(tip).not.toBeVisible();
		await userEvent.hover(reviewer);
		await waitFor(() => expect(tip).toBeVisible());
		await userEvent.unhover(reviewer);
		await waitFor(() => expect(tip).not.toBeVisible());
		const coordinator = () => card().getByRole('link', { name: 'View Coordinator activity' });
		coordinator().focus();
		await userEvent.tab();
		await expect(reviewer).toHaveFocus();
		await waitFor(() => expect(tip).toBeVisible());
		// Hovering over another avatar takes over only while the pointer is there.
		await userEvent.hover(coordinator());
		await waitFor(() => expect(tip).not.toBeVisible());
		await userEvent.unhover(coordinator());
		await waitFor(() => expect(tip).toBeVisible());
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(tip).not.toBeVisible());
		await userEvent.keyboard('{Enter}');
		await waitFor(() =>
			expect(canvas.getByRole('dialog', { name: 'Reviewer conversation' })).toBeVisible()
		);
		await userEvent.click(canvas.getByRole('button', { name: 'Close conversation' }));
		await expect(reviewer).toHaveFocus();
		await expect(card().queryByText('Changes')).toBeNull();
		await expect(canvas.queryByRole('button', { name: 'Open combined diff' })).toBeNull();
		research.work = [
			{ ...rooms.chat.work[0], id: 'Ada', title: 'Check the room picker', branch: 'rooms' }
		];
		await tick();
		await userEvent.click(card().getByText('Changes'));
		const detail = picker();
		await expect(within(detail).getByTitle('Modified: src/permissions.ts')).toBeVisible();
		await expect(picker()).toHaveAttribute('data-live');
		await expect(card().getByText('Changes').closest('summary')).toHaveTextContent('3 files');
		await expect(card().getAllByRole('link', { name: /activity/ })).toHaveLength(2);
		await expect(card().getByRole('link', { name: 'Open combined diff' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?changes=Ada'
		);
		await userEvent.click(within(detail).getByTitle('Modified: src/permissions.ts'));
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(coordinator());
		await expect(canvas.getByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /permissions.ts/, selected: false })).toBeVisible()
		);
		await expect(canvas.queryByRole('dialog')).toBeNull();
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(coordinator());
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(canvas.getByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
		if (toggle) await userEvent.click(toggle);
		research.work[0].pull = '4050';
		research.pulls = [{ ...rooms.chat.pulls[0], worktreeId: 'Ada', recipientId: 'Grace' }];
		await tick();
		await expect(work.queryByRole('group', { name: 'Check the room picker' })).toBeNull();
		const pr = work.getByRole('group', { name: 'Optional private room names' });
		await expect(pr).toHaveClass('edge-live');
		await expect(pr).toHaveAttribute('data-live');
		await expect(within(pr).getByRole('link', { name: 'View Reviewer activity' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?agent=Grace'
		);
		const local = research.work[0];
		research.pulls[0].state = 'merged';
		research.work = [];
		await tick();
		const merged = work.getByRole('group', { name: 'Optional private room names' });
		await expect(merged).toHaveAttribute('data-live');
		await expect(within(merged).getByText('rooms')).toBeVisible();
		await expect(work.queryByRole('group', { name: 'Check the room picker' })).toBeNull();
		research.work = [{ ...local, pull: null }];
		await tick();
		// The checkout keeps its card. The merged PR gets one of its own, without the checkout.
		await expect(picker()).toBe(merged);
		await expect(picker()).toHaveAttribute('data-live');
		const done = work.getByRole('group', { name: 'Optional private room names' });
		await expect(done).not.toHaveAttribute('data-live');
		await expect(within(done).queryByText('rooms')).toBeNull();
		research.work = [];
		research.pulls = [];
		await tick();
		await expect(card().queryByText('Changes')).toBeNull();
		await expect(card().getByRole('heading', { name: /Check the room picker/ })).toBeVisible();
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
					agent: 'codex',
					model: 'gpt-6.3-astra',
					effort: 'xhigh'
				}
			]
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const link = canvas.getByRole('link', { name: 'View Ada activity' });
		await expect(link).toBeVisible();
		await userEvent.hover(link);
		await waitFor(() => expect(canvas.getByRole('tooltip')).toBeVisible());
		await expect(link).toHaveAccessibleDescription('Ada Codex · gpt-6.3-astra · Extra high');
		await userEvent.unhover(link);
		await expect(link.closest('[role=group]')).not.toHaveAttribute('data-live');
		await expect(avatarMoves(link)).toBe(false);
	}}
/>

<Story
	name="Dismiss finished pull requests"
	asChild
	beforeEach={() => {
		dismissed = [];
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		const trees = within(canvas.getByRole('region', { name: 'Worktrees' }));
		await userEvent.click(trees.getByRole('button', { name: 'feat/room-permissions' }));
		for (const number of ['4042', '4050', '4051', '4049']) {
			const row = pulls.getByText('#' + number).closest<HTMLElement>('.item')!;
			await userEvent.click(await within(row).findByRole('button', { name: 'Dismiss' }));
			await expect(row).not.toBeInTheDocument();
		}
		await expect(canvas.queryByRole('region', { name: 'Pull Requests' })).toBeNull();
		await expect(trees.queryByRole('link', { name: /#4042/ })).toBeNull();
		await expect(trees.getAllByRole('button', { name: 'Continue' })).toHaveLength(2);
		await expect(trees.getAllByRole('button', { name: 'Archive' })).toHaveLength(2);
	}}
>
	<TeamChat
		{...rooms}
		{execution}
		chat={{
			...finishedRooms,
			archivedPulls: dismissed,
			pulls: finishedRooms.pulls.map((p) =>
				dismissed.includes(p.number) ? { ...p, archived: true as const } : p
			),
			reportedPulls: [{ number: '4051', url: 'https://github.com/acme/chatto/pull/4051' }]
		}}
		loadThread={({ number }) => ({
			current: {
				pull: { summary: { ...ready, number, title: 'Add invitations', state: 'merged' } }
			}
		})}
		archivePull={async (pull, mode) => {
			if (mode === 'dismiss') dismissed.push(pull.number);
		}}
		continuePull={fn(async () => {})}
		archiveTree={fn(async () => {})}
	/>
</Story>
<Story
	name="Outline finished actions"
	args={{
		...rooms,
		execution,
		chat: finishedRooms,
		archivePull: fn(async () => {}),
		archiveTree: fn(async () => {}),
		continuePull: fn(async () => {})
	}}
	play={async ({ args, canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		const trees = within(outline.getByRole('region', { name: 'Worktrees' }));
		const pulls = within(outline.getByRole('region', { name: 'Pull Requests' }));
		const dismiss = await pulls.findAllByRole('button', { name: 'Dismiss' });
		await expect(dismiss).toHaveLength(3);
		await expect(pulls.queryByRole('button', { name: /^(Continue|Archive)$/ })).toBeNull();
		await userEvent.click(dismiss[0]);
		await expect(args.archivePull).toHaveBeenCalledWith(args.chat.pulls[0], 'dismiss');
		await expect(args.archiveTree).not.toHaveBeenCalled();
		const next = trees.getAllByRole('button', { name: 'Continue' });
		await expect(next).toHaveLength(2);
		await expect(next[0]).toBeDisabled();
		await userEvent.click(next[1]);
		await expect(args.continuePull).toHaveBeenCalledWith({
			worktreeId: 'Grace',
			pullNumber: '4042',
			branch: 'feat/room-permissions',
			repoId: undefined
		});
		await userEvent.click(trees.getAllByRole('button', { name: 'Archive' })[1]);
		await expect(args.archiveTree).toHaveBeenCalledWith('Grace');
		await userEvent.click(trees.getByRole('button', { name: 'feat/room-permissions' }));
		await userEvent.click(trees.getByRole('link', { name: '#4042 Scoped role assignments' }));
		await expect(pulls.getByRole('link', { name: 'feat/room-permissions' })).toBeVisible();
	}}
/>
<Story
	name="Continue on a new branch"
	args={{
		...rooms,
		execution,
		chat: finishedRooms,
		archivePull: fn(async () => {}),
		continuePull: fn(async () => {
			throw new Error('Local changes conflict with the new branch.');
		})
	}}
	play={async ({ args, canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const card = (name: string) => within(work.getByRole('group', { name }));
		await expect(
			card('Update release notes').queryByRole('button', { name: 'Continue' })
		).toBeNull();
		await expect(
			await card('Optional private room names').findByRole('button', { name: 'Continue' })
		).toBeDisabled();
		const closed = card('Scoped role assignments');
		const [first, second] = await closed.findAllByRole('button', { name: /^(Continue|Archive)$/ });
		await expect(first).toHaveAccessibleName('Continue');
		await expect(second).toHaveAccessibleName('Archive');
		await userEvent.click(first);
		await expect(args.continuePull).toHaveBeenCalledWith({
			worktreeId: 'Grace',
			pullNumber: '4042',
			branch: 'feat/room-permissions',
			repoId: undefined
		});
		await expect(
			await closed.findByText('Local changes conflict with the new branch.')
		).toBeVisible();
		await userEvent.click(closed.getByRole('button', { name: 'Dismiss' }));
		await expect(args.archivePull).not.toHaveBeenCalled();
	}}
/>
<Story
	name="Only a merged pull request"
	args={{
		execution,
		continuePull: fn(async () => {}),
		...rooms,
		chat: {
			...rooms.chat,
			members: members.slice(0, 2).map((member) => ({
				...member,
				worktreeId: 'Ada',
				status: member.id === 'Ada' ? 'running' : 'idle',
				lastTurn: 'completed',
				activity: member.id === 'Ada' ? member.activity : undefined
			})),
			work: [],
			pulls: [{ ...rooms.chat.pulls[0], state: 'merged', checks: undefined, worktreeId: 'Ada' }],
			pullDetails: { '4050': { ...ready, state: 'merged' } }
		},
		archivePull: fn(() => Promise.resolve())
	}}
	play={async ({ args, canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = canvas.getByRole('group', { name: 'Optional private room names' });
		await expect(within(card).getAllByText('Merged')[0]).toBeVisible();
		await expect(await within(card).findByRole('button', { name: 'Continue' })).toBeDisabled();
		await userEvent.click(within(card).getByRole('button', { name: 'Archive' }));
		await expect(args.archivePull).toHaveBeenCalledWith(
			expect.objectContaining({ number: '4050' })
		);
		await expect(card).toHaveAttribute('data-live');
		const ada = canvas.getByRole('link', { name: 'View Ada activity' });
		await expect(card).toContainElement(ada);
		await expect(avatarMoves(ada)).toBe(motionAllowed());
		await expect(canvas.queryByRole('button', { name: /History/ })).toBeNull();
	}}
/>

<Story
	name="Retry and Sync"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			members: members.map((m, i) => ({
				...m,
				worktreeId: i === 1 ? 'Ada' : m.id,
				status: 'idle',
				lastTurn: i === 2 ? 'stopped' : 'failed',
				...(i !== 2 && { failure: 'Claude stopped unexpectedly' }),
				...(i === 0 && { interrupted: true as const }),
				activity: undefined
			})),
			work: [],
			pulls: [],
			pullDetails: {}
		},
		retrySession: fn(async () => {}),
		archiveTree: fn(async () => {}),
		watchPullActions: (key) => ({
			get current() {
				if (key() !== 'Grace') return undefined;
				const state = {
					changes: {
						files: [],
						uncommitted: 0,
						unpushed: 0,
						incoming: { branch: 'origin/main', commits: 3 }
					},
					upstream: null
				};
				return {
					id: 'Grace',
					branch: 'rooms',
					number: null,
					revision: null,
					standing: standingOf(state),
					actions: actionsFor(state).filter((a) => a.prompt),
					pending: [],
					disabled: false,
					problem: undefined,
					unreachable: null
				};
			},
			run,
			dismiss: fn()
		})
	}}
	play={async ({ args, canvas, userEvent }) => {
		await expect(canvas.getByText(/^Linus .*could not finish: Claude stopped/)).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await expect(args.retrySession).toHaveBeenLastCalledWith('Linus', RETRY.prompt);
		// one that was cut off from outside waits to be resumed: no reason, no alarm
		await expect(canvas.getByText(/^Ada .*was interrupted$/)).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Resume' }));
		await expect(args.retrySession).toHaveBeenLastCalledWith('Ada', RESUME.prompt);
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const card = within(canvas.getByRole('group', { name: 'Room permissions' }));
		await expect(card.getByText('Behind base branch')).toBeVisible();
		await expect(card.getByRole('button', { name: 'Archive' })).toBeVisible();
		await userEvent.click(card.getByRole('button', { name: 'Sync 3 incoming commits' }));
		await expect(run).toHaveBeenLastCalledWith(
			'Grace',
			expect.objectContaining({ id: 'merge-upstream', incomingCommits: 3 })
		);
	}}
/>

<Story
	name="Signing in to Codex, with and without a hardware key"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			members: members.map((m, i) => ({
				...m,
				agent: i === 2 ? 'claude' : 'codex',
				status: 'idle',
				lastTurn: 'failed',
				failure: i === 2 ? 'Claude stopped unexpectedly' : 'Please re-authenticate',
				...(i !== 2 && {
					needsCodexLogin: { at: '2026-12-23T08:00:00.000Z', hardwareKey: i === 0 }
				}),
				activity: undefined
			}))
		},
		retrySession: fn(async () => {}),
		codexLogin: {
			get current() {
				return codexLogin;
			},
			start: fn(async () => {
				codexLogin = { status: 'waiting', id: crypto.randomUUID() };
			}),
			cancel: fn(async () => {
				codexLogin = null;
			})
		}
	}}
	play={async ({ args, canvas, userEvent }) => {
		codexLogin = null;
		const buttons = (name: string) => canvas.queryAllByRole('button', { name });
		// one agent needs a hardware key, one an ordinary login, one failed for another reason
		const offered = () =>
			waitFor(async () => {
				await expect(buttons('Sign in again')).toHaveLength(1);
				await expect(buttons('Sign in')).toHaveLength(1);
				await expect(buttons('Retry')).toHaveLength(3);
			});
		await offered();
		await expect(canvas.getAllByText(/hardware key/)).toHaveLength(1);
		// one login for both
		await userEvent.click(buttons('Sign in')[0]);
		await waitFor(() => expect(buttons('Cancel')).toHaveLength(2));
		await expect(buttons('Retry')).toHaveLength(1);
		await expect(canvas.getAllByText(/hardware key/)).toHaveLength(1);
		await userEvent.click(buttons('Cancel')[0]);
		await offered();
		await userEvent.click(buttons('Sign in again')[0]);
		codexLogin = { status: 'succeeded', at: Date.parse('2026-12-23T08:05:00.000Z') };
		await waitFor(() => expect(canvas.getAllByText(/^Signed in to Codex/)).toHaveLength(2));
		await expect(canvas.getAllByText(/hardware key/)).toHaveLength(1);
		await expect(args.retrySession).not.toHaveBeenCalled();
		await userEvent.click(buttons('Retry')[0]);
		await expect(args.retrySession).toHaveBeenCalledOnce();
	}}
/>

<Story
	name="Cards to put away"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			// A lead, a teammate's worktree with nothing left in it, and finished PRs
			// whose branches no worktree is on.
			members: [
				{ ...members[0], status: 'idle', lastTurn: 'completed', activity: undefined },
				{ ...members[2], lastTurn: 'completed', branch: 'feat/room-permissions' }
			],
			work: [],
			pulls: [
				{ number: '4081', state: 'closed', title: 'Room archive' },
				{ number: '4113', state: 'merged', title: 'Private room docs' }
			],
			pullDetails: {}
		},
		archivePull: fn(() => Promise.resolve()),
		archiveTree: fn(() => Promise.resolve())
	}}
	play={async ({ args, canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		// The lead's own checkout stays: archiving it would end the team.
		const lead = within(canvas.getByRole('group', { name: 'Rooms' }));
		await expect(lead.queryByRole('button', { name: 'Archive' })).toBeNull();
		const idle = within(canvas.getByRole('group', { name: 'Room permissions' }));
		await userEvent.click(idle.getByRole('button', { name: 'Archive' }));
		await expect(args.archiveTree).toHaveBeenCalledWith('Grace');
		const closed = within(canvas.getByRole('group', { name: 'Room archive' }));
		await expect(closed.getAllByText('Closed')[0]).toBeVisible();
		await userEvent.click(closed.getByRole('button', { name: 'Dismiss' }));
		await expect(args.archivePull).toHaveBeenCalledWith(
			expect.objectContaining({ number: '4081' })
		);
		// Nothing but the card is left of it, so its ribbon is quiet.
		const merged = within(canvas.getByRole('group', { name: 'Private room docs' }));
		await expect(merged.queryByRole('button', { name: 'Archive' })).toBeNull();
		await expect(merged.getByRole('group', { name: 'Next steps' })).not.toHaveClass('tone-merged');
		await userEvent.click(merged.getByRole('button', { name: 'Dismiss' }));
		await expect(args.archivePull).toHaveBeenLastCalledWith(
			expect.objectContaining({ number: '4113' })
		);
	}}
/>

<Story
	name="Rooms in progress"
	play={async ({ canvas }) => {
		run.mockClear();
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		await expect(work.getByText('Merged')).toBeVisible();
		await expect(work.getByText('Closed')).toBeVisible();
		const card = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		await expect(
			card.getByRole('heading', { name: /Optional private room names/ })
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
	args={{
		...activeRooms,
		chat: {
			...activeRooms.chat,
			pulls: [
				...activeRooms.chat.pulls,
				rooms.chat.pulls[2],
				{ number: '4039', title: 'Default room names', state: 'closed' }
			]
		}
	}}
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
		const target = '/workspaces/Ada?agent=permissions-review';
		send.mockClear();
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
		await user.click(first.getByText('Pull request #4050'));
		await expect(firstCard).toHaveAttribute('data-live');
		await expect(secondCard).toHaveAttribute('data-live');
		await user.click(reviewer);
		await waitFor(() =>
			expect(canvas.getByRole('dialog', { name: 'Reviewer conversation' })).toBeVisible()
		);
		await expect(canvas.getByRole('link', { name: 'Expand conversation' })).toHaveAttribute(
			'href',
			target
		);
		await user.keyboard('{Escape}');
		await expect(reviewer).toHaveFocus();
		await expect(chat).toHaveAttribute('aria-selected', 'true');
		// Finishing one checkout leaves both conversations available in Work.
		const session = activeTeam[1].sessions![0];
		session.status = 'idle';
		await tick();
		await expect(firstCard).not.toHaveAttribute('data-live');
		await expect(secondCard).toHaveAttribute('data-live');
		await expect(avatarMoves(developer)).toBe(false);
		await expect(avatarMoves(otherDeveloper)).toBe(motionAllowed());
		await user.click(otherDeveloper);
		await expect(canvas.getByRole('link', { name: 'Expand conversation' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?agent=permissions'
		);
		session.status = 'running';
		await user.click(canvas.getByRole('button', { name: 'Close conversation' }));
		await expect(first.getByText('Pull request #4050').closest('details')).toHaveAttribute('open');
		if (show) await user.click(show);
		await expect(chat).toHaveAttribute('aria-selected', 'true');
		await expect(editor).toHaveTextContent('Check both changes');
		await user.click(editor);
		await user.keyboard('{Enter}');
		await expect(send).toHaveBeenCalledWith('Check both changes', []);
	}}
>
	<TeamChat
		{...parallel}
		chat={{ ...parallel.chat, members: activeTeam, posts: rooms.chat.posts.slice(0, 1) }}
		agentPane={parallelPane}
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
		await expect(tile).toHaveAccessibleDescription('Reviewer Codex');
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
					effort: i === 1 ? 'high' : undefined,
					agent: i % 3 === 1 ? ('codex' as const) : ('claude' as const),
					asking: i === 2,
					status: i === 1 || i === 2 ? ('running' as const) : ('idle' as const),
					activity:
						i === 1
							? {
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
		await expect(ask).toHaveAccessibleDescription('Mira Claude Code · Opus');
		const atlas = within(card).getByRole('link', { name: 'View Atlas activity' });
		await expect(atlas).toHaveAccessibleDescription('Atlas Codex · gpt-6.3-astra · High');
		await expect(avatarMoves(ask)).toBe(false);
		const lead = within(card).getByRole('link', { name: 'View Coordinator activity' });
		await userEvent.hover(lead);
		const tip = within(card).getByText('Coordinator').closest('[role=tooltip]')!;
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
		await expect(log.queryByRole('button', { name: /Open thread for Coordinator/ })).toBeNull();
		await waitFor(() => expect(log.getByText('I’ll check the room policy.')).toBeVisible());
		await expect(canvas.getAllByText('I’ll check the room policy.')).toHaveLength(1);
		const first = within(log.getByRole('button', { name: /Open thread for Reviewer/ }));
		await document.fonts.ready;
		// The larger name and the smaller labels can have the same midpoint
		// while their text sits on different baselines.
		const baseline = (node: Element) => {
			const probe = document.createElement('span');
			probe.style.display = 'inline-block';
			node.append(probe);
			const y = probe.getBoundingClientRect().top;
			probe.remove();
			return y;
		};
		const name = first.getByText('Reviewer');
		const summary = first.getByText('Review the invitation policy');
		const working = first.getByText('Working');
		if (getComputedStyle(name.parentElement!).flexDirection === 'row') {
			const y = baseline(name);
			await expect(baseline(summary)).toBeCloseTo(y);
			await expect(baseline(working)).toBeCloseTo(y);
			const branch = first.getByText('feat/room-permissions');
			if (branch.offsetWidth) await expect(baseline(branch)).toBeCloseTo(y);
		} else {
			await expect(summary.getBoundingClientRect().left).toBeCloseTo(
				name.getBoundingClientRect().left
			);
		}
		const middle = (node: Element) => {
			const { top, height } = node.getBoundingClientRect();
			return top + height / 2;
		};
		const spinner = first.getByRole('img', { hidden: true });
		await expect(Math.abs(middle(spinner) - middle(working))).toBeLessThan(1);
		await user.click(canvas.getByRole('button', { name: 'Stop Coordinator' }));
		await expect(stopSession).toHaveBeenCalledWith('Ada');
		starting = false;
		await tick();
		await expect(canvas.queryByRole('button', { name: 'Stop Coordinator' })).toBeNull();
		await waitFor(() => expect(log.getByText('The implementation is ready.')).toBeVisible());
		await waitFor(() => expect(log.getByText('I’ll check the room policy.')).toBeVisible());
		const developer = log.getByRole('button', { name: /Open thread for Developer/ });
		const rows = log.getAllByRole('article');
		await expect(rows[0]).toHaveTextContent('Restrict invitations');
		await expect(rows[1]).toHaveTextContent('The policy now covers every entry point.');
		await expect(rows[2]).toHaveTextContent('Review the invitation policy');
		await expect(rows).toHaveLength(3);
		await expect(log.queryByText(/All 42 tests passed/)).toBeNull();
		await expect(log.getAllByText('The background checks passed.')).toHaveLength(1);
		const textLeft = (node: HTMLElement) => node.getBoundingClientRect().left;
		const replyLeft = textLeft(log.getByText('The background checks passed.'));
		await expect(textLeft(within(developer).getByText('Developer'))).toBeCloseTo(replyLeft);
		await expect(textLeft(within(rows[1]).getByText('Coordinator'))).toBeCloseTo(replyLeft);
		await waitFor(() => expect(log.getByText('The review is underway.')).toBeVisible());
		await expect(log.queryByText('Checking the invitation endpoint.')).toBeNull();
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, 'Keep this draft');
		const feed = canvas.getByRole('log');
		const height = feed.offsetHeight;
		const openDeveloper = async () => {
			await waitFor(() => expect(getComputedStyle(developer).pointerEvents).not.toBe('none'));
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
		await waitFor(() => expect(pane.getByText('Checking the invitation endpoint.')).toBeVisible());
		await expect(pane.getByText('Tool calls')).toBeVisible();
		await expect(
			pane.getByText('Only admins can send invitations now. All 42 tests passed.')
		).toBeVisible();
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		await fireEvent.keyDown(document.activeElement ?? document.body, {
			code: 'KeyK',
			metaKey: mac,
			ctrlKey: !mac
		});
		const page = within(document.body);
		await user.click(await page.findByRole('option', { name: /Copy thread/ }));
		const copied = await navigator.clipboard.readText();
		expect(copied).toContain('Enforce the rule on the server and cover suspended accounts.');
		expect(copied).toContain('Only admins can send invitations now. All 42 tests passed.');
		expect(copied).not.toContain('Checking the invitation endpoint.');
		expect(copied).not.toContain('A later private request');
		expect(copied).not.toContain('No invite for suspended members.');
		const activity = pane.getByText('Checking the invitation endpoint.').closest('.scroller')!;
		const atEnd = (list: Element) =>
			waitFor(() => expect(list.scrollHeight - list.clientHeight - list.scrollTop).toBeLessThan(1));
		await expect(activity.scrollHeight).toBeGreaterThan(activity.clientHeight);
		await atEnd(activity);
		activity.scrollTop = 0;
		await user.type(pane.getByRole('combobox'), 'What about guests?');
		const content = activity.firstElementChild as HTMLElement;
		content.style.paddingBottom = '150px';
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		await expect(activity.scrollTop).toBe(0);
		activity.scrollTop = activity.scrollHeight;
		await new Promise((resolve) => activity.addEventListener('scroll', resolve, { once: true }));
		content.style.paddingBottom = '300px';
		await atEnd(activity);
		await expect(pane.queryByText('A later private request')).toBeNull();
		await expect(pane.queryByText('Unrelated session')).toBeNull();
		await user.keyboard('{Escape}');
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(developer.closest('button')).toHaveFocus();
		await expect(editor).toHaveTextContent('Keep this draft');
		// The same assignment and draft are available from the correct checkout in Work.
		const showWork = canvas.queryByRole('button', { name: 'Work' });
		if (showWork) await user.click(showWork);
		const second = within(canvas.getByRole('group', { name: 'Scoped role assignments' }));
		const workDeveloper = second.getByRole('link', { name: 'View Developer activity' });
		await user.click(workDeveloper);
		const reopened = within(await canvas.findByRole('dialog', { name: 'Developer thread' }));
		await waitFor(() =>
			expect(
				reopened.getByText('Enforce the rule on the server and cover suspended accounts.')
			).toBeVisible()
		);
		const history = reopened
			.getByText('Checking the invitation endpoint.')
			.closest<HTMLElement>('.scroller')!;
		await atEnd(history);
		history.style.maxHeight = '200px';
		await atEnd(history);
		history.style.removeProperty('max-height');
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
		await user.click(reopened.getByRole('button', { name: 'Open subagent conversation' }));
		await waitFor(() =>
			expect(canvas.getByRole('dialog', { name: 'Developer conversation' })).toBeVisible()
		);
		await expect(canvas.getByText('permissions · audit')).toBeVisible();
		await user.click(canvas.getByRole('button', { name: 'Close conversation' }));
		await expect(workDeveloper).toHaveFocus();
		if (showWork) await user.click(canvas.getByRole('button', { name: 'Team Chat' }));
		const continued = await openDeveloper();
		await expect(continued.getByText('Guests cannot invite anyone.')).toBeVisible();
		await expect(continued.getByText('Tool calls')).toBeVisible();
		await user.click(continued.getByRole('link', { name: 'Expand thread' }));
		await user.click(continued.getByRole('link', { name: 'Collapse thread' }));
		await expect(continued.getByRole('link', { name: 'Expand thread' })).toBeVisible();
		await fireEvent.contextMenu(continued.getByRole('tab').parentElement!);
		await user.click(await canvas.findByRole('menuitem', { name: 'Show full conversation' }));
		await waitFor(() => expect(canvas.getByText('permissions · 7')).toBeVisible());
		await user.click(
			within(canvas.getByRole('dialog')).getByRole('button', { name: 'Coordinator' })
		);
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(editor).toHaveTextContent('Keep this draft');
		await waitFor(() => expect(log.getByText('I’ll check the room policy.')).toBeVisible());
		await expect(log.getByText('The background checks passed.')).toBeVisible();
		// The virtual list briefly ignores clicks while the transcript changes height.
		const reviewer = log.getByRole('button', { name: /Open thread for Reviewer/ });
		await waitFor(() => expect(getComputedStyle(reviewer).pointerEvents).not.toBe('none'));
		await user.click(reviewer);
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
		await expect(log.queryByText(reviewReply.text)).toBeNull();
		await user.click(canvas.getByRole('button', { name: 'Dismiss thread' }));
		await expect(feed.getBoundingClientRect().top).toBe(top);
		reviewPosted = false;
		threadReply = '';
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(
			within(canvas.getByRole('region', { name: 'Team chat' })).getAllByRole('tab')
		).toHaveLength(1);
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
		transcript={[
			{
				kind: 'user',
				teamSeq: 2,
				teamPost: 1,
				teamInput: 2,
				text: 'Can we restrict private room invitations to admins?',
				at
			},
			{ kind: 'text', teamSeq: 3, text: 'Reading the request.', at },
			{ kind: 'text', teamSeq: 4, text: 'I’ll check the room policy.', at },
			...(starting
				? []
				: [
						{
							kind: 'tool' as const,
							teamSeq: 6,
							name: 'Read',
							id: 'read-policy',
							input: '{}',
							output: 'Policy',
							isError: false,
							at
						},
						{ kind: 'text' as const, teamSeq: 9, text: 'The implementation is ready.', at },
						{ kind: 'turn' as const, teamSeq: 11, at },
						// Two finished turns after the reviewer assignment, each with a reply of its own.
						{ kind: 'text' as const, teamSeq: 16, text: 'The review is underway.', at },
						{ kind: 'turn' as const, teamSeq: 17, at },
						{ kind: 'text' as const, teamSeq: 18, text: 'The background checks passed.', at },
						{ kind: 'turn' as const, teamSeq: 19, at }
					])
		]}
		chat={{
			...parallel.chat,
			members: parallel.chat.members.map((m) =>
				m.id === 'Ada' && starting
					? {
							...m,
							status: 'running',
							activity: undefined
						}
					: m
			),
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
					replies: [12]
				},
				{
					post: 14,
					session: 'permissions-review',
					input: 15,
					tools: 3,
					subagents: 0,
					updates: 1,
					...(reviewPosted && { replies: [reviewReply.seq], took: 35000 })
				}
			]
		}}
		threadActions={{
			send: sendThread,
			stop: stopSession,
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
								note(
									Array.from({ length: 60 }, (_, i) => `- Policy check ${i + 1} passed`).join('\n')
								),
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
								note('Only admins can send invitations now. All 42 tests passed.'),
								{ kind: 'turn' as const, at },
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
			<p>{member.sessionId ?? member.id} · {target?.child ?? target?.input}</p>
		{/snippet}
	</TeamChat>
	<ContextMenu />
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
					text: 'Check who can invite members.\n\nCover private rooms and disabled accounts in the tests.\n\n![Invite dialog](.context/invite.png)',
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
		const entries = await log.findAllByRole('article');
		await expect(entries).toHaveLength(4);
		await expect(entries[1]).toHaveTextContent('Check who can invite members.');
		await expect(entries[2]).toHaveTextContent('The permissions work');
		await expect(entries[3]).toHaveTextContent('Send me the test results');
		const brief = within(entries[1]).getByText('Check who can invite members.');
		await expect(entries[1]).not.toHaveTextContent('disabled accounts');
		await userEvent.click(brief);
		await expect(entries[1]).toHaveTextContent('disabled accounts');
		// The mock has no such file. The page then shows its path, not a link to it.
		await waitFor(() => expect(entries[1]).toHaveTextContent('.context/invite.png'));
		await expect(within(entries[1]).queryByRole('link', { name: 'Invite dialog' })).toBeNull();
		await userEvent.click(brief);
	}}
/>

<Story
	name="Team pings"
	asChild
	play={async ({ canvas }) => {
		const [request, reply, latest, continuation] = await canvas.findAllByRole('article');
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
	{@const chat = {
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
	<div class="flex h-screen max-w-xl flex-col sheet">
		<TeamMessages
			id="Ada"
			roster={teamRoster(chat)}
			{chat}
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
					text: 'You can now leave the name blank for a private room. The picker shows the participants instead. Public rooms still require a name.\n\nAll three tests passed. The pull request #4050 is ready for review.'
				}
			]
		}
	}}
/>

<Story
	name="Coordinator question"
	args={{
		...parallel,
		transcript: [leadQuestion],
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
					request: leadQuestion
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
		await expect(prompt.closest('section')).toHaveAccessibleName('Pending questions');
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
		await waitFor(() => expect(log.getByText('Room admins')).toBeVisible());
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

{#snippet options()}
	<HarnessPicker
		harnesses={[
			{
				agent: 'claude',
				models: [{ id: 'opus', name: 'Opus', efforts: ['medium', 'high'] }],
				efforts: ['medium', 'high'],
				permissionModes: [...PERMISSION_MODES]
			}
		]}
		choice={{ agent: 'claude', settings: { claude: { model: 'opus', effort: 'high' } } }}
		onchange={() => {}}
	/>
{/snippet}
{#snippet meter()}<ContextMeter agent="claude" usage={{ used: 70000, size: 200000 }} />{/snippet}
<Story
	name="Invite an agent"
	args={{
		...rooms,
		id: 'Ada',
		chat: { ...rooms.chat, members },
		harnesses: [
			{
				agent: 'claude',
				models: [{ id: 'opus', name: 'Opus', efforts: ['high'] }],
				efforts: ['high'],
				permissionModes: [...PERMISSION_MODES]
			}
		],
		presets: [
			{
				name: 'reviewer',
				agent: 'claude',
				label: 'Reviewer',
				description: 'Checks changes',
				model: 'opus',
				effort: 'high'
			}
		]
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		send.mockClear();
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, '@');
		await user.click(canvas.getByRole('option', { name: 'Add agent…' }));
		await expect(canvas.getByText('New agent')).toBeVisible();
		await user.click(canvas.getByRole('button', { name: 'Remove @Alan' }));
		await expect(send).not.toHaveBeenCalled();
		await user.type(editor, '@reviewer{Enter}');
		await user.keyboard('Check the tests');
		await user.click(canvas.getByRole('button', { name: 'Send' }));
		await expect(send).toHaveBeenCalledWith('@Alan Check the tests', ['new:agent'], {
			invite: expect.objectContaining({ name: 'Alan', preset: 'reviewer', effort: 'high' })
		});
		await expect(canvas.queryByText('New agent')).toBeNull();
	}}
/>
<Story
	name="Lead controls"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		send.mockClear();
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, 'After this turn');
		await user.click(canvas.getByRole('button', { name: 'Queue' }));
		await expect(send).toHaveBeenCalledWith('After this turn', [], { queue: true });
		await user.type(editor, 'One more');
		await user.keyboard(
			navigator.platform.includes('Mac') ? '{Meta>}{Enter}{/Meta}' : '{Control>}{Enter}{/Control}'
		);
		await expect(send).toHaveBeenCalledWith('One more', [], { queue: true });
		await user.type(editor, 'Do this now{Enter}');
		await expect(send).toHaveBeenCalledWith('Do this now', []);
		await user.type(editor, '/co');
		await expect(canvas.getByRole('option', { name: /compact/ })).toBeVisible();
		await user.keyboard('{Escape}{Backspace}{Backspace}{Backspace}');
		await user.type(editor, '@Linus{Enter}');
		await expect(canvas.queryByRole('button', { name: 'Queue' })).toBeNull();
		await expect(canvas.getByRole('button', { name: 'Send' })).toBeDisabled();
		await user.click(canvas.getByRole('button', { name: 'Remove @Linus' }));
	}}
>
	<TeamChat
		{...rooms}
		id="Ada"
		chat={{ ...rooms.chat, members }}
		controls={{
			options,
			meter,
			completions: [{ text: '/compact', description: 'Summarize the conversation' }],
			completionsLabel: 'Commands'
		}}
		threadActions={{
			send: sendThread,
			stop: stopSession,
			remove: fn(async () => {}),
			files: async () => [],
			paths: async () => []
		}}
	/>
</Story>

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
		repos={[{ id: 'chatto', name: 'Chatto' }]}
		chat={{
			members: team,
			posts: rooms.chat.posts.slice(0, 1),
			work: [],
			pullDetails: {},
			pulls: []
		}}
		leadSuggestion={followUp}
		{loadDiff}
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
				{ path: '.context/wt-rules', branch: 'docs/room-rules', repoId: 'chatto-docs' }
			]
		}
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await user.click(toggle);
		await expect(canvas.getByText('.context/wt-rules')).toBeVisible();
		const work = canvas.getByRole('tabpanel', { name: 'Work' });
		// Two pull requests, and the two teammates' worktrees nobody works in.
		await expect(work.querySelectorAll('img[src*="/repos/chatto/icon"]')).toHaveLength(4);
		await expect(work.querySelectorAll('img[src*="/repos/chatto-docs/icon"]')).toHaveLength(1);
		const card = within(canvas.getByRole('group', { name: 'Scoped role assignments' }));
		await expect(card.getByText('.context/wt-roles')).toBeVisible();
		await expect(card.queryByRole('button', { name: /Branch/ })).toBeNull();
		await user.click(card.getByText('Changes'));
		await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
		await expect(card.queryByRole('button', { name: 'Fix errors' })).toBeNull();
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
		const open = () => canvas.getByRole('link', { name: 'Expand conversation' });
		const first = 'Optional private room names';
		const second = 'Scoped role assignments';
		await expect(inspect(second, 'Developer')).toHaveAttribute(
			'href',
			'/workspaces/Ada?agent=permissions'
		);
		await expect(avatarMoves(inspect(first, 'Reviewer'))).toBe(false);
		await expect(avatarMoves(inspect(second, 'Reviewer'))).toBe(motionAllowed());
		await user.click(inspect(first, 'Developer'));
		const total = canvas.getByTitle(/Team tokens · 1,284,000 tokens/);
		expect(total).toBeVisible();
		expect(getComputedStyle(total).getPropertyValue('-webkit-app-region')).toBe('no-drag');
		expect(canvas.getByTitle(/Conversation tokens · 32,000 tokens/)).toBeVisible();
		await expect(open()).toHaveAttribute('href', '/workspaces/Ada?agent=Linus');
		await user.click(open());
		expect(canvas.getByTitle(/Conversation tokens · 32,000 tokens/)).toBeVisible();
		const shrink = canvas.getByRole('link', { name: 'Collapse conversation' });
		expect(shrink).toHaveAttribute('href', '/workspaces/Ada?agent=Linus');
		expect(canvas.getByRole('dialog').clientWidth).toBe(
			canvas.getByRole('dialog').parentElement!.clientWidth
		);
		await user.click(shrink);
		expect(open()).toBeVisible();
		await user.click(canvas.getByRole('button', { name: /Agent worktree: #4050/ }));
		await user.click(await canvas.findByRole('option', { name: /#4042/ }));
		await expect(open()).toHaveAttribute('href', '/workspaces/Ada?agent=permissions');
		await waitFor(() =>
			expect(canvas.getByText('The room permissions tests are running.')).toBeVisible()
		);
		if (show) await user.click(show);
		expect(canvas.getByTitle(/Conversation tokens · 9,500 tokens/)).toBeVisible();
		await user.click(inspect(second, 'Reviewer'));
		expect(canvas.queryByTitle(/Conversation tokens/)).toBeNull();
		await expect(open()).toHaveAttribute('href', '/workspaces/Ada?agent=permissions-review');
		await user.click(canvas.getByRole('button', { name: /Agent worktree: #4042/ }));
		await user.click(await canvas.findByRole('option', { name: /#4050/ }));
		await expect(open()).toHaveAttribute('href', '/workspaces/Ada?agent=Grace');
	}}
>
	<TeamChat
		{...parallel}
		usage={{ totalTokens: 1284000, inputTokens: 1200000, outputTokens: 84000 }}
		agentPane={parallelPane}
	/>
</Story>

<Story
	name="Agent conversation"
	beforeEach={() => {
		// A layout saved before agent tabs were replaced by the overlay.
		localStorage.setItem(
			'geordi:team-layout:Grace',
			JSON.stringify({
				main: { kind: 'group', id: 'main', tabs: ['chat', 'agent'], active: 'agent' },
				agent: 'Linus'
			})
		);
	}}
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
		await expect(main.getAllByRole('tab', { hidden: true })).toHaveLength(1);
		await user.click(member('Linus'));
		const panel = canvas.getByRole('dialog', { name: 'Linus conversation' });
		await waitFor(() => expect(within(panel).getByText('I’ll check with the team.')).toBeVisible());
		await expect(editor.closest('[inert]')).not.toBeNull();
		await expect(within(panel).getByRole('link', { name: 'Expand conversation' })).toHaveAttribute(
			'href',
			'/workspaces/Grace?agent=Linus'
		);
		if (toggle) await user.click(toggle);
		await expect(member('Linus')).toHaveAttribute('aria-current', 'true');
		await user.click(member('Ada'));
		await expect(canvas.getAllByRole('dialog')).toHaveLength(1);
		await waitFor(() =>
			expect(canvas.getByRole('dialog', { name: 'Ada conversation' })).toBeVisible()
		);
		await user.keyboard('{Escape}');
		await expect(member('Ada')).toHaveFocus();
		if (toggle) await user.click(canvas.getByRole('button', { name: 'Team Chat' }));
		await expect(editor).toHaveTextContent('Keep this draft');
		await user.click(editor);
		await user.keyboard('{End} @Lin{Tab}{Enter}');
		await expect(send).toHaveBeenCalledWith('Keep this draft @Linus', ['Linus']);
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
						parts: [{ kind: 'text', text: 'I’ll check with the team.' }]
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
		watchPullActions: (key) => pullControls(drafts, key),
		chat: drafts
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await user.click(toggle);
		const combined = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		const localChanges = within(canvas.getByRole('group', { name: 'Room permissions' }));
		const recipient = (name: string) => canvas.getByRole('button', { name: '@' + name });
		await expect(combined.getByRole('link', { name: 'View Kim activity' })).toBeVisible();
		await expect(combined.getAllByText('2 files')).toHaveLength(1);
		const name = combined.getByText('rooms');
		await expect(name.closest('div')).not.toHaveTextContent('+3');
		await expect(name.closest('button, a')).toBeNull();
		const tabs = canvas.getAllByRole('tab', { hidden: true });
		await user.click(name);
		await expect(canvas.getAllByRole('tab', { hidden: true })).toHaveLength(tabs.length);
		const branch = within(canvas.getByRole('group', { name: 'Embeddings in Git-Worktrees' }));
		await expect(branch.getByText('Changes').closest('summary')).toHaveTextContent(
			'11 files +403 −38'
		);
		const ribbon = within(branch.getByRole('group', { name: 'Next steps' }));
		const commits = ribbon.getByText('1 unpushed commit');
		await expect(commits.closest('button, a')).toBeNull();
		await expect(ribbon.getByRole('button', { name: 'Create PR' })).toBeVisible();
		await expect(commits).not.toHaveTextContent(/files|\+403|−38/);
		// Looking at another agent's work cannot redirect a message already in progress.
		if (!toggle) {
			const editor = canvas.getByRole('combobox', { name: 'Message' });
			const submit = canvas.getByRole('button', { name: 'Send' });
			await user.type(editor, 'Plan the next step');
			await expect(
				localChanges.queryByRole('button', { name: /uncommitted files|unpushed commits/ })
			).toBeNull();
			await user.click(localChanges.getByText('Changes'));
			await expect(localChanges.queryByText(/uncommitted files|unpushed commits/)).toBeNull();
			await user.click(localChanges.getByTitle('Modified: src/permissions.ts'));
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(submit);
			await expect(send).toHaveBeenLastCalledWith('Plan the next step', []);
			await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(canvas.getByRole('tab', { name: /permissions.ts/ }));
			await expect(recipient('Grace')).toBeVisible();
			await user.type(editor, 'Check permissions');
			await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
			await user.click(combined.getByText('Changes'));
			await user.click(combined.getByRole('button', { name: 'Open combined diff' }));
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
	}}
/>

<Story
	name="Skipped workflow"
	args={{ ...rooms, workflowIgnored: true }}
	play={async ({ canvas }) => {
		await expect(canvas.getByText(/Team Chat skipped/)).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Dismiss' }));
		await expect(canvas.queryByText(/Team Chat skipped/)).toBeNull();
		await expect(canvas.getByRole('region', { name: 'Team chat' })).toBeVisible();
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
			const files = within(canvas.getByRole('group', { name: 'Room permissions' })).getByText(
				'Changes'
			);
			await user.click(files);
			await expect(canvas.getByRole('region', { name: 'Changes' })).toBeVisible();
			await expect(pane.clientWidth).toBe(resized);
			divider.focus();
			await user.keyboard(widen ? '{ArrowLeft}' : '{ArrowRight}');
			await user.click(files);
			await expect(pane.clientWidth).toBe(before);
		}
		await expect(canvas.getByTitle(/Update the room picker/)).toBeVisible();
		await expect(canvas.getByText('rooms.ts')).toBeVisible();
		await expect(canvas.getByRole('link', { name: 'View Linus activity' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?agent=Linus'
		);
		revision = 1;
		const localCard = within(canvas.getByRole('group', { name: 'Room permissions' }));
		const local = localCard.getByRole('heading', { name: /Room permissions/ });
		await expect(localCard.getByText('feat/room-permissions')).toBeVisible();
		await expect(localCard.queryByRole('img', { name: 'Pull request' })).toBeNull();
		const combined = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		await expect(combined.getByText('rooms')).toBeVisible();
		await expect(combined.getByRole('link', { name: 'View Pip activity' })).toBeVisible();
		await expect(combined.getByRole('link', { name: 'View Linus activity' })).toBeVisible();
		await expect(avatarMoves(combined.getByRole('link', { name: 'View Linus activity' }))).toBe(
			motionAllowed()
		);
		await expect(avatarMoves(combined.getByRole('link', { name: 'View Pip activity' }))).toBe(
			false
		);
		const branch = combined.getByText('rooms').closest('div')!;
		await expect(branch).toHaveTextContent('4 files');
		await expect(branch).toHaveTextContent('+54 −18');
		await user.click(within(branch).getByText('4 files'));
		await expect(canvas.queryByRole('tab', { name: /Combined diff/ })).toBeNull();
		const remoteCard = canvas.getByRole('group', { name: 'Scoped role assignments' });
		await expect(remoteCard).not.toHaveAttribute('data-live');
		const remote = within(remoteCard);
		await expect(avatarMoves(remote.getByRole('link', { name: 'View Ada activity' }))).toBe(false);
		await expect(remote.queryByRole('img', { name: 'Branch' })).toBeNull();
		await expect(localCard.getByRole('link', { name: 'View Grace activity' })).toBeVisible();
		await expect(local).not.toHaveTextContent('Grace');
		await expect(localCard.getByText('Changes').closest('summary')).toHaveTextContent('3 files');
		const backToChanges = async () => {
			if (toggle) await user.click(canvas.getByRole('button', { name: /^(Work|Changes)$/ }));
			await user.click(canvas.getByRole('tab', { name: 'Changes' }));
		};
		await user.click(localCard.getByText('Changes'));
		await user.click(localCard.getByRole('link', { name: 'Open combined diff' }));
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /Combined diff/, selected: true })).toBeVisible()
		);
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
			await startComment(canvasElement, user, 3);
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
		await expect(
			combined.queryByRole('button', { name: /uncommitted file|unpushed commits/ })
		).toBeNull();
		await user.click(combined.getByText('Changes'));
		await expect(combined.queryByText(/uncommitted file|unpushed commits/)).toBeNull();
		await user.click(combined.getByRole('button', { name: 'Open combined diff' }));
		await backToChanges();
		const changeScope = async (name: string) => {
			await user.click(canvas.getByRole('button', { name: /Changes to show/ }));
			await user.click(await canvas.findByRole('option', { name }));
		};
		await changeScope('Worktree');
		await waitFor(() =>
			expect(loadDiff).toHaveBeenCalledWith({ workspaceId: 'Linus', path: 'src/room-name.ts' })
		);
		await expect(canvas.getByRole('tabpanel', { name: /Combined diff.*rooms/ })).toBeVisible();
		if (!toggle) await expect(recipient('Linus')).toBeVisible();
		await backToChanges();
		await expect(canvas.getByRole('button', { name: /Changes to show/ })).toHaveTextContent(
			'Worktree'
		);
		await changeScope('PR #4050');
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: /#4050/, selected: true })).toBeVisible()
		);
		await backToChanges();
		await changeScope('Uncommitted');
		await expect(
			canvas.getByRole('tab', { name: /Uncommitted changes/, selected: true })
		).toBeVisible();
		await waitFor(() =>
			expect(loadDiff).toHaveBeenCalledWith({
				workspaceId: 'Linus',
				path: 'src/room-name.ts',
				scope: 'uncommitted'
			})
		);
		await backToChanges();
		await changeScope('Unpushed');
		await expect(
			canvas.getByRole('tab', { name: /Unpushed commits/, selected: true })
		).toBeVisible();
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
		await expect(combined.getByText('Changes').closest('summary')).toHaveTextContent('2 files');
		await expect(combined.getByText('Changes').closest('summary')).toHaveTextContent('+3 −1');
		await expect(remote.getByText('Changes').closest('summary')).toHaveTextContent('6 files');
		await expect(remote.getByText('Changes').closest('summary')).toHaveTextContent('+128 −34');
		await user.click(combined.getByRole('button', { name: 'Open combined diff' }));
		await backToChanges();
		await changeScope('Unpushed');
		await backToChanges();
		await changeScope('Uncommitted');
		await backToChanges();
		await changeScope('PR #4050');
		await backToChanges();
		await expect(canvas.getByRole('link', { name: 'Open #4050 in repository' })).toHaveAttribute(
			'href',
			'/repos/chatto/pulls/4050'
		);

		const changesPane = within(canvas.getByRole('region', { name: 'Changes' }));
		await expect(changesPane.getByText('Application')).toBeVisible();
		await expect(changesPane.getByText('Tests')).toBeVisible();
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
			await startComment(canvasElement, user, 14);
			await user.type(await canvas.findByRole('textbox', { name: 'Comment' }), 'Why here?');
			await user.keyboard('{Meta>}{Enter}{/Meta}');
			const pill = () =>
				canvas.getByRole('button', { name: /Show comment on src\/rooms.ts, line 14/ });
			const firstRecipient = canvas.getByRole('button', { name: /Recipient for PR #4050/ });
			await expect(firstRecipient).toHaveTextContent('@Linus');
			await user.click(canvas.getByRole('button', { name: /Switch diff/ }));
			await user.click(await canvas.findByRole('option', { name: /Scoped role/ }));
			await expect(
				canvas.getByRole('tab', { name: /Combined diff.*#4042/, selected: true })
			).toBeVisible();
			await expect(pill()).toHaveTextContent('rooms.ts:14');
			await expect(firstRecipient).toHaveTextContent('@Linus');
			await startComment(canvasElement, user, 13);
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
		const selected = canvas.getByRole('group', { name: 'Optional private room names' });
		await expect(selected).toHaveAttribute('aria-current', 'true');
		await user.click(combined.getByText('Pull request #4050'));
		await expect(combined.getByText(/Public rooms still require one/)).toBeVisible();
		if (toggle) await user.click(toggle);
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		if (!toggle) {
			await expect(recipient('Ada')).toBeVisible();
			await user.click(remote.getByText('Pull request #4042'));
			await expect(remote.getByText('Roles now apply to a single room.')).toBeVisible();
			await expect(recipient('Ada')).toBeVisible();
		} else await user.click(toggle);
		const merged = canvas.getByRole('group', { name: 'Update release notes' });
		await expect(merged).toBeVisible();
		await expect(merged.closest('[role=group]')).toHaveTextContent('Merged');
		await expect(merged.closest('[role=group]')).toHaveTextContent('2 files');
		await expect(within(merged).queryByRole('img', { name: 'Ada' })).toBeNull();
		await user.click(within(merged).getByText('Pull request #4049'));
		await expect(canvas.getByText('The pull request is unavailable.')).toBeVisible();
		await user.click(within(merged).getByText('Changes'));
		await expect(within(merged).getByRole('region', { name: 'Changes' })).toBeVisible();
		await user.click(combined.getByText('Pull request #4050'));
		if (toggle) await user.click(toggle);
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
		await user.click(log.getByRole('link', { name: '#4050' }));
		await expect(combined.getByText(/Public rooms still require one/)).toBeVisible();
		if (toggle) await user.click(toggle);
		await expect(canvas.getByRole('tab', { name: 'Team Chat', selected: true })).toBeVisible();
	}}
/>

<Story
	name="Legacy shared workspace"
	asChild
	beforeEach={() => {
		const key = 'geordi:draft:reply:Ada';
		sessionStorage.setItem(
			key,
			JSON.stringify({
				text: 'Check @README.md',
				images: [],
				pills: [{ kind: 'file', from: 6, to: 16 }]
			})
		);
		addComment('Ada', {
			path: 'src/rooms.ts',
			range: { start: 3, end: 3 },
			body: 'Check the default.',
			quote: '+return true;'
		});
		return () => {
			sessionStorage.removeItem(key);
			dropComments(
				'Ada',
				draftComments('Ada').map((c) => c.id)
			);
		};
	}}
	play={async ({ canvas, userEvent }) => {
		send.mockClear();
		expect(canvas.queryByTitle('Choose a recipient')).toBeNull();
		const show = canvas.queryByRole('button', { name: 'Work' });
		if (show) await userEvent.click(show);
		await userEvent.click(canvas.getByRole('link', { name: 'View Linus activity' }));
		expect(await canvas.findByRole('dialog', { name: 'Linus conversation' })).toBeVisible();
		await userEvent.keyboard('{Escape}');
		expect(canvas.getByText('README.md')).toBeVisible();
		expect(canvas.getByText('rooms.ts:3')).toBeVisible();
		expect(send).not.toHaveBeenCalled();
		await userEvent.click(canvas.getByRole('button', { name: 'Send' }));
		await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
		expect(send).toHaveBeenCalledWith(
			expect.stringContaining('Check the default.\n\nCheck @README.md'),
			['Ada'],
			expect.objectContaining({ pills: [expect.objectContaining({ kind: 'file' })] })
		);
		await waitFor(() => expect(draftComments('Ada')).toEqual([]));
	}}
>
	<TeamChat
		{...rooms}
		agentPane={parallelPane}
		chat={{
			...rooms.chat,
			legacy: true,
			posts: [],
			members: [
				{ ...members[0], status: 'idle', activity: undefined },
				{ ...members[1], worktreeId: 'Ada', status: 'idle', lastTurn: null }
			],
			pulls: [],
			work: []
		}}
		transcript={[
			{ kind: 'user', at, text: 'Make room names optional.' },
			{ kind: 'text', at, text: 'Private rooms can now be created without a name.' },
			{ kind: 'turn', at }
		]}
	/>
</Story>

<Story
	name="Work card transitions"
	asChild
	play={async ({ canvas, userEvent }) => {
		const show = canvas.queryByRole('button', { name: 'Work' });
		if (show) await userEvent.click(show);
		const stable = canvas.getByRole('group', { name: 'Room permissions' });
		const added = () => canvas.queryByRole('group', { name: 'Review invitations' });
		extraCard = true;
		await tick();
		const card = added()!;
		await expect(card).toBeInTheDocument();
		await waitFor(() => expect(card).toBeVisible());
		extraCard = false;
		await tick();
		if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
			expect(card.closest('[inert]')).not.toBeNull();
		await waitFor(() => expect(added()).toBeNull());
		expect(canvas.getByRole('group', { name: 'Room permissions' })).toBe(stable);
	}}
>
	<TeamChat
		{...rooms}
		chat={{
			...rooms.chat,
			pulls: extraCard
				? [{ number: '4085', title: 'Review invitations', state: 'open' }, ...rooms.chat.pulls]
				: rooms.chat.pulls
		}}
	/>
</Story>

<Story
	name="Archived workspace"
	asChild
	play={async ({ canvas, userEvent }) => {
		restoreArchived.mockClear();
		expect(canvas.getByTitle(/Team tokens · 32,000 tokens/)).toBeVisible();
		expect(canvas.queryByRole('button', { name: 'Send' })).toBeNull();
		expect(canvas.queryByText('Work')).toBeNull();
		await userEvent.click(await canvas.findByRole('button', { name: /Open thread for Linus/ }));
		const pane = within(await canvas.findByRole('dialog', { name: 'Linus thread' }));
		await waitFor(() =>
			expect(pane.getByText('The room settings guide is up to date.')).toBeVisible()
		);
		expect(pane.queryByRole('textbox')).toBeNull();
		await userEvent.keyboard('{Escape}');
		await userEvent.click(canvas.getByRole('button', { name: 'Restore' }));
		expect(restoreArchived).toHaveBeenCalledWith('Ada');
		expect(await canvas.findByRole('alert')).toHaveTextContent('The original branch is missing.');
		expect(canvas.getByText('Please update the guide, too.')).toBeVisible();
	}}
>
	<ArchivedChat
		id="Ada"
		title="Private room names"
		repo="chatto"
		restore={restoreArchived}
		usage={{ totalTokens: 32000, inputTokens: 30000, outputTokens: 2000 }}
		chat={{
			...rooms.chat,
			work: [],
			pulls: [],
			members: members
				.slice(0, 2)
				.map((m) => ({ ...m, status: 'idle', archived: true, activity: undefined })),
			posts: [
				{
					seq: 1,
					at,
					author: null,
					text: 'Can people create a private room without a name?',
					mentions: []
				},
				{
					seq: 2,
					at,
					author: 'Ada',
					text: 'Yes. The picker shows the participants when a private room has no name. Public rooms still need a name.',
					mentions: []
				},
				{ seq: 3, at, author: null, text: 'Please update the guide, too.', mentions: [] }
			],
			handoffs: [
				{
					seq: 4,
					at,
					author: 'Ada',
					mentions: ['Linus'],
					text: 'Document how unnamed private rooms appear in the room picker.'
				}
			],
			threads: [
				{ post: 4, input: 4, session: 'Linus', tools: 1, updates: 1, subagents: 0, took: 12000 }
			]
		}}
		watchThread={(key) => ({
			current: {
				id: key()!,
				aides: [],
				transcript: [
					{
						kind: 'user',
						teamInput: 4,
						at,
						text: 'Document how unnamed private rooms appear in the room picker.'
					},
					{ kind: 'text', at, text: 'The room settings guide is up to date.' }
				]
			}
		})}
	/>
</Story>

<Story
	name="Missing worktree"
	asChild
	beforeEach={() => {
		missingTree = true;
		teammateBusy = false;
		restoreTree.mockReset();
	}}
	play={async ({ canvas, userEvent }) => {
		const show = canvas.queryByRole('button', { name: 'Work' });
		if (show) await userEvent.click(show);
		const card = within(canvas.getByRole('group', { name: 'Optional private room names' }));
		const restore = () => card.getByRole('button', { name: 'Restore' });
		expect(await card.findByText('Worktree missing')).toBeVisible();
		expect(card.getByRole('link', { name: 'View Linus activity' })).toBeVisible();
		expect(card.queryByRole('button', { name: 'Open terminal' })).toBeNull();
		expect(
			within(canvas.getByRole('group', { name: 'Rooms' })).getByRole('button', {
				name: 'Open terminal'
			})
		).toBeVisible();
		teammateBusy = true;
		await tick();
		expect(card.queryByRole('button', { name: 'Restore' })).toBeNull();
		teammateBusy = false;
		await tick();
		restoreTree.mockRejectedValueOnce(new Error('The local branch rooms is missing.'));
		await userEvent.click(restore());
		expect(await card.findByText('The local branch rooms is missing.')).toBeVisible();
		await userEvent.click(restore());
		expect(restoreTree).toHaveBeenCalledWith('Linus');
		expect(await card.findByRole('button', { name: 'Open terminal' })).toBeVisible();
		expect(card.queryByText('Worktree missing')).toBeNull();
	}}
>
	<TeamChat
		{...rooms}
		{restoreTree}
		execution={missingExecution}
		chat={{
			...rooms.chat,
			members: rooms.chat.members.map((m) => ({
				...m,
				status: m.id === 'Pip' && teammateBusy ? 'running' : 'idle',
				activity: undefined
			})),
			pulls: [{ ...rooms.chat.pulls[0], worktreeId: 'Linus' }],
			work: []
		}}
	/>
</Story>

<Story
	name="Individually restored agent"
	asChild
	play={async ({ canvas }) => {
		expect(canvas.getByText('chatto · Linus')).toBeVisible();
		expect(canvas.getByTitle(/Conversation tokens/)).toBeVisible();
		expect(canvas.queryByRole('tab', { name: 'Work' })).toBeNull();
	}}
>
	<ConversationPage
		title="Check the room picker"
		repo="chatto"
		subtitle="Linus"
		label="Conversation tokens"
		usage={{ totalTokens: 32000, inputTokens: 30000, outputTokens: 2000 }}
	>
		{@render parallelPane(parallel.chat.members[1])}
	</ConversationPage>
</Story>

<Story
	name="Outline worktree agents"
	args={{
		...rooms,
		execution,
		watchPullActions: (key) => pullControls(crewChat, key),
		chat: crewChat
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const outline = canvas.getByRole('tabpanel', { name: 'Outline' });
		const trees = within(within(outline).getByRole('region', { name: 'Worktrees' }));
		const row = (name: string) => trees.getByRole('button', { name });
		const crew = (name: string) => row(name).querySelector<HTMLElement>('[data-crew]')!;
		const avatars = (name: string) =>
			[...crew(name).querySelectorAll('svg')].map((svg) => svg.parentElement!);
		const shown = (name: string) => avatars(name).filter((a) => a.offsetWidth > 0);

		outline.style.width = '640px';
		// Those at work come first. The rest are still and dimmed.
		await expect(row('Linus · rooms')).toHaveAccessibleDescription(
			'Sam (working), Kim (needs input), Linus, Pip'
		);
		await expect(crew('Linus · rooms')).toHaveAttribute(
			'title',
			'Sam (working), Kim (needs input), Linus, Pip'
		);
		await waitFor(() => expect(shown('Linus · rooms')).toHaveLength(3));
		await expect(avatars('Linus · rooms').map(avatarMoves)).toEqual([
			motionAllowed(),
			false,
			false
		]);
		await expect(avatars('Linus · rooms').map((a) => getComputedStyle(a).opacity)).toEqual([
			'1',
			'1',
			'0.6'
		]);
		await expect(within(crew('Linus · rooms')).getByText('+1')).toBeVisible();
		// More at work than fit are counted too.
		await expect(avatars('feat/room-permissions').map(avatarMoves)).toEqual(
			Array(3).fill(motionAllowed())
		);
		await expect(within(crew('feat/room-permissions')).getByText('+2')).toBeVisible();

		// A narrow pane leaves the branch its room: one agent, and only if it has not finished.
		outline.style.width = '360px';
		await waitFor(() => expect(shown('Linus · rooms')).toEqual([avatars('Linus · rooms')[0]]));
		await expect(shown('feat/room-permissions')).toHaveLength(1);
		await expect(row('Linus · rooms')).toHaveAccessibleDescription(
			'Sam (working), Kim (needs input), Linus, Pip'
		);
		await expect(within(crew('Linus · rooms')).getByText('+1')).not.toBeVisible();
		// With everyone finished, not even their gap takes room from the branch.
		await expect(row('Ada · rooms')).toHaveAccessibleDescription('Ada');
		await expect(crew('Ada · rooms')).not.toBeVisible();
		outline.style.width = '';

		// They are part of the row: a click on one unfolds it, and its agents take their place.
		await userEvent.click(avatars('Linus · rooms')[0]);
		await expect(row('Linus · rooms')).toHaveAttribute('aria-expanded', 'true');
		await expect(crew('Linus · rooms')).toBeNull();
		await expect(row('Linus · rooms')).not.toHaveAccessibleDescription(/Sam/);
		await expect(trees.getByRole('link', { name: 'Sam' })).toBeVisible();
		await expect(trees.getByRole('link', { name: 'Rhea' })).toBeVisible();
		await userEvent.click(row('Linus · rooms'));
		await expect(crew('Linus · rooms')).toBeVisible();
	}}
/>
<Story
	name="Outline PR stacks"
	args={{
		...review,
		chat: {
			...review.chat,
			pulls: [
				review.chat.pulls[1],
				review.chat.pulls[0],
				{ number: '4051', title: 'Limit invites to room owners', state: 'open' },
				{ number: '4052', title: 'Show a preview of private rooms', state: 'open', draft: true },
				rooms.chat.pulls[2],
				{ number: '4048', title: 'Room archive', state: 'closed' }
			],
			pullDetails: {
				'4050': { ...ready, branch: 'rooms' },
				'4042': { ...failing, branch: 'roles', base: 'rooms' },
				'4051': { ...ready, number: '4051', branch: 'invites', base: 'roles' },
				'4052': { ...ready, number: '4052', draft: true, branch: 'preview', base: 'rooms' }
			}
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		const row = (n: string) => pulls.getByText('#' + n).closest('button')!;
		const left = (n: string) => row(n).getBoundingClientRect().left;
		await expect(left('4042')).toBeGreaterThan(left('4050'));
		await expect(left('4051')).toBeGreaterThan(left('4042'));
		await expect(left('4052')).toBe(left('4042'));
		await expect(left('4049')).toBe(left('4050'));
		await expect(row('4050').getBoundingClientRect().top).toBeLessThan(
			row('4042').getBoundingClientRect().top
		);
		await userEvent.click(row('4050'));
		// The current row lets its frame's colour through.
		await expect(
			getComputedStyle(row('4050').closest('[data-outline-row]')!).backgroundColor
		).toMatch(/\/ 0\.12\)$/);
		await userEvent.click(pulls.getByText('Changes'));
		await expect(await pulls.findByTitle('Modified: src/rooms.ts')).toBeVisible();
		// The frame holds its own details. Dependent pull requests connect to it from outside.
		const frameOf = (n: string) => row(n).closest('[data-outline-frame]')!;
		const frame = frameOf('4050');
		// Open, draft, merged and closed each have a ground of their own. An unknown colour has none.
		const grounds = ['4050', '4052', '4049', '4048'].map(
			(n) => getComputedStyle(frameOf(n)).backgroundColor
		);
		await expect(new Set(grounds).size).toBe(4);
		await expect(grounds).not.toContain('rgba(0, 0, 0, 0)');
		await expect(frame).toContainElement(pulls.getByTitle('Modified: src/rooms.ts'));
		await expect(frame).not.toContainElement(row('4042'));
		const elbow = row('4050').closest('section')!.querySelector('.stack-connector')!;
		await expect(elbow.getBoundingClientRect().top).toBe(frame.getBoundingClientRect().bottom);
		await userEvent.click(pulls.getByText('Changes'));
		await userEvent.click(row('4042'));
		await userEvent.click(row('4050'));
		await expect(row('4042')).toHaveAttribute('aria-expanded', 'true');
		await expect(row('4051')).toBeVisible();
		await userEvent.click(row('4042'));
		await expect(row('4051')).toBeVisible();
	}}
/>
<Story
	name="Stacked pull requests"
	args={{
		...review,
		chat: {
			...review.chat,
			pullDetails: {
				'4050': { ...ready, branch: 'rooms' },
				'4042': { ...failing, branch: 'feat/room-permissions', base: 'rooms' }
			}
		},
		execution: {
			...execution,
			watch(id) {
				const run = execution.watch(id).current!;
				return {
					current: {
						...run,
						pullTarget: id === 'Grace' ? 'rooms' : run.pullTarget,
						release: null,
						terminals: []
					}
				};
			}
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('tabpanel', { name: 'Work' }));
		const link = await work.findByRole('button', { name: 'Go to pull request #4050' });
		await expect(link).toHaveAttribute('title', 'rooms');
		await userEvent.click(link);
		await expect(work.getByRole('group', { name: ready.title })).toHaveFocus();
	}}
/>

<Story
	name="Navigate Outline"
	args={review}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		await expect(outline.queryByRole('searchbox')).toBeNull();
		const team = () => outline.getByRole('button', { name: 'Team' });
		const pr = () => outline.getByRole('button', { name: /Optional private room names/ });
		await userEvent.click(team());
		pr().focus();
		await userEvent.keyboard('{ArrowRight}');
		await expect(pr()).toHaveAttribute('aria-expanded', 'true');
		await userEvent.keyboard('{ArrowRight}');
		await expect(outline.getByRole('link', { name: 'Linus · rooms' })).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}');
		await expect(pr()).toHaveFocus();
		await userEvent.keyboard('optional');
		await expect(pr()).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		await expect(pr()).toHaveAttribute('aria-expanded', 'false');
		await expect(team()).toHaveAttribute('aria-expanded', 'false');
	}}
/>
<Story
	name="Navigate pull request sections"
	args={{ ...rooms, chat: { ...releaseChat, pulls: [releaseChat.pulls[0]] } }}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		const row = (name: string) => pulls.getByText(name).closest('button')!;
		const pr = row('Optional private room names');
		pr.focus();
		await userEvent.keyboard('{ArrowRight}{ArrowDown}');
		await expect(pulls.getByRole('link', { name: 'Linus · rooms' })).toHaveFocus();
		for (const name of ['Checks', 'Other checks', 'Changes']) {
			await userEvent.keyboard('{ArrowDown}');
			await expect(row(name)).toHaveFocus();
			await expect(row(name)).toHaveAttribute('aria-expanded', 'false');
		}
		// Enter folds too. The files are one level below their section.
		await userEvent.keyboard('{Enter}');
		await expect(row('Changes')).toHaveAttribute('aria-expanded', 'true');
		await pulls.findByTitle('Modified: src/rooms.ts');
		await userEvent.keyboard('{ArrowRight}');
		await expect(row('Application')).toHaveFocus();
		await userEvent.keyboard('{ArrowDown}');
		await expect(pulls.getByTitle('Modified: src/rooms.ts')).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}');
		await expect(row('Application')).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
		await expect(row('Changes')).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}');
		await expect(row('Changes')).toHaveAttribute('aria-expanded', 'false');
		await userEvent.keyboard('{ArrowUp}{ArrowRight}{ArrowRight}');
		await expect(pulls.getByRole('link', { name: /Sign desktop app/ })).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}');
		await expect(row('Other checks')).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
		await expect(pr).toHaveFocus();
	}}
/>
<Story
	name="Outline keyboard focus"
	args={activeRooms}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		const title = pulls.getByRole('button', { name: /Optional private room names/ });
		title.focus();
		await userEvent.tab();
		await expect(pulls.getByRole('button', { name: 'Checks running · Show checks' })).toHaveFocus();
		await userEvent.tab();
		await expect(pulls.getByRole('button', { name: 'Sync 1 incoming commit' })).toHaveFocus();
		await userEvent.tab();
		await expect(pulls.getByRole('button', { name: 'Auto-merge' })).toHaveFocus();
		for (let i = 0; i < 3; i++) await userEvent.tab({ shift: true });
		await expect(title).toHaveFocus();
	}}
/>
<Story
	name="Outline running checks"
	args={{
		...review,
		chat: runningChecks,
		watchPullActions: (key) => pullControls(runningChecks, key)
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		await expect(
			await pulls.findByLabelText('Checks: 2 running, 5 passed, 1 skipped · merges automatically')
		).toBeVisible();
		await expect(pulls.getByText('Checks running', { selector: 'title' })).toBeInTheDocument();
		const pr = pulls.getByRole('button', { name: /Optional private room names/ });
		const circle = within(pr.closest<HTMLElement>('.item')!).getByRole('button', {
			name: 'Checks running · Show checks'
		});
		await expect(pr).toHaveAttribute('aria-expanded', 'false');
		// Again once open: it stays open and takes the focus back.
		for (let i = 0; i < 2; i++) {
			await userEvent.click(circle);
			await expect(pr).toHaveAttribute('aria-expanded', 'true');
			const checks = pulls.getByText('Checks').closest('button')!;
			await waitFor(() => expect(checks).toHaveFocus());
			await expect(checks).toHaveAttribute('aria-expanded', 'true');
			await expect(checks.closest('[data-outline-row]')).toHaveClass('item-active');
		}
	}}
/>
<Story
	name="Reported pull request"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			reportedPulls: [{ number: '4051', url: 'https://github.com/acme/chatto/pull/4051' }]
		},
		loadThread: ({ number, id }) => ({
			current:
				number === '4051' && id === 'chatto'
					? {
							pull: {
								summary: {
									...withRelease,
									number,
									title: 'Add room invitations',
									state: 'merged',
									stats: { files: 2, additions: 3, deletions: 1 }
								}
							}
						}
					: { problem: 'Unavailable' }
		})
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		const row = await pulls.findByRole('button', { name: /Add room invitations/ });
		await expect(pulls.getAllByText('#4051')).toHaveLength(1);
		// Checks, Other checks and Changes: listing it has loaded them.
		await expect(row).toHaveTextContent(/ 3$/);
		await userEvent.click(row);
		await userEvent.click(pulls.getByText('Checks'));
		await expect(pulls.getByText('Desktop (Linux)')).toBeVisible();
		await userEvent.click(pulls.getByText('Changes'));
		await expect(await pulls.findByTitle('Modified: src/rooms.ts')).toBeVisible();
		await userEvent.click(row);
		await expect(row).toHaveTextContent(/ 3$/);
	}}
/>
<Story
	name="Workspace outline"
	beforeEach={() => {
		shells = ['first', 'second', 'run-web'];
		terminalsReady = true;
		followFailed = false;
	}}
	args={{
		...rooms,
		execution: reconnecting,
		watchPullActions: (key) =>
			pullControls(
				{ ...rooms.chat, pullDetails: { ...rooms.chat.pullDetails, '4050': withRelease } },
				key
			),
		archivePull: fn(async () => {}),
		chat: {
			...rooms.chat,
			members: rooms.chat.members.map((m) => {
				if (m.id === 'Grace') return { ...m, branch: 'feat/room-permissions' };
				if (m.id === 'Pip')
					return {
						...m,
						sessions: [
							m,
							{
								...m,
								sessionId: 'pip-review',
								status: 'running' as const,
								worktreeId: 'Grace',
								branch: 'feat/room-permissions'
							}
						]
					};
				return m;
			}),
			pulls: rooms.chat.pulls.map((p) =>
				p.number === '4050' ? { ...p, revision: pullRevision(withRelease) } : p
			),
			pullDetails: { ...rooms.chat.pullDetails, '4050': withRelease },
			reportedPulls: [{ number: '4051', url: 'https://github.com/acme/chatto/pull/4051' }],
			posts: [
				{
					seq: 1,
					at,
					author: 'Grace',
					text: 'I opened a follow-up.',
					mentions: [],
					createdPulls: ['https://github.com/acme/chatto/pull/4051']
				}
			]
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		const workTab = canvas.getByRole('tab', { name: 'Work' });
		const outlineTab = canvas.getByRole('tab', { name: 'Outline' });
		for (const tab of [workTab, outlineTab])
			await expect(tab.querySelector('[aria-hidden="true"]')).toBeVisible();
		await userEvent.click(outlineTab);
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		for (const name of ['Todo', 'Team', 'Worktrees', 'Pull Requests']) {
			const heading = outline.getByRole('button', { name });
			await expect(heading).toHaveAttribute('aria-expanded', 'true');
			await userEvent.click(heading);
			await expect(heading).toHaveAttribute('aria-expanded', 'false');
			await userEvent.click(heading);
		}
		const team = within(outline.getByRole('region', { name: 'Team' }));
		const trees = within(outline.getByRole('region', { name: 'Worktrees' }));
		const pulls = within(outline.getByRole('region', { name: 'Pull Requests' }));
		for (const section of [team, trees, pulls]) {
			const rows = section.getAllByRole('button', { expanded: false });
			await expect(rows).toHaveLength(section === team ? 4 : 3);
			await expect(section.getAllByRole('button', { expanded: true })).toHaveLength(1);
		}
		// The starter checkbox and the agent picture share a column. So do their labels.
		const starter = outline.getByRole('textbox', { name: 'New todo' });
		const grace = team.getByRole('button', { name: 'Grace' });
		const left = (el: Element) => el.getBoundingClientRect().left;
		await expect(left(starter.previousElementSibling!)).toBe(left(grace.children[1]));
		await expect(left(starter) + parseFloat(getComputedStyle(starter).paddingLeft)).toBe(
			left(team.getByText('Grace'))
		);
		await expect(grace).toHaveTextContent(/^Grace 1$/);
		await expect(trees.getByRole('button', { name: 'Linus · rooms' })).toHaveTextContent(
			/^Linus · rooms 6$/
		);
		const localRow = trees
			.getByRole('button', { name: 'feat/room-permissions' })
			.closest<HTMLElement>('.item')!;
		await expect(localRow).toHaveTextContent('+84 −12');
		const totals = within(localRow).getByText('−12');
		const status = within(localRow).getByRole('group', { name: 'Next steps' });
		await expect(totals.getBoundingClientRect().right).toBeLessThan(
			status.getBoundingClientRect().left
		);
		// Run, stop and open a terminal without unfolding the worktree.
		const quick = within(localRow);
		await userEvent.click(quick.getByRole('button', { name: 'Run Web server' }));
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace', tasks: ['web'] })
		);
		await userEvent.click(quick.getByRole('button', { name: 'Stop all' }));
		await expect(stopJob).toHaveBeenLastCalledWith({ workspaceId: 'Grace', job: 'web' });
		if (!toggle) {
			startTerminal.mockClear();
			await userEvent.click(quick.getByRole('button', { name: 'Open terminal' }));
			await expect(
				canvas.getByRole('tab', { name: /Terminal 2.*room-permissions/, selected: true })
			).toBeVisible();
			await expect(startTerminal).not.toHaveBeenCalled();
			await userEvent.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		}
		await expect(trees.getByRole('button', { name: 'feat/room-permissions' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await expect(team.queryByRole('link')).toBeNull();
		await expect(trees.queryByRole('link')).toBeNull();
		await expect(trees.queryByText('Terminals')).toBeNull();
		await expect(trees.queryByText('Tasks')).toBeNull();
		await expect(pulls.queryByText('Checks')).toBeNull();
		await expect(pulls.queryByText('Changes')).toBeNull();
		for (const tree of trees.getAllByRole('button', { expanded: false }))
			await userEvent.click(tree);
		// The folded count matches the rows it stood for.
		const rooms = trees.getByRole('button', { name: 'Linus · rooms' }).closest('.item')!;
		await expect(rooms.nextElementSibling!.children).toHaveLength(6);
		const pip = team.getByRole('button', { name: /^Pip/ });
		await userEvent.click(pip);
		const session = team.getByRole('link', { name: /room-permissions.*Working/ });
		const activityRight = (row: HTMLElement) =>
			within(row).getByRole('img', { name: 'Working' }).getBoundingClientRect().right;
		await expect(activityRight(session)).toBeCloseTo(activityRight(pip));
		const chevron = pip.querySelector('.disclosure-chevron')!;
		const resting = getComputedStyle(chevron).color;
		await userEvent.hover(pip);
		await expect(chevron).toHaveStyle({ color: resting });
		await expect(getComputedStyle(pip).color).not.toBe(resting);
		await userEvent.click(pip);
		await userEvent.click(team.getByRole('button', { name: 'Team' }));
		const reviews = trees.getAllByRole('link', { name: 'Pip' });
		await expect(reviews).toHaveLength(2);
		for (const [index, key] of ['Pip', 'pip-review'].entries()) {
			const review = reviews[index];
			const href = '/workspaces/Ada?agent=' + key;
			await expect(review).toHaveAttribute('href', href);
			await userEvent.click(review);
			const dialog = within(await canvas.findByRole('dialog', { name: 'Pip conversation' }));
			await expect(dialog.getByRole('link', { name: 'Expand conversation' })).toHaveAttribute(
				'href',
				href
			);
			await userEvent.click(dialog.getByRole('button', { name: 'Close conversation' }));
			await expect(review).toHaveFocus();
			await expect(team.getByRole('button', { name: 'Team' })).toHaveAttribute(
				'aria-expanded',
				'false'
			);
		}
		await expect(outline.getByText('#4049')).toBeVisible();
		await expect(outline.getByRole('link', { name: '#4051 Unavailable' })).toHaveAttribute(
			'href',
			'https://github.com/acme/chatto/pull/4051'
		);
		await expect(outline.queryByRole('link', { name: /in repository/ })).toBeNull();
		const terminals = outline.getAllByRole('button', { name: 'Terminals' });
		await expect(terminals[0]).toHaveTextContent(/^Terminals$/);
		await expect(terminals[2]).toHaveTextContent(/^Terminals\s*2$/);
		await userEvent.click(terminals[0]);
		await expect(outline.getByText('No open terminals')).toBeVisible();
		await userEvent.click(terminals[0]);
		await userEvent.click(terminals[2]);
		await expect(outline.getByRole('button', { name: 'Terminal 1' })).toBeVisible();
		if (!toggle) {
			await userEvent.click(outline.getByRole('button', { name: 'Terminal 2' }));
			await expect(
				canvas.getByRole('tab', { name: /Terminal 2.*room-permissions/, selected: true })
			).toBeVisible();
			const currentTerminal = () => outline.queryByRole('button', { current: true });
			await expect(currentTerminal()).toHaveTextContent('Terminal 2');
			await userEvent.click(canvas.getByRole('tab', { name: /Terminal 1.*room-permissions/ }));
			await expect(currentTerminal()).toHaveTextContent('Terminal 1');
			await userEvent.click(canvas.getByRole('tab', { name: 'Team Chat' }));
			await expect(currentTerminal()).toBeNull();
			await userEvent.click(terminals[2]);
			startTerminal.mockClear();
			await userEvent.click(outline.getAllByRole('button', { name: 'New terminal' })[2]);
			await expect(startTerminal).toHaveBeenCalledWith(
				expect.objectContaining({ workspaceId: 'Grace' })
			);
			await expect(outline.getByRole('button', { name: 'Terminal 3' })).toBeVisible();
			closeTerminal.mockClear();
			const closeFirst = outline.getByRole('button', { name: 'Close Terminal 1' });
			await userEvent.click(closeFirst);
			await waitFor(() =>
				expect(closeTerminal).toHaveBeenCalledWith({ workspaceId: 'Grace', terminal: 'first' })
			);
			await expect(outline.queryByRole('button', { name: 'Terminal 3' })).toBeNull();
			await expect(outline.getByRole('button', { name: 'Terminal 2' })).toBeVisible();
		}
		await userEvent.click(outline.getByText('Release notes'));
		await expect(
			await outline.findByRole('button', { name: 'Edit quiet-room-owl.md' })
		).toBeVisible();
		const changes = outline.getAllByRole('button', { name: 'Changes' })[0];
		const tasks = outline.getAllByRole('button', { name: /^Tasks/ })[1];
		await expect(changes).toHaveTextContent('+54 −18');
		await userEvent.click(outline.getByRole('button', { name: 'Create PR' }));
		await expect(run).toHaveBeenLastCalledWith(
			'Grace',
			expect.objectContaining({ id: 'create-pull' })
		);
		const merge = outline.getByRole('button', { name: 'Merge PR' });
		const pillSize = getComputedStyle(merge).fontSize;
		await expect(getComputedStyle(totals).fontSize).toBe(pillSize);
		await expect(merge).toBeVisible();
		const pullRow = outline
			.getByRole('button', { name: /Optional private room names/ })
			.closest('.item')!;
		await expect(pullRow).toContainElement(merge);
		await userEvent.click(merge);
		await expect(run).toHaveBeenLastCalledWith(
			'Linus',
			expect.objectContaining({ id: 'merge-pull', pullNumber: '4050' })
		);
		await expect(
			outline.getByRole('button', { name: /Optional private room names/ })
		).toHaveAttribute('aria-expanded', 'false');
		const controls = within(tasks.parentElement!);
		await userEvent.click(controls.getByRole('button', { name: 'Run Web server' }));
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Linus', tasks: ['web'] })
		);
		await userEvent.click(controls.getByRole('button', { name: 'Stop all' }));
		await expect(stopJob).toHaveBeenLastCalledWith({ workspaceId: 'Linus', job: 'web' });
		await expect(tasks).toHaveAttribute('aria-expanded', 'false');
		if (!toggle) {
			await userEvent.click(
				within(changes.parentElement!).getByRole('button', { name: 'Open combined diff' })
			);
			await expect(changes).toHaveAttribute('aria-expanded', 'false');
			await expect(canvas.getByRole('tabpanel', { name: /Combined diff.*rooms/ })).toBeVisible();
		}
		await userEvent.click(changes);
		await userEvent.click(tasks);
		const file = await outline.findByTitle('Modified: src/room-name.ts');
		await expect(file).toBeVisible();
		await expect(outline.getByText('Web server')).toBeVisible();
		await expect(outline.getByText('Check')).toBeVisible();
		if (!toggle) {
			loadDiff.mockClear();
			await userEvent.click(file);
			await waitFor(() =>
				expect(loadDiff).toHaveBeenCalledWith({ workspaceId: 'Linus', path: 'src/room-name.ts' })
			);
			await expect(tasks).toHaveAttribute('aria-expanded', 'true');
			await expect(outline.getByText('Web server')).toBeVisible();
		}
		const shortcut = outline.getByRole('link', { name: '#4050 Optional private room names' });
		await userEvent.click(outline.getByRole('button', { name: 'Pull Requests' }));
		await userEvent.click(shortcut);
		const pr = outline.getByRole('button', { name: /Optional private room names/ });
		await expect(pr).toHaveFocus();
		await expect(pr).toHaveAttribute('aria-expanded', 'true');
		await userEvent.click(shortcut);
		await expect(pr).toHaveFocus();
		await expect(pr).toHaveAttribute('aria-expanded', 'true');
		await userEvent.click(outline.getByRole('button', { name: 'Linus · rooms' }));
		await userEvent.click(outline.getByRole('button', { name: 'Worktrees' }));
		const treeLink = outline.getByRole('link', { name: 'Linus · rooms' });
		await expect(treeLink.offsetHeight).toBe(pr.offsetHeight);
		await userEvent.click(treeLink);
		const tree = outline.getByRole('button', { name: 'Linus · rooms' });
		await expect(tree).toHaveFocus();
		await expect(tree).toHaveAttribute('aria-expanded', 'true');
		await expect(pr).toHaveAttribute('aria-expanded', 'true');
		const section = (name: string) =>
			pulls.getByText(name, { selector: 'button span' }).closest('button')!;
		const checks = section('Checks');
		const summary = section('Changes');
		await expect(checks).toHaveAttribute('aria-expanded', 'false');
		await expect(summary).toHaveAttribute('aria-expanded', 'false');
		await expect(summary).toHaveTextContent('+3 −1');
		for (const value of [
			within(checks).getByText('2 passed · 1 skipped'),
			within(summary).getByText('+3')
		]) {
			await expect(getComputedStyle(value).fontSize).toBe(pillSize);
		}
		await expect(parseFloat(getComputedStyle(checks).fontSize)).toBeGreaterThan(
			parseFloat(pillSize)
		);
		await userEvent.click(checks);
		const check = outline.getByText('Desktop (Linux)');
		await expect(check).toBeVisible();
		for (const node of [tree, checks, summary, check.closest('li')!])
			await expect(node.offsetHeight).toBe(pr.offsetHeight);
		await userEvent.click(summary);
		const published = await outline.findByTitle('Modified: src/rooms.ts');
		await expect(published).toBeVisible();
		if (!toggle) {
			await userEvent.click(
				within(summary.parentElement!).getByRole('button', { name: 'Open combined diff' })
			);
			await expect(canvas.getByRole('tabpanel', { name: /Combined diff.*#4050/ })).toBeVisible();
			await expect(published).toBeVisible();
			await userEvent.click(published);
			await expect(pr).toHaveAttribute('aria-expanded', 'true');
			await expect(canvas.getByRole('tabpanel', { name: 'Outline' })).toBeVisible();
		}
		await userEvent.click(pr);
		await expect(outline.queryByText('Desktop (Linux)')).toBeNull();
		const merged = outline.getByRole('button', { name: /Update release notes/ });
		await userEvent.click(merged);
		await userEvent.click(section('Changes'));
		await expect(await outline.findByTitle('Modified: src/rooms.ts')).toBeVisible();
		await expect(outline.getByText('The pull request is unavailable.')).toBeVisible();
		await userEvent.click(merged);
		await userEvent.click(pr);
		for (const name of ['Checks', 'Other checks', 'Changes'])
			await expect(section(name)).toHaveAttribute('aria-expanded', 'false');
	}}
>
	{#snippet template(args)}
		<TeamChat {...args} agentPane={parallelPane} />
	{/snippet}
</Story>

<Story
	name="Long outline"
	asChild
	beforeEach={() => {
		outlineWorkspace = 'Ada';
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		await userEvent.click(outline.getByRole('button', { name: 'Team' }));
		await userEvent.click(outline.getByRole('button', { name: 'Linus · rooms' }));
		await userEvent.click(outline.getByRole('button', { name: /Optional private room names/ }));
		for (const name of ['Checks', 'Changes'])
			await userEvent.click(
				within(outline.getByRole('region', { name: 'Pull Requests' })).getByText(name)
			);
		const file = await outline.findByTitle(
			'Modified: src/proto/chatto/admin/v1/message_types_0.proto'
		);
		const scroller = file.closest<HTMLElement>('.workspace-outline')!;
		await expect(file.closest('.scroller')).toBe(scroller);
		await expect(outline.getByText('Desktop (Linux)').closest('.scroller')).toBe(scroller);
		await expect(file.getBoundingClientRect().left).toBeGreaterThan(
			outline.getByRole('button', { name: 'Application' }).getBoundingClientRect().left
		);
		await userEvent.click(outline.getByRole('link', { name: '#4050 Optional private room names' }));
		scroller.scrollTop = scroller.scrollHeight;
		await expect(await outline.findByTitle('Modified: tests/rooms.test.ts')).toBeVisible();
		scroller.scrollTop = scroller.scrollHeight - 100 - scroller.clientHeight;
		await new Promise(requestAnimationFrame);
		const top = scroller.scrollTop;
		await expect(top).toBeGreaterThan(0);
		outlineWorkspace = 'Grace';
		await tick();
		if (toggle) await userEvent.click(canvas.getByRole('button', { name: 'Work' }));
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const other = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		await expect(other.getByRole('button', { name: 'Team' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		await expect(
			other.getByRole('button', { name: /Optional private room names/ })
		).toHaveAttribute('aria-expanded', 'false');
		await expect(other.queryByText('Desktop (Linux)')).toBeNull();
		await expect(other.queryByTitle('Modified: tests/rooms.test.ts')).toBeNull();
		await userEvent.click(other.getByRole('button', { name: /Optional private room names/ }));
		outlineWorkspace = 'Ada';
		await tick();
		if (toggle) await userEvent.click(canvas.getByRole('button', { name: 'Work' }));
		const restored = within(await canvas.findByRole('tabpanel', { name: 'Outline' }));
		await expect(restored.getByRole('button', { name: 'Team' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await expect(
			restored.getByRole('button', { name: /Optional private room names/ }).closest('.item')
		).toHaveClass('item-active');
		await expect(await restored.findByText('Desktop (Linux)')).toBeVisible();
		const last = await restored.findByTitle('Modified: tests/rooms.test.ts');
		const list = last.closest<HTMLElement>('.workspace-outline')!;
		await waitFor(() => expect(list.scrollTop).toBe(top));
		list.scrollTop = 0;
	}}
>
	{#key outlineWorkspace}
		<TeamChat {...longOutline} id={outlineWorkspace} />
	{/key}
</Story>

<Story
	name="Outline live refresh"
	asChild
	beforeEach={() => {
		reportTitle = 'Add room invitations';
		liveChat = {
			...rooms.chat,
			reportedPulls: [{ number: '4051', url: 'https://github.com/acme/chatto/pull/4051' }]
		};
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const list = canvas.getByRole('region', { name: 'Pull Requests' });
		await within(list).findByText('#4051');
		const row = within(list).getByRole('button', { name: /Add room invitations/ });
		reportThread.mockClear();
		const changes: MutationRecord[] = [];
		const observer = new MutationObserver((records) => changes.push(...records));
		observer.observe(list, { subtree: true, childList: true, characterData: true });
		try {
			for (let i = 0; i < 3; i++) {
				liveChat = structuredClone(liveChat);
				await tick();
			}
		} finally {
			observer.disconnect();
		}
		await expect(reportThread).not.toHaveBeenCalled();
		await expect(changes).toHaveLength(0);
		reportTitle = 'Updated invitation title';
		await tick();
		await expect(row).toHaveTextContent(reportTitle);
	}}
>
	<TeamChat
		{...rooms}
		chat={liveChat}
		archivePull={async () => {}}
		watchPullActions={(key) => pullControls(liveChat, key)}
		loadThread={reportThread}
	/>
</Story>

<Story
	name="Workspace Todo"
	asChild
	beforeEach={() => {
		todoList = {
			version: 0,
			items: [
				{
					id: 'rooms',
					text: '**Room** permissions',
					description: 'Check `guest` access before release.',
					checked: false
				},
				{
					id: 'rules',
					parentId: 'rooms',
					text: 'Review access rules',
					description: 'Confirm who can invite guests.',
					checked: false
				},
				{ id: 'coverage', parentId: 'rooms', text: 'Add coverage', checked: false }
			]
		};
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const list = within(canvas.getByRole('region', { name: 'Todo' }));
		const button = (name: string) => list.getByRole('button', { name });
		await userEvent.click(list.getByRole('checkbox', { name: 'Review access rules' }));
		await expect(list.getByRole('checkbox', { name: 'Review access rules' })).toBeChecked();
		await expect(
			list.getByText('Confirm who can invite guests.').closest('.rich-text')
		).toHaveClass('text-faint');
		await userEvent.click(button('Collapse Room permissions'));
		await expect(list.queryByText('Add coverage')).toBeNull();
		await userEvent.click(button('Expand Room permissions'));
		button('Add coverage').focus();
		await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
		await expect(todoList.items.map((t) => t.text)).toEqual([
			'**Room** permissions',
			'Add coverage',
			'Review access rules'
		]);
		await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
		await expect(todoList.items.find((t) => t.text === 'Add coverage')?.parentId).toBeUndefined();
		await userEvent.keyboard('{Tab}');
		await expect(todoList.items.find((t) => t.text === 'Add coverage')?.parentId).toBe(
			todoList.items[0].id
		);
		await userEvent.click(button('Add coverage'));
		await expect(list.getByRole('textbox', { name: 'Edit todo' })).toHaveFocus();
		await userEvent.keyboard('{Escape}');
		await userEvent.click(button('Add child to Room permissions'));
		await expect(list.getByRole('textbox', { name: 'New todo' })).toHaveFocus();
		await expect(list.queryByRole('textbox', { name: 'Todo description' })).toBeNull();
		await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
		await expect(list.getByRole('textbox', { name: 'Todo description' })).toHaveFocus();
		await userEvent.keyboard('{Escape}');
		button('Room permissions').focus();
		await userEvent.keyboard('{Delete}');
		await userEvent.click(button('Cancel'));
		await expect(button('Add coverage')).toBeVisible();
	}}
>
	<TeamChat {...activeRooms} chat={{ ...activeRooms.chat, todos: todoList }} {saveTodo} />
	<ContextMenu />
</Story>

<Story
	name="Outline release notes"
	asChild
	beforeEach={() => {
		liveChat = linkRooms(null);
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		const trees = within(outline.getByRole('region', { name: 'Worktrees' }));
		const pulls = within(outline.getByRole('region', { name: 'Pull Requests' }));
		const pr = pulls.getByRole('button', { name: /Optional private room names/ });
		const notes = (list: typeof trees) => list.queryAllByRole('button', { name: /^Release notes/ });
		const input = () => outline.findByRole('textbox', { name: 'Change note text' });

		// Without a pull request, each worktree has its own notes.
		await userEvent.click(trees.getByRole('button', { name: 'Linus · rooms' }));
		await userEvent.click(trees.getByRole('button', { name: 'feat/room-permissions' }));
		await userEvent.click(pr);
		await expect(notes(trees)).toHaveLength(2);
		await expect(notes(pulls)).toHaveLength(0);
		await userEvent.click(notes(trees).find((row) => /1 note/.test(row.textContent!))!);
		await userEvent.click(await trees.findByRole('button', { name: /^Edit / }));
		const body = 'Name your private room later.';
		await userEvent.clear(await input());
		await userEvent.type(await input(), body);

		// Once it has a pull request they move there, with the open row and the draft.
		liveChat = linkRooms('4050');
		await tick();
		await expect(notes(trees)).toHaveLength(1);
		await expect(notes(pulls)).toHaveLength(1);
		await expect(pulls.getByRole('textbox', { name: 'Change note text' })).toHaveValue(body);
		editReleaseNote.mockRejectedValueOnce(new Error('The note changed.'));
		await userEvent.click(pulls.getByRole('button', { name: 'Save' }));
		await expect(await pulls.findByText('The note changed.')).toBeVisible();
		await userEvent.click(pulls.getByRole('button', { name: 'Save' }));
		await expect(editReleaseNote).toHaveBeenLastCalledWith({
			workspaceId: 'Linus',
			path: '.sweet/linus-note.md',
			original: 'You can create private rooms without a name.',
			body
		});
		await expect(await pulls.findByRole('button', { name: 'Edit linus-note.md' })).toBeVisible();

		// Folded, the row counts the section too, and folding it folds the notes.
		const rows = pr
			.closest('.item')!
			.nextElementSibling!.querySelectorAll(':scope > .outline-row').length;
		await userEvent.click(pr);
		await expect(pr).toHaveTextContent(new RegExp(` ${rows}$`));
		await userEvent.click(pr);
		await expect(notes(pulls)[0]).toHaveAttribute('aria-expanded', 'false');

		// A dismissed pull request has no frame, so its worktree shows the notes again.
		liveChat = linkRooms('4050', true);
		await tick();
		await expect(notes(trees)).toHaveLength(2);
		await expect(notes(pulls)).toHaveLength(0);
		liveChat = linkRooms('4050');
		await tick();
		await expect(notes(trees)).toHaveLength(1);
		await expect(notes(pulls)).toHaveLength(1);
	}}
>
	<TeamChat {...rooms} chat={liveChat} execution={notedExecution} />
</Story>

<Story
	name="Outline release notes of two worktrees"
	args={{
		...rooms,
		execution: notedExecution,
		watchChanges: (key) => {
			const watched = rooms.watchChanges(key);
			return {
				get current() {
					const view = watched.current;
					if (view?.id !== 'Grace') return view;
					const note = {
						path: '.sweet/quiet-room-owl.md',
						status: 'added' as const,
						added: 5,
						removed: 0,
						version: '1'
					};
					return { ...view, files: [...(view.files ?? []), note] };
				}
			};
		},
		chat: {
			...rooms.chat,
			work: rooms.chat.work.map((w) => ({ ...w, pull: '4050' }))
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		await userEvent.click(pulls.getByRole('button', { name: /Optional private room names/ }));
		await expect(pulls.getByRole('button', { name: /^Release notes.*rooms/ })).toBeVisible();
		await userEvent.click(
			pulls.getByRole('button', { name: /^Release notes.*feat\/room-permissions/ })
		);
		await expect(
			await pulls.findByRole('button', { name: 'Edit quiet-room-owl.md' })
		).toBeVisible();
		await expect(pulls.queryByRole('button', { name: 'Edit linus-note.md' })).toBeNull();
		if (toggle) return;
		// Its file opens in the worktree's own diff: it may not be pushed yet.
		loadDiff.mockClear();
		await userEvent.click(pulls.getByTitle('Open .sweet/quiet-room-owl.md'));
		await waitFor(() =>
			expect(loadDiff).toHaveBeenCalledWith({
				workspaceId: 'Grace',
				path: '.sweet/quiet-room-owl.md'
			})
		);
		await expect(canvas.queryByText(/no longer part of/)).toBeNull();
	}}
/>

<Story
	name="Outline release notes of a clean worktree"
	args={{
		...rooms,
		execution: notedExecution,
		loadPull: () => ({
			current: {
				warning: null,
				files: [
					{
						path: '.sweet/linus-note.md',
						status: 'added',
						added: 1,
						removed: 0,
						version: 'note-1',
						patch: '@@ -0,0 +1 @@\n+You can create private rooms without a name.'
					}
				]
			}
		}),
		chat: {
			...rooms.chat,
			work: rooms.chat.work.filter((w) => w.id !== 'Linus'),
			pulls: rooms.chat.pulls.map((p) => (p.number === '4050' ? { ...p, worktreeId: 'Linus' } : p))
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Work' });
		if (toggle) await userEvent.click(toggle);
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		const pulls = within(canvas.getByRole('region', { name: 'Pull Requests' }));
		await userEvent.click(pulls.getByRole('button', { name: /Optional private room names/ }));
		await userEvent.click(pulls.getByRole('button', { name: /^Release notes/ }));
		const file = await pulls.findByTitle('Open .sweet/linus-note.md');
		if (toggle) return;
		// With nothing local to compare, its file opens in the pull request's diff.
		await userEvent.click(file);
		await expect(await canvas.findByRole('tabpanel', { name: /#4050/ })).toBeVisible();
		await expect(canvas.queryByText(/no longer part of/)).toBeNull();
	}}
/>
