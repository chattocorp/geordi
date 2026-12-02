<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { fn } from 'storybook/test';
	import { agentName } from '@geordi/ui/agents';
	import type {
		OutlineNode,
		OutlineStep,
		OutlineTurn,
		OutlineWorkspace
	} from '#lib/server/views.ts';
	import TurnOutline from './TurnOutline.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Turn outline', component: TurnOutline });

	/** A turn; `reply`, where its steps are not given, is all the agent said in it. */
	const turn = (
		at: string,
		{ reply, ...fields }: Partial<OutlineTurn> & { reply?: string }
	): OutlineTurn => ({
		at: `2026-12-02T10:${at}:00.000Z`,
		message: null,
		error: null,
		children: [],
		steps: reply ? [{ kind: 'text', text: reply }] : [],
		...fields
	});
	const tool = (
		icon: string,
		...title: [string, boolean][]
	): Extract<OutlineStep, { kind: 'tool' }> => ({
		kind: 'tool',
		icon,
		title: title.map(([text, code]) => ({ text, code }))
	});
	/** An agent: a workspace's own (named after its kind), or one beside it (by its name). */
	const agentOf = (
		id: string,
		title: string,
		turns: OutlineTurn[],
		fields: Partial<OutlineNode> = {}
	): OutlineNode => ({
		id,
		title,
		name: agentName[fields.agent ?? 'claude'],
		agent: 'claude',
		suggestion: null,
		status: 'idle',
		asking: false,
		createdAt: turns[0]?.at ?? '2026-12-02T10:00:00.000Z',
		turns,
		queued: [],
		queuedImages: [],
		...fields
	});
	/** A workspace with its own agent, and any working beside it. */
	const workspace = (
		id: string,
		title: string,
		turns: OutlineTurn[],
		fields: Partial<OutlineNode> = {},
		beside: OutlineNode[] = []
	): OutlineWorkspace => ({
		id,
		title,
		repoId: 'geordi',
		repository: 'geordi',
		agents: [agentOf(id, title, turns, fields), ...beside]
	});

	const node = workspace(
		'root',
		'Turn outline view',
		[
			turn('00', {
				acknowledged: true,
				message:
					'I have a stupid idea for an alternative UI for Geordi that I would like to prototype as a second main panel tab.\n\nIt should work essentially like an outline, a tree, where the root is the current workspace. Each agent turn is listed underneath it, with agents getting a new MCP tool that lets them provide a 1-line summary of what they did in the turn, and whether user attention is required. The user only sees these summaries, but can click on them to view the entire agent turn end message. Child workspaces of the workspace basically become branches in this tree.',
				summary: 'Talked through the outline idea and its open questions',
				reply:
					'Yes, it makes sense. It is a **digest view** of the work.\n\n- One line per turn\n- Children as branches'
			}),
			turn('05', {
				acknowledged: true,
				message: 'Yes, go ahead',
				summary: 'Split the work: server view and tool, and the outline tab',
				reply: 'I started two agents.',
				children: [
					workspace(
						'server',
						'Outline server view',
						[
							turn('06', {
								message: 'Add a summarize_turn tool and an outline view',
								summary: 'Added summarize_turn and the outline view, with tests',
								attention: 'review',
								reply: 'Done. The view sends the tree.'
							})
						],
						{ createdAt: '2026-12-02T10:06:00.000Z' }
					),
					workspace(
						'ui',
						'Outline tab',
						[
							turn('07', {
								message: 'Draw the outline tab',
								reply: '## Outline tab\n\nThe tab shows one line per turn.'
							}),
							turn('09', {
								message: 'Indent less',
								running: true,
								steps: [
									{ kind: 'text', text: 'Looking at how deep the rows go.' },
									{ kind: 'message', text: 'Keep the guides, though' },
									tool('icon-[lucide--file-text]', ['Read ', false], ['TurnOutline.svelte', true]),
									{ ...tool('icon-[lucide--square-terminal]', ['pnpm check', true]), running: true }
								]
							})
						],
						{
							agent: 'codex',
							status: 'running',
							createdAt: '2026-12-02T10:07:00.000Z',
							queued: ['Then make the folded rows say how many children they have']
						}
					)
				]
			}),
			turn('12', {
				acknowledged: true,
				message: 'Should the outline replace the conversation?',
				summary:
					'Weighed replacing the conversation with the outline against keeping both tabs side by side, and found that both have merit; needs your call',
				attention: 'decision',
				reply: 'Two options: keep both tabs, or make the outline the default.'
			}),
			turn('14', { message: 'Run the tests', error: 'Stopped' }),
			turn('16', {
				message: 'Try again',
				summary: 'Tests pass; the outline is ready to merge',
				attention: 'decision',
				replies: ['Merge it', 'Open a draft PR first'],
				reply: 'All 888 tests pass.',
				children: [
					workspace(
						'release',
						'Release notes',
						[
							turn('17', {
								message: 'Write the release note',
								running: true,
								steps: [
									{ kind: 'text', text: 'Two ways to word it.' },
									{
										kind: 'question',
										id: 'q1',
										open: true,
										answers: null,
										questions: [
											{
												question: 'Which wording should the release note use?',
												header: 'Wording',
												multiSelect: false,
												options: [
													{ label: 'Outline tab', description: 'Name the tab' },
													{ label: 'A tree of the work', description: 'Say what it is' }
												]
											}
										]
									}
								]
							})
						],
						{ status: 'running', asking: true, createdAt: '2026-12-02T10:17:00.000Z' }
					)
				],
				steps: [
					{ kind: 'text', text: 'Running the whole suite again, as it stopped last time.' },
					tool('icon-[lucide--square-terminal]', ['pnpm test', true]),
					{
						...tool('icon-[lucide--square-terminal]', ['pnpm --filter @geordi/web test', true]),
						failed: true
					},
					tool('icon-[lucide--file-pen]', ['Edit ', false], ['vitest.config.ts', true]),
					tool('icon-[lucide--square-terminal]', ['pnpm test', true]),
					{
						kind: 'text',
						text: 'All **888** tests pass. The one failure was a story that timed out under load; I gave the browser tests a longer timeout.'
					}
				]
			})
		],
		{},
		// an agent working beside the workspace's own, in its worktree
		[
			agentOf(
				'reviewer',
				'Review the outline',
				[
					turn('15', {
						message: 'Review the outline tab for anything that reads badly',
						summary: 'Reviewed the outline tab: two small issues, both fixed',
						attention: 'review',
						reply: 'Two rows were cut short too early; fixed both.'
					})
				],
				{
					agent: 'codex',
					name: 'Review the outline',
					createdAt: '2026-12-02T10:15:00.000Z',
					suggestion: 'Now check the dark mode too'
				}
			)
		]
	);
	const onsay = fn(async () => {});
	const onacknowledge = fn(async () => {});
	const onanswer = fn(async () => {});
	const onunqueue = fn(async () => {});
</script>

<Story
	name="Tree"
	args={{ node, onsay, onacknowledge, onanswer, onunqueue, href: (id: string) => `#${id}` }}
/>

<Story name="Empty" args={{ node: workspace('new', 'New workspace', []) }} />
