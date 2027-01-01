<script module lang="ts">
	import { applyTodo, emptyTodos, type SaveTodo } from '#lib/todo.ts';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { tick, type ComponentProps } from 'svelte';
	import { expect, fireEvent, fn, mocked, userEvent, waitFor, within } from 'storybook/test';
	import HarnessPicker from './HarnessPicker.svelte';
	import ContextMeter from './ContextMeter.svelte';
	import {
		PERMISSION_MODES,
		type Artifacts,
		type CodexLogin,
		type Harness,
		type Preset
	} from '@geordi/protocol';
	import { setViewed } from '#lib/viewed.svelte.ts';
	import { addComment, draftComments, dropComments } from '#lib/review-draft.svelte.ts';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import ConversationPage from './ConversationPage.svelte';
	import ArchivedChat from './ArchivedChat.svelte';
	import TeamChat from './TeamChat.svelte';
	import { terminalTab } from './terminal-tabs.ts';
	import type { TeamExecution } from './TeamRun.svelte';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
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
	let referenceState = $state<'open' | 'closed' | 'merged'>('open');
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
	// Sections in an order of their own: neither that of the files nor of the alphabet.
	const packages = ['web', 'api', 'mail', 'push', 'search', 'media', 'audit', 'billing', 'admin'];
	const sectionIcons = new Map(
		['src', 'tests', ...packages].map((name, i) => [
			name + '/icon.svg',
			`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${i * 67} 55% 50%)"/><circle cx="8" cy="8" r="3" fill="white"/></svg>`)}`
		])
	);
	/** Storybook has no forge to serve a section's icon: this answers for it. */
	function serveSectionIcons() {
		const serve = (event: Event) => {
			const image = event.target;
			if (!(image instanceof HTMLImageElement)) return;
			const path = new URL(image.src).searchParams.get('path');
			const icon = path && sectionIcons.get(path);
			if (!icon) return;
			event.stopImmediatePropagation();
			image.src = icon;
		};
		window.addEventListener('error', serve, true);
		return () => window.removeEventListener('error', serve, true);
	}
	const changedIn = (path: string) => ({
		path,
		status: 'modified' as const,
		added: 1,
		removed: 0,
		version: path
	});
	const loadSectionPull = fn(({ number }: Parameters<typeof rooms.loadPull>[0]) => ({
		current: {
			warning: null,
			files:
				number === '4042'
					? packages.toSorted().map((name) => changedIn(name + '/index.ts'))
					: ['README.md', 'docs/rooms.md', 'legacy/rooms.js', 'src/rooms.ts', 'tests/rooms.ts'].map(
							changedIn
						)
		}
	}));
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
				lastTurn: 'completed' as const
			})),
			{ ...members[2], id: 'Rhea', name: 'Rhea', worktreeId: 'Linus' },
			...['Mira', 'Atlas', 'Noor', 'Theo', 'Vera'].map((name) => ({
				...members[2],
				id: name,
				name,
				worktreeId: 'Grace',
				status: 'running' as const
			}))
		]
	};
	/** Six agents in one checkout, of whom only the last is at work. */
	const lastAtWork = $state(
		crewChat.members.map((m) => ({
			...m,
			status: m.id === 'Vera' ? ('running' as const) : ('idle' as const),
			asking: false,
			lastTurn: 'completed' as const
		}))
	);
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
						incoming:
							tree.id === 'tasks'
								? { branch: 'origin/main', commits: 2 }
								: pull === checking
									? { branch: 'origin/main', commits: 1 }
									: null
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
			members: members.map((m) => ({ ...m, status: 'idle' })),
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
			lastTurn: i === 0 ? 'completed' : null
		})),
		work: [],
		pulls: []
	});
	const pictureRequests: string[] = [];
	type Thread = NonNullable<ComponentProps<typeof TeamChat>['chat']['threads']>[number];
	/** You write to teammates from Team Chat. Developer works on two branches. */
	const asked = (
		mentions: string[],
		threads: Partial<Thread>[],
		text = 'Can guests invite others to a private room?'
	): ComponentProps<typeof TeamChat> => ({
		...parallel,
		chat: {
			...parallel.chat,
			posts: [
				{ seq: 1, at, author: null, text: 'Let’s restrict invitations to admins.', mentions: [] },
				{ seq: 3, at, author: null, text, mentions },
				{
					seq: 20,
					at,
					author: 'Ada',
					text: 'Both branches are up to date with `main`.',
					mentions: []
				}
			],
			threads: threads.map((thread, i) => ({
				post: 3,
				input: 4 + i,
				session: 'permissions',
				tools: 2,
				subagents: 0,
				updates: 1,
				...thread
			}))
		}
	});
	const guestsAnswer = {
		seq: 12,
		at,
		text: 'No. **Only admins** can invite people, and the API refuses everyone else.\n\n- Guests no longer see the button\n- An old invite link shows an error\n\n![The invite dialog](.context/invite.png)'
	};
	const apiAnswer = {
		seq: 14,
		at,
		text: 'The API agrees: `POST /invites` returns 403 for guests.'
	};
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
							branch: 'geordi/invitations'
						}
					: m
			)
		}
	};
	// Enough files to scroll both the Outline and the combined diff.
	const reviewChat: ComponentProps<typeof TeamChat>['chat'] = {
		...rooms.chat,
		pulls: rooms.chat.pulls.map((p) =>
			p.number === '4050' ? { ...p, stats: { files: 14, additions: 15, deletions: 1 } } : p
		)
	};
	/** Nobody has #4050 checked out here, so its row compares what is on the forge. */
	const remote = (chat: typeof rooms.chat) => ({
		...chat,
		work: chat.work.filter((tree) => tree.pull !== '4050')
	});
	let outlineWorkspace = $state('Ada');
	const longOutline = {
		...rooms,
		chat: {
			...remote(rooms.chat),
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
	/** A pull request only known because an agent reported it, as the forge looked it up. */
	function withReported(
		chat: typeof rooms.chat,
		details: Pick<PullRequest, 'state' | 'title'> & Partial<PullRequest>
	): typeof rooms.chat {
		const number = '4051';
		const { items: _, ...checks } = withRelease.checks!;
		const { otherChecks: _other, body: _body, ...pull } = withRelease;
		const { state, title, stats } = details;
		if (state === 'unknown') return chat;
		return {
			...chat,
			pulls: [...chat.pulls, { number, title, state, stats, reported: true }],
			pullDetails: { ...chat.pullDetails, [number]: { ...pull, checks, ...details, number } }
		};
	}
	const reportThread = fn(() => ({}));
	let liveChat = $state.raw(reviewChat);
	let contextReady = $state(false);
	let refreshing = $state(false);
	const livePull = fn((args: Parameters<typeof rooms.loadPull>[0]) => {
		if (args.revision === 'failed') return { current: { problem: 'Could not load the files.' } };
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
	const openLinked = fn(async () => {});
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
	let notesAvailable = $state(true);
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
				current: {
					...run,
					get available() {
						return notesAvailable;
					},
					release: { ...gracesRelease, packages: [{ ...pkg, notes: [note] }] }
				}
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
	const outlineRoles: Preset[] = [
		{
			name: 'coordinator',
			label: 'Coordinator',
			description: 'Leads Team Chat; plans the work, delegates it and reports back.',
			agent: 'claude',
			model: 'opus',
			effort: 'high',
			instructions:
				'You lead this team. Give each teammate a brief it can work from alone:\n\n- the goal\n- the decisions already made\n- what counts as done'
		},
		{
			name: 'developer',
			label: 'Developer',
			description: 'Builds features and fixes bugs, with tests. Use for work that is mostly logic.',
			agent: 'claude',
			model: 'opus',
			effort: 'high',
			instructions: 'Find the cause in the logs or a failing test **before** you change code.'
		},
		{
			name: 'designer',
			label: 'Designer',
			description: 'Designs and builds the interface, with stories and screenshots.',
			agent: 'claude',
			model: 'opus',
			effort: 'high',
			instructions: 'Copy the nearest existing control before inventing one.'
		},
		{
			name: 'reviewer',
			label: 'Reviewer',
			description: 'Reviews a branch for bugs and needless complexity; changes no code.',
			agent: 'codex',
			model: 'gpt-6.3-astra',
			effort: 'xhigh',
			instructions: 'Look for bugs first. Give the file and line, and what goes wrong when.'
		}
	];
	let rolesListed = $state(true);
	const teamExecution: TeamExecution = {
		...execution,
		watch(id) {
			const run = execution.watch(id).current!;
			return {
				get current() {
					return {
						...run,
						config: {
							...run.config!,
							presets: rolesListed ? outlineRoles : outlineRoles.slice(0, 3),
							workflow:
								'1. The coordinator settles the approach.\n2. The developer builds it.\n3. The reviewer looks at every change.'
						}
					};
				}
			};
		}
	};
	const teamHarnesses: Harness[] = [
		{
			agent: 'claude',
			models: [
				{ id: 'opus', name: 'Opus', efforts: ['low', 'high'] },
				{ id: 'haiku', name: 'Haiku', efforts: [] }
			],
			efforts: ['low', 'high'],
			permissionModes: [...PERMISSION_MODES]
		},
		{
			agent: 'codex',
			models: [{ id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', efforts: ['high', 'xhigh'] }],
			efforts: ['high', 'xhigh'],
			permissionModes: [...PERMISSION_MODES]
		},
		{ agent: 'opencode', models: [], efforts: [], permissionModes: ['auto', 'full-access'] }
	];
	const seat = {
		...members[2],
		lastTurn: 'completed' as const,
		worktreeId: 'Ada',
		permissionMode: 'sandboxed' as const
	};
	const teamDetails: ComponentProps<typeof TeamChat>['chat'] = {
		...rooms.chat,
		members: [
			...outlineRoles.map(({ name, label, description, agent, model, effort }, i) => {
				const member = { ...seat, preset: name, name: label, description, agent, model, effort };
				if (!i) return { ...member, id: 'Ada' };
				if (name === 'reviewer') return { ...member, id: label, asking: true };
				// Its effort and permissions were changed during this turn.
				if (name === 'designer')
					return {
						...member,
						id: label,
						status: 'running' as const,
						effort: 'low',
						runningSettings: { model, effort, permissionMode: 'full-access' as const }
					};
				const current = { ...member, id: label };
				return {
					...current,
					sessions: [
						current,
						{
							...current,
							sessionId: 'quick',
							worktreeId: 'Grace',
							branch: 'feat/room-permissions',
							model: 'haiku',
							effort: undefined
						},
						{
							...current,
							sessionId: 'open',
							worktreeId: 'Linus',
							branch: 'fix/names',
							permissionMode: 'full-access' as const
						}
					]
				};
			}),
			{ ...seat, id: 'Pip', name: 'Pip', description: undefined, permissionMode: undefined },
			{
				...seat,
				id: 'Scout',
				name: 'Scout',
				description: 'Looks things up',
				agent: 'opencode' as const,
				permissionMode: undefined
			}
		]
	};
	let finishUpload: (() => void) | undefined;
	async function openPalette() {
		const page = within(document.body);
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		await fireEvent.keyDown(document.activeElement ?? document.body, {
			code: 'KeyK',
			metaKey: mac,
			ctrlKey: !mac
		});
		await page.findByRole('combobox', { name: 'Go to or do in this workspace' });
		return page;
	}
	/** What waits for the person in the stories of the line that says so. */
	let waitingFor = $state({ question: true, failure: true });
	/** Whose question the agent pane shows by itself. */
	let paneAsks = $state<string>();
	let questionsChat = $state<TeamChat>();
	const waitingChat: ComponentProps<typeof TeamChat>['chat'] = {
		...rooms.chat,
		get members() {
			return rooms.chat.members.map((m) =>
				m.id === 'Grace' && waitingFor.failure
					? { ...m, status: 'idle' as const, lastTurn: 'failed' as const, failure: 'Offline' }
					: m
			);
		},
		get questions() {
			return [
				{
					seq: 9,
					author: 'Linus',
					workspaceId: 'Linus',
					at,
					request: {
						kind: 'question' as const,
						id: 'choice',
						at,
						open: waitingFor.question,
						answers: waitingFor.question ? null : ['Everyone'],
						questions: [{ question: 'Who can invite guests?', options: [], multiSelect: false }]
					}
				}
			];
		}
	};
	/** How often the person can see something waiting for them, and in which element. */
	function waitingLines(canvasElement: HTMLElement) {
		const seen = (nodes: Iterable<Element>) =>
			[...nodes].filter((node) => node.checkVisibility({ visibilityProperty: true }));
		const page = within(canvasElement);
		return {
			questions: seen(canvasElement.querySelectorAll('a[href*="?question"]')),
			failures: seen(page.queryAllByText(/could not finish/))
		};
	}
	async function expectLines(canvasElement: HTMLElement, questions: number, failures: number) {
		await waitFor(() => {
			const lines = waitingLines(canvasElement);
			expect([lines.questions.length, lines.failures.length]).toEqual([questions, failures]);
		});
		return waitingLines(canvasElement);
	}
	const narrow = () => window.innerWidth < 800;
	/** Brings the Outline forward, which a narrow window keeps behind a button. */
	/** Merged and closed pull requests are under a row that starts folded. */
	async function unfoldDone(list: ReturnType<typeof within>) {
		await userEvent.click(await list.findByRole('button', { name: 'Done' }));
	}
	async function showOutline(canvas: ReturnType<typeof within>) {
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		const title = (name: string | RegExp) => outline.getByRole('button', { name });
		return {
			outline,
			title,
			/** A worktree or pull request, with what is under it. */
			row: (name: string | RegExp) => within(title(name).closest<HTMLElement>('[data-checkout]')!)
		};
	}
	/** Drops a tab of the main area on a part of an element, by how far across and down it is. */
	async function dragTab(tab: HTMLElement, to: HTMLElement, x: number, y: number) {
		const dataTransfer = new DataTransfer();
		const rect = to.getBoundingClientRect();
		await fireEvent.dragStart(tab, { dataTransfer });
		await fireEvent.dragOver(to, {
			dataTransfer,
			clientX: rect.left + rect.width * x,
			clientY: rect.top + rect.height * y
		});
		await fireEvent.drop(to, { dataTransfer });
		await tick();
	}
	/** Puts the diff in front of the chat beside it, where the message box follows it. */
	async function splitDiff(canvas: ReturnType<typeof within>) {
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const tab = main
			.getAllByRole('tab', { selected: true })
			.find((tab) => tab.dataset.pane === 'diff')!;
		await dragTab(tab, document.getElementById(tab.getAttribute('aria-controls')!)!, 0.95, 0.5);
		await expect(main.getByRole('tabpanel', { name: 'Team Chat' })).toBeVisible();
	}
	/** Runs with a window of this width, where the test browser can change it. */
	async function atWidth(run: (resize: (width: number) => Promise<void>) => Promise<void>) {
		const browser = await import('vitest/browser').catch(() => undefined);
		if (!browser?.page.viewport) return;
		const { innerWidth, innerHeight } = window;
		const resize = async (width: number) => {
			await browser.page.viewport(width, 900);
			await waitFor(() => expect(window.innerWidth).toBe(width));
		};
		try {
			await run(resize);
		} finally {
			await browser.page.viewport(innerWidth, innerHeight);
		}
	}
	const { Story } = defineMeta({
		parameters: { layout: 'fullscreen' },
		title: 'Workspace/Team chat',
		component: TeamChat,
		beforeEach() {
			// These examples share their workspace IDs, but not their open windows or drafts.
			for (const id of ['Ada', 'Grace']) {
				localStorage.removeItem('geordi:team-layout:' + id);
				localStorage.removeItem('geordi:work:' + id);
				localStorage.removeItem('geordi:team-scratchpad:' + id);
				localStorage.removeItem('geordi:team-artifacts-closed:' + id);
				localStorage.removeItem('geordi:artifact-folds:' + id);
				for (const key of Object.keys(localStorage)) {
					if (key.startsWith('geordi:outline:' + id)) localStorage.removeItem(key);
				}
				sessionStorage.removeItem('geordi:draft:team:' + id);
				sessionStorage.removeItem('geordi:scratchpad-draft:' + id);
			}
		}
	});
	/** What each folder of a `.context` with these files holds, as the daemon lists it. */
	function folders(...paths: string[]) {
		const listed: Record<string, Artifacts> = { '': { folders: [], files: [], cut: false } };
		for (const path of paths.toSorted()) {
			const parts = path.split('/');
			parts.forEach((name, i) => {
				const at = (listed[parts.slice(0, i).join('/')] ??= { folders: [], files: [], cut: false });
				const names = i < parts.length - 1 ? at.folders : at.files;
				if (!names.includes(name)) names.push(name);
			});
		}
		return listed;
	}
	const adasFiles = [
		'room-list-dark.png',
		'mockups/rooms/narrow.png',
		'mockups/rooms/wide.png',
		'plan.md',
		'research/permissions.md'
	];
	const adasArtifacts = folders(...adasFiles);
	let listings = $state.raw<Record<string, Record<string, Artifacts> | null>>({});
	/** The folders someone follows, each as often as it is followed. */
	let followed: string[] = [];
	let missingTrees = $state<string[]>([]);
	const withArtifacts: TeamExecution = {
		...execution,
		watch: (id) => ({
			get current() {
				const live = execution.watch(id).current;
				return live && missingTrees.includes(id)
					? { ...live, available: false, missing: true as const }
					: live;
			}
		}),
		watchArtifacts(id, folder) {
			$effect(() => {
				const key = `${id}/${folder}`;
				followed.push(key);
				return () => followed.splice(followed.indexOf(key), 1);
			});
			return {
				get current() {
					const listed = listings[id];
					return listed === null
						? null
						: (listed?.[folder] ?? { folders: [], files: [], cut: false });
				}
			};
		}
	};
	const artifactNavigation: NonNullable<ComponentProps<typeof TeamChat>['navigation']> = {
		findPaths: async ({ paths }) => ({ files: paths, folders: [] }),
		openFolder: async () => {},
		openPage: async () => {},
		openFile: async () => {},
		revealFile: revealNotes,
		getSource: ({ path }) => ({
			current: { content: '# ' + path },
			refresh: async () => {}
		}),
		getTurnFile: async () => null
	};
	const firstChat = $state<ComponentProps<typeof TeamChat>['chat']>({
		members: [{ ...members[0], status: 'idle' }],
		posts: [],
		work: [],
		pulls: [],
		pullDetails: {}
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
	let linkedSearch = $state('');
	let linkedRequest = $state(0);
	let linkedNews = $state(0);
	let linkedTree = $state(false);
	let starting = $state(true);
	let threadReply = $state('');
	const stopSession = fn(async () => {});
	const withdraw = fn(async () => {});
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
	/** Work in every state it can be in, each in a row of its own. */
	const workStates = (() => {
		const main = { ...ready, base: 'main' };
		const running: PullRequest = {
			...main,
			checks: {
				state: 'pending',
				total: 8,
				failed: 0,
				url: null,
				counts: { pending: 2, passed: 5, failed: 0, skipped: 1 }
			},
			autoMerge: { enabled: true, canEnable: false, canDisable: true }
		};
		// By worktree: its branch, its pull request, its local changes and who works there.
		const all: {
			tree: string;
			branch: string;
			crew: string[];
			pull?: PullRequest;
			local?: { uncommitted?: number; unpushed?: number };
		}[] = [
			{
				tree: 'Ada',
				branch: 'docs/release-plan',
				crew: ['Ada'],
				pull: { ...main, number: '4061', title: 'Plan the rooms release', state: 'merged' }
			},
			{ tree: 'setup', branch: 'feat/room-search', crew: ['Iris'], local: { uncommitted: 2 } },
			{ tree: 'tasks', branch: 'feat/room-topics', crew: ['Noor', 'Pip'], local: { unpushed: 5 } },
			{
				tree: 'ready',
				branch: 'feat/private-room-names',
				crew: ['Linus', 'Grace'],
				pull: { ...main, number: '4050', title: 'Optional private room names' },
				local: { unpushed: 2 }
			},
			{
				tree: 'running',
				branch: 'feat/room-invites',
				crew: ['Mira'],
				pull: { ...running, number: '4053', title: 'Invite people by link', base: 'release/2' },
				local: {}
			},
			{
				tree: 'failing',
				branch: 'feat/roles',
				crew: ['Sam', 'Kim', 'Rhea', 'Theo'],
				pull: { ...failing, base: 'main' },
				local: { uncommitted: 3 }
			},
			{
				tree: 'draft',
				branch: 'feat/role-editor',
				crew: ['Atlas'],
				pull: {
					...main,
					number: '4056',
					title: 'Edit roles in room settings',
					draft: true,
					base: 'feat/roles'
				},
				local: {}
			},
			{
				tree: 'api',
				branch: 'feat/role-api',
				crew: ['Orbit'],
				pull: {
					...main,
					number: '4057',
					title: 'Check roles in the API',
					base: 'feat/roles'
				},
				local: { uncommitted: 1 }
			},
			{
				tree: 'api-review',
				branch: 'review/role-api',
				crew: ['Vera'],
				pull: { ...main, number: '4057', title: 'Check roles in the API', base: 'feat/roles' },
				local: {}
			},
			{
				tree: 'merged',
				branch: 'fix/room-order',
				crew: ['Juno'],
				pull: { ...main, number: '4048', title: 'Keep rooms in order', state: 'merged' }
			},
			// On the branch of a pull request that was dismissed.
			{ tree: 'dismissed', branch: 'fix/room-links', crew: ['Remy'] }
		];
		const others = [
			{ ...main, number: '4058', title: 'Translate room settings', branch: 'l10n' },
			{ ...main, number: '4059', title: 'Show who is typing', branch: 'typing' },
			{ ...main, number: '4049', title: 'Update release notes', state: 'merged' as const },
			{ ...main, number: '4041', title: 'Room archive', state: 'closed' as const }
		];
		const pulls = [
			...Map.groupBy(
				all.filter((w) => w.pull),
				({ pull }) => pull!.number
			).values()
		].map((on) => ({ ...on[0].pull!, branch: on[0].branch, trees: on.map((w) => w.tree) }));
		const pullDetails = Object.fromEntries([...pulls, ...others].map((p) => [p.number, p]));
		const working = new Set(['Pip', 'Mira', 'Sam', 'Orbit']);
		const chat: ComponentProps<typeof TeamChat>['chat'] = {
			posts: [],
			pullDetails,
			members: all.flatMap(({ tree, branch, crew }) =>
				crew.map((name, i) => ({
					...members[i % 2],
					id: tree === 'Ada' ? 'Ada' : i ? name : tree,
					name,
					title: branch,
					worktreeId: tree,
					branch,
					status: working.has(name) ? ('running' as const) : ('idle' as const),
					lastTurn: 'completed' as const
				}))
			),
			work: all.flatMap(({ tree, branch, crew, pull, local }) =>
				local
					? [
							{
								id: tree,
								name: crew[0],
								title: branch,
								branch,
								files: 4,
								added: 54,
								removed: 18,
								pull: pull?.number ?? null,
								uncommitted: 0,
								unpushed: 0,
								...local
							}
						]
					: []
			),
			pulls: [...pulls, ...others].map((p) => ({
				number: p.number,
				title: p.title,
				state: p.state === 'unknown' ? 'open' : p.state,
				draft: p.draft,
				revision: pullRevision(p),
				checks: p.checks?.state,
				stats: { files: 6, additions: 128, deletions: 34 },
				...('trees' in p && p.trees.length === 1 && { worktreeId: p.trees[0] })
			})),
			extraWorktrees: [
				{ owner: 'Ada', path: '.context/typing', branch: 'typing', pull: '4059' },
				{ owner: 'Ada', path: '.context/bench', branch: null }
			],
			unavailablePulls: [{ number: '7', url: 'https://github.com/other/client/pull/7' }]
		};
		const work: TeamExecution = {
			...execution,
			watch(id) {
				const run = execution.watch(id).current!;
				const waits = id === 'setup';
				return {
					current: {
						...run,
						defaultBranch: 'main',
						target: 'main',
						pullTarget: id === 'dismissed' ? 'release/2' : undefined,
						branch: all.find((w) => w.tree === id)?.branch ?? '',
						release: id === 'ready' ? gracesRelease : null,
						terminals:
							id === 'tasks' ? ['run-web', 'first'] : id === 'failing' ? ['run-check'] : [],
						skippedSetup: waits,
						config: {
							...run.config!,
							setup: waits ? { command: 'pnpm install', approved: false } : null
						}
					}
				};
			}
		};
		return { chat, execution: work };
	})();
	/** Two worktrees are still on a pull request that was merged. One waits for its setup. An
	 * open one has two worktrees too, with what changed known for only one. An unmanaged
	 * worktree is on a pull request with a single other one. */
	const sharedWork = {
		chat: {
			...workStates.chat,
			pulls: workStates.chat.pulls.map((p) =>
				p.number === '4057'
					? { ...p, state: 'merged' as const, worktreeIds: ['api', 'api-review'] }
					: p.number === '4050'
						? { ...p, worktreeId: undefined, worktreeIds: ['ready', 'dismissed'] }
						: p
			),
			work: workStates.chat.work.filter((w) => !w.id.startsWith('api')),
			extraWorktrees: [{ owner: 'Ada', path: '.context/roles', branch: 'roles', pull: '4042' }]
		},
		execution: {
			...workStates.execution,
			watch(id: string) {
				const { current } = workStates.execution.watch(id);
				if (id !== 'api-review') return { current };
				const setup = { command: 'pnpm install', approved: false };
				return {
					current: {
						...current!,
						skippedSetup: true,
						config: { ...current!.config!, setup }
					}
				};
			}
		}
	};
	const reportedRooms = withReported(finishedRooms, { title: 'Add invitations', state: 'merged' });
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
		const { title, row } = await showOutline(canvas);
		await userEvent.click(title('feat/room-permissions'));
		await userEvent.click(row('feat/room-permissions').getByRole('button', { name: /^Tasks/ }));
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
		// No checkout is on the branch of this pull request.
		await userEvent.click(title(/Scoped role assignments/));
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
				page.getByRole('option', { name: narrow() ? /Hide right sidebar/ : /Show right sidebar/ })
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
		// Whatever leads to a pull request or a section goes to its row.
		await userEvent.type(await find(), 'Pull request #4042');
		await userEvent.click(page.getByRole('option', { name: /Pull request #4042/ }));
		await waitFor(() => expect(title(/Scoped role assignments/)).toHaveFocus());
		await userEvent.type(await find(), 'Release notes');
		await userEvent.click(page.getByRole('option', { name: /Release notes.*room-permissions/ }));
		await waitFor(() => expect(title(/^Release notes/)).toHaveFocus());
		await expect(title(/^Release notes/)).toHaveAttribute('aria-expanded', 'true');
		await userEvent.type(await find(), 'Outline');
		await expect(page.getAllByRole('option', { name: /^Outline/ })).toHaveLength(1);
		await expect(page.queryByRole('option', { name: /^Work\b/ })).toBeNull();
		await userEvent.keyboard('{Escape}');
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
		const { title, row } = await showOutline(canvas);
		await userEvent.click(title('feat/room-permissions'));
		const tree = row('feat/room-permissions');
		const section = tree.getByText('Release notes');
		await userEvent.click(section);
		const edit = () => tree.findByRole('button', { name: 'Edit quiet-room-owl.md' });
		await userEvent.click(await edit());
		const input = () => tree.findByRole('textbox', { name: 'Change note text' });
		const save = () => tree.getByRole('button', { name: 'Save' });
		await expect(save()).toBeDisabled();
		await userEvent.clear(await input());
		await expect(save()).toBeDisabled();
		const body = 'Choose who can post in your room.';
		await userEvent.type(await input(), body);
		await userEvent.click(section);
		await waitFor(() =>
			expect(tree.queryByRole('textbox', { name: 'Change note text' })).toBeNull()
		);
		await userEvent.click(section);
		await expect(await input()).toHaveValue(body);
		editReleaseNote.mockRejectedValueOnce(new Error('The note changed.'));
		await userEvent.click(save());
		await expect(await tree.findByText('The note changed.')).toBeVisible();
		await expect(await input()).toHaveValue(body);
		await userEvent.click(tree.getByRole('button', { name: 'Cancel' }));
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
		const { title, row } = await showOutline(canvas);
		for (const name of ['feat/room-permissions', /Optional private room names/, 'Ada · rooms'])
			await userEvent.click(title(name));
		const grace = row('feat/room-permissions');
		const linus = row(/Optional private room names/);
		await expect(linus.queryByRole('button', { name: /Base branch/ })).toBeNull();
		await expect(
			row('Ada · rooms').getByRole('button', { name: 'Base branch: main' })
		).toBeVisible();
		if (!narrow()) {
			await userEvent.click(grace.getByRole('link', { name: 'Review changes' }));
			await splitDiff(canvas);
			await userEvent.type(
				canvas.getByRole('combobox', { name: 'Message' }),
				'Check the release branch'
			);
			refresh.mockClear();
		}
		const picker = await grace.findByRole('button', { name: 'Base branch: main' });
		await expect(listBranches).not.toHaveBeenCalled();
		await userEvent.click(picker);
		const body = within(document.body);
		const release = await body.findByRole('option', { name: 'release/2' });
		await expect(listBranches).toHaveBeenCalledWith('chatto');
		await expect(body.queryByRole('option', { name: 'feat/room-permissions' })).toBeNull();
		await userEvent.click(release);
		await expect(setBase).toHaveBeenCalledWith({ workspaceId: 'Grace', base: 'release/2' });
		if (!narrow()) {
			await waitFor(() => expect(refresh).toHaveBeenCalled());
			await expect(canvas.getByRole('combobox', { name: 'Message' })).toHaveTextContent(
				'Check the release branch'
			);
			await expect(
				canvas.getByRole('tab', { name: /Combined diff/, selected: true })
			).toBeVisible();
		}
		await userEvent.click(await grace.findByRole('button', { name: 'Base branch: release/2' }));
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
			openFile: async () => {},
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
	name="Document links in two checkouts"
	asChild
	beforeEach={() => {
		const desktop = window as { geordiDesktop?: object };
		desktop.geordiDesktop = {};
		openLinked.mockClear();
		return () => delete desktop.geordiDesktop;
	}}
	play={async ({ canvas, userEvent }) => {
		const log = within(canvas.getByRole('log'));
		for (const id of ['Grace', 'Ada']) {
			await userEvent.click(await log.findByRole('button', { name: 'Guide by ' + id }));
			await fireEvent.contextMenu(await canvas.findByRole('button', { name: 'Shot of ' + id }));
			await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Open in default app' }));
			await expect(openLinked).toHaveBeenLastCalledWith({
				workspaceId: id,
				path: 'docs/image.png'
			});
			await userEvent.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		}
	}}
>
	<TeamChat
		{...rooms}
		{execution}
		navigation={{
			findPaths: async ({ paths }) => ({ files: paths, folders: [] }),
			openFolder: async () => {},
			openPage: async () => {},
			openFile: openLinked,
			revealFile: async () => {},
			getSource: ({ workspaceId }) => ({
				current: { content: `[Shot of ${workspaceId}](image.png)` },
				refresh: async () => {}
			}),
			getTurnFile: async () => null
		}}
		chat={{
			...rooms.chat,
			posts: ['Grace', 'Ada'].map((id, index) => ({
				seq: index + 1,
				author: id,
				senderSession: id,
				at,
				mentions: [],
				text: `[Guide by ${id}](docs/index.md)`
			}))
		}}
		transcript={[]}
	/>
	<ContextMenu />
</Story>

<Story
	name="Setup in two checkouts"
	args={{ ...rooms, execution: setupExecution }}
	play={async ({ canvas, userEvent }) => {
		setupStatus = 'review';
		const reveal = () => showOutline(canvas);
		const { title, row } = await reveal();
		const card = row('feat/room-permissions');
		const other = row(/Optional private room names/);
		// Folded, a worktree says only what waits for the person.
		await expect(await card.findByRole('button', { name: 'Review setup' })).toBeVisible();
		await expect(other.queryByRole('button', { name: 'Set up' })).toBeNull();
		await userEvent.click(title('feat/room-permissions'));
		await userEvent.click(title(/Optional private room names/));
		const review = await card.findByRole('button', { name: 'Review setup' });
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
		await userEvent.click(title('feat/room-permissions'));
		await expect(card.queryByRole('button', { name: /setup/ })).toBeNull();
		setupStatus = 'failed';
		await expect(await card.findByRole('button', { name: 'Retry setup' })).toBeVisible();
		await userEvent.click(title('feat/room-permissions'));
		await expect(card.getByText('Setup failed')).toBeVisible();
		await userEvent.click(await card.findByRole('button', { name: 'Setup output' }));
		await reveal();
		await userEvent.click(card.getByRole('button', { name: 'Retry setup' }));
		await expect(setupExecution.approveRun).toHaveBeenCalledTimes(1);
		await expect(setupExecution.runSetup).toHaveBeenCalledTimes(2);
		setupStatus = 'done';
		await waitFor(() =>
			expect(canvas.queryByRole('tab', { name: /setup.*permissions/ })).toBeNull()
		);
		await reveal();
		await expect(card.queryByRole('button', { name: 'Setup output' })).toBeNull();
		await expect(other.getByRole('button', { name: 'Set up' })).toBeVisible();
		setupStatus = 'review';
	}}
/>
<Story
	name="Task shortcuts"
	args={{
		...rooms,
		...workStates,
		execution: {
			...workStates.execution,
			watch(id) {
				const run = workStates.execution.watch(id).current!;
				return {
					current: {
						...run,
						startingJobs: id === 'setup' ? ['web'] : [],
						terminals: id === 'ready' ? ['run-web'] : run.terminals,
						finished: id === 'failing' ? { 'run-check': 1 } : run.finished,
						config: {
							...run.config!,
							tasks: run.config!.tasks.map((t) =>
								t.name === 'web' ? { ...t, href: 'http://localhost:20001/' } : t
							)
						}
					}
				};
			}
		},
		watchPullActions: (key) => pullControls(workStates.chat, key)
	}}
	play={async ({ canvas, userEvent }) => {
		const { row } = await showOutline(canvas);
		const preview = row('feat/room-topics');
		const idle = row(/Invite people by link/);
		const play = idle.getByRole('button', { name: 'Play · Run Web server' });
		const shortcuts = play.closest('[data-task-shortcut]')!;
		await expect(shortcuts.previousElementSibling).toHaveAttribute('data-crew');
		await expect(shortcuts.nextElementSibling).toBeNull();
		await userEvent.click(play);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'running', tasks: ['web'] })
		);
		await expect(
			row('feat/room-search').getByRole('button', { name: 'Stop starting tasks' })
		).toBeVisible();
		await expect(
			row(/Scoped role assignments/).getByRole('button', { name: 'Failed · Show output of Check' })
		).toBeVisible();
		await userEvent.click(preview.getByRole('button', { name: 'Preview Web server' }));
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'tasks', tasks: ['web'] })
		);
		await userEvent.click(preview.getByRole('button', { name: 'Stop all tasks' }));
		await expect(stopJob).toHaveBeenLastCalledWith({ workspaceId: 'tasks', job: 'web' });
		await userEvent.click(idle.getByRole('button', { name: 'Open terminal' }));
		await expect(startTerminal).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'running' })
		);
	}}
/>
<Story
	name="Task status on folded worktrees"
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
		const { row } = await showOutline(canvas);
		const card = row(/Optional private room names/);
		await userEvent.click(card.getByRole('button', { name: 'Stop all tasks' }));
		for (const job of ['web', 'check'])
			await expect(stopJob).toHaveBeenCalledWith({ workspaceId: 'Linus', job });
		const idle = row('feat/room-permissions');
		await expect(idle.getByRole('button', { name: 'Play · Run Web server' })).toBeVisible();
		await expect(idle.getByRole('button', { name: 'Open terminal' })).toBeVisible();
	}}
/>
<Story
	name="Task commands without tasks"
	args={{
		...rooms,
		execution: {
			...execution,
			watch(id) {
				const { current } = execution.watch(id);
				return {
					current: {
						...current!,
						terminals: [],
						// One names no tasks, only a setup script. The other can't be read.
						config: {
							...current!.config!,
							tasks: [],
							setup: id === 'Linus' ? null : { command: 'pnpm install', approved: true },
							problem: id === 'Linus' ? 'Unexpected end of file' : null
						}
					}
				};
			}
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const { title, row } = await showOutline(canvas);
		for (const name of ['feat/room-permissions', /Optional private room names/])
			await userEvent.click(title(name));
		await expect(row('feat/room-permissions').queryByRole('button', { name: /^Tasks/ })).toBeNull();
		await expect(
			row('feat/room-permissions').getByRole('button', { name: 'Open terminal' })
		).toBeVisible();
		await expect(
			row(/Optional private room names/).getByRole('button', { name: /^Tasks/ })
		).toBeVisible();
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		await fireEvent.keyDown(document.body, { code: 'KeyK', metaKey: mac, ctrlKey: !mac });
		const page = within(document.body);
		const input = await page.findByRole('combobox', { name: 'Go to or do in this workspace' });
		await userEvent.type(input, 'tasks');
		const options = page.getAllByRole('option', { name: /^(Show tasks|Tasks)/ });
		await expect(options).toHaveLength(2);
		for (const option of options) await expect(option).toHaveTextContent('Linus · rooms');
		await userEvent.keyboard('{Escape}');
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
		const reveal = () => showOutline(canvas);
		const { title, row } = await reveal();
		await userEvent.click(title(/Scoped role assignments/));
		const remote = row(/Scoped role assignments/);
		await expect(remote.queryByText('Tasks')).toBeNull();
		await expect(remote.queryByRole('button', { name: 'Open terminal' })).toBeNull();
		const card = row(/Optional private room names/);
		await userEvent.click(title(/Optional private room names/));
		// Tasks stops what runs without unfolding.
		await userEvent.click(await card.findByRole('button', { name: 'Stop all' }));
		await expect(stopJob).toHaveBeenLastCalledWith({ workspaceId: 'Linus', job: 'web' });
		stopJob.mockClear();
		await userEvent.click(card.getByRole('button', { name: /^Tasks/ }));
		const run = card.getByRole('button', { name: 'Run Check' });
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
		await userEvent.click(title('feat/room-permissions'));
		const local = row('feat/room-permissions');
		await expect(local.getByText('1 note · 2.4.0')).toBeVisible();
		await userEvent.click(local.getByText('Release notes'));
		await expect(
			await local.findByText('Room owners can decide who may post in a room.')
		).toBeVisible();
		await expect(local.queryByText('Invites no longer expire early.')).toBeNull();
		await userEvent.click(local.getByRole('button', { name: /^Tasks/ }));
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
		await userEvent.click(card.getByRole('button', { name: 'New terminal' }));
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
	name="Review during live updates"
	asChild
	beforeEach={() => {
		liveChat = remote(reviewChat);
		contextReady = false;
		refreshing = false;
		livePull.mockClear();
	}}
	play={async ({ canvas, canvasElement, userEvent }) => {
		const outline = await showOutline(canvas);
		await userEvent.click(outline.title(/Optional private room names/));
		const pull = outline.row(/Optional private room names/);
		await userEvent.click(pull.getByRole('button', { name: /^Changes/ }));
		const row = await pull.findByTitle('Modified: src/rooms.ts');
		await userEvent.click(pull.getByRole('button', { name: 'Review changes' }));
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
		if (!narrow()) {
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
		const diffStays = async () => {
			await tick();
			await new Promise(requestAnimationFrame);
			await expect(viewer() === diff).toBe(true);
			await expect(diff.shadowRoot?.querySelector('code') === rendered).toBe(true);
			await expect(review.scrollTop).toBe(position);
			await expect(folded.isConnected && !folded.open).toBe(true);
			await expect(diff.shadowRoot?.querySelector('code')?.textContent).toContain('RoomInput =');
		};
		const stillOpen = async () => {
			await diffStays();
			await expect(row.isConnected).toBe(true);
			await expect(list.scrollTop).toBe(scroll);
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
		await expect(pull.queryByTitle('Added: tests/invites.test.ts')).toBeNull();
		refreshing = false;
		await stillOpen();
		await expect(pull.getByTitle('Added: tests/invites.test.ts')).toBeInTheDocument();
		const before = liveChat;
		liveChat = {
			...before,
			pullDetails: { '4050': { ...ready, state: 'merged' } },
			pulls: before.pulls.map((p) => (p.number === '4050' ? { ...p, state: 'merged' } : p))
		};
		// Its row moves into Done, as open as it was.
		await diffStays();
		await expect(row.isConnected).toBe(false);
		await unfoldDone(outline.outline);
		const moved = outline.row(/Optional private room names/);
		await expect(await moved.findByTitle('Modified: src/rooms.ts')).toBeInTheDocument();
		// A real edit to the reviewed file must still replace the previous patch.
		liveChat = {
			...before,
			pulls: before.pulls.map((p) =>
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
	name="Diffs from the Outline"
	args={{
		...rooms,
		chat: remote(rooms.chat),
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
			[/Optional private room names/, 'src/rooms.ts'],
			['Grace · rooms', 'src/permissions.ts']
		] as const) {
			const local = path === 'src/permissions.ts';
			for (const combined of [false, true]) {
				const outline = await showOutline(canvas);
				if (!combined) await userEvent.click(outline.title(title));
				const card = outline.row(title);
				if (!combined) await userEvent.click(card.getByRole('button', { name: /^Changes/ }));
				await userEvent.click(
					combined
						? card.getByRole(local ? 'link' : 'button', { name: 'Review changes' })
						: await card.findByTitle('Modified: ' + path)
				);
				await expect(main.getAllByRole('tab')).toHaveLength(2);
				if (!narrow())
					await expect(canvas.getByRole('tabpanel', { name: 'Outline' })).toBeVisible();
				if (waitingForContext) {
					await startComment(canvasElement, userEvent, 14);
					const comment = await canvas.findByRole('textbox', { name: 'Comment' });
					await userEvent.type(comment, 'Keep this check');
					waitingForContext = false;
					await tick();
					await expect(comment).toHaveValue('Keep this check');
					await userEvent.click(canvas.getByRole('button', { name: 'Add comment' }));
					await userEvent.click(main.getByRole('button', { name: 'Send feedback' }));
					await expect(
						canvas.getByRole('button', { name: /Show comment on src\/rooms.ts, line 14/ })
					).toBeVisible();
					await userEvent.click(canvas.getByTitle('Remove comment'));
					await userEvent.click(main.getByRole('tab', { name: /rooms.ts/ }));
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
				if (!combined && path === 'src/rooms.ts' && !narrow()) {
					const toolbar = within(main.getByRole('group', { name: 'Review files' }));
					const step = (name: string) => toolbar.getByRole('button', { name });
					await expect(step('Previous file')).toBeDisabled();
					await userEvent.click(step('Next file'));
					await expect(toolbar.getByText('2 of 2')).toBeVisible();
					await expect(step('Next file')).toBeDisabled();
					await expect(
						card.getByRole('checkbox', { name: 'Viewed: src/rooms.ts' })
					).not.toBeChecked();
					await userEvent.click(step('Previous file'));
					await expect(toolbar.getByText('1 of 2')).toBeVisible();
					await userEvent.click(main.getByRole('button', { name: 'Viewed' }));
					await expect(main.getByRole('tab', { name: /rooms.test.ts/ })).toHaveAttribute(
						'aria-selected',
						'true'
					);
					await expect(canvas.getByRole('tabpanel', { name: 'Outline' })).toBeVisible();
					await expect(card.getByText('1 of 2 viewed')).toBeVisible();
					await userEvent.click(step('Choose file: tests/rooms.test.ts'));
					await userEvent.click(canvas.getByRole('option', { name: 'All changes' }));
					await expect(step('Choose file: All changes')).toBeVisible();
					await userEvent.click(step('Choose file: All changes'));
					await userEvent.click(canvas.getByRole('option', { name: /src\/rooms.ts Viewed/ }));
					await expect(step('Viewed')).toHaveAttribute('aria-pressed', 'true');
					await userEvent.click(card.getByRole('checkbox', { name: 'Viewed: src/rooms.ts' }));
				}
				await userEvent.click(main.getByRole('tab', { name: 'Team Chat' }));
			}
		}
	}}
/>

<Story
	name="Review progress"
	args={{
		...rooms,
		chat: {
			...remote(rooms.chat),
			work: remote(rooms.chat).work.map((tree) => ({ ...tree, files: 1 })),
			pulls: [
				{ ...rooms.chat.pulls[0], checks: 'success' },
				{ ...rooms.chat.pulls[1], stats: { files: 2, additions: 3, deletions: 1 } },
				{ ...rooms.chat.pulls[1], number: '4043', title: 'Invite guests by email' }
			]
		}
	}}
	beforeEach={() => {
		revision = 1;
		const source = { path: 'src/rooms.ts', version: 'rooms-1' };
		const test = { path: 'tests/rooms.test.ts', version: 'test-1' };
		const local = { path: 'src/permissions.ts', version: '1' };
		setViewed('Grace', local, true);
		setViewed('Ada', source, true, '4042');
		setViewed('Ada', { ...source, version: 'rooms-0' }, true, '4050');
		setViewed('Ada', test, true, '4050');
		return () => {
			setViewed('Grace', local, false);
			for (const number of ['4042', '4050'])
				for (const file of [source, test]) setViewed('Ada', file, false, number);
			revision = 1;
		};
	}}
	play={async ({ canvas, userEvent }) => {
		const { row, title } = await showOutline(canvas);
		const local = row('Grace · rooms');
		await expect(await local.findByRole('link', { name: 'Reviewed' })).toBeVisible();
		revision = 2;
		await expect(await local.findByRole('link', { name: 'Review updates' })).toBeVisible();
		revision = 1;
		const pr = row(/Optional private room names/);
		await expect(await pr.findByRole('button', { name: 'Review updates' })).toBeVisible();
		await userEvent.click(title(/Optional private room names/));
		await expect(await pr.findByText('1 of 2 viewed')).toBeVisible();
		await userEvent.click(pr.getByRole('button', { name: 'Review updates' }));
		await expect(
			await canvas.findByRole('button', { name: 'Choose file: src/rooms.ts' })
		).toBeVisible();
		if (narrow()) return;
		await userEvent.click(title(/Optional private room names/));
		await userEvent.click(
			row(/Scoped role assignments/).getByRole('button', { name: 'Resume review' })
		);
		await expect(
			await canvas.findByRole('button', { name: 'Choose file: tests/rooms.test.ts' })
		).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Viewed' }));
		const reviewed = await row(/Scoped role assignments/).findByRole('button', {
			name: 'Reviewed'
		});
		await userEvent.click(reviewed);
		await expect(
			await canvas.findByRole('button', { name: 'Choose file: All changes' })
		).toBeVisible();
		await userEvent.click(canvas.getByRole('checkbox', { name: 'Viewed: tests/rooms.test.ts' }));
		await userEvent.click(pr.getByRole('button', { name: 'Review updates' }));
	}}
/>

<Story
	name="Review comparisons"
	args={rooms}
	beforeEach={() => {
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: { ...singleGroup(['chat', 'diff']), active: 'diff' },
				review: { pull: '4050' },
				diff: {}
			})
		);
	}}
	play={async ({ canvas, userEvent }) => {
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const choose = async (label: string) => {
			await userEvent.click(main.getByRole('button', { name: /^Compare changes/ }));
			await userEvent.click(await canvas.findByRole('option', { name: label }));
		};
		await userEvent.click(await main.findByRole('button', { name: 'Open diff for src/rooms.ts' }));
		await expect(main.getByRole('button', { name: 'Choose file: src/rooms.ts' })).toBeVisible();
		await userEvent.click(main.getByRole('button', { name: 'All changes' }));
		await expect(main.getByRole('button', { name: 'Choose file: All changes' })).toBeVisible();
		await choose('Worktree');
		await expect(
			await main.findByRole('button', { name: 'Open diff for src/room-name.ts' })
		).toBeVisible();
		await choose('Uncommitted');
		await expect(
			main.getByRole('tab', { name: /Uncommitted changes/, selected: true })
		).toBeVisible();
		await choose('Unpushed');
		await expect(main.getByRole('tab', { name: /Unpushed commits/, selected: true })).toBeVisible();
		await choose('PR #4050');
		await expect(
			await main.findByRole('button', { name: 'Open diff for src/rooms.ts' })
		).toBeVisible();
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
		await showOutline(canvas);
		await expect(canvas.getAllByRole('tab', { name: 'Outline', selected: true })).toHaveLength(1);
		if (narrow()) await userEvent.click(canvas.getByRole('button', { name: 'permissions.ts' }));
		await expect(main.queryByRole('separator')).toBeNull();
		await expect(main.getByRole('tabpanel', { name: 'permissions.ts' })).toBeVisible();
		await userEvent.click(main.getByRole('button', { name: 'Close' }));
		await waitFor(() => expect(main.getByRole('tabpanel', { name: 'Team Chat' })).toBeVisible());
	}}
/>

<!-- Work and the Outline were tabs of their own. The Outline takes the place of both. -->
<Story
	name="Layout saved with Work and Outline apart"
	args={{ ...rooms, scratchpad: { text: scratchSource, save: saveNotes } }}
	beforeEach={() => {
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: singleGroup(['chat']),
				side: splitOf(
					'column',
					0.5,
					{ ...singleGroup(['work', 'scratchpad']), active: 'scratchpad' },
					{ ...singleGroup(['outline', 'changes']), active: 'outline' }
				)
			})
		);
	}}
	play={async ({ canvas }) => {
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		await expect(main.getAllByRole('tab')).toHaveLength(1);
		await expect(main.getByRole('tabpanel', { name: 'Team Chat' })).toBeVisible();
		// Outline was in front, and still is.
		if (!narrow()) await expect(canvas.getByRole('tabpanel', { name: 'Outline' })).toBeVisible();
		await showOutline(canvas);
		await expect(canvas.getAllByRole('tab', { name: 'Outline', selected: true })).toHaveLength(1);
		await expect(canvas.queryByRole('tab', { name: 'Work' })).toBeNull();
		await expect(canvas.getByRole('region', { name: 'Work' })).toBeVisible();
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
		await expect(terminal).toHaveAttribute('aria-selected', 'true');
		await user.click(main.getByRole('button', { name: 'Send feedback' }));
		await waitFor(() => expect(main.getByRole('combobox', { name: 'Message' })).toHaveFocus());
		await expect(main.queryByRole('button', { name: 'Send feedback' })).toBeNull();
		await expect(
			main.getByRole('button', { name: /Show comment on src\/permissions.ts, line 3/ })
		).toBeVisible();
		await expect(main.getByRole('tabpanel', { name: 'permissions.ts' })).toBeVisible();
		await expect(terminal).toHaveAttribute('aria-selected', 'true');
	}}
/>

<Story
	name="Comments on a diff in front of the chat"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			members: rooms.chat.members.map((m) =>
				m.id === 'Grace' ? { ...m, status: 'idle', lastTurn: 'failed', failure: 'Offline' } : m
			)
		}
	}}
	beforeEach={() => {
		send.mockClear();
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: singleGroup(['chat', 'diff']),
				review: { worktree: 'Grace', branch: 'feat/room-permissions' },
				diff: { path: 'src/permissions.ts' }
			})
		);
	}}
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		const main = within(canvas.getByRole('region', { name: 'Team chat' }));
		const editor = () => main.queryByRole('combobox', { name: 'Message' });
		const diff = main.getByRole('tab', { name: 'permissions.ts' });
		await user.type(editor()!, 'Before you push:');
		await user.click(diff);
		await expect(editor()).toBeNull();
		await expect(main.queryByRole('button', { name: /comment/ })).toBeNull();
		// A failure is still said here, and nothing else is.
		await expect(main.getByText(/could not finish/)).toBeVisible();

		await startComment(canvasElement, user, 3);
		await user.type(await main.findByRole('textbox', { name: 'Comment' }), 'Which admins?');
		await user.click(main.getByRole('button', { name: 'Add comment' }));
		await expect(await main.findByText('Which admins?')).toBeVisible();
		await expect(diff).toHaveAttribute('aria-selected', 'true');
		await expect(editor()).toBeNull();

		await expect(main.getByText('1 draft comment')).toBeVisible();
		await user.click(main.getByRole('button', { name: 'Send feedback' }));
		await waitFor(() => expect(editor()).toHaveFocus());
		await expect(diff).toHaveAttribute('aria-selected', 'true');
		await expect(editor()).toHaveTextContent('Before you push:');
		const pill = main.getByRole('button', {
			name: /Show comment on src\/permissions.ts, line 3/
		});
		await user.click(pill);
		await user.click(main.getByRole('button', { name: 'Hide composer' }));
		await expect(editor()).toBeNull();
		await expect(diff).toHaveAttribute('aria-selected', 'true');
		await user.click(main.getByRole('button', { name: 'Send feedback' }));
		await user.click(main.getByRole('button', { name: 'Send' }));
		await expect(send).toHaveBeenCalledWith(
			expect.stringContaining('Which admins?'),
			['Grace'],
			expect.objectContaining({ reference: expect.anything() })
		);
		await expect(send).toHaveBeenCalledWith('Before you push:', []);
		await expect(diff).toHaveAttribute('aria-selected', 'true');
		await expect(editor()).toBeNull();
		await expect(main.queryByText('1 draft comment')).toBeNull();
		await expect(main.queryByRole('button', { name: /comment/ })).toBeNull();
	}}
/>

<Story
	name="What waits for you over a diff or a terminal"
	beforeEach={() => {
		waitingFor = { question: true, failure: true };
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: { ...singleGroup(['chat', 'diff', terminalTab('Ada', 'run-web')]), active: 'diff' },
				review: { worktree: 'Grace', branch: 'feat/room-permissions' },
				diff: { path: 'src/permissions.ts' }
			})
		);
	}}
	asChild
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(1400);
			const main = canvas.getByRole('region', { name: 'Team chat' });
			let lines = await expectLines(canvasElement, 1, 1);
			await expect(main).toContainElement(lines.questions[0] as HTMLElement);
			// The chat says it itself: the question is in it, the failure above the message box.
			await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
			await expectLines(canvasElement, 0, 1);

			await user.click(canvas.getByRole('tab', { name: /Web server/ }));
			await expectLines(canvasElement, 1, 1);
			const panel = canvas.getByRole('tabpanel', { name: /Web server/ });
			const input = await waitFor(() => {
				const node = panel.querySelector<HTMLElement>('.xterm-helper-textarea');
				expect(node).not.toBeNull();
				return node!;
			});
			const screen = () => panel.querySelector('.xterm-screen')!.getBoundingClientRect();
			// The line takes its room from the terminal, which keeps the focus and all its rows.
			waitingFor = { question: false, failure: false };
			await expectLines(canvasElement, 0, 0);
			await expect(panel.getBoundingClientRect().bottom).toBe(
				panel.parentElement!.parentElement!.getBoundingClientRect().bottom
			);
			input.focus();
			await waitFor(() => expect(screen().height).toBeGreaterThan(0));
			const full = await waitFor(() => {
				const { height } = screen();
				expect(panel.getBoundingClientRect().height - height).toBeLessThan(40);
				return height;
			});
			waitingFor = { question: true, failure: true };
			lines = await expectLines(canvasElement, 1, 1);
			await waitFor(() => expect(screen().height).toBeLessThan(full));
			await expect(screen().bottom).toBeLessThanOrEqual(
				lines.questions[0].getBoundingClientRect().top
			);
			await expect(input).toHaveFocus();
			waitingFor = { question: false, failure: false };
			await waitFor(() => expect(screen().height).toBe(full));
			await expect(input).toHaveFocus();
		});
	}}
>
	<TeamChat {...rooms} chat={waitingChat} {execution} />
</Story>

<Story
	name="What waits for you while the sidebar hides the chat"
	beforeEach={() => {
		waitingFor = { question: true, failure: true };
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: singleGroup(['chat'], { id: 'main' }),
				side: splitOf(
					'column',
					0.5,
					singleGroup(['outline'], { id: 'side' }),
					singleGroup(['diff'], { id: 'below' })
				),
				review: { worktree: 'Grace', branch: 'feat/room-permissions' },
				diff: { path: 'src/permissions.ts' }
			})
		);
	}}
	asChild
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(1400);
			const main = canvas.getByRole('region', { name: 'Team chat' });
			let lines = await expectLines(canvasElement, 0, 1);
			await expect(main).toContainElement(lines.failures[0] as HTMLElement);

			await resize(760);
			await expectLines(canvasElement, 0, 1);
			await user.click(canvas.getByRole('button', { name: 'Outline' }));
			lines = await expectLines(canvasElement, 1, 1);
			await expect(main).not.toContainElement(lines.questions[0] as HTMLElement);
			await expect(lines.failures[0].getBoundingClientRect().top).toBeGreaterThanOrEqual(
				canvas.getByRole('tabpanel', { name: /permissions.ts/ }).getBoundingClientRect().bottom
			);
			waitingFor = { question: false, failure: false };
			await expectLines(canvasElement, 0, 0);
			waitingFor = { question: true, failure: true };
			await expectLines(canvasElement, 1, 1);
			await user.click(canvas.getByRole('button', { name: 'Team Chat' }));
			await expectLines(canvasElement, 0, 1);
		});
	}}
>
	<TeamChat {...rooms} chat={waitingChat} />
</Story>

<Story
	name="What waits for you behind an agent’s conversation"
	beforeEach={() => {
		waitingFor = { question: true, failure: true };
		paneAsks = undefined;
	}}
	asChild
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(1400);
			const activity = canvas.getByRole('link', { name: 'View activity →' });
			await user.click(activity);
			// Grace's own conversation says that the turn failed. The question is Linus's.
			const grace = canvas.getByRole('dialog', { name: 'Grace conversation' });
			let lines = await expectLines(canvasElement, 1, 0);
			await expect(grace).toContainElement(lines.questions[0] as HTMLElement);
			await user.keyboard('{Escape}');
			await expect(activity).toHaveFocus();
			await expectLines(canvasElement, 0, 1);

			// Linus's conversation has the question, but not Grace's failure.
			paneAsks = 'Linus';
			await user.click((await openPalette()).getByRole('option', { name: /^Linus / }));
			const linus = await canvas.findByRole('dialog', { name: 'Linus conversation' });
			lines = await expectLines(canvasElement, 0, 1);
			await expect(linus).toContainElement(lines.failures[0] as HTMLElement);
		});
	}}
>
	<TeamChat
		{...rooms}
		chat={waitingChat}
		agentPane={parallelPane}
		agentAsks={(session) => session === paneAsks}
	/>
</Story>

<Story
	name="Two questions, one behind an agent’s conversation"
	beforeEach={() => {
		waitingFor = { question: true, failure: false };
		paneAsks = 'Linus';
	}}
	asChild
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(1400);
			await user.click((await openPalette()).getByRole('option', { name: /^Linus / }));
			await canvas.findByRole('dialog', { name: 'Linus conversation' });
			// The link leads to the question that is not on screen, though the other came first.
			const [link] = (await expectLines(canvasElement, 1, 0)).questions;
			await expect(link).toHaveAttribute('href', '/workspaces/Ada?question=12');
			questionsChat!.revealQuestion(12);
			const log = within(await canvas.findByRole('log'));
			const answer = within((await log.findByText('Ship on Friday?')).closest('article')!);
			await waitFor(() => expect(answer.getByRole('textbox')).toHaveFocus());
		});
	}}
>
	<TeamChat
		bind:this={questionsChat}
		{...rooms}
		chat={{
			...waitingChat,
			questions: [
				...waitingChat.questions!,
				{
					seq: 12,
					author: 'Grace',
					workspaceId: 'Grace',
					at,
					request: {
						kind: 'question',
						id: 'choice',
						at,
						open: true,
						answers: null,
						questions: [{ question: 'Ship on Friday?', options: [], multiSelect: false }]
					}
				}
			]
		}}
		agentPane={parallelPane}
		agentAsks={(session) => session === paneAsks}
	/>
</Story>

<Story
	name="Failed assignment after another one"
	beforeEach={() => {
		waitingFor = { question: false, failure: true };
	}}
	asChild
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(1400);
			const thread = () => within(canvas.getByRole('dialog', { name: 'Grace thread' }));
			const activity = canvas.getByRole('link', { name: 'View activity →' });
			await user.click(activity);
			await waitFor(() => expect(thread().getByText('Checking the room list.')).toBeVisible());
			await expectLines(canvasElement, 0, 1);
			// It leads here already.
			await expect(thread().queryByRole('link', { name: 'View activity →' })).toBeNull();
			await user.keyboard('{Escape}');
			await waitFor(() => expect(activity).toHaveFocus());

			// From an earlier assignment, it still leads to the one that failed.
			const [earlier] = canvas.getAllByRole('button', { name: /Open thread for Grace/ });
			await user.click(earlier);
			await waitFor(() => expect(thread().getByText('Only admins can.')).toBeVisible());
			await user.click(thread().getByRole('link', { name: 'View activity →' }));
			await waitFor(() => expect(thread().getByText('Checking the room list.')).toBeVisible());
			await user.keyboard('{Escape}');
			await waitFor(() => expect(earlier).toHaveFocus());
		});
	}}
>
	<TeamChat
		{...rooms}
		chat={{
			...waitingChat,
			posts: [
				{ seq: 3, at, author: 'Ada', mentions: ['Grace'], text: 'Check who can invite guests.' },
				{ seq: 10, at, author: 'Ada', mentions: ['Grace'], text: 'Check the room list.' }
			],
			threads: [
				{ post: 3, input: 4, session: 'Grace', tools: 0, updates: 1, subagents: 0, took: 5000 },
				{
					post: 10,
					input: 11,
					session: 'Grace',
					tools: 0,
					updates: 1,
					subagents: 0,
					took: 5000,
					outcome: 'failed'
				}
			]
		}}
		watchThread={(key) => ({
			current: {
				id: key()!,
				aides: [],
				transcript: [
					{ kind: 'user', teamInput: 4, at, text: 'Check who can invite guests.' },
					{ kind: 'text', at, text: 'Only admins can.' },
					{ kind: 'turn', at },
					{ kind: 'user', teamInput: 11, at, text: 'Check the room list.' },
					{ kind: 'text', at, text: 'Checking the room list.' }
				]
			}
		})}
	/>
</Story>

<Story
	name="Question from an earlier assignment"
	beforeEach={() => {
		waitingFor = { question: true, failure: false };
	}}
	asChild
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(1400);
			const log = within(canvas.getByRole('log'));
			const threads = () => log.findAllByRole('button', { name: /Open thread for Linus/ });
			// The question stays open though Linus got another assignment meanwhile.
			await user.click((await threads())[0]);
			const thread = () => canvas.getByRole('dialog', { name: 'Linus thread' });
			await expect(await within(thread()).findByText('Who can invite guests?')).toBeVisible();
			await expectLines(canvasElement, 0, 0);
			await user.keyboard('{Escape}');

			await user.click((await threads())[1]);
			await expect(await within(thread()).findByText('Reading the room list.')).toBeVisible();
			const lines = await expectLines(canvasElement, 1, 0);
			await expect(thread()).toContainElement(lines.questions[0] as HTMLElement);
		});
	}}
>
	<TeamChat
		{...rooms}
		chat={{
			...rooms.chat,
			questions: waitingChat.questions,
			posts: [
				{ seq: 3, at, author: 'Ada', mentions: ['Linus'], text: 'Check who can invite guests.' },
				{ seq: 10, at, author: 'Ada', mentions: ['Linus'], text: 'Check the room list.' }
			],
			threads: [
				{ post: 3, input: 4, session: 'Linus', tools: 0, updates: 0, subagents: 0, took: 5000 },
				{ post: 10, input: 11, session: 'Linus', tools: 0, updates: 1, subagents: 0 }
			]
		}}
		watchThread={(key) => ({
			current: {
				id: key()!,
				aides: [],
				transcript: [
					{ kind: 'user', teamInput: 4, at, text: 'Check who can invite guests.' },
					waitingChat.questions![0].request,
					{ kind: 'user', teamInput: 11, at, text: 'Check the room list.' },
					{ kind: 'text', at, text: 'Reading the room list.' }
				]
			}
		})}
	/>
</Story>

<Story
	name="Diff out of view in the sidebar"
	args={rooms}
	beforeEach={() => {
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: singleGroup(['chat'], { id: 'main' }),
				side: { ...singleGroup(['outline', 'diff'], { id: 'side' }), active: 'diff' },
				review: { worktree: 'Grace', branch: 'feat/room-permissions' },
				diff: { path: 'src/permissions.ts' }
			})
		);
	}}
	play={async ({ canvas, canvasElement }) => {
		const user = userEvent.setup();
		const to = (name: string) => canvas.findByRole('button', { name: '@' + name });
		const reference = () => canvas.queryByTitle('Remove from message');
		const toggleSide = () =>
			fireEvent.keyDown(window, {
				key: 'b',
				code: 'KeyB',
				altKey: true,
				[navigator.platform.includes('Mac') ? 'metaKey' : 'ctrlKey']: true
			});
		await atWidth(async (resize) => {
			await resize(1400);
			await expect(await to('Grace')).toBeVisible();
			await expect(reference()).toHaveTextContent('Grace');

			// Nothing is suggested from a diff that a collapsed sidebar or a narrow window hides.
			await toggleSide();
			await expect(await to('Ada')).toBeVisible();
			await expect(reference()).toBeNull();
			await toggleSide();
			await expect(await to('Grace')).toBeVisible();
			await resize(760);
			await expect(await to('Ada')).toBeVisible();
			await expect(reference()).toBeNull();
			const editor = canvas.getByRole('combobox', { name: 'Message' });
			await user.type(editor, 'Plan the next step');
			await expect(await to('Ada')).toBeVisible();

			// The diff itself still takes comments while it hides the chat.
			await toggleSide();
			await startComment(canvasElement, user, 3);
			await user.type(await canvas.findByRole('textbox', { name: 'Comment' }), 'Which admins?');
			await user.click(canvas.getByRole('button', { name: 'Add comment' }));
			await expect(await canvas.findByText('Which admins?')).toBeVisible();
			await user.click(canvas.getByRole('button', { name: 'Send feedback' }));
			await waitFor(() => expect(editor).toHaveFocus());
			await expect(canvas.getByRole('button', { name: /Recipient for Local/ })).toHaveTextContent(
				'@Grace'
			);
		});
	}}
/>

<Story
	name="Image arrives while a diff is in front"
	args={rooms}
	beforeEach={() => {
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: singleGroup(['chat', 'diff']),
				review: { worktree: 'Grace', branch: 'feat/room-permissions' },
				diff: { path: 'src/permissions.ts' }
			})
		);
		const original = window.fetch;
		window.fetch = (input, init) =>
			input === '/images'
				? new Promise((done) => (finishUpload = () => done(Response.json({ id: 'image-1' }))))
				: original(input, init);
		return () => {
			window.fetch = original;
		};
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		send.mockClear();
		const chat = canvas.getByRole('tab', { name: 'Team Chat' });
		const diff = canvas.getByRole('tab', { name: 'permissions.ts' });
		const clipboard = new DataTransfer();
		clipboard.items.add(new File(['png'], 'screen.png', { type: 'image/png' }));
		canvas
			.getByRole('combobox', { name: 'Message' })
			.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true })
			);
		await expect(await canvas.findByText('Adding images…')).toBeVisible();
		await waitFor(() => expect(finishUpload).toBeDefined());
		await user.click(diff);
		finishUpload!();
		await waitFor(() =>
			expect(sessionStorage.getItem('geordi:draft:team:Ada')).toContain('image-1')
		);
		await user.click(chat);
		await expect(canvas.getByRole('img', { name: 'Attached image 1' })).toBeInTheDocument();
		await expect(canvas.getByRole('button', { name: '@Ada' })).toBeVisible();
		await expect(canvas.queryByTitle('Remove from message')).toBeNull();
		await user.click(canvas.getByRole('button', { name: 'Send' }));
		await expect(send).toHaveBeenCalledWith('', [], { images: ['image-1'] });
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
		const drag = (name: string, to: HTMLElement, x: number, y: number) =>
			dragTab(main.getByRole('tab', { name }), to, x, y);

		await userEvent.type(editor(), 'Check permissions');
		const { title, row } = await showOutline(canvas);
		await userEvent.click(title('Grace · rooms'));
		const tree = row('Grace · rooms');
		await userEvent.click(tree.getByRole('button', { name: /^Changes/ }));
		await userEvent.click(await tree.findByTitle('Modified: src/permissions.ts'));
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
	name="Look at a file of a worktree"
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
		const { title, row } = await showOutline(canvas);
		await userEvent.click(title('Grace · rooms'));
		const tree = row('Grace · rooms');
		await userEvent.click(tree.getByRole('button', { name: /^Changes/ }));
		await userEvent.click(await tree.findByTitle('Modified: src/permissions.ts'));
		await waitFor(() =>
			expect(canvas.getByRole('tabpanel', { name: /permissions.ts/ })).toBeVisible()
		);
		await expect(canvas.queryByRole('tab', { name: 'Grace · rooms' })).toBeNull();
		await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
		await expect(canvas.getByRole('tabpanel', { name: 'Team Chat' })).toBeVisible();
		await showOutline(canvas);
		await expect(tree.getByTitle('Modified: src/permissions.ts')).toBeVisible();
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
	name="Concurrent scratchpad edits"
	asChild
	beforeEach={() => {
		notes = 'Review the invite flow.';
		saveNotes.mockClear();
	}}
	play={async ({ canvas, userEvent }) => {
		const pad = () => canvas.findByRole('textbox', { name: 'Scratchpad' });
		const editor = await pad();
		await userEvent.click(editor);
		window
			.getSelection()
			?.collapse(editor.lastElementChild!, editor.lastElementChild!.childNodes.length);
		await userEvent.keyboard('{Enter}Check the email preview.');
		notes = 'Review the invite flow.\n\nTest expired invitations.';
		const warning = await canvas.findByRole('alert');
		expect(warning).toHaveTextContent('Test expired invitations.');
		expect(editor).toHaveTextContent('Check the email preview.');
		await new Promise((resolve) => setTimeout(resolve, 900));
		expect(saveNotes).not.toHaveBeenCalled();
		await userEvent.click(
			within(canvas.getByRole('region', { name: 'Scratchpad' })).getByRole('button', {
				name: 'Close'
			})
		);
		await userEvent.click(await canvas.findByRole('button', { name: 'Open scratchpad' }));
		expect(await pad()).toHaveTextContent('Check the email preview.');
		expect(await canvas.findByRole('alert')).toHaveTextContent('Test expired invitations.');
		expect(saveNotes).not.toHaveBeenCalled();
	}}
>
	<TeamChat {...rooms} scratchpad={{ text: notes, save: saveNotes }} />
</Story>

<Story
	name="Scratchpad changed before the watcher caught up"
	args={{
		...rooms,
		scratchpad: {
			text: 'Initial notes',
			save: fn(async (_value: string, expected: string | null) =>
				expected === 'Initial notes' ? { conflict: 'New notes' } : null
			)
		}
	}}
	play={async ({ canvas, userEvent, args }) => {
		const editor = await canvas.findByRole('textbox', { name: 'Scratchpad' });
		await userEvent.click(editor);
		window
			.getSelection()
			?.collapse(editor.lastElementChild!, editor.lastElementChild!.childNodes.length);
		await userEvent.keyboard(' updated');
		const warning = await canvas.findByRole('alert', {}, { timeout: 3000 });
		expect(warning).toHaveTextContent('New notes');
		expect(editor).toHaveTextContent('updated');
		await userEvent.click(within(warning).getByRole('button', { name: 'Replace file' }));
		await waitFor(() =>
			expect(args.scratchpad!.save).toHaveBeenLastCalledWith(
				expect.stringContaining('updated'),
				'New notes'
			)
		);
		expect(canvas.queryByRole('alert')).toBeNull();
	}}
/>

<Story
	name="Team scratchpad"
	asChild
	beforeEach={() => {
		notes = null;
	}}
	play={async ({ canvas, userEvent }) => {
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

		// It can join the chat in the main area, and dock below the Outline in the sidebar: side by
		// side, on a wide screen.
		await import('vitest/browser')
			.then(({ page }) => page.viewport(1400, 900))
			.catch(() => undefined);
		if (window.innerWidth < 800) return;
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
		// The Outline stays where it is.
		await drag(
			canvas.getByRole('tab', { name: 'Outline' }),
			main.getByRole('tabpanel', { name: 'Scratchpad' }),
			0.5
		);
		await expect(main.queryByRole('tab', { name: 'Outline' })).toBeNull();
		await drag(
			main.getByRole('tab', { name: 'Scratchpad' }),
			canvas.getByRole('tabpanel', { name: 'Outline' }),
			0.95
		);
		await waitFor(() => expect(main.queryByRole('tab', { name: 'Scratchpad' })).toBeNull());
		await expect(
			canvas.getByRole('tabpanel', { name: 'Scratchpad' }).getBoundingClientRect().top
		).toBeGreaterThan(
			canvas.getByRole('tabpanel', { name: 'Outline' }).getBoundingClientRect().top
		);
		await expect(canvas.getByRole('tabpanel', { name: 'Outline' })).toBeVisible();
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
			openFile: async () => {},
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
		const row = () => canvas.getByRole('button', { name: /Scoped role assignments/ });
		linkedSearch = '?work=4042';
		await tick();
		// A link to a pull request asks how it stands: it opens the checks.
		await waitFor(() => expect(canvas.getByText('Checks').closest('button')).toHaveFocus());
		await expect(row()).toHaveAttribute('aria-expanded', 'true');
		await expect(canvas.queryByRole('tab', { name: /#4042/ })).toBeNull();
		await userEvent.click(editor);
		await expect(canvas.getByText('Checks').closest('button')).not.toHaveFocus();
		linkedRequest++;
		await waitFor(() => expect(canvas.getByText('Checks').closest('button')).toHaveFocus());
		linkedSearch = '?work=all';
		await tick();
		await expect(canvas.getByRole('tab', { name: 'Outline', selected: true })).toBeVisible();
		await expect(editor).toHaveTextContent('Keep this draft');
		await userEvent.clear(editor);
	}}
>
	<TeamChat {...parallel} workSearch={linkedSearch} workRequest={linkedRequest} />
</Story>

<Story
	name="Inline pull request links"
	args={{
		...review,
		scratchpad: { text: null, save: saveNotes },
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
		const row = (name: RegExp) => canvas.findByRole('button', { name });
		const opened = await row(/Optional private room names/);
		await waitFor(() => expect(opened).toHaveFocus());
		await expect(opened).toHaveAttribute('aria-expanded', 'true');
		// Also when its section is folded and another tab is in front.
		await userEvent.click(canvas.getByRole('button', { name: 'Work' }));
		await userEvent.click(canvas.getByRole('button', { name: 'Open scratchpad' }));
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: 'Scratchpad', selected: true })).toBeVisible()
		);
		const back = canvas.queryByRole('button', { name: 'Team Chat' });
		if (back) await userEvent.click(back);
		const second = (
			await within(canvas.getByRole('log')).findAllByRole('link', { name: '#4042' })
		)[1];
		await waitFor(() => expect(getComputedStyle(second).pointerEvents).not.toBe('none'));
		await userEvent.click(second);
		await expect(canvas.queryByRole('tab', { name: /#4042/ })).toBeNull();
		const other = await row(/Scoped role assignments/);
		await waitFor(() => expect(other).toHaveFocus());
		await expect(other).toHaveAttribute('aria-expanded', 'true');
	}}
/>

<Story
	name="Assignment waiting for a free agent"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			posts: [
				{
					seq: 3,
					author: 'Ada',
					text: 'Review the private room checks for the API.',
					summary: 'Review the private room checks',
					mentions: ['Linus', 'Grace'],
					at
				}
			],
			handoffs: [],
			threads: [{ post: 3, input: 4, session: 'Linus', tools: 1, updates: 1, subagents: 0 }],
			waiting: [{ post: 3, session: 'Grace', index: 0, text: 'Review the checks', images: [] }]
		},
		transcript: [
			{ kind: 'user', teamSeq: 1, at, text: 'Can we support private rooms without a name?' },
			{ kind: 'text', teamSeq: 2, at, text: 'Linus and Grace can review the checks.' }
		],
		threadActions: {
			send: sendThread,
			stop: stopSession,
			remove: withdraw,
			files: async () => [],
			paths: async () => []
		}
	}}
	play={async ({ canvas }) => {
		const log = within(canvas.getByRole('log'));
		const row = await log.findByRole('button', { name: /Grace.*Waiting for a free agent/ });
		await expect(row).toBeVisible();
		await expect(log.getByRole('button', { name: /Linus.*Working/ })).toBeVisible();
		await userEvent.click(log.getByRole('button', { name: "Don't send this" }));
		await expect(withdraw).toHaveBeenCalledWith({
			workspaceId: 'Grace',
			index: 0,
			text: 'Review the checks',
			images: []
		});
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
				status: 'idle' as const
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
		await waitFor(() =>
			expect(canvas.getByRole('button', { name: /Scoped role assignments/ })).toHaveFocus()
		);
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
		const name = new RegExp(withRelease.title);
		const { title, row } = await showOutline(canvas);
		await userEvent.click(title(name));
		const card = row(name);
		await expect(card.getByRole('button', { name: 'Merge PR' })).toBeVisible();
		await expect(card.queryByText('Other checks')).toBeNull();
		await expect(card.queryByText('Checks')).toBeNull();
		await userEvent.click(card.getByText('Commit checks'));
		const list = within(card.getByRole('list'));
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
		const name = new RegExp(withRelease.title);
		const { title, row } = await showOutline(canvas);
		await userEvent.click(title(name));
		const pull = row(name);
		const checks = pull.getByText('Checks').closest('button')!;
		const other = pull.getByText('Other checks').closest('button')!;
		// Titles start in one column. A ring follows its own, whole, before the results.
		const box = (el: Element) => el.getBoundingClientRect();
		const column = box(pull.getByText('Description')).left;
		for (const name of ['Checks', 'Other checks']) {
			const title = pull.getByText(name);
			const ring = within(title.closest('button')!).getByRole('img');
			await expect(box(title).left).toBe(column);
			await expect(box(ring).left).toBeGreaterThan(box(title).right);
			await expect(box(ring).width).toBe(16);
		}
		await expect(checks).toHaveTextContent('2 passed');
		await expect(checks).not.toHaveTextContent('failed');
		await expect(other).toHaveTextContent('1 failed');
		await userEvent.click(other);
		await expect(pull.getByRole('link', { name: /Sign desktop app/ })).toHaveAttribute(
			'href',
			'https://example.test/sign'
		);
		await expect(pull.getAllByRole('listitem')).toHaveLength(2);
		await expect(checks).toHaveAttribute('aria-expanded', 'false');
		await userEvent.click(checks);
		await expect(pull.getAllByRole('listitem')).toHaveLength(5);
	}}
/>

<Story
	name="Skipped pull request action"
	args={{
		...review,
		chat: {
			...review.chat,
			posts: [
				...review.chat.posts,
				{
					seq: 5,
					at,
					author: null,
					text: 'The checks on pull request #4050 are failing. Find out which and why, fix the cause, then commit and push.',
					mentions: ['Linus'],
					reference: { pull: '4050', worktreeId: 'Linus' },
					skipped: true
				}
			]
		}
	}}
	play={async ({ canvas }) => {
		await waitFor(() => expect(canvas.getByText(/Skipped · This action/)).toBeVisible());
	}}
/>

<Story
	name="Queued pull request action"
	args={{
		...review,
		chat: {
			...review.chat,
			members: review.chat.members.map((m) => (m.id === 'Grace' ? { ...m, status: 'running' } : m)),
			posts: [
				...review.chat.posts,
				{
					seq: 5,
					at,
					author: null,
					text: 'The checks on pull request #4042 are failing. Find out which and why, fix the cause, then commit and push.',
					mentions: ['Grace'],
					reference: { pull: '4042', worktreeId: 'Grace' }
				}
			]
		},
		watchPullActions: (key) => {
			const controls = pullControls(review.chat, key);
			return {
				...controls,
				get current() {
					const current = controls.current;
					if (!current || current.id !== 'Grace') return current;
					return { ...current, pending: ['fix-checks' as const], queued: ['fix-checks' as const] };
				}
			};
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const { title, row } = await showOutline(canvas);
		const name = /Scoped role assignments/;
		const queued = () => row(name).getByRole('button', { name: 'Fix errors queued' });
		await expect(queued()).toBeDisabled();
		await expect(queued()).not.toHaveAttribute('aria-busy', 'true');
		await userEvent.click(title(name));
		await expect(queued()).toBeDisabled();
		await userEvent.click(title(name));
	}}
/>

<Story
	name="Pull request actions"
	args={review}
	play={async ({ canvas, userEvent }) => {
		run.mockClear();
		const { title, row } = await showOutline(canvas);
		const blocked = row(/Scoped role assignments/);
		await userEvent.click(blocked.getByRole('button', { name: 'Fix errors' }));
		await expect(run).toHaveBeenCalledWith('Grace', expect.objectContaining({ id: 'fix-checks' }));
		// Secondary actions are available before expanding the row.
		await expect(blocked.getByRole('button', { name: 'Address review' })).toBeVisible();
		await expect(title(/Scoped role assignments/)).toHaveAttribute('aria-expanded', 'false');
		// Its description is loaded and shown on request, beside the way to its page.
		await userEvent.click(title(/Scoped role assignments/));
		await userEvent.click(blocked.getByRole('button', { name: 'Address review' }));
		await expect(run).toHaveBeenCalledWith(
			'Grace',
			expect.objectContaining({ id: 'address-review' })
		);
		await expect(blocked.queryByText('Roles now apply to a single room.')).toBeNull();
		await expect(blocked.getByRole('link', { name: 'Open #4042 in repository' })).toHaveAttribute(
			'href',
			'/repos/chatto/pulls/4042'
		);
		await userEvent.click(blocked.getByRole('button', { name: 'Description' }));
		await expect(blocked.getByText('Roles now apply to a single room.')).toBeVisible();
		await userEvent.click(
			row(/Optional private room names/).getByRole('button', { name: 'Merge PR' })
		);
		await expect(run).toHaveBeenCalledWith(
			'Linus',
			expect.objectContaining({ id: 'merge-pull', pullNumber: '4050' })
		);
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
		const { outline } = await showOutline(canvas);
		await expect(outline.getByRole('button', { name: /Scoped role assignments/ })).toBeVisible();
		await expect(outline.queryByRole('group', { name: 'Next steps' })).toBeNull();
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
		const { title, row } = await showOutline(canvas);
		const name = 'Chatto Docs / docs/private-rooms';
		await userEvent.click(title(name));
		await expect(row(name).queryByText(/0 files/)).toBeNull();
		await userEvent.click(row(name).getByRole('link', { name: 'chatto-docs' }));
		const pane = within(await canvas.findByRole('dialog', { name: 'chatto-docs thread' }));
		await expect(pane.getByText('I found the room settings guide.')).toBeVisible();
		await userEvent.click(pane.getByRole('link', { name: '#4050' }));
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(canvas.queryByRole('tab', { name: /#4050/ })).toBeNull();
		await waitFor(() => expect(title(/Optional private room names/)).toHaveFocus());
		if (narrow()) await userEvent.click(canvas.getByRole('button', { name: 'Team Chat' }));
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
					description: undefined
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
		const { title, row } = await showOutline(canvas);
		const name = /Show private rooms/;
		await userEvent.click(client);
		await waitFor(() => expect(title(name)).toHaveFocus());
		await expect(title(/Optional private room names/)).toHaveAttribute('aria-expanded', 'false');
		await userEvent.click(row(name).getByRole('button', { name: 'Description' }));
		await expect(row(name).getByText('Update the client room picker.')).toBeVisible();
		await expect(row(name).getByRole('link', { name: 'Open #4050 in repository' })).toHaveAttribute(
			'href',
			'/repos/client/pulls/4050'
		);
		await userEvent.click(row(name).getByRole('button', { name: 'Review changes' }));
		await splitDiff(canvas);
		await expect(canvas.getByTitle('Remove from message')).toHaveTextContent('client#4050');
		await expect(canvas.getByRole('button', { name: '@Linus' })).toBeVisible();
	}}
/>

<Story
	name="Before the first diff"
	asChild
	play={async ({ canvas, userEvent }) => {
		const { outline, title } = await showOutline(canvas);
		// A worktree is there from the start, with who works in it, before anything changed.
		await expect(title('rooms')).toHaveAccessibleDescription('Reviewer (working), Coordinator');
		await userEvent.click(title('rooms'));
		const trees = within(outline.getByRole('region', { name: 'Work' }));
		await expect(trees.getByRole('link', { name: 'Reviewer (working)' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?agent=Grace'
		);
		await expect(trees.queryByRole('button', { name: /^Changes/ })).toBeNull();
		await expect(canvas.queryByRole('button', { name: 'Review changes' })).toBeNull();
		research.work = [
			{ ...rooms.chat.work[0], id: 'Ada', title: 'Check the room picker', branch: 'rooms' }
		];
		await tick();
		await expect(trees.getByRole('link', { name: 'Review changes' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?changes=Ada'
		);
		await userEvent.click(trees.getByRole('button', { name: /^Changes/ }));
		await expect(await trees.findByTitle('Modified: src/permissions.ts')).toBeVisible();
		research.work[0].pull = '4050';
		research.pulls = [{ ...rooms.chat.pulls[0], worktreeId: 'Ada', recipientId: 'Grace' }];
		await tick();
		// Its pull request takes over the row, which stays as open as it was.
		const pull = () => title(/Optional private room names/);
		const file = trees.getByTitle('Modified: src/permissions.ts');
		await expect(pull()).toHaveAttribute('aria-expanded', 'true');
		await expect(file).toBeVisible();
		await expect(outline.queryByRole('button', { name: 'rooms' })).toBeNull();
		research.pulls[0].state = 'merged';
		research.work = [];
		await tick();
		await expect(pull()).toHaveAttribute('aria-expanded', 'true');
		await expect(outline.queryByRole('button', { name: 'Done' })).toBeNull();
		research.pulls = [];
		await tick();
		await expect(title('rooms')).toHaveAttribute('aria-expanded', 'true');
		await expect(trees.queryByRole('button', { name: /^Changes/ })).toBeNull();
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
	name="Dismiss finished pull requests"
	asChild
	beforeEach={() => {
		dismissed = [];
	}}
	play={async ({ canvas, userEvent }) => {
		const { outline, title } = await showOutline(canvas);
		// One whose worktree is still on its branch is not done.
		await unfoldDone(outline);
		for (const number of ['4051', '4049']) {
			const row = outline.getByText('#' + number).closest<HTMLElement>('.item')!;
			await userEvent.click(await within(row).findByRole('button', { name: 'Dismiss' }));
			await expect(row).not.toBeInTheDocument();
		}
		await expect(outline.queryByRole('button', { name: 'Done' })).toBeNull();
		for (const name of [/Optional private room names/, /Scoped role assignments/])
			await userEvent.click(title(name));
		await expect(outline.queryByRole('button', { name: 'Dismiss' })).toBeNull();
		await expect(outline.getAllByRole('button', { name: 'Continue' })).toHaveLength(2);
		await expect(outline.getAllByRole('button', { name: 'Archive' })).toHaveLength(2);
	}}
>
	<TeamChat
		{...rooms}
		{execution}
		chat={{
			...reportedRooms,
			archivedPulls: dismissed,
			pulls: reportedRooms.pulls.map((p) =>
				dismissed.includes(p.number) ? { ...p, archived: true as const } : p
			)
		}}
		dismissPull={async (pull) => {
			dismissed.push(pull.number);
		}}
		continuePull={fn(async () => {})}
		archiveTree={fn(async () => {})}
	/>
</Story>
<Story
	name="Outline done pull requests"
	asChild
	beforeEach={() => {
		liveChat = {
			...finishedRooms,
			pulls: [{ ...rooms.chat.pulls[0], worktreeId: 'Linus' }, ...finishedRooms.pulls.slice(1)],
			pullDetails: { ...finishedRooms.pullDetails, '4050': ready }
		};
	}}
	play={async ({ canvas, userEvent }) => {
		const { outline, title } = await showOutline(canvas);
		const section = title('Work');
		const done = () => title('Done');
		const open = () => title(/Optional private room names/);
		await expect(done()).toHaveAttribute('aria-expanded', 'false');
		await expect(done()).toHaveTextContent(/^Done 1$/);
		// The three worktrees, two of them with a pull request, and Done.
		await userEvent.click(section);
		await expect(section).toHaveTextContent(/^Work 4$/);
		await userEvent.click(section);

		// Merged while its row is unfolded and in focus, it stays, for its worktree is there.
		await userEvent.click(open());
		const row = open();
		liveChat = finishedRooms;
		await tick();
		await expect(open()).toBe(row);
		await expect(row).toHaveFocus();
		await expect(row).toHaveAttribute('aria-expanded', 'true');
		await expect(done()).toHaveTextContent(/^Done 1$/);

		// Once the worktree goes on to other work, its row is about that.
		liveChat = {
			...finishedRooms,
			pulls: finishedRooms.pulls.map((p) =>
				p.number === '4050' ? { ...p, worktreeId: undefined } : p
			)
		};
		await tick();
		await expect(outline.queryByRole('button', { name: /Optional private/ })).toBeNull();
		await expect(title('Linus · rooms')).toBeVisible();
		await expect(done()).toHaveTextContent(/^Done 2$/);
		await userEvent.click(done());
		await expect(open()).toHaveAttribute('aria-expanded', 'false');
	}}
>
	<TeamChat {...rooms} {execution} chat={liveChat} dismissPull={async () => {}} />
</Story>
<Story
	name="Outline finished actions"
	args={{
		...rooms,
		execution,
		chat: finishedRooms,
		dismissPull: fn(async () => {}),
		archiveTree: fn(async () => {}),
		continuePull: fn(async () => {})
	}}
	play={async ({ args, canvas, userEvent }) => {
		const { outline, title, row } = await showOutline(canvas);
		const open = [/Optional private room names/, /Scoped role assignments/];
		// The primary action stays last in both states.
		const names = (name: RegExp) =>
			within(row(name).getByRole('group', { name: 'Next steps' }))
				.getAllByRole('button')
				.map((button) => button.getAttribute('aria-label'));
		const folded = open.map(names);
		await expect(folded).toEqual([
			['Continue', 'Archive'],
			['Archive', 'Continue']
		]);
		await unfoldDone(outline);
		await userEvent.click(await outline.findByRole('button', { name: 'Dismiss' }));
		await expect(args.dismissPull).toHaveBeenCalledWith(args.chat.pulls[2]);
		await expect(args.archiveTree).not.toHaveBeenCalled();
		for (const name of open) await userEvent.click(title(name));
		await expect(open.map(names)).toEqual(folded);
		await expect(row(open[0]).getByRole('button', { name: 'Continue' })).toBeDisabled();
		await userEvent.click(row(open[1]).getByRole('button', { name: 'Continue' }));
		await expect(args.continuePull).toHaveBeenCalledWith({
			worktreeId: 'Grace',
			pullNumber: '4042',
			branch: 'feat/room-permissions',
			repoId: undefined
		});
		await userEvent.click(row(open[1]).getByRole('button', { name: 'Archive' }));
		await expect(args.archiveTree).toHaveBeenCalledWith('Grace');
	}}
/>
<Story
	name="Continue on a new branch"
	args={{
		...rooms,
		execution,
		chat: finishedRooms,
		dismissPull: fn(async () => {}),
		continuePull: fn(async () => {
			throw new Error('Local changes conflict with the new branch.');
		})
	}}
	play={async ({ args, canvas, userEvent }) => {
		const { row, outline } = await showOutline(canvas);
		await expect(
			await row(/Optional private room names/).findByRole('button', { name: 'Continue' })
		).toBeDisabled();
		await unfoldDone(outline);
		await expect(
			row(/Update release notes/).queryByRole('button', { name: 'Continue' })
		).toBeNull();
		await userEvent.click(row(/Scoped role assignments/).getByRole('button', { name: 'Continue' }));
		await expect(args.continuePull).toHaveBeenCalledWith({
			worktreeId: 'Grace',
			pullNumber: '4042',
			branch: 'feat/room-permissions',
			repoId: undefined
		});
		await expect(
			await outline.findByText('Local changes conflict with the new branch.')
		).toBeVisible();
		await expect(args.dismissPull).not.toHaveBeenCalled();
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
				lastTurn: 'completed'
			})),
			work: [],
			pulls: [{ ...rooms.chat.pulls[0], state: 'merged', checks: undefined, worktreeId: 'Ada' }],
			pullDetails: { '4050': { ...ready, state: 'merged' } }
		},
		dismissPull: fn(async () => {}),
		archiveTree: fn(async () => {})
	}}
	play={async ({ canvas }) => {
		const { outline, title, row } = await showOutline(canvas);
		const tree = row(/Optional private room names/);
		await expect(await tree.findByRole('button', { name: 'Continue' })).toBeDisabled();
		// The lead's own worktree stays: archiving it would end the team.
		await expect(tree.queryByRole('button', { name: 'Archive' })).toBeNull();
		await expect(title(/Optional private room names/)).toHaveAccessibleDescription(
			'Ada (working), Linus'
		);
		// Nor is it done, or put away, while the worktree is on its branch.
		await expect(outline.queryByRole('button', { name: 'Done' })).toBeNull();
		await expect(tree.queryByRole('button', { name: 'Dismiss' })).toBeNull();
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
				...(i === 0 && { interrupted: true as const })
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
		const { title, row } = await showOutline(canvas);
		const card = row('Grace · rooms');
		await userEvent.click(title('Grace · rooms'));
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
				})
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
	name="Finished rows to put away"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			// A lead, a teammate's worktree with nothing left in it, and finished PRs
			// whose branches no worktree is on.
			members: [
				{ ...members[0], status: 'idle', lastTurn: 'completed' },
				{ ...members[2], lastTurn: 'completed', branch: 'feat/room-permissions' }
			],
			work: [],
			pulls: [
				{ number: '4081', state: 'closed', title: 'Room archive' },
				{ number: '4113', state: 'merged', title: 'Private room docs' }
			],
			pullDetails: {}
		},
		dismissPull: fn(() => Promise.resolve()),
		archiveTree: fn(() => Promise.resolve())
	}}
	play={async ({ args, canvas, userEvent }) => {
		const { outline, row } = await showOutline(canvas);
		// The lead's own checkout stays: archiving it would end the team.
		await expect(row('rooms').queryByRole('button', { name: 'Archive' })).toBeNull();
		await userEvent.click(row('feat/room-permissions').getByRole('button', { name: 'Archive' }));
		await expect(args.archiveTree).toHaveBeenCalledWith('Grace');
		await unfoldDone(outline);
		for (const [title, number] of [
			['Room archive', '4081'],
			['Private room docs', '4113']
		]) {
			const pull = row(new RegExp(title));
			await expect(pull.queryByRole('button', { name: 'Archive' })).toBeNull();
			await userEvent.click(pull.getByRole('button', { name: 'Dismiss' }));
			await expect(args.dismissPull).toHaveBeenLastCalledWith(expect.objectContaining({ number }));
		}
	}}
/>

<Story
	name="Rooms in progress"
	play={async ({ canvas }) => {
		run.mockClear();
		const { title, row } = await showOutline(canvas);
		const pull = row(/Optional private room names/);
		await userEvent.click(title(/Optional private room names/));
		const actions = within(pull.getByRole('group', { name: 'Actions' }));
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
		const target = '/workspaces/Ada?agent=permissions-review';
		send.mockClear();
		await user.type(editor, 'Check both changes');
		const { title, row } = await showOutline(canvas);
		const first = /Optional private room names/;
		const second = /Scoped role assignments/;
		await expect(title(first)).toHaveAccessibleDescription(/Developer \(working\)/);
		await expect(title(second)).toHaveAccessibleDescription(
			/Developer \(working\), Reviewer \(working\)/
		);
		// Finishing in one checkout leaves the teammate at work in the other.
		const session = activeTeam[1].sessions![0];
		session.status = 'idle';
		await tick();
		await expect(title(first)).not.toHaveAccessibleDescription(/working/);
		await expect(title(second)).toHaveAccessibleDescription(/Developer \(working\)/);
		session.status = 'running';
		await user.click(title(second));
		const reviewer = row(second).getByRole('link', { name: 'Reviewer (working)' });
		await expect(reviewer).toHaveAttribute('href', target);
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
		if (narrow()) await user.click(canvas.getByRole('button', { name: 'Team Chat' }));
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
		await expect(composer.closest('[data-live]')).toBeNull();
		const { title } = await showOutline(canvas);
		await expect(title(/Scoped role assignments/)).toHaveAccessibleDescription('Reviewer');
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
		// An assignment between agents is only its row: the answer is in the thread.
		await expect(rows[0].children).toHaveLength(1);
		await expect(rows[2].children).toHaveLength(1);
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
		// The same assignment and draft are available from the correct worktree in the Outline.
		const { title, row } = await showOutline(canvas);
		await user.click(title(/Scoped role assignments/));
		const link = row(/Scoped role assignments/).getByRole('link', { name: /^Developer/ });
		await user.click(link);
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
		await expect(link).toHaveFocus();
		if (narrow()) await user.click(canvas.getByRole('button', { name: 'Team Chat' }));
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
							status: 'running'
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
	name="Teammate works on your message"
	args={asked(['Linus'], [{}])}
	play={async ({ canvas }) => {
		const log = within(canvas.getByRole('log'));
		const row = await log.findByRole('button', { name: /Open thread for Developer/ });
		await expect(row).toHaveTextContent('Working');
		await expect(row.closest('article')!.children).toHaveLength(1);
	}}
/>

<Story
	name="Teammate answers your message"
	args={asked(['Linus'], [{ took: 134000, answer: guestsAnswer }])}
	beforeEach={() => {
		pictureRequests.length = 0;
		const seen = (event: Event) => {
			if (event.target instanceof HTMLImageElement) pictureRequests.push(event.target.src);
		};
		// Storybook has no such file, so the page asks for it and fails.
		window.addEventListener('error', seen, true);
		return () => window.removeEventListener('error', seen, true);
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const log = within(canvas.getByRole('log'));
		const row = await log.findByRole('button', { name: /Open thread for Developer/ });
		const answer = log.getByText('Only admins').closest('p')!;
		const article = row.closest('article')!;
		await expect(article).toContainElement(answer);
		// One name and one avatar for both, with the answer below the name.
		await expect(within(article).getAllByText('Developer')).toHaveLength(1);
		await expect(article.querySelectorAll('svg[viewBox="0 0 36 36"]')).toHaveLength(1);
		await expect(answer.getBoundingClientRect().left).toBeCloseTo(
			within(row).getByText('Developer').getBoundingClientRect().left
		);
		await expect(row).toHaveTextContent('feat/room-permissions');
		// It is read where the teammate works, not in the lead's checkout.
		await waitFor(() =>
			expect(pictureRequests).toContainEqual(
				expect.stringMatching(/\/workspaces\/permissions\/picture\?at=12&path=.*invite\.png/)
			)
		);
		row.focus();
		await user.keyboard('{Enter}');
		await expect(await canvas.findByRole('dialog', { name: 'Developer thread' })).toBeVisible();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(row).toHaveFocus());
	}}
/>

<Story
	name="Several teammates answer your message"
	args={asked(
		['Linus', 'Grace'],
		[
			{ took: 134000, answer: guestsAnswer },
			{ session: 'permissions-review', took: 35000, answer: apiAnswer }
		]
	)}
	play={async ({ canvas }) => {
		const log = within(canvas.getByRole('log'));
		const row = async (name: RegExp) =>
			(await log.findByRole('button', { name })).closest('article')!;
		const developer = await row(/Open thread for Developer/);
		const reviewer = await row(/Open thread for Reviewer/);
		await expect(developer).toHaveTextContent('Guests no longer see the button');
		await expect(developer).not.toHaveTextContent('The API agrees');
		await expect(reviewer).toHaveTextContent('The API agrees');
	}}
/>

<Story
	name="Teammate fails on your message"
	args={asked(['Linus'], [{ took: 8000, outcome: 'failed' }])}
	play={async ({ canvas }) => {
		const log = within(canvas.getByRole('log'));
		const row = await log.findByRole('button', { name: /Open thread for Developer/ });
		await expect(row).toHaveTextContent('Failed');
		await expect(row.closest('article')!.children).toHaveLength(1);
	}}
/>

<Story
	name="Follow-up after an answer"
	args={asked(['Linus'], [{ followUps: 1, answer: guestsAnswer }])}
	play={async ({ canvas }) => {
		const log = within(canvas.getByRole('log'));
		const row = await log.findByRole('button', { name: /Open thread for Developer/ });
		await expect(row).toHaveTextContent('Working');
		await expect(log.getByText('Only admins')).toBeVisible();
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
		await expect(ping).toHaveClass('reference-pill', 'tone-accent');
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

		// The palette offers another one, unless the message already invites somebody.
		const palette = async () => {
			const page = await openPalette();
			return page.queryByRole('option', { name: /Add agent…/ });
		};
		await user.click((await palette())!);
		await expect(await canvas.findByText('New agent')).toBeVisible();
		await waitFor(() => expect(editor).toHaveFocus());
		await expect(await palette()).toBeNull();
		await user.keyboard('{Escape}');
		await user.click(canvas.getByRole('button', { name: 'Remove @Alan' }));
		await user.click((await palette())!);
		await waitFor(() => expect(editor).toHaveFocus());

		// A send that fails keeps the invitation, and nothing of the one before is in it.
		send.mockRejectedValueOnce(new Error('Offline'));
		await user.keyboard('Check the docs');
		await user.click(canvas.getByRole('button', { name: 'Send' }));
		await expect(await canvas.findByText(/Could not send/)).toBeVisible();
		await expect(canvas.getByText('New agent')).toBeVisible();
		await expect(await palette()).toBeNull();
		await user.keyboard('{Escape}');
		await user.click(canvas.getByRole('button', { name: 'Send' }));
		await expect(send).toHaveBeenLastCalledWith('@Alan Check the docs', ['new:agent'], {
			invite: expect.objectContaining({ name: 'Alan', preset: undefined })
		});
		await expect(await palette()).not.toBeNull();
		await user.keyboard('{Escape}');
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
			canvas.queryByRole('button', { name: 'Outline' }) ??
			canvas.getByRole('tab', { name: 'Outline' });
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
			'@src/review.ts check [@Developer](/workspaces/Ada?agent=Linus) and [@Reviewer](/workspaces/Ada?agent=Grace)',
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
		await expect(send).toHaveBeenCalledWith(
			'[@Reviewer](/workspaces/Ada?agent=Grace) Check @README.md',
			['Grace'],
			{
				pills: [{ kind: 'file', from: 47, to: 57 }]
			}
		);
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
				// Two checkouts can each have one at the same path.
				{
					owner: 'docs',
					path: '.context/review',
					branch: 'docs/room-rules',
					repoId: 'chatto-docs'
				},
				{
					owner: 'Ada',
					path: '.context/review',
					branch: 'feat/room-permissions',
					pull: '4042'
				}
			]
		}
	}}
	play={async ({ canvas }) => {
		const { outline, title, row } = await showOutline(canvas);
		await expect(outline.getAllByText('Unmanaged')).toHaveLength(1);
		await expect(outline.getByText('chatto-docs / docs/room-rules')).toBeVisible();
		// One on a pull request is in its row, which has nobody here to act for it.
		await userEvent.click(title(/Scoped role assignments/));
		const pull = row(/Scoped role assignments/);
		await expect(pull.getByText('Unmanaged')).toBeVisible();
		await expect(pull.getByText('feat/room-permissions')).toBeVisible();
		await expect(pull.queryByRole('button', { name: 'Fix errors' })).toBeNull();
	}}
/>

<Story
	name="Parallel branches"
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const { title, row } = await showOutline(canvas);
		const inspect = (tree: RegExp, name: string) =>
			row(tree).getByRole('link', { name: new RegExp('^' + name) });
		const open = () => canvas.getByRole('link', { name: 'Expand conversation' });
		const first = /Optional private room names/;
		const second = /Scoped role assignments/;
		await user.click(title(first));
		await user.click(title(second));
		await expect(inspect(second, 'Developer')).toHaveAttribute(
			'href',
			'/workspaces/Ada?agent=permissions'
		);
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
		await showOutline(canvas);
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
		const member = (name: string) => canvas.getByRole('link', { name });
		const editor = main.getByRole('combobox', { name: 'Message' });
		await user.type(editor, 'Keep this draft');
		const { title } = await showOutline(canvas);
		for (const name of ['Ada', 'Linus']) await user.click(title(name + ' · rooms'));
		await expect(main.getAllByRole('tab', { hidden: true })).toHaveLength(1);
		await user.click(member('Linus'));
		const panel = canvas.getByRole('dialog', { name: 'Linus conversation' });
		await waitFor(() => expect(within(panel).getByText('I’ll check with the team.')).toBeVisible());
		await expect(editor.closest('[inert]')).not.toBeNull();
		await expect(within(panel).getByRole('link', { name: 'Expand conversation' })).toHaveAttribute(
			'href',
			'/workspaces/Grace?agent=Linus'
		);
		await showOutline(canvas);
		await expect(member('Linus')).toHaveAttribute('aria-current', 'true');
		await user.click(member('Ada'));
		await expect(canvas.getAllByRole('dialog')).toHaveLength(1);
		await waitFor(() =>
			expect(canvas.getByRole('dialog', { name: 'Ada conversation' })).toBeVisible()
		);
		await user.keyboard('{Escape}');
		await expect(member('Ada')).toHaveFocus();
		if (narrow()) await user.click(canvas.getByRole('button', { name: 'Team Chat' }));
		await expect(editor).toHaveTextContent('Keep this draft');
		await user.click(editor);
		await user.keyboard('{End} @Lin{Tab}{Enter}');
		await expect(send).toHaveBeenCalledWith(
			'Keep this draft [@Linus](/workspaces/Grace?agent=Linus)',
			['Linus']
		);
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
	name="Section icons on Changes"
	args={{
		...rooms,
		chat: remote(rooms.chat),
		loadPull: loadSectionPull,
		sections: [
			{ path: 'tests', title: 'Tests', icon: 'tests/icon.svg' },
			{ path: 'docs', title: 'Docs' },
			{ path: 'legacy', title: 'Legacy', icon: 'legacy/missing.svg' },
			{ path: 'src', title: 'Application', icon: 'src/icon.svg' },
			...packages.map((path) => ({ path, title: path, icon: path + '/icon.svg' }))
		]
	}}
	beforeEach={() => {
		loadSectionPull.mockClear();
		return serveSectionIcons();
	}}
	play={async ({ canvas, userEvent }) => {
		const { outline, title, row } = await showOutline(canvas);
		const pull = /Optional private room names/;
		const tree = 'Grace · rooms';
		const changes = (name: string | RegExp) => row(name).getByRole('button', { name: /^Changes/ });
		const icons = (name: string | RegExp) => changes(name).title;
		// Nothing is looked up for a folded pull request.
		await expect(loadSectionPull).not.toHaveBeenCalled();
		await userEvent.click(title(pull));
		// In the order of the configuration. Docs has no icon, Legacy's can't be shown, and
		// README.md is in no section: none of them leaves a gap.
		await waitFor(() => expect(icons(pull)).toBe('Tests, Application'));
		await expect(changes(pull).querySelectorAll('[data-section-icons] img')).toHaveLength(2);
		await expect(changes(pull)).toHaveAccessibleName('Changes');
		await expect(row(pull).getByText('+3').parentElement).toHaveTextContent('+3 −1');
		await expect(changes(pull)).toHaveAccessibleDescription('Tests, Application');
		await expect(loadSectionPull.mock.calls.every(([{ number }]) => number === '4050')).toBe(true);

		// One section is enough, also for a worktree.
		await userEvent.click(title(tree));
		await waitFor(() => expect(icons(tree)).toBe('Application'));

		// More than fit: the row stays one line, and its title whole.
		const many = /Scoped role assignments/;
		await userEvent.click(title(many));
		await waitFor(() => expect(icons(many)).toBe(packages.join(', ')));
		const button = changes(many);
		await expect(button.getBoundingClientRect().height).toBe(
			changes(pull).getBoundingClientRect().height
		);
		const label = within(button).getByText('Changes');
		await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);

		// However narrow the pane, an icon is there whole or not at all, and still named.
		const pane = outline
			.getByRole('button', { name: 'Todo' })
			.closest<HTMLElement>('[role=tabpanel]')!;
		const shown = () => {
			const strip = button.querySelector('[data-section-icons]')!;
			const { left, right, bottom } = strip.getBoundingClientRect();
			return [...strip.querySelectorAll('img')].flatMap((icon) => {
				const box = icon.getBoundingClientRect();
				return box.top < bottom ? [box.left >= left && box.right <= right] : [];
			});
		};
		const counts: number[] = [];
		for (let width = 260; width <= 400; width += 7) {
			pane.style.width = width + 'px';
			await expect(shown()).not.toContain(false);
			counts.push(shown().length);
		}
		await expect(counts[0]).toBeLessThan(counts.at(-1)!);
		await expect(counts.at(-1)).toBeGreaterThan(1);
		pane.style.width = '260px';
		await expect(icons(many)).toBe(packages.join(', '));
		await expect(button).toHaveAccessibleDescription(packages.join(', '));
		pane.style.width = '';

		// Expanded, the headings show them.
		await userEvent.click(changes(pull));
		await expect(icons(pull)).toBe('');
		await expect(row(pull).getByRole('button', { name: /^Tests/ })).toBeVisible();
		await userEvent.click(changes(pull));
		await expect(icons(pull)).toBe('Tests, Application');
		// Folding it back and forth asks for nothing again.
		await expect(
			loadSectionPull.mock.calls.filter(([{ number }]) => number === '4050')
		).toHaveLength(1);
	}}
/>

<Story
	name="Section icons during live updates"
	asChild
	beforeEach={() => {
		liveChat = remote(reviewChat);
		refreshing = false;
		return serveSectionIcons();
	}}
	play={async ({ canvas, userEvent }) => {
		const { title, row } = await showOutline(canvas);
		const pull = /Optional private room names/;
		await userEvent.click(title(pull));
		const changes = row(pull).getByRole('button', { name: /^Changes/ });
		const revise = async (revision: string) => {
			liveChat = {
				...liveChat,
				pulls: liveChat.pulls.map((p) => (p.number === '4050' ? { ...p, revision } : p))
			};
			await tick();
		};
		const images = () => changes.querySelectorAll('[data-section-icons] img');
		await waitFor(() => expect(changes).toHaveAccessibleDescription('Tests, Application'));
		const before = [...images()];
		// A push: the last known icons stay until its files are here.
		refreshing = true;
		await revise('updated');
		await expect([...images()]).toEqual(before);
		refreshing = false;
		await tick();
		await expect([...images()]).toEqual(before);
		// A failed lookup leaves none, and says so only once Changes is expanded.
		await revise('failed');
		await waitFor(() => expect(images()).toHaveLength(0));
		await expect(changes).not.toHaveAttribute('title');
		await expect(row(pull).queryByText('Could not load the files.')).toBeNull();
		await userEvent.click(changes);
		await expect(row(pull).getByText('Could not load the files.')).toBeVisible();
	}}
>
	<TeamChat
		{...rooms}
		chat={liveChat}
		loadPull={livePull}
		sections={[
			{ path: 'tests', title: 'Tests', icon: 'tests/icon.svg' },
			{ path: 'src', title: 'Application', icon: 'src/icon.svg' }
		]}
	/>
</Story>

<Story
	name="Files as a list or a tree"
	args={{ ...rooms, chat: remote(rooms.chat) }}
	beforeEach={() => {
		localStorage.removeItem('geordi:changes-view');
		return () => localStorage.removeItem('geordi:changes-view');
	}}
	play={async ({ canvas, userEvent }) => {
		const pull = /Optional private room names/;
		const tree = 'Grace · rooms';
		const { title, row } = await showOutline(canvas);
		for (const name of [pull, tree]) {
			await userEvent.click(title(name));
			await userEvent.click(row(name).getByRole('button', { name: /^Changes/ }));
			await expect(row(name).queryByRole('button', { name: 'src' })).toBeNull();
		}
		const changes = async () => {
			await showOutline(canvas);
			await userEvent.click(canvas.getByRole('tab', { name: 'Changes' }));
			return within(canvas.getByRole('tabpanel', { name: 'Changes' }));
		};

		// Chosen once, for every comparison here and in Outline.
		await userEvent.click(row(pull).getByRole('button', { name: 'Review changes' }));
		await userEvent.click((await changes()).getByRole('radio', { name: 'As a tree' }));
		await expect(JSON.parse(localStorage.getItem('geordi:changes-view')!)).toBe('tree');
		await userEvent.click(canvas.getByRole('tab', { name: 'Outline' }));
		for (const name of [pull, tree])
			await expect(row(name).getByRole('button', { name: 'src' })).toBeVisible();

		// Right goes into an open section and folder, and Left back out, a level at a time.
		const section = row(pull).getByRole('button', { name: /^Application/ });
		const src = row(pull).getByRole('button', { name: 'src' });
		section.focus();
		await userEvent.keyboard('{ArrowRight}');
		await expect(src).toHaveFocus();
		await userEvent.keyboard('{ArrowRight}');
		await expect(row(pull).getByTitle('Modified: src/rooms.ts')).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}');
		await expect(src).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}');
		await expect(src).toHaveAttribute('aria-expanded', 'false');
		await userEvent.keyboard('{ArrowLeft}');
		await expect(section).toHaveFocus();
		await userEvent.keyboard('{ArrowRight}{ArrowRight}');
		await expect(src).toHaveAttribute('aria-expanded', 'true');

		// What is folded belongs to one comparison.
		await userEvent.click(row(tree).getByRole('button', { name: 'src' }));
		await expect(row(pull).getByRole('button', { name: 'src' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		await userEvent.click(row(tree).getByRole('link', { name: 'Review changes' }));
		const local = await changes();
		await expect(local.getByRole('radio', { name: 'As a tree' })).toBeChecked();
		await expect(local.getByRole('button', { name: 'src' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
	}}
/>

<Story
	name="Outline and drafts"
	args={{
		...rooms,
		watchPullActions: (key) => pullControls(drafts, key),
		chat: drafts
	}}
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		const { title, row } = await showOutline(canvas);
		const pull = /Optional private room names/;
		await user.click(title(pull));
		await user.click(title('Grace · rooms'));
		const combined = row(pull);
		const localChanges = row('Grace · rooms');
		const recipient = (name: string) => canvas.getByRole('button', { name: '@' + name });
		await expect(row('Ada · rooms').getByRole('button', { name: /Create PR/ })).toBeVisible();
		// Looking at another agent's work cannot redirect a message already in progress.
		if (!narrow()) {
			const editor = canvas.getByRole('combobox', { name: 'Message' });
			const submit = canvas.getByRole('button', { name: 'Send' });
			await user.type(editor, 'Plan the next step');
			await expect(
				localChanges.queryByRole('button', { name: /uncommitted files|unpushed commits/ })
			).toBeNull();
			await user.click(localChanges.getByRole('button', { name: /^Changes/ }));
			await expect(localChanges.queryByText(/uncommitted files|unpushed commits/)).toBeNull();
			await user.click(await localChanges.findByTitle('Modified: src/permissions.ts'));
			await expect(editor).not.toBeVisible();
			await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(submit);
			await expect(send).toHaveBeenLastCalledWith('Plan the next step', []);
			await expect(recipient('Ada')).toBeVisible();
			await expect(canvas.queryByTitle('Remove from message')).toBeNull();
			await user.click(canvas.getByRole('tab', { name: /permissions.ts/ }));
			await splitDiff(canvas);
			await expect(recipient('Grace')).toBeVisible();
			// Splitting the panes draws the message box anew.
			await user.type(canvas.getByRole('combobox', { name: 'Message' }), 'Check permissions');
			await user.click(combined.getByRole('link', { name: 'Review changes' }));
			await expect(recipient('Grace')).toBeVisible();
			await expect(canvas.getByTitle('Remove from message')).toHaveTextContent('Grace');
			await user.click(canvas.getByRole('button', { name: 'Send' }));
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
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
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
			const files = canvas.getByRole('button', { name: 'Grace · rooms' });
			await user.click(files);
			await expect(canvas.getByRole('link', { name: 'Grace' })).toBeVisible();
			await expect(pane.clientWidth).toBe(resized);
			divider.focus();
			await user.keyboard(widen ? '{ArrowLeft}' : '{ArrowRight}');
			await user.click(files);
			await expect(pane.clientWidth).toBe(before);
		}
		revision = 1;
		// The Outline is drawn anew when its tab comes back to the front.
		const outline = () => canvas.getByRole('tabpanel', { name: 'Outline' });
		const row = (name: string | RegExp) =>
			within(
				within(outline()).getByRole('button', { name }).closest<HTMLElement>('[data-checkout]')!
			);
		const localTree = () => row('Grace · rooms');
		const combined = () => row(/Optional private room names/);
		const remote = () => row(/Scoped role assignments/);
		await user.click(combined().getByRole('button', { name: /Optional private room names/ }));
		await user.click(remote().getByRole('button', { name: /Scoped role assignments/ }));
		const backToChanges = async () => {
			if (toggle) await user.click(canvas.getByRole('button', { name: /^(Outline|Changes)$/ }));
			await user.click(canvas.getByRole('tab', { name: 'Changes' }));
		};
		await user.click(localTree().getByRole('button', { name: 'Grace · rooms' }));
		await user.click(localTree().getByRole('link', { name: 'Review changes' }));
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
			await splitDiff(canvas);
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
		await user.click(canvas.getByRole('tab', { name: 'Outline' }));
		await user.click(combined().getByRole('link', { name: 'Review changes' }));
		await backToChanges();
		const changeScope = async (name: string) => {
			await user.click(canvas.getByRole('button', { name: /Changes to show/ }));
			await user.click(await canvas.findByRole('option', { name }));
		};
		// Its worktree's own changes come first, and the pull request's are one choice away.
		await changeScope('PR #4050');
		await backToChanges();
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
		await user.click(canvas.getByRole('tab', { name: 'Outline' }));
		pushed = false;
		await expect(combined().getByText('+54').parentElement).toHaveTextContent('+54 −18');
		await expect(remote().getByText('+128').parentElement).toHaveTextContent('+128 −34');
		await user.click(combined().getByRole('link', { name: 'Review changes' }));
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
				'PR #4050 · [@Grace](/workspaces/Ada?agent=Grace) What changed?',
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
		await user.click(canvas.getByRole('tab', { name: 'Outline' }));
		await user.click(combined().getByRole('button', { name: 'Description' }));
		await expect(combined().getByText(/Public rooms still require one/)).toBeVisible();
		if (toggle) await user.click(toggle);
		await user.click(canvas.getByRole('tab', { name: 'Team Chat' }));
		if (!toggle) {
			const diffTab = canvas.getByRole('tab', { name: /rooms.ts/ }).parentElement!;
			await user.click(within(diffTab).getByRole('button', { name: 'Close' }));
			await expect(recipient('Ada')).toBeVisible();
			await user.click(remote().getByRole('button', { name: 'Description' }));
			await expect(remote().getByText('Roles now apply to a single room.')).toBeVisible();
			await expect(recipient('Ada')).toBeVisible();
		} else await user.click(toggle);
		await unfoldDone(within(canvas.getByRole('tabpanel', { name: 'Outline' })));
		const merged = row(/Update release notes/);
		await user.click(merged.getByRole('button', { name: /Update release notes/ }));
		await expect(merged.getByText('The pull request is unavailable.')).toBeVisible();
		if (toggle) await user.click(toggle);
		await user.click(within(canvas.getByRole('log')).getByRole('button', { name: 'Linus' }));
		await user.keyboard('Review this{Enter}');
		await expect(send).toHaveBeenCalledWith('[@Linus](/workspaces/Ada?agent=Linus) Review this', [
			'Linus'
		]);
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await user.type(editor, '@Gr');
		await expect(canvas.getByRole('option', { name: '@Grace' })).toBeVisible();
		await user.keyboard('{Tab}');
		await expect(canvas.getByRole('button', { name: 'Remove @Grace' })).toBeVisible();
		await user.keyboard('One more thing{Enter}');
		await expect(send).toHaveBeenCalledWith(
			'[@Grace](/workspaces/Ada?agent=Grace) One more thing',
			['Grace']
		);
		const log = within(canvas.getByRole('log'));
		await expect(log.getAllByRole('article')).toHaveLength(4);
		await expect(log.getAllByRole('button', { name: 'Linus' })).toHaveLength(1);
		await user.click(log.getByRole('link', { name: '#4050' }));
		await waitFor(() =>
			expect(combined().getByRole('button', { name: /Optional private room names/ })).toHaveFocus()
		);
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
		const { title } = await showOutline(canvas);
		await userEvent.click(title('rooms'));
		// Nobody has given Linus work there yet: the avatars leave Linus out, the row does not.
		await userEvent.click(canvas.getByRole('button', { name: /^Agents/ }));
		await userEvent.click(canvas.getByRole('link', { name: 'Linus' }));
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
				{ ...members[0], status: 'idle' },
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
	name="Classic question behind an agent’s conversation"
	beforeEach={() => {
		paneAsks = undefined;
	}}
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(1400);
			const panel = async () =>
				within(await canvas.findByRole('dialog', { name: 'Linus conversation' }));
			const requests = { name: 'Questions from child workspaces' };
			await expect(canvas.getByRole('navigation', requests)).toBeVisible();
			await user.click((await openPalette()).getByRole('option', { name: /^Linus / }));
			await expect((await panel()).getByRole('navigation', requests)).toBeVisible();
			await expect(canvas.getAllByRole('navigation', requests)).toHaveLength(1);
			// The conversation shows it by itself.
			paneAsks = 'Linus';
			await waitFor(() => expect(canvas.queryByRole('navigation', requests)).toBeNull());
			await user.keyboard('{Escape}');
			await expect(canvas.getByRole('navigation', requests)).toBeVisible();
		});
	}}
>
	<TeamChat
		{...rooms}
		agentPane={parallelPane}
		agentAsks={(session) => session === paneAsks}
		chat={{
			...rooms.chat,
			legacy: true,
			posts: [],
			members: [
				{ ...members[0], status: 'idle' },
				{ ...members[1], worktreeId: 'Ada', status: 'running', asking: true }
			],
			pulls: [],
			work: []
		}}
		workspace={{
			id: 'Ada',
			transcript: [],
			agent: 'claude',
			sentBy: { queue: [] },
			attachments: { queue: [] },
			queue: [],
			forwardedQuestions: [
				{
					id: 'choice',
					workspaceId: 'Linus',
					title: 'API review',
					questions: [{ question: 'Who can invite guests?', options: [], multiSelect: false }]
				}
			],
			aides: []
		} as unknown as ComponentProps<typeof TeamChat>['workspace']}
		transcript={[{ kind: 'user', at, text: 'Make room names optional.' }]}
	/>
</Story>

<Story
	name="Back to the sidebar from a second conversation"
	beforeEach={() => {
		waitingFor = { question: false, failure: true };
	}}
	asChild
	play={async ({ canvas }) => {
		const user = userEvent.setup();
		await atWidth(async (resize) => {
			await resize(760);
			const { title } = await showOutline(canvas);
			await user.click(title('Linus · rooms'));
			await user.click(canvas.getByRole('button', { name: /^Agents/ }));
			const linus = canvas.getByRole('link', { name: 'Linus' });
			await user.click(linus);
			const panel = within(await canvas.findByRole('dialog', { name: 'Linus conversation' }));
			await user.click(panel.getByRole('link', { name: 'View activity →' }));
			await canvas.findByRole('dialog', { name: 'Grace conversation' });
			await user.keyboard('{Escape}');
			await waitFor(() => expect(linus).toHaveFocus());
			await expect(linus).toBeVisible();
		});
	}}
>
	<TeamChat
		{...rooms}
		chat={{ ...waitingChat, work: [], pulls: [], pullDetails: {} }}
		agentPane={parallelPane}
	/>
</Story>

{#snippet archived(scratchpad?: string)}
	<ArchivedChat
		id="Ada"
		title="Private room names"
		repo="chatto"
		restore={restoreArchived}
		{scratchpad}
		usage={{ totalTokens: 32000, inputTokens: 30000, outputTokens: 2000 }}
		chat={{
			...rooms.chat,
			work: [],
			pulls: [],
			members: members.slice(0, 2).map((m) => ({ ...m, status: 'idle', archived: true })),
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
{/snippet}

<Story
	name="Archived scratchpad"
	asChild
	play={async ({ canvas, userEvent }) => {
		const notes = canvas.getByRole('button', { name: 'Scratchpad' });
		await userEvent.click(notes);
		const section = canvas.getByRole('region', { name: 'Scratchpad' });
		expect(section).toHaveTextContent('Room names stay private');
		expect(section.querySelector('[contenteditable=true]')).toBeNull();
		await userEvent.click(notes);
		expect(canvas.queryByRole('region', { name: 'Scratchpad' })).toBeNull();
		await userEvent.click(notes);
	}}
>
	{@render archived(
		'## Room names stay private\n\nOnly members can see the room name. Invitations show the workspace name until the recipient joins.\n\n- Checked the invitation email and the notification preview.\n- Updated the guide for workspace owners.'
	)}
</Story>

<Story
	name="Archived workspace"
	asChild
	play={async ({ canvas, userEvent }) => {
		restoreArchived.mockClear();
		expect(canvas.queryByRole('button', { name: 'Scratchpad' })).toBeNull();
		expect(canvas.getByTitle(/Team tokens · 32,000 tokens/)).toBeVisible();
		expect(canvas.queryByRole('button', { name: 'Send' })).toBeNull();
		expect(canvas.queryByText('Outline')).toBeNull();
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
	{@render archived()}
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
		const { row } = await showOutline(canvas);
		const card = row(/Optional private room names/);
		const restore = () => card.getByRole('button', { name: 'Restore' });
		// Folded, the way to restore it says why.
		expect((await card.findByRole('button', { name: 'Restore' })).title).toContain(
			'Worktree missing'
		);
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
		await waitFor(() => expect(card.queryByRole('button', { name: 'Restore' })).toBeNull());
		expect(card.queryByRole('img', { name: 'Worktree missing' })).toBeNull();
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
				status: m.id === 'Pip' && teammateBusy ? 'running' : 'idle'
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
		expect(canvas.queryByRole('tab', { name: 'Outline' })).toBeNull();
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
		const { title, row } = await showOutline(canvas);
		const pull = /Optional private room names/;
		const many = 'feat/room-permissions';
		const pane = title('Work').closest<HTMLElement>('[role=tabpanel]')!;
		const crew = (name: string | RegExp) =>
			title(name).closest('[data-checkout]')!.querySelector<HTMLElement>('[data-crew]')!;
		const avatars = (name: string | RegExp) =>
			[...crew(name).querySelectorAll('svg')].map((svg) => svg.parentElement!);
		const shown = (name: string | RegExp) => avatars(name).filter((a) => a.offsetWidth > 0);
		const everyone = 'Sam (working), Kim (needs input), Linus, Pip';

		pane.style.width = '640px';
		// Those at work come first. The rest are still and dimmed.
		await expect(title(pull)).toHaveAccessibleDescription(everyone);
		await expect(title(pull).title).toContain(everyone);
		await waitFor(() => expect(shown(pull)).toHaveLength(3));
		await expect(avatars(pull).map(avatarMoves)).toEqual([motionAllowed(), false, false]);
		await expect(avatars(pull).map((a) => getComputedStyle(a).opacity)).toEqual(['1', '1', '0.6']);
		await expect(within(crew(pull)).getByText('+1')).toBeVisible();
		// More at work than fit are counted too.
		await expect(avatars(many).map(avatarMoves)).toEqual(Array(3).fill(motionAllowed()));
		await expect(within(crew(many)).getByText('+3')).toBeVisible();

		// A narrow pane leaves the title its room.
		pane.style.width = '360px';
		await waitFor(() => expect(shown(pull).length).toBeLessThan(3));
		await expect(within(crew(pull)).getByText('+1')).not.toBeVisible();
		await expect(title(pull)).toHaveAccessibleDescription(everyone);

		pane.style.width = '300px';
		await waitFor(() => expect(shown(pull)).toHaveLength(1));
		await expect(title(pull)).toHaveAccessibleDescription(everyone);

		// Pointed at or in focus, the row shows what it did before.
		const width = title(pull).getBoundingClientRect().width;
		await userEvent.hover(title(pull));
		title(pull).focus();
		await userEvent.tab();
		await expect(crew(pull)).toBeVisible();
		await expect(row(pull).getByRole('button', { name: 'Stop all tasks' })).toBeVisible();
		await expect(row(pull).getByRole('button', { name: 'Open terminal' })).toBeVisible();
		await expect(title(pull).getBoundingClientRect().width).toBe(width);
		pane.style.width = '';

		// Unfolded, one row has its agents: first as avatars that lead to who worked there.
		await userEvent.click(title(pull));
		await expect(crew(pull)).toBeVisible();
		const agents = () => row(pull).getByRole('button', { name: /^Agents/ });
		const names = () => row(pull).queryAllByRole('link', { name: /^(Sam|Kim|Linus|Pip|Rhea)/ });
		const said = () => names().map((link) => link.getAttribute('aria-label'));
		await expect(agents()).toHaveAttribute('aria-expanded', 'false');
		await expect(agents()).toHaveTextContent('Agents 5');
		await expect(said()).toEqual([
			'Sam (working)',
			'Kim (needs input)',
			'Linus (idle)',
			'Pip (idle)'
		]);
		await expect(names().map((link) => link.title)).toEqual(said());

		// The one whose conversation is open is marked, without unfolding anything.
		const linus = () => row(pull).getByRole('link', { name: 'Linus (idle)' });
		await userEvent.click(linus());
		await expect(await canvas.findByRole('dialog', { name: 'Linus conversation' })).toBeVisible();
		await expect(linus()).toHaveAttribute('aria-current', 'true');
		await expect(agents()).toHaveAttribute('aria-expanded', 'false');
		await userEvent.keyboard('{Escape}');
		await expect(linus()).toHaveFocus();
		await expect(linus()).not.toHaveAttribute('aria-current');

		// Unfolded, it lists everyone, also who has had no turn there. Rhea then joins the avatars
		// for as long as that conversation is open.
		await userEvent.click(agents());
		await expect(names().map((link) => link.textContent.trim())).toEqual([
			'Linus',
			'Pip',
			'Sam',
			'Kim',
			'Rhea'
		]);
		await userEvent.click(row(pull).getByRole('link', { name: 'Rhea' }));
		await expect(row(pull).getByRole('link', { name: 'Rhea' })).toHaveAttribute(
			'aria-current',
			'true'
		);
		await userEvent.click(agents());
		await expect(row(pull).getByRole('link', { name: 'Rhea (idle)' })).toHaveAttribute(
			'aria-current',
			'true'
		);
		// Closing takes that avatar away, so the focus goes to the row it was in.
		await userEvent.click(canvas.getByRole('button', { name: 'Close conversation' }));
		await expect(names()).toHaveLength(4);
		await waitFor(() => expect(agents()).toHaveFocus());

		// More than fit are a number, which unfolds the row and leaves the focus on it.
		await userEvent.click(title(pull));
		await userEvent.click(title(many));
		const more = row(many).getByRole('button', { name: 'Show 2 more agents' });
		await expect(more).toHaveTextContent('+2');
		more.focus();
		await userEvent.keyboard('{Enter}');
		await expect(row(many).getByRole('button', { name: /^Agents/ })).toHaveFocus();
		for (const name of ['Grace', 'Mira', 'Atlas', 'Noor', 'Theo', 'Vera'])
			await expect(row(many).getByRole('link', { name })).toBeVisible();
		await userEvent.click(row(many).getByRole('button', { name: /^Agents/ }));
		await userEvent.click(title(many));

		// One agent is a row of its own.
		await userEvent.click(title('Ada · rooms'));
		await expect(row('Ada · rooms').queryByRole('button', { name: /^Agents/ })).toBeNull();
		await expect(row('Ada · rooms').getByRole('link', { name: 'Ada' })).toBeVisible();
		await userEvent.click(title('Ada · rooms'));
	}}
>
	{#snippet template(args)}
		<TeamChat {...args} agentPane={parallelPane} />
	{/snippet}
</Story>
<Story
	name="Outline agent finishes while open"
	asChild
	beforeEach={() => {
		lastAtWork.find((m) => m.id === 'Vera')!.status = 'running';
	}}
	play={async ({ canvas, userEvent }) => {
		const { title, row } = await showOutline(canvas);
		const many = 'feat/room-permissions';
		await userEvent.click(title(many));
		const vera = () => row(many).queryByRole('link', { name: /^Vera/ });
		await userEvent.click(vera()!);
		await expect(await canvas.findByRole('dialog', { name: 'Vera conversation' })).toBeVisible();
		// Now the last of six, it is shown only because its conversation is open.
		lastAtWork.find((m) => m.id === 'Vera')!.status = 'idle';
		await waitFor(() => expect(vera()).toHaveAccessibleName('Vera (idle)'));
		await expect(vera()).toHaveAttribute('aria-current', 'true');
		await userEvent.keyboard('{Escape}');
		await waitFor(() => expect(vera()).toBeNull());
		// The focus stays in that worktree, for its shortcuts too.
		await waitFor(() => expect(row(many).getByRole('button', { name: /^Agents/ })).toHaveFocus());
	}}
>
	<TeamChat
		{...rooms}
		{execution}
		chat={{ ...crewChat, members: lastAtWork }}
		agentPane={parallelPane}
	/>
</Story>
<Story
	name="Outline team details"
	beforeEach={() => {
		rolesListed = true;
	}}
	args={{ ...rooms, execution: teamExecution, harnesses: teamHarnesses, chat: teamDetails }}
	play={async ({ canvas, userEvent }) => {
		const { outline } = await showOutline(canvas);
		const pane = canvas.getByRole('tabpanel', { name: 'Outline' });
		const team = within(outline.getByRole('region', { name: 'Team' }));
		await userEvent.click(team.getByRole('button', { name: 'Team' }));
		const row = (name: string) => team.getByRole('button', { name: new RegExp('^' + name) });
		const under = (name: string) =>
			within(row(name).closest('.item')!.nextElementSibling as HTMLElement);
		const setup = (name: string) => row(name).querySelector<HTMLElement>('[data-setup]')!;

		// What has no room wraps out of sight, so its place says whether it shows.
		const shows = (name: string) => {
			const [mark, text] = setup(name).children;
			return text.getBoundingClientRect().top === mark.getBoundingClientRect().top;
		};
		pane.style.width = '600px';
		await waitFor(() => expect(shows('Reviewer')).toBe(true));
		await expect(setup('Coordinator')).toHaveTextContent(/Opus · High$/);
		await expect(setup('Designer')).toHaveTextContent(/Opus · High$/);
		await expect(setup('Reviewer')).toHaveTextContent(/GPT-6.3 Astra · Extra high$/);
		await expect(row('Reviewer')).toHaveAccessibleDescription(
			'Provider: Codex · Model: GPT-6.3 Astra · Effort: Extra high · Permissions: Full Permissions (Sandboxed)'
		);
		const folded = new Map(
			['Coordinator', 'Developer', 'Designer', 'Reviewer', 'Pip', 'Scout'].map((name) => [
				name,
				Number(row(name).querySelector('[data-row-count]')!.textContent)
			])
		);

		// A narrow pane keeps the name, the mark and what needs you.
		pane.style.width = '320px';
		await waitFor(() => expect(shows('Reviewer')).toBe(false));
		await expect(within(setup('Reviewer')).getByTitle('Codex')).toBeVisible();
		await expect(within(row('Reviewer')).getByText('Needs input')).toBeVisible();
		const name = within(row('Reviewer')).getByText('Reviewer');
		await expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
		pane.style.width = '420px';

		for (const [name, count] of folded) {
			await userEvent.click(row(name));
			// The folded count is of the rows underneath, and nothing but rows is there.
			const rows = row(name).closest('.item')!.nextElementSibling!;
			await expect(rows.querySelectorAll(':scope > .outline-row')).toHaveLength(count);
			await expect(rows.children).toHaveLength(count);
		}
		const fact = (name: string, label: string) =>
			under(name).getByText(label).closest<HTMLElement>('.outline-row')!;
		await expect(fact('Coordinator', 'Provider')).toHaveTextContent(/Claude Code$/);
		await expect(fact('Coordinator', 'Model')).toHaveTextContent(/Opus$/);
		await expect(fact('Coordinator', 'Effort')).toHaveTextContent(/High$/);
		await expect(fact('Coordinator', 'Permissions')).toHaveTextContent(/Full \(Sandboxed\)$/);
		// What was not chosen is the provider's to decide, and what does not exist has no row.
		await expect(fact('Pip', 'Model')).toHaveTextContent(/Default$/);
		await expect(fact('Pip', 'Effort')).toHaveTextContent(/Default$/);
		await expect(under('Pip').queryByRole('button', { name: 'Role' })).toBeNull();
		for (const name of ['Pip', 'Scout'])
			await expect(under(name).queryByRole('button', { name: 'Instructions' })).toBeNull();
		// Only the lead is told the workflow.
		await expect(team.getAllByRole('button', { name: 'Workflow' })).toHaveLength(1);

		// What was changed during a turn is not what that turn runs with. A narrow pane still
		// says both.
		pane.style.width = '320px';
		await expect(fact('Designer', 'Model')).toHaveTextContent(/Opus$/);
		await expect(fact('Designer', 'Effort')).toHaveTextContent(/High , from the next turn: Low$/);
		const sandboxed = under('Coordinator').getByText('Full (Sandboxed)');
		await expect(sandboxed.scrollWidth).toBeLessThanOrEqual(sandboxed.clientWidth);
		const permissions = fact('Designer', 'Permissions');
		const running = within(permissions).getByText('Full');
		await expect(running.scrollWidth).toBeLessThanOrEqual(running.clientWidth);
		const upcoming = within(permissions).getByText('Sandbox');
		await expect(upcoming.scrollWidth).toBeLessThanOrEqual(upcoming.clientWidth);
		await expect(
			within(permissions).getByTitle(
				'Permissions: Full Permissions, from the next turn: Full Permissions (Sandboxed)'
			)
		).toBeVisible();
		await expect(row('Designer')).toHaveAccessibleDescription(
			/Effort: High, from the next turn: Low · Permissions: Full Permissions, from the next turn/
		);
		await expect(under('Developer').queryByText(/from the next turn/)).toBeNull();
		pane.style.width = '420px';

		// Another session says only what it does not have in common with this one.
		const worktrees = under('Developer').getAllByRole('link');
		await expect(worktrees).toHaveLength(3);
		await expect(worktrees[0]).toHaveTextContent(/^rooms$/);
		await expect(worktrees[1]).toHaveTextContent(/Haiku$/);
		await expect(worktrees[2]).toHaveTextContent(/Full Permissions$/);

		// Text on demand; the arrow keys pass over it, and go through every row.
		row('Coordinator').focus();
		await userEvent.keyboard('{ArrowRight}');
		const role = under('Coordinator').getByRole('button', { name: 'Role' });
		await expect(role).toHaveFocus();
		await userEvent.keyboard('{ArrowRight}');
		await expect(under('Coordinator').getByText(/plans the work, delegates it/)).toBeVisible();
		await userEvent.keyboard('{ArrowDown}');
		const instructions = under('Coordinator').getByRole('button', { name: 'Instructions' });
		await expect(instructions).toHaveFocus();
		await expect(team.queryByText(/You lead this team/)).toBeNull();
		await userEvent.keyboard('{ArrowRight}');
		await expect(team.getByText(/You lead this team/)).toBeVisible();
		await expect(under('Coordinator').getAllByRole('listitem')).toHaveLength(3);
		await userEvent.keyboard('{ArrowDown}');
		await expect(under('Coordinator').getByRole('button', { name: 'Workflow' })).toHaveFocus();
		for (const label of ['Provider', 'Model', 'Effort', 'Permissions']) {
			await userEvent.keyboard('{ArrowDown}');
			await expect(fact('Coordinator', label)).toContainElement(
				document.activeElement as HTMLElement
			);
		}
		await userEvent.keyboard('{ArrowLeft}');
		await expect(row('Coordinator')).toHaveFocus();

		// A role that has left the file has nothing to show.
		rolesListed = false;
		await waitFor(() =>
			expect(under('Reviewer').queryByRole('button', { name: 'Instructions' })).toBeNull()
		);
		await expect(under('Reviewer').getByRole('button', { name: 'Role' })).toBeVisible();
		rolesListed = true;
		pane.style.width = '';
	}}
/>
<!-- Every change of permissions, by provider. In a narrow pane both modes still fit. -->
<Story
	name="Outline waiting permissions"
	args={{
		...rooms,
		execution: teamExecution,
		harnesses: teamHarnesses,
		chat: {
			...rooms.chat,
			members: [
				{ ...seat, id: 'Ada', agent: 'claude' as const },
				...(['claude', 'opencode'] as const).flatMap((agent) =>
					PERMISSION_MODES.flatMap((from) =>
						PERMISSION_MODES.filter((to) => to !== from).map((to) => {
							const id = [agent, from, to].join(' ');
							const runningSettings = { permissionMode: from };
							return {
								...seat,
								id,
								name: id,
								agent,
								status: 'running' as const,
								permissionMode: to,
								runningSettings
							};
						})
					)
				)
			]
		}
	}}
	play={async ({ canvas, userEvent }) => {
		const { outline } = await showOutline(canvas);
		const pane = canvas.getByRole('tabpanel', { name: 'Outline' });
		pane.style.width = '320px';
		const team = within(outline.getByRole('region', { name: 'Team' }));
		await userEvent.click(team.getByRole('button', { name: 'Team' }));
		for (const row of team.getAllByRole('button', { name: /^(claude|opencode) / }))
			await userEvent.click(row);
		const changes = team.getAllByTitle(/^Permissions: .*from the next turn/);
		await expect(changes).toHaveLength(12);
		for (const change of changes)
			for (const part of change.querySelectorAll('.truncate'))
				await expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth);
		pane.style.width = '';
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
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const pulls = within(canvas.getByRole('region', { name: 'Work' }));
		await unfoldDone(pulls);
		const row = (n: string) => pulls.getByText('#' + n).closest('button')!;
		const left = (n: string) => row(n).getBoundingClientRect().left;
		await expect(left('4042')).toBeGreaterThan(left('4050'));
		await expect(left('4051')).toBeGreaterThan(left('4042'));
		await expect(left('4052')).toBe(left('4042'));
		await expect(left('4049')).toBeGreaterThan(left('4050'));
		await expect(row('4050').getBoundingClientRect().top).toBeLessThan(
			row('4042').getBoundingClientRect().top
		);
		await userEvent.click(row('4050'));
		// The current row lets its frame's colour through.
		await expect(
			getComputedStyle(row('4050').closest('[data-outline-row]')!).backgroundColor
		).toMatch(/\/ 0\.12\)$/);
		await userEvent.click(pulls.getByText('Changes'));
		await expect(await pulls.findByTitle('Modified: src/room-name.ts')).toBeVisible();
		// The frame holds its own details. Dependent pull requests connect to it from outside.
		const frameOf = (n: string) => row(n).closest('[data-outline-frame]')!;
		const frame = frameOf('4050');
		// Open, draft, merged and closed each have a ground of their own. An unknown colour has none.
		const grounds = ['4050', '4052', '4049', '4048'].map(
			(n) => getComputedStyle(frameOf(n)).backgroundColor
		);
		await expect(new Set(grounds).size).toBe(4);
		await expect(grounds).not.toContain('rgba(0, 0, 0, 0)');
		await expect(frame).toContainElement(pulls.getByTitle('Modified: src/room-name.ts'));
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
	name="Outline shared work"
	args={{
		...rooms,
		...sharedWork,
		watchPullActions: (key) => pullControls(sharedWork.chat, key),
		dismissPull: fn(async () => {}),
		archiveTree: fn(async () => {})
	}}
	play={async ({ args, canvas, userEvent }) => {
		const { outline, title, row } = await showOutline(canvas);
		const pr = /Check roles in the API/;
		// Merged, it stays with its worktrees, and can't be dismissed while they are on it.
		await expect(row(pr).queryByRole('button', { name: 'Dismiss' })).toBeNull();
		await expect(title(pr)).toHaveAttribute('title', expect.stringContaining('review/role-api'));
		// Nor is there one to merge from, also while the changes of only one are known.
		const names = /Optional private room names/;
		await expect(row(names).queryByRole('button', { name: 'Merge PR' })).toBeNull();
		// Which worktree a setup is for only shows on the row of that one.
		runSetup.mockClear();
		await userEvent.click(await row(pr).findByRole('button', { name: 'Show setup' }));
		await expect(runSetup).not.toHaveBeenCalled();
		const review = outline.getByRole('button', { name: 'review/role-api' });
		await waitFor(() => expect(review).toHaveFocus());
		await expect(review).toHaveAttribute('aria-expanded', 'true');
		await expect(
			row('review/role-api').getByRole('button', { name: 'Review setup' })
		).toBeVisible();
		await expect(row(pr).queryByRole('button', { name: 'Dismiss' })).toBeNull();
		// Each worktree nobody is at work in can go on its own.
		await expect(row('feat/role-api').queryByRole('button', { name: 'Archive' })).toBeNull();
		await userEvent.click(row('review/role-api').getByRole('button', { name: 'Archive' }));
		await expect(args.archiveTree).toHaveBeenCalledOnce();
		await expect(args.archiveTree).toHaveBeenCalledWith('api-review');
		// A worktree that is not Geordi's has no tasks: those of its neighbour are not its own.
		await userEvent.click(title(/Scoped role assignments/));
		runTasks.mockClear();
		const unmanaged = outline.getByTitle('.context/roles');
		unmanaged.focus();
		await expect(unmanaged).toHaveFocus();
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		await fireEvent.keyDown(unmanaged, {
			code: 'KeyR',
			metaKey: mac,
			ctrlKey: !mac,
			altKey: true
		});
		const palette = await within(document.body).findByPlaceholderText('Choose a worktree…');
		await waitFor(() => expect(palette).toBeVisible());
		await expect(runTasks).not.toHaveBeenCalled();
		await userEvent.keyboard('{Escape}');
	}}
/>

<!-- A link can lead to a pull request before Geordi knows the worktree on its branch. -->
<Story
	name="Outline link to a new row"
	asChild
	beforeEach={() => {
		linkedTree = false;
		linkedSearch = '';
	}}
	play={async ({ canvas, userEvent }) => {
		const outline = () => within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		const checks = () => outline().getByRole('button', { name: /^Checks/ });
		const pr = () => outline().getByRole('button', { name: /Optional private room names/ });
		linkedSearch = '?work=4050';
		await waitFor(() => expect(checks()).toHaveFocus());
		async function move(known: boolean) {
			const before = pr();
			linkedTree = known;
			await waitFor(() => expect(pr()).not.toBe(before));
		}
		await move(true);
		await waitFor(() => expect(checks()).toHaveFocus());
		await expect(checks()).toHaveAttribute('aria-expanded', 'true');
		await move(false);
		await waitFor(() => expect(checks()).toHaveFocus());
		// Whoever has moved on is left alone, also if a jump took them there.
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		await fireEvent.keyDown(document.body, { code: 'KeyK', metaKey: mac, ctrlKey: !mac });
		const page = within(document.body);
		await userEvent.type(
			await page.findByRole('combobox', { name: 'Go to or do in this workspace' }),
			'tasks'
		);
		await userEvent.click(await page.findByRole('option', { name: /^Tasks feat\/roles/ }));
		await waitFor(() => expect(document.activeElement).toHaveTextContent(/^Tasks/));
		const tasks = document.activeElement;
		await move(true);
		await new Promise((resolve) => setTimeout(resolve, 200));
		await expect(tasks).toHaveFocus();
	}}
>
	<TeamChat
		{...rooms}
		execution={workStates.execution}
		workSearch={linkedSearch}
		chat={{
			...workStates.chat,
			pullDetails: {
				'4050': {
					...workStates.chat.pullDetails['4050']!,
					checks: {
						state: 'success',
						total: 1,
						failed: 0,
						url: null,
						items: [{ id: 'unit', name: 'Unit tests', status: 'Passed', state: 'success' }]
					}
				}
			},
			extraWorktrees: [],
			work: [],
			pulls: workStates.chat.pulls
				.filter((p) => p.number === '4050')
				.map((p) => ({ ...p, worktreeId: linkedTree ? 'ready' : undefined }))
		}}
	/>
</Story>

<Story
	name="Stable work headers"
	args={{
		...rooms,
		...workStates,
		chat: {
			...workStates.chat,
			members: workStates.chat.members.map((m) => ({ ...m, status: 'idle' as const }))
		},
		watchPullActions: (key) => pullControls(workStates.chat, key)
	}}
	play={async ({ canvas, userEvent }) => {
		const { title } = await showOutline(canvas);
		for (const name of ['feat/room-topics', /Scoped role assignments/]) {
			const toggle = title(name);
			const header = toggle.closest<HTMLElement>('[data-outline-row]')!;
			const actions = () =>
				within(header)
					.getAllByRole('button')
					.slice(1)
					.map((button) => button.getAttribute('aria-label'));
			const before = actions();
			if (typeof name === 'string')
				await expect(before).toEqual([
					'Show changes: 54 added, 18 removed',
					'Stop all tasks',
					'Open terminal',
					'Sync 2 incoming commits',
					'Create PR'
				]);
			else await expect(before).toContain('Fix errors');
			const height = header.offsetHeight;
			await userEvent.click(toggle);
			await expect(toggle).toHaveAttribute('aria-expanded', 'true');
			await expect(actions()).toEqual(before);
			await expect(header.offsetHeight).toBe(height);
			await userEvent.click(toggle);
			await expect(actions()).toEqual(before);
		}
	}}
/>

<Story
	name="Folded work"
	args={{
		scratchpad: { text: null, save: saveNotes },
		...rooms,
		...workStates,
		chat: {
			...workStates.chat,
			members: workStates.chat.members.map((m) =>
				m.name === 'Noor' ? { ...m, status: 'running' as const, asking: true } : m
			)
		},
		watchPullActions: (key) => pullControls(workStates.chat, key),
		continuePull: fn(async () => {})
	}}
	play={async ({ canvas, userEvent }) => {
		const { row, title } = await showOutline(canvas);
		const card = row('feat/room-topics');
		await expect(card.getByText('Noor has a question')).toBeVisible();
		const answer = card.getByRole('button', { name: 'Answer' });
		await expect(answer).toBeVisible();
		await expect(getComputedStyle(answer).boxShadow).toBe('none');
		await expect(card.queryByText('Pip is working')).toBeNull();
		const activity = row(/Invite people by link/).getByText('Mira is working');
		await expect(activity).toBeVisible();
		const height = (element: HTMLElement) =>
			element.closest('[data-outline-row]')!.getBoundingClientRect().height;
		await expect(height(activity)).toBe(height(answer));
		await expect(title('1 question')).toBeVisible();
		await userEvent.click(title('Work'));
		await expect(title('2 failed checks')).toBeVisible();
		if (!narrow()) {
			await userEvent.click(canvas.getByRole('button', { name: 'Open scratchpad' }));
			const tab = canvas.getByRole('tab', { name: 'Outline' });
			await expect(within(tab).getByTitle('1 question')).toBeVisible();
			await userEvent.click(tab);
			await expect(within(tab).queryByTitle('1 question')).toBeNull();
		}
		await userEvent.click(canvas.getByRole('button', { name: '2 failed checks' }));
		await waitFor(() =>
			expect(canvas.getByRole('button', { name: /^Checks\b/, expanded: true })).toHaveFocus()
		);
	}}
/>

<Story
	name="Outline work"
	args={{
		...rooms,
		...workStates,
		watchPullActions: (key) => pullControls(workStates.chat, key),
		dismissPull: fn(async () => {}),
		archiveTree: fn(async () => {}),
		continuePull: fn(async () => {})
	}}
	play={async ({ canvas, userEvent }) => {
		const { outline, title, row } = await showOutline(canvas);
		const next = (name: string | RegExp) =>
			within(title(name).closest<HTMLElement>('.item')!)
				.queryAllByRole('button')
				.filter((button) => !button.closest('[data-task-shortcut]'))
				.map((button) => button.getAttribute('aria-label'))
				.filter((label) => label && !label.startsWith('Show changes'));
		// The header keeps secondary actions alongside the next step.
		await waitFor(() => expect(next('feat/room-search')).toEqual(['Create PR', 'Review setup']));
		await expect(next('feat/room-topics')).toEqual(['Sync 2 incoming commits', 'Create PR']);
		await expect(row('feat/room-topics').getByText('Pip is working')).toBeVisible();
		await expect(row(/Scoped role assignments/).getByText('Checks failing')).toBeVisible();
		await expect(next(/Optional private room names/)).toEqual(['Merge PR']);
		await expect(next(/Scoped role assignments/)).toEqual([
			'Checks failing · Show checks',
			'Address review',
			'Fix errors'
		]);
		await expect(next(/Edit roles in room settings/)).toEqual(['Ready for review']);
		// The lead's own worktree is never archived.
		await expect(next(/Plan the rooms release/)).toEqual(['Continue']);
		await expect(next(/Keep rooms in order/)).toEqual(['Continue', 'Archive']);
		// A published diff can be reviewed without a checkout.
		for (const name of [/Translate room/, /Show who is typing/])
			await expect(next(name)).toEqual(['Review changes']);
		await expect(next(/Check roles in the API/)).toEqual([]);
		await expect(title('Done')).toHaveTextContent(/^Done 2$/);
		// Line counts stay in the header as the details open.
		await expect(row(/Optional private room names/).getByText('Ready to merge')).toBeVisible();
		await expect(row(/Optional private room names/).getByText('+54')).toBeVisible();
		await expect(row(/Translate room/).getByText('+128')).toBeVisible();
		const totals = () => row('feat/room-topics').queryAllByText('+54');
		await expect(totals()).toHaveLength(1);
		// Also at the width the sidebar has by default.
		await expect(totals()[0]).toBeVisible();
		await expect(row('fix/room-links').queryByText(/^\+\d/)).toBeNull();
		await userEvent.click(title('feat/room-topics'));
		await expect(totals()).toHaveLength(1);
		await expect(totals()[0]).toBeVisible();
		await userEvent.click(title('feat/room-topics'));

		// They lead to the files, in a worktree or in a pull request without one.
		for (const [name, count] of [
			['feat/room-topics', '+54'],
			[/Translate room/, '+128']
		] as const) {
			await expect(title(name)).toHaveAttribute('aria-expanded', 'false');
			await userEvent.click(row(name).getByText(count));
			const changes = await row(name).findByRole('button', { name: /^Changes\b/ });
			await waitFor(() => expect(changes).toHaveFocus());
			await expect(changes).toHaveAttribute('aria-expanded', 'true');
			// Again, it stays open.
			await userEvent.click(row(name).getByText(count));
			await expect(changes).toHaveAttribute('aria-expanded', 'true');
			await userEvent.click(changes);
			await userEvent.click(title(name));
		}

		await userEvent.click(title(/Check roles in the API/));
		const shared = row(/Check roles in the API/);
		for (const name of ['feat/role-api', 'review/role-api'])
			await expect(shared.getByRole('button', { name })).toBeVisible();
		await expect(shared.getByTitle('Goes into feat/roles')).toBeVisible();
		// Where it goes is worth a word only if that is not the default branch.
		const invites = /Invite people by link/;
		await userEvent.click(title(invites));
		await expect(row(invites).getByText('release/2')).toBeVisible();
		await userEvent.click(title(invites));
		// A pull request sets what its worktree is compared with, even without a row.
		await userEvent.click(title('fix/room-links'));
		const dismissed = row('fix/room-links');
		await expect(dismissed.getByTitle(/^Base branch: release\/2/)).toBeVisible();
		await expect(dismissed.queryByRole('button', { name: /Base branch/ })).toBeNull();
		await userEvent.click(title('fix/room-links'));
		await userEvent.click(title(/Optional private room names/));
		await expect(row(/Optional private room names/).queryByText('main')).toBeNull();
		await expect(outline.queryByRole('button', { name: 'Dismiss' })).toBeNull();
	}}
/>

<Story
	name="Navigate Outline"
	beforeEach={() => {
		// Folded when Team still started open.
		localStorage.setItem(
			'geordi:outline:Ada:v1:folds',
			JSON.stringify(['Team', 'Worktrees', 'Pull Requests'])
		);
	}}
	args={review}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		await expect(outline.queryByRole('searchbox')).toBeNull();
		const team = () => outline.getByRole('button', { name: 'Team' });
		const pr = () => outline.getByRole('button', { name: /Optional private room names/ });
		// Whoever folded Team finds it folded, and the work open, though it was two sections once.
		await expect(team()).toHaveAttribute('aria-expanded', 'false');
		await expect(outline.getByRole('button', { name: 'Work' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		pr().focus();
		await userEvent.keyboard('{ArrowRight}');
		await expect(pr()).toHaveAttribute('aria-expanded', 'true');
		await userEvent.keyboard('{ArrowRight}');
		// Start with the files and checks. The agent and branch come last.
		await expect(outline.getByRole('button', { name: /^Changes/ })).toHaveFocus();
		await userEvent.keyboard('{ArrowDown}');
		await expect(outline.getByRole('button', { name: /^Checks\b/, expanded: false })).toHaveFocus();
		outline.getByRole('link', { name: 'Linus' }).focus();
		await userEvent.keyboard('{ArrowDown}');
		await expect(outline.getByTitle('Linus · rooms')).toHaveFocus();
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
	args={{ ...rooms, chat: remote({ ...releaseChat, pulls: [releaseChat.pulls[0]] }) }}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const pulls = within(canvas.getByRole('region', { name: 'Work' }));
		const row = (name: string) => pulls.getByText(name).closest('button')!;
		const pr = row('Optional private room names');
		await expect(pulls.queryByRole('button', { name: 'Done' })).toBeNull();
		pr.focus();
		await userEvent.keyboard('{ArrowRight}');
		for (const name of ['Changes', 'Checks', 'Other checks', 'Description']) {
			await userEvent.keyboard('{ArrowDown}');
			await expect(row(name)).toHaveFocus();
			await expect(row(name)).toHaveAttribute('aria-expanded', 'false');
		}
		await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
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
		await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowRight}{ArrowRight}');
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
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const pulls = within(canvas.getByRole('region', { name: 'Work' }));
		const title = pulls.getByRole('button', { name: /Optional private room names/ });
		await userEvent.click(title);
		await userEvent.tab();
		await expect(document.activeElement).toHaveAccessibleName(
			/^Show changes: \d+ added, \d+ removed$/
		);
		await userEvent.tab();
		await expect(pulls.getByRole('button', { name: 'Checks running · Show checks' })).toHaveFocus();
		await userEvent.tab();
		await expect(pulls.getByRole('button', { name: 'Sync 1 incoming commit' })).toHaveFocus();
		await userEvent.tab();
		await expect(pulls.getByRole('button', { name: 'Auto-merge' })).toHaveFocus();
		for (let i = 0; i < 4; i++) await userEvent.tab({ shift: true });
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
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const pulls = within(canvas.getByRole('region', { name: 'Work' }));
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
			...withReported(rooms.chat, {
				title: 'Add room invitations',
				state: 'merged',
				stats: { files: 2, additions: 3, deletions: 1 }
			}),
			unavailablePulls: [{ number: '7', url: 'https://github.com/other/client/pull/7' }]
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
									body: 'Members can invite others.',
									state: 'merged',
									stats: { files: 2, additions: 3, deletions: 1 }
								},
								checks: withRelease.checks!.items!.map((check) => ({ ...check, state: 'success' }))
							}
						}
					: { problem: 'Unavailable' }
		})
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const pulls = within(canvas.getByRole('region', { name: 'Work' }));
		// Its own merged one and the reported one, there from the start.
		const done = pulls.getByRole('button', { name: 'Done' });
		await expect(done).toHaveTextContent(/^Done 2$/);
		await expect(pulls.queryByText('Loading…')).toBeNull();
		await expect(pulls.getByRole('link', { name: '#7 Unavailable' })).toHaveAttribute(
			'href',
			'https://github.com/other/client/pull/7'
		);
		// The same count folded: three worktrees, one with a pull request, another pull request,
		// one out of reach, and Done.
		const section = pulls.getByRole('button', { name: 'Work' });
		await userEvent.click(section);
		await expect(section).toHaveTextContent(/^Work 6$/);
		await userEvent.click(section);
		await expect(pulls.queryByText('#4051')).toBeNull();
		await unfoldDone(pulls);
		const row = await pulls.findByRole('button', { name: /Add room invitations/ });
		await expect(pulls.getAllByText('#4051')).toHaveLength(1);
		// Opening it looks up the rest.
		await userEvent.click(row);
		await userEvent.click(pulls.getByText('Description'));
		await expect(pulls.getByText('Members can invite others.')).toBeVisible();
		await userEvent.click(pulls.getByText('Checks'));
		await expect(pulls.getByText('Desktop (Linux)')).toBeVisible();
		await userEvent.click(pulls.getByText('Changes'));
		await expect(await pulls.findByTitle('Modified: src/rooms.ts')).toBeVisible();
		await expect(pulls.getByText('Other checks')).toBeVisible();
	}}
/>
<Story
	name="Linked issues"
	args={{
		...rooms,
		chat: {
			...rooms.chat,
			issues: [
				{
					url: 'https://github.com/acme/chatto/issues/633',
					number: '633',
					repoId: 'chatto',
					title: 'Private rooms show their name to people who cannot join them',
					state: 'open'
				},
				{
					url: 'https://github.com/acme/chatto/issues/598',
					number: '598',
					repoId: 'chatto',
					title: 'Say why a room cannot be renamed',
					state: 'closed'
				},
				{ url: 'https://github.com/acme/chatto/issues/640', number: '640', repoId: 'chatto' },
				{
					url: 'https://github.com/acme/chatto/issues/999',
					number: '999',
					repoId: 'chatto',
					unavailable: true
				},
				{
					url: 'https://gitee.com/acme/chatto/issues/I6ABC1',
					number: 'I6ABC1',
					repoId: 'chatto',
					title: 'Named with letters',
					state: 'open'
				}
			]
		},
		issueLinks: {
			find: fn(async () => [
				{
					text: '#633',
					href: 'https://github.com/Acme/Chatto/issues/633',
					description: 'Private rooms show their name to people who cannot join them'
				},
				{
					text: '#641',
					href: 'https://github.com/acme/chatto/issues/641',
					description: 'Invite people to a room by link'
				}
			]),
			link: fn(async (url: string) => {
				if (url.includes('/pull/'))
					throw new Error('This is a pull request. Only issues can be linked.');
			}),
			unlink: fn(async () => {})
		}
	}}
	play={async ({ canvas, args, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const work = within(canvas.getByRole('region', { name: 'Work' }));
		const issue = work.getByRole('link', { name: /#633/ });
		await expect(issue).toHaveAttribute('href', '/repos/chatto/issues/633');
		await expect(within(issue).getByRole('img', { name: 'Open issue' })).toBeVisible();
		await expect(work.getByRole('img', { name: 'Closed issue' })).toBeVisible();
		// Not looked up yet, it has a number and a page. Without a page here, it leads to the forge.
		await expect(work.getByRole('link', { name: '#640' })).toHaveAttribute(
			'href',
			'/repos/chatto/issues/640'
		);
		await expect(work.getByRole('link', { name: '#999 Unavailable' })).toHaveAttribute(
			'href',
			'https://github.com/acme/chatto/issues/999'
		);
		await expect(work.getByRole('link', { name: /#I6ABC1/ })).toHaveAttribute(
			'href',
			'https://gitee.com/acme/chatto/issues/I6ABC1'
		);
		await userEvent.click(work.getByRole('button', { name: 'Unlink #598' }));
		await expect(args.issueLinks!.unlink).toHaveBeenCalledWith(
			'https://github.com/acme/chatto/issues/598'
		);

		const add = work.getByRole('button', { name: 'Link issue' });
		await userEvent.click(add);
		const field = () => work.getByRole('combobox', { name: 'Link issue' });
		await expect(field()).toHaveFocus();
		// What is linked already is not offered.
		await expect(await canvas.findByRole('option', { name: /#641/ })).toBeVisible();
		await expect(canvas.getAllByRole('option')).toHaveLength(1);
		await userEvent.keyboard('{Enter}');
		await expect(args.issueLinks!.link).toHaveBeenLastCalledWith(
			'https://github.com/acme/chatto/issues/641'
		);
		await waitFor(() => expect(work.queryByRole('combobox')).toBeNull());

		// An address is linked as it is. A refusal says why, and leaves what was typed.
		await userEvent.click(add);
		await userEvent.type(field(), 'https://github.com/acme/chatto/pull/4050{Enter}');
		await expect(await work.findByText(/Only issues can be linked/)).toBeVisible();
		await expect(field()).toHaveValue('https://github.com/acme/chatto/pull/4050');
		await userEvent.keyboard('{Escape}');
		await expect(work.queryByRole('combobox')).toBeNull();
		await expect(work.queryByText(/Only issues can be linked/)).toBeNull();

		// After a refusal the field stays, but its list never lies over what comes next.
		await userEvent.click(add);
		await userEvent.type(field(), 'https://github.com/acme/chatto/pull/4050{Enter}');
		await work.findByText(/Only issues can be linked/);
		await userEvent.clear(field());
		await userEvent.type(field(), 'Invite');
		await expect(await canvas.findByRole('option', { name: /#641/ })).toBeVisible();
		await userEvent.tab();
		await waitFor(() => expect(canvas.queryByRole('option')).toBeNull());
		await expect(field()).toHaveValue('Invite');
		await userEvent.click(field());
		await userEvent.keyboard('{Escape}');

		// Whoever goes on while an issue is being linked keeps the focus.
		const linking = Promise.withResolvers<void>();
		mocked(args.issueLinks!.link).mockReturnValueOnce(linking.promise);
		await userEvent.click(add);
		await userEvent.type(field(), 'https://github.com/acme/chatto/issues/641{Enter}');
		await userEvent.tab();
		const next = document.activeElement;
		await expect(next).not.toBe(field());
		linking.resolve();
		await waitFor(() => expect(work.queryByRole('combobox')).toBeNull());
		await expect(next).toHaveFocus();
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
		dismissPull: fn(async () => {}),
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
			unavailablePulls: [{ number: '4051', url: 'https://github.com/acme/chatto/pull/4051' }],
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
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		// The Outline is there from the start, and stays.
		await expect(canvas.getByRole('tab', { name: 'Outline', selected: true })).toBeVisible();
		await expect(canvas.queryByRole('tab', { name: 'Work' })).toBeNull();
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		for (const name of ['Todo', 'Team', 'Work']) {
			const heading = outline.getByRole('button', { name });
			// The team rarely changes, so only the work starts open.
			const open = name !== 'Team';
			await expect(heading).toHaveAttribute('aria-expanded', String(open));
			await userEvent.click(heading);
			await expect(heading).toHaveAttribute('aria-expanded', String(!open));
			if (open) await userEvent.click(heading);
		}
		const team = within(outline.getByRole('region', { name: 'Team' }));
		const work = within(outline.getByRole('region', { name: 'Work' }));
		// Three worktrees, one of them with a pull request, another pull request and Done.
		for (const [section, count] of [
			[team, 4],
			[work, 5]
		] as const) {
			await expect(section.getAllByRole('button', { expanded: false })).toHaveLength(count);
			await expect(section.getAllByRole('button', { expanded: true })).toHaveLength(1);
		}
		const pr = work.getByRole('button', { name: /Optional private room names/ });
		const local = work.getByRole('button', { name: 'feat/room-permissions' });
		// The starter checkbox and the agent picture share a column. So do their labels.
		const starter = outline.getByRole('textbox', { name: 'New todo' });
		const grace = team.getByRole('button', { name: 'Grace' });
		const left = (el: Element) => el.getBoundingClientRect().left;
		await expect(left(starter.previousElementSibling!)).toBe(left(grace.children[1]));
		await expect(left(starter) + parseFloat(getComputedStyle(starter).paddingLeft)).toBe(
			left(team.getByText('Grace'))
		);
		// Role, provider, model, effort and one worktree.
		await expect(grace).toHaveTextContent(/^Grace 5\s/);
		await expect(local).toHaveAttribute('aria-expanded', 'false');
		await expect(team.queryByRole('link')).toBeNull();
		await expect(work.queryByRole('link', { name: /^Pip/ })).toBeNull();
		for (const name of ['Terminals', 'Tasks', 'Checks', 'Changes'])
			await expect(work.queryByText(name)).toBeNull();
		// The next step is there while the row is folded.
		const merge = outline.getByRole('button', { name: 'Merge PR' });
		const placement = () => {
			const rect = merge.getBoundingClientRect();
			const origin = pr.getBoundingClientRect();
			return [rect.right - origin.left, rect.top - origin.top, rect.width];
		};
		const foldedPlacement = placement();
		await userEvent.click(merge);
		await expect(run).toHaveBeenLastCalledWith(
			'Linus',
			expect.objectContaining({ id: 'merge-pull', pullNumber: '4050' })
		);
		await expect(pr).toHaveAttribute('aria-expanded', 'false');
		for (const row of [work.getByRole('button', { name: 'Ada · rooms' }), pr, local])
			await userEvent.click(row);
		await expect(placement()).toEqual(foldedPlacement);
		const pip = team.getByRole('button', { name: /^Pip/ });
		await userEvent.click(pip);
		const session = team.getByRole('link', { name: /room-permissions.*Working/ });
		// Who is at work shows right after the name.
		for (const [row, name] of [
			[pip, 'Pip'],
			[session, /room-permissions/]
		] as const) {
			const working = within(row).getByRole('img', { name: 'Working' });
			const gap = left(working) - within(row).getByText(name).getBoundingClientRect().right;
			await expect(gap).toBeCloseTo(8);
		}
		const chevron = pip.querySelector('.disclosure-chevron')!;
		const resting = getComputedStyle(chevron).color;
		await userEvent.hover(pip);
		await expect(chevron).toHaveStyle({ color: resting });
		await expect(getComputedStyle(pip).color).not.toBe(resting);
		await userEvent.click(pip);
		await userEvent.click(team.getByRole('button', { name: 'Team' }));
		const reviews = work.getAllByRole('link', { name: /^Pip/ });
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
		await expect(outline.queryByText('#4049')).toBeNull();
		await expect(outline.getByRole('link', { name: '#4051 Unavailable' })).toHaveAttribute(
			'href',
			'https://github.com/acme/chatto/pull/4051'
		);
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
		const changes = outline.getAllByRole('button', { name: /^Changes/ })[0];
		const tasks = outline.getAllByRole('button', { name: /^Tasks/ })[1];
		await expect(within(pr.parentElement!).getByText('+54').parentElement).toHaveTextContent(
			'+54 −18'
		);
		await userEvent.click(outline.getByRole('button', { name: 'Create PR' }));
		await expect(run).toHaveBeenLastCalledWith(
			'Grace',
			expect.objectContaining({ id: 'create-pull' })
		);
		const pillSize = getComputedStyle(merge).fontSize;
		const controls = within(tasks.parentElement!);
		const runDefault = controls.getByRole('button', { name: 'Run Web server' });
		await expect(runDefault).toHaveTextContent('Run');
		const reviewChanges = within(changes.parentElement!).getByRole('link', {
			name: 'Review changes'
		});
		await expect(reviewChanges).toHaveTextContent('Review');
		for (const pill of [merge, runDefault, reviewChanges])
			await expect(getComputedStyle(pill).boxShadow).toBe('none');
		await userEvent.click(runDefault);
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Linus', tasks: ['web'] })
		);
		await userEvent.click(controls.getByRole('button', { name: 'Stop all' }));
		await expect(stopJob).toHaveBeenLastCalledWith({ workspaceId: 'Linus', job: 'web' });
		await expect(tasks).toHaveAttribute('aria-expanded', 'false');
		if (!toggle) {
			await userEvent.click(reviewChanges);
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
		const section = (name: string) =>
			within(pr.closest<HTMLElement>('[data-checkout]')!)
				.getByText(name, { selector: 'button span' })
				.closest('button')!;
		const checks = section('Checks');
		await expect(checks).toHaveAttribute('aria-expanded', 'false');
		await expect(changes).toHaveTextContent('1 uncommitted');
		await expect(getComputedStyle(within(checks).getByText('2 passed · 1 skipped')).fontSize).toBe(
			pillSize
		);
		await expect(parseFloat(getComputedStyle(checks).fontSize)).toBeGreaterThan(
			parseFloat(pillSize)
		);
		await userEvent.click(checks);
		const check = outline.getByText('Desktop (Linux)');
		await expect(check).toBeVisible();
		for (const node of [local, checks, changes, check.closest('li')!])
			await expect(node.offsetHeight).toBe(pr.offsetHeight);
		// Folded and open again, it is as it was.
		await userEvent.click(pr);
		await expect(outline.queryByText('Desktop (Linux)')).toBeNull();
		await userEvent.click(pr);
		await expect(outline.getByText('Desktop (Linux)')).toBeVisible();
		await unfoldDone(work);
		const merged = outline.getByRole('button', { name: /Update release notes/ });
		await userEvent.click(merged);
		const done = within(merged.closest<HTMLElement>('[data-checkout]')!);
		await userEvent.click(done.getByRole('button', { name: /^Changes/ }));
		await expect(await done.findByTitle('Modified: src/rooms.ts')).toBeVisible();
		await expect(outline.getByText('The pull request is unavailable.')).toBeVisible();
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
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const outline = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		await userEvent.click(outline.getByRole('button', { name: 'Team' }));
		await userEvent.click(outline.getByRole('button', { name: /Optional private room names/ }));
		for (const name of ['Checks', 'Changes'])
			await userEvent.click(within(outline.getByRole('region', { name: 'Work' })).getByText(name));
		const file = await outline.findByTitle(
			'Modified: src/proto/chatto/admin/v1/message_types_0.proto'
		);
		const scroller = file.closest<HTMLElement>('.workspace-outline')!;
		await expect(file.closest('.scroller')).toBe(scroller);
		await expect(outline.getByText('Desktop (Linux)').closest('.scroller')).toBe(scroller);
		await expect(file.getBoundingClientRect().left).toBeGreaterThan(
			outline.getByRole('button', { name: 'Application' }).getBoundingClientRect().left
		);
		await userEvent.click(outline.getByRole('button', { name: /Optional private room names/ }));
		await userEvent.click(outline.getByRole('button', { name: /Optional private room names/ }));
		scroller.scrollTop = scroller.scrollHeight;
		await expect(await outline.findByTitle('Modified: tests/rooms.test.ts')).toBeVisible();
		scroller.scrollTop = scroller.scrollHeight - 100 - scroller.clientHeight;
		await new Promise(requestAnimationFrame);
		const top = scroller.scrollTop;
		await expect(top).toBeGreaterThan(0);
		outlineWorkspace = 'Grace';
		await tick();
		if (toggle) await userEvent.click(canvas.getByRole('button', { name: 'Outline' }));
		const other = within(canvas.getByRole('tabpanel', { name: 'Outline' }));
		await expect(other.getByRole('button', { name: 'Team' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await expect(
			other.getByRole('button', { name: /Optional private room names/ })
		).toHaveAttribute('aria-expanded', 'false');
		await expect(other.queryByText('Desktop (Linux)')).toBeNull();
		await expect(other.queryByTitle('Modified: tests/rooms.test.ts')).toBeNull();
		await userEvent.click(other.getByRole('button', { name: /Optional private room names/ }));
		outlineWorkspace = 'Ada';
		await tick();
		if (toggle) await userEvent.click(canvas.getByRole('button', { name: 'Outline' }));
		const restored = within(await canvas.findByRole('tabpanel', { name: 'Outline' }));
		await expect(restored.getByRole('button', { name: 'Team' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		await expect(
			restored.getByRole('button', { name: /Optional private room names/ })
		).toHaveAttribute('aria-expanded', 'true');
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
	name="Artifacts"
	asChild
	beforeEach={() => {
		listings = { Ada: adasArtifacts };
	}}
	play={async ({ canvas, userEvent }) => {
		const tab = await canvas.findByRole('tab', { name: 'Artifacts' });
		await expect(tab).toHaveAttribute('aria-selected', 'false');
		await userEvent.click(tab);
		const pane = within(await canvas.findByRole('tabpanel', { name: 'Artifacts' }));
		const names = () =>
			pane
				.getAllByRole('button')
				.map((row) => row.getAttribute('aria-label') ?? row.textContent?.trim());
		// Folders first and folded, then files, each by name. Only what is open is followed.
		await expect(names()).toEqual(['mockups', 'research', 'plan.md', 'room-list-dark.png']);
		const below = () => followed.filter((key) => !key.endsWith('/')).toSorted();
		await expect(below()).toEqual([]);
		await userEvent.click(pane.getByRole('button', { name: 'mockups' }));
		await userEvent.click(pane.getByRole('button', { name: 'rooms' }));
		const open = ['mockups', 'rooms', 'narrow.png', 'wide.png'];
		await expect(names().slice(0, 5)).toEqual([...open, 'research']);
		await expect(below()).toEqual(['Ada/mockups', 'Ada/mockups/rooms']);
		// Folded away with what holds it, and as it was when that opens again.
		await userEvent.click(pane.getByRole('button', { name: 'mockups' }));
		await expect(below()).toEqual([]);
		await userEvent.click(pane.getByRole('button', { name: 'mockups' }));
		await expect(names().slice(0, 4)).toEqual(open);
		listings = { Ada: folders('mockups/index.md', ...adasFiles) };
		await waitFor(() => expect(names().slice(0, 5)).toEqual([...open, 'index.md']));
		// An open folder that is removed is gone, with what was open in it.
		listings = { Ada: folders('plan.md') };
		await waitFor(() => expect(names()).toEqual(['plan.md']));
		await expect(below()).toEqual([]);
		await fireEvent.contextMenu(pane.getByRole('button', { name: 'plan.md' }));
		await userEvent.click(await canvas.findByRole('menuitem', { name: 'Show in Finder' }));
		await expect(revealNotes).toHaveBeenCalledWith({
			workspaceId: 'Ada',
			path: '.context/plan.md'
		});
		await userEvent.click(pane.getByRole('button', { name: 'plan.md' }));
		await expect(await canvas.findByRole('tab', { name: /^plan\.md/ })).toHaveAttribute(
			'aria-selected',
			'true'
		);
	}}
>
	<TeamChat {...rooms} execution={withArtifacts} navigation={artifactNavigation} />
	<ContextMenu />
</Story>

<Story
	name="Artifacts of several checkouts"
	asChild
	beforeEach={() => {
		missingTrees = [];
		listings = {
			Ada: adasArtifacts,
			Grace: { '': { folders: [], files: ['permissions-dialog.png'], cut: true } }
		};
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(await canvas.findByRole('tab', { name: 'Artifacts' }));
		const pane = within(await canvas.findByRole('tabpanel', { name: 'Artifacts' }));
		const lead = pane.getByRole('button', { name: /^Ada · rooms/ });
		const grace = pane.getByRole('button', { name: /^feat\/room-permissions/ });
		await expect(pane.getByText('Not all files are shown.')).toBeVisible();
		await userEvent.click(lead);
		await expect(pane.queryByRole('button', { name: 'plan.md' })).toBeNull();
		await userEvent.click(grace);
		await expect(pane.queryByText('Not all files are shown.')).toBeNull();
		await userEvent.click(lead);
		await userEvent.click(grace);
		// A forge that restarted knows nothing yet: the files stay.
		listings = { Ada: null, Grace: null };
		await tick();
		await expect(pane.getByRole('button', { name: 'plan.md' })).toBeVisible();
		// Only one checkout has files: no headings.
		listings = { Ada: adasArtifacts, Grace: folders() };
		await waitFor(() => expect(pane.queryByRole('button', { name: /^Ada · rooms/ })).toBeNull());
		// Nothing is left to show.
		const none = folders();
		const gone = () =>
			waitFor(() => expect(canvas.queryByRole('tab', { name: 'Artifacts' })).toBeNull());
		listings = { Ada: none, Grace: none };
		await gone();
		// Files that come later do not bring the tab to the front again.
		listings = { Ada: adasArtifacts, Grace: none };
		const back = await canvas.findByRole('tab', { name: 'Artifacts' });
		await expect(back).toHaveAttribute('aria-selected', 'false');
		await expect(canvas.getByRole('tab', { name: 'Outline', selected: true })).toBeVisible();
		// A worktree that is gone has nothing to open. Restored, it has.
		missingTrees = ['Ada'];
		await gone();
		missingTrees = [];
		await canvas.findByRole('tab', { name: 'Artifacts', selected: false });
	}}
>
	<TeamChat {...rooms} execution={withArtifacts} navigation={artifactNavigation} />
</Story>

<Story
	name="Artifacts in a large folder"
	asChild
	beforeEach={() => {
		const frames = Array.from(
			{ length: 5000 },
			(_, i) => `frame-${String(i).padStart(4, '0')}.png`
		);
		listings = {
			Ada: {
				'': { folders: ['frames'], files: ['plan.md'], cut: false },
				frames: { folders: [], files: frames, cut: true }
			}
		};
	}}
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(await canvas.findByRole('tab', { name: 'Artifacts' }));
		const panel = await canvas.findByRole('tabpanel', { name: 'Artifacts' });
		await userEvent.click(within(panel).getByRole('button', { name: 'frames' }));
		const rows = () => panel.querySelectorAll('li button').length;
		// Drawn some at a time, more as the end comes near.
		await waitFor(() => expect(rows()).toBeGreaterThan(100));
		await expect(rows()).toBeLessThan(1000);
		await expect(within(panel).queryByText('Not all files are shown.')).toBeNull();
		const before = rows();
		const scroller = panel.querySelector('.scroller')!;
		scroller.scrollTop = scroller.scrollHeight;
		await waitFor(() => expect(rows()).toBeGreaterThan(before));
		await expect(rows()).toBeLessThan(2000);
	}}
>
	<TeamChat {...rooms} execution={withArtifacts} navigation={artifactNavigation} />
</Story>

<Story
	name="Closed Artifacts stay closed"
	asChild
	beforeEach={() => {
		listings = { Ada: adasArtifacts };
	}}
	play={async ({ canvas, userEvent }) => {
		const tab = await canvas.findByRole('tab', { name: 'Artifacts' });
		await userEvent.click(
			within(tab.closest('[draggable]') as HTMLElement).getByRole('button', { name: 'Close' })
		);
		listings = { Ada: folders('new.png', ...adasFiles) };
		await waitFor(() => expect(canvas.queryByRole('tab', { name: 'Artifacts' })).toBeNull());
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		await fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', metaKey: mac, ctrlKey: !mac });
		await userEvent.click(await canvas.findByRole('option', { name: /^Artifacts/ }));
		await canvas.findByRole('tab', { name: 'Artifacts', selected: true });
	}}
>
	<TeamChat {...rooms} execution={withArtifacts} navigation={artifactNavigation} />
</Story>

<Story
	name="Pull request links in a long Outline"
	asChild
	beforeEach={() => {
		linkedSearch = '';
		localStorage.setItem(
			'geordi:team-layout:Ada',
			JSON.stringify({
				main: singleGroup(['chat']),
				side: { ...singleGroup(['outline', 'scratchpad']), active: 'scratchpad' }
			})
		);
	}}
	play={async ({ canvas, userEvent }) => {
		const list = () =>
			canvas.queryByRole('tabpanel', { name: 'Outline' })?.querySelector('.scroller');
		const row = () => canvas.getByRole('button', { name: /Scoped role assignments/ });
		// Long enough for the sidebar to slide in and for what restores a position to run.
		const settle = () => new Promise((resolve) => setTimeout(resolve, 500));
		async function arrived() {
			await waitFor(() => expect(row()).toHaveFocus());
			await settle();
			const { top, bottom } = list()!.getBoundingClientRect();
			const at = row().getBoundingClientRect();
			await expect(list()!.scrollTop).toBeGreaterThan(0);
			await expect(at.top).toBeGreaterThanOrEqual(top);
			await expect(at.bottom).toBeLessThanOrEqual(bottom);
			await expect(row()).toHaveAttribute('aria-expanded', 'true');
		}
		async function follow() {
			if (narrow()) await userEvent.click(canvas.getByRole('button', { name: 'Team Chat' }));
			await userEvent.click(canvas.getByRole('link', { name: '#4042' }));
		}
		// Behind another tab, the Outline is made anew.
		await userEvent.click(await canvas.findByRole('link', { name: '#4042' }));
		await arrived();
		list()!.scrollTop = 0;
		await settle();
		// It has no checks: their row is not there, so the pull request itself is gone to.
		await userEvent.click(canvas.getByRole('button', { name: 'Work' }));
		await expect(canvas.queryByRole('button', { name: /Scoped role assignments/ })).toBeNull();
		linkedSearch = '?work=4042';
		await arrived();
		list()!.scrollTop = 0;
		await settle();
		if (!narrow()) {
			const mac = /Mac|iPhone|iPad/.test(navigator.platform);
			await fireEvent.keyDown(document.body, {
				code: 'KeyB',
				metaKey: mac,
				ctrlKey: !mac,
				altKey: true
			});
			await waitFor(() => expect(list()).toBeUndefined());
		}
		await follow();
		await arrived();
		// Another address is a new request, also when it leads to the same place.
		linkedSearch = '?work=999';
		await tick();
		await userEvent.click(canvas.getByRole('tab', { name: 'Scratchpad' }));
		linkedSearch = '?work=all';
		await waitFor(() =>
			expect(canvas.getByRole('tab', { name: 'Outline', selected: true })).toBeVisible()
		);
		// News while the address stays the same leaves the person where they are.
		await userEvent.click(canvas.getByRole('tab', { name: 'Scratchpad' }));
		linkedNews++;
		await settle();
		await expect(canvas.getByRole('tab', { name: 'Scratchpad', selected: true })).toBeVisible();
	}}
>
	<TeamChat
		{...rooms}
		workSearch={linkedSearch}
		scratchpad={{ text: scratchSource, save: saveNotes }}
		chat={{
			...rooms.chat,
			posts: [{ ...rooms.chat.posts[0], text: 'Have a look at #4042.' }],
			pullDetails: {},
			pulls: [
				...Array.from({ length: 40 }, (_, i) => ({
					...rooms.chat.pulls[0],
					number: String(3900 + i),
					title: 'Earlier change ' + (i + linkedNews),
					checks: undefined
				})),
				{ ...rooms.chat.pulls.find((p) => p.number === '4042')!, checks: undefined }
			]
		}}
	/>
</Story>

<Story
	name="Outline live refresh"
	asChild
	beforeEach={() => {
		liveChat = withReported(rooms.chat, { title: 'Add room invitations', state: 'merged' });
	}}
	play={async ({ canvas, userEvent }) => {
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
		const list = canvas.getByRole('region', { name: 'Work' });
		await unfoldDone(within(list));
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
		const title = 'Updated invitation title';
		liveChat = withReported(rooms.chat, { title, state: 'merged' });
		await tick();
		await expect(row).toHaveTextContent(title);
	}}
>
	<TeamChat
		{...rooms}
		chat={liveChat}
		dismissPull={async () => {}}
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
		const toggle = canvas.queryByRole('button', { name: 'Outline' });
		if (toggle) await userEvent.click(toggle);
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
		return () => {
			notesAvailable = true;
		};
	}}
	play={async ({ canvas, userEvent }) => {
		const { outline, title } = await showOutline(canvas);
		const pr = () => title(/Optional private room names/);
		const tree = (id: string) =>
			outline.getAllByRole('button').find((b) => b.closest(`[data-checkout="${id}"]`))!;
		const linus = () => within(tree('Linus').closest<HTMLElement>('[data-checkout]')!);
		const notes = () => linus().queryByRole('button', { name: /^Release notes/ });
		const input = () => outline.findByRole('textbox', { name: 'Change note text' });

		await userEvent.click(title('Linus · rooms'));
		await userEvent.click(title('feat/room-permissions'));
		await userEvent.click(notes()!);
		await userEvent.click(await linus().findByRole('button', { name: /^Edit / }));
		const body = 'Name your private room later.';
		await userEvent.clear(await input());
		await userEvent.type(await input(), body);

		// Its pull request takes over the row, with all that is open in it and the draft.
		const draft = await input();
		liveChat = linkRooms('4050');
		await tick();
		await expect(pr()).toHaveAttribute('aria-expanded', 'true');
		await expect(await input()).toBe(draft);
		await expect(draft).toHaveValue(body);

		// While its checkout is gone the notes are too, also for the command palette.
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		const page = within(document.body);
		async function find(text: string) {
			await fireEvent.keyDown(document.body, { code: 'KeyK', metaKey: mac, ctrlKey: !mac });
			const box = await page.findByRole('combobox', { name: 'Go to or do in this workspace' });
			await userEvent.type(box, text);
		}
		const command = () => page.queryByRole('option', { name: /^Release notes.*Linus/ });
		notesAvailable = false;
		await tick();
		await expect(notes()).toBeNull();
		await find('release notes');
		await expect(
			page.getByRole('option', { name: /^Release notes.*room-permissions/ })
		).toBeVisible();
		await expect(command()).toBeNull();
		await userEvent.keyboard('{Escape}');
		notesAvailable = true;
		await tick();
		await expect(outline.getByRole('textbox', { name: 'Change note text' })).toHaveValue(body);
		editReleaseNote.mockRejectedValueOnce(new Error('The note changed.'));
		await userEvent.click(outline.getByRole('button', { name: 'Save' }));
		await expect(await outline.findByText('The note changed.')).toBeVisible();
		await userEvent.click(outline.getByRole('button', { name: 'Save' }));
		await expect(editReleaseNote).toHaveBeenLastCalledWith({
			workspaceId: 'Linus',
			path: '.sweet/linus-note.md',
			original: 'You can create private rooms without a name.',
			body
		});
		await expect(await outline.findByRole('button', { name: 'Edit linus-note.md' })).toBeVisible();

		await userEvent.click(pr());

		// The command palette leads to where they are.
		await find('release notes');
		await userEvent.click(command()!);
		await waitFor(() => expect(notes()).toHaveFocus());
		await expect(notes()).toHaveAttribute('aria-expanded', 'true');

		// Without its pull request, dismissed, the row is about the worktree again.
		liveChat = linkRooms('4050', true);
		await tick();
		await expect(title('Linus · rooms')).toHaveAttribute('aria-expanded', 'true');
		await expect(notes()).toHaveAttribute('aria-expanded', 'true');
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
		await showOutline(canvas);
		const pulls = within(canvas.getByRole('region', { name: 'Work' }));
		await userEvent.click(pulls.getByRole('button', { name: /Optional private room names/ }));
		// Each worktree has a row in it, with what is its own.
		for (const name of ['Linus · rooms', 'feat/room-permissions'])
			await userEvent.click(pulls.getByRole('button', { name }));
		const notes = pulls.getAllByRole('button', { name: /^Release notes/ });
		await expect(notes).toHaveLength(2);
		await userEvent.click(notes.find((n) => n.closest('[data-checkout="Grace"]'))!);
		await expect(
			await pulls.findByRole('button', { name: 'Edit quiet-room-owl.md' })
		).toBeVisible();
		await expect(pulls.queryByRole('button', { name: 'Edit linus-note.md' })).toBeNull();
		// Its shortcuts act on its worktree, without asking which of the two.
		runTasks.mockClear();
		const mac = /Mac|iPhone|iPad/.test(navigator.platform);
		await fireEvent.keyDown(document.activeElement!, {
			code: 'KeyR',
			metaKey: mac,
			ctrlKey: !mac,
			altKey: true
		});
		await expect(runTasks).toHaveBeenLastCalledWith(
			expect.objectContaining({ workspaceId: 'Grace' })
		);
		if (narrow()) return;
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
		await showOutline(canvas);
		const pulls = within(canvas.getByRole('region', { name: 'Work' }));
		await userEvent.click(pulls.getByRole('button', { name: /Optional private room names/ }));
		await userEvent.click(pulls.getByRole('button', { name: /^Release notes/ }));
		const file = await pulls.findByTitle('Open .sweet/linus-note.md');
		if (narrow()) return;
		// With nothing local to compare, its file opens in the pull request's diff.
		await userEvent.click(file);
		await expect(await canvas.findByRole('tabpanel', { name: /#4050/ })).toBeVisible();
		await expect(canvas.queryByText(/no longer part of/)).toBeNull();
	}}
/>

<Story
	name="Reference pills"
	play={async ({ canvas, userEvent }) => {
		const editor = canvas.getByRole('combobox', { name: 'Message' });
		await userEvent.type(editor, 'Check #4050{Tab}with @Gr{Tab}using /rev{Tab}');
		const pull = within(editor).getByRole('link', { name: '#4050' });
		const bounds = pull.getBoundingClientRect();
		const sameHeight = (node: Element) =>
			expect(node.getBoundingClientRect().height).toBe(bounds.height);
		for (const pill of [
			within(editor).getByRole('button', { name: 'Remove @Grace' }),
			within(editor).getByRole('link', { name: '/review' })
		]) {
			await sameHeight(pill);
			if (!narrow()) await expect(pill.getBoundingClientRect().top).toBe(bounds.top);
			await expect(pill.querySelector('.reference-icon')!.getBoundingClientRect().height).toBe(16);
		}
		await sameHeight(within(canvas.getByRole('log')).getByRole('link', { name: '#4050' }));
		for (const target of [
			pull,
			within(canvas.getByRole('log')).getByRole('link', { name: '#4050' })
		]) {
			await expect(target).toHaveClass('tone-ok');
			await expect(target).toHaveAttribute(
				'title',
				'Open pull request · Optional private room names'
			);
			await expect(target.querySelector('.reference-icon')).toBeVisible();
		}
		await expect(
			within(editor).getByRole('button', { name: 'Remove @Grace' }).querySelector('svg')
		).toBeVisible();
		await expect(within(editor).getByRole('link', { name: '/review' })).toHaveAttribute(
			'href',
			'/workspaces/Ada?skill=review'
		);
		await fireEvent.click(pull);
		await waitFor(() =>
			expect(canvas.getByRole('button', { name: /Optional private room names/ })).toHaveFocus()
		);
		const todo = canvas.getByRole('textbox', { name: 'New todo' });
		await userEvent.click(todo);
		await userEvent.keyboard('Ask @Lin{Tab}about #4050{Tab}{Enter}');
		await waitFor(() =>
			expect(todoList.items[0]?.text).toContain('[@Linus](/workspaces/Ada?agent=Linus)')
		);
		const list = within(canvas.getByRole('region', { name: 'Todo' }));
		await expect(list.getByRole('link', { name: '#4050' })).toHaveClass('tone-ok');
		await sameHeight(list.getByRole('link', { name: '@Linus' }));
		// Wherever it is, it leads to the one row the pull request has under Work.
		const work = () => within(canvas.getByRole('region', { name: 'Work' }));
		const arrived = () =>
			waitFor(() =>
				expect(work().getByRole('button', { name: /Optional private room names/ })).toHaveFocus()
			);
		await userEvent.click(list.getByRole('link', { name: '#4050' }));
		await arrived();
		referenceState = 'closed';
		await tick();
		for (const target of [pull, list.getByRole('link', { name: '#4050' })]) {
			await expect(target).toHaveClass('tone-danger');
			await expect(target).not.toHaveClass('tone-ok');
			await expect(target).toHaveAttribute(
				'title',
				'Closed pull request · Optional private room names'
			);
		}
		await expect(todoList.items[0]?.text).toContain('Open pull request');
		referenceState = 'open';
		await tick();
		await expect(list.getByRole('link', { name: '@Linus' }).querySelector('svg')).toBeVisible();
		await userEvent.click(canvas.getByRole('tab', { name: 'Scratchpad' }));
		const pad = await canvas.findByRole('textbox', { name: 'Scratchpad' });
		await userEvent.click(pad);
		window.getSelection()?.collapse(pad.lastElementChild!, pad.lastElementChild!.childNodes.length);
		await userEvent.keyboard('{Enter}Review #4050{Tab}with @');
		await expect(canvas.getByRole('listbox', { name: 'References' })).toBeVisible();
		await expect(within(pad).getByRole('link', { name: '#4050' })).toBeVisible();
		await sameHeight(within(pad).getByRole('link', { name: '@Grace' }));
		await expect(within(pad).getByText('#4021')).toHaveClass('tone-merged');
		await expect(within(pad).getByText('#4034')).toHaveClass('tone-ok');
		referenceState = 'merged';
		await tick();
		for (const target of [
			pull,
			within(pad).getByText('#4050'),
			within(canvas.getByRole('log')).getByRole('link', { name: '#4050' })
		]) {
			await expect(target).toHaveClass('tone-merged');
			await expect(target).toHaveAttribute(
				'title',
				'Merged pull request · Optional private room names'
			);
		}
		await expect(within(pad).getByRole('link', { name: '#4050' })).toHaveAttribute(
			'title',
			'Open pull request · Optional private room names'
		);
		await userEvent.click(within(canvas.getByRole('log')).getByRole('link', { name: '#4050' }));
		await arrived();
	}}
	asChild
	beforeEach={() => {
		todoList = emptyTodos;
		referenceState = 'open';
	}}
>
	<TeamChat
		{...review}
		chat={{
			...review.chat,
			todos: todoList,
			pullDetails: { ...review.chat.pullDetails, '4050': { ...ready, state: referenceState } },
			pulls: review.chat.pulls.map((p) =>
				p.number === '4050' ? { ...p, state: referenceState } : p
			)
		}}
		{saveTodo}
		controls={{ completions: [{ text: '/review', description: 'Review changes' }] }}
		scratchpad={{
			text: 'Check [@Grace](/workspaces/Ada?agent=Grace) before release.\n\n- [#4021](https://github.com/acme/chatto/pull/4021 "Merged pull request · Update room icons") updated the icons.\n- [#4034](https://github.com/acme/chatto/issues/4034 "Open issue · Check keyboard navigation") needs a keyboard test.\n- See [$Room permissions](/workspaces/Grace).',
			save: async () => {}
		}}
	/>
</Story>

<Story
	name="Workspace at desktop minimum width"
	args={{ ...rooms }}
	play={async ({ canvas }) => {
		await atWidth(async (resize) => {
			for (const width of [1024, 840, 760, 840]) {
				await resize(width);
				await waitFor(() => {
					expect(canvas.getByRole('region', { name: 'Team chat' })).toBeVisible();
					if (width === 760) expect(canvas.getByRole('button', { name: 'Outline' })).toBeVisible();
					else expect(canvas.getByRole('tabpanel', { name: 'Outline' })).toBeVisible();
				});
			}
		});
	}}
/>

<Story
	name="Review from sidebar"
	globals={{ theme: 'dark' }}
	args={{
		...rooms,
		workSearch: '?changes=Grace&resume',
		watchChanges: (key) => {
			const watched = rooms.watchChanges(key);
			return {
				get current() {
					const view = watched.current;
					if (view?.id !== 'Grace') return view;
					return {
						...view,
						files: [
							{
								path: 'src/access.ts',
								status: 'modified' as const,
								added: 3,
								removed: 1,
								version: '1'
							},
							...(view.files ?? [])
						]
					};
				}
			};
		}
	}}
	beforeEach={() => {
		const seen = { path: 'src/access.ts', version: '1' };
		setViewed('Grace', seen, true);
		return () => setViewed('Grace', seen, false);
	}}
	play={async ({ canvas }) => {
		await expect(
			await canvas.findByRole('button', { name: 'Choose file: src/permissions.ts' })
		).toBeVisible();
		await expect(canvas.getByText('2 of 2')).toBeVisible();
		await atWidth(async (resize) => {
			const user = userEvent.setup();
			const go = async (name: string) => user.click(await canvas.findByRole('button', { name }));
			await resize(390);
			await go('Outline');
			await go('Team Chat');
			await expect(canvas.getByRole('tabpanel', { name: /Chat/ })).toBeVisible();
			await go('Outline');
			await go('Diff');
			await expect(
				await canvas.findByRole('button', { name: 'Choose file: src/permissions.ts' })
			).toBeVisible();
			await expect(canvas.getByText('2 of 2')).toBeVisible();
			await resize(840);
			await expect(await canvas.findByRole('tab', { name: 'Outline' })).toBeVisible();
			await expect(canvas.queryByRole('button', { name: 'Outline' })).toBeNull();
		});
	}}
/>

<Story
	name="First message in a new worktree"
	asChild
	beforeEach={() => {
		firstChat.posts = [];
	}}
	play={async ({ canvas }) => {
		await expect(await canvas.findByText('Your worktree is ready')).toBeVisible();
		await expect(canvas.getByText('Send Ada your first message.')).toBeVisible();
		await expect(
			within(canvas.getByRole('region', { name: 'Team chat' })).getByRole('button', {
				name: 'Open terminal'
			})
		).toBeEnabled();
		await userEvent.type(
			canvas.getByRole('combobox', { name: 'Message' }),
			'Review the API{Enter}'
		);
		const log = within(await canvas.findByRole('log'));
		await waitFor(() => expect(log.getByText('Review the API')).toBeVisible());
		await expect(canvas.queryByText('Your worktree is ready')).toBeNull();
	}}
>
	<TeamChat
		{...rooms}
		chat={firstChat}
		{execution}
		send={async (text) => {
			firstChat.posts = [{ seq: 1, author: null, text, mentions: [], at }];
		}}
	/>
</Story>
