import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page, userEvent } from 'vitest/browser';
import type { Harness, Preset } from '@geordi/protocol';
import { listPresets } from '../../../routes/workspaces.remote';
import NewWorkspace from './NewWorkspace.svelte';

vi.mock('../../../routes/repos.remote', () => ({
	registerRepo: {},
	findReferences: async () => [
		{
			number: '37',
			kind: 'issue',
			state: 'open',
			title: 'Improve colours',
			url: 'https://example.com/site/issues/37'
		}
	]
}));
vi.mock('../../../routes/workspaces.remote', () => {
	const field = (name: string) => {
		let text = $state('');
		return {
			as: (type: string, value?: string) => ({
				name,
				type,
				get value() {
					return value ?? text;
				},
				oninput: (event: Event) => {
					text = (event.target as HTMLTextAreaElement).value;
				}
			}),
			set: (next: string) => (text = next),
			value: () => text,
			issues: () => undefined
		};
	};
	const fields = Object.fromEntries(
		[
			...['prompt', 'images', 'pills', 'repoId', 'alongside', 'base', 'issue'],
			...['agent', 'model'],
			...['effort', 'permissionMode', 'preset', 'presetLabel']
		].map((name) => [name, field(name)])
	);
	return {
		createWorkspace: { fields, pending: 0, enhance: () => ({}) },
		findFiles: vi.fn(async () => []),
		composerPaths: vi.fn(async () => []),
		listBranches: vi.fn(async () => ({ start: 'main', branches: ['main', 'topic'] })),
		listPresets: vi.fn()
	};
});
const navigation = vi.hoisted(() => ({ first: false }));
vi.mock('#lib/live.svelte.ts', () => {
	const efforts = ['medium', 'high'];
	const harnesses: Harness[] = [
		{
			agent: 'claude',
			models: ['Opus', 'Sonnet'].map((name) => ({ id: name.toLowerCase(), name, efforts })),
			efforts,
			permissionModes: ['sandboxed', 'full-access']
		},
		{ agent: 'codex', models: [], efforts: [], permissionModes: ['sandboxed'] }
	];
	return {
		follow: (view: string) => ({
			current:
				view === 'navigation'
					? {
							harnesses,
							repos: [{ id: 'site', name: 'Site' }],
							workspaces: navigation.first
								? []
								: [{ id: 'colours', repoId: 'site', title: 'Soften the colours' }]
						}
					: undefined
		})
	};
});

const roles: Preset[] = [
	{ name: 'lead', label: 'Lead role', description: 'Leads', agent: 'codex' },
	{ name: 'review', label: 'Reviewer', description: 'Reviews', agent: 'claude' }
];
const button = (name: RegExp) => page.getByRole('button', { name });
const option = (name: RegExp) => page.getByRole('option', { name });
/** What would be sent. */
const sent = (name: string) =>
	document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;

/** The roles as asked for, each time to be answered by the test. */
let lookups: PromiseWithResolvers<{ presets: Preset[]; problem: null }>[];
let app: ReturnType<typeof mount>;
beforeEach(() => {
	navigation.first = false;
	localStorage.clear();
	sessionStorage.clear();
	lookups = [];
	vi.mocked(listPresets as unknown as () => Promise<unknown>).mockImplementation(() => {
		const lookup = Promise.withResolvers<{ presets: Preset[]; problem: null }>();
		lookups.push(lookup);
		return lookup.promise;
	});
});
afterEach(() => unmount(app));

function open(props: { alongside?: string; issue?: { title: string; url: string } } = {}) {
	app = mount(NewWorkspace, {
		target: document.body,
		props: { repos: [{ id: 'site', name: 'site' }], ...props }
	});
	flushSync();
}
const answer = (presets: Preset[]) => lookups.at(-1)!.resolve({ presets, problem: null });

it.each([{}, { alongside: 'w' }])(
	'offers nobody to pick until the roles are known (%o)',
	async (props) => {
		open(props);
		await expect.element(page.getByText('Loading agents…')).toBeInTheDocument();
		expect(button(/^(Model|Team lead|Permission mode): /).query()).toBeNull();
		await expect.element(button(/^(Create workspace|Send)$/)).toBeDisabled();
		expect(sent('agent')).toBeUndefined();
		answer([]);
		await expect.element(button(/^Model: Opus$/)).toBeVisible();
		expect(page.getByText('Loading agents…').query()).toBeNull();
		await expect.element(button(/^(Create workspace|Send)$/)).toBeEnabled();
	}
);

it('starts with the team, keeps a picked model, and has the team again on another branch', async () => {
	open();
	answer(roles);
	await expect.element(button(/^Team lead: Lead role$/)).toBeVisible();
	expect([sent('preset'), sent('agent')]).toEqual(['lead', 'codex']);

	await button(/^Team lead: /).click();
	await option(/^Claude Code Sonnet/).click();
	await button(/^Reasoning effort/).click();
	await option(/^High/).click();
	await expect.element(button(/^Model: Sonnet$/)).toBeVisible();
	expect(['preset', 'agent', 'model', 'effort'].map(sent)).toEqual([
		'',
		'claude',
		'sonnet',
		'high'
	]);
	expect(page.getByRole('list', { name: 'Team' }).query()).toBeNull();

	await button(/^Start from: /).click();
	await option(/^topic/).click();
	await expect.element(page.getByText('Loading agents…')).toBeInTheDocument();
	expect(sent('base')).toBe('topic');
	answer(roles);
	await expect.element(button(/^Team lead: Lead role$/)).toBeVisible();
	expect(sent('preset')).toBe('lead');

	// the model is remembered for where there is no team
	await button(/^Start from: /).click();
	await option(/^main/).click();
	await expect.element(page.getByText('Loading agents…')).toBeInTheDocument();
	answer([]);
	await expect.element(button(/^Model: Sonnet$/)).toBeVisible();
	expect(sent('effort')).toBe('high');
});

it('links workspaces and upstream issues in the first prompt', async () => {
	open();
	answer([]);
	await expect.element(button(/^Model: Opus$/)).toBeVisible();
	await userEvent.click(document.querySelector('.cm-content')!);
	await userEvent.keyboard('See $soft{Tab}and #col');
	await expect.element(option(/Improve colours/)).toBeVisible();
	await userEvent.keyboard('{Enter}');
	await expect
		.element(page.getByRole('link', { name: '$Soften the colours' }))
		.toHaveAttribute('href', '/workspaces/colours');
	await expect
		.element(page.getByRole('link', { name: '#37' }))
		.toHaveAttribute('href', 'https://example.com/site/issues/37');
	expect(document.querySelector<HTMLTextAreaElement>('textarea[name="prompt"]')?.value).toContain(
		'[$Soften the colours](/workspaces/colours) and [#37](https://example.com/site/issues/37 "Open issue · Improve colours")'
	);
});

it('says which issue it was opened from, whatever becomes of it in the prompt', async () => {
	const url = 'https://example.com/site/issues/37';
	open({ issue: { title: 'Improve colours', url } });
	expect(sent('issue')).toBe(url);
	await userEvent.click(document.querySelector('.cm-content')!);
	await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}Something else');
	expect(document.querySelector<HTMLTextAreaElement>('textarea[name="prompt"]')?.value).toMatch(
		/^Something else\s*$/
	);
	expect(sent('issue')).toBe(url);
	unmount(app);
	open();
	expect(sent('issue')).toBe('');
});

it('starts the agent only when there is a task', async () => {
	open();
	answer([]);
	await expect.element(button(/^Create workspace$/)).toBeEnabled();
	await userEvent.click(document.querySelector('.cm-content')!);
	await userEvent.keyboard('Explain this project');
	await expect.element(button(/^Start workspace$/)).toBeEnabled();
	await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}{Backspace}');
	await expect.element(button(/^Create workspace$/)).toBeEnabled();
});

it('explains the resolved base only when there are no active workspaces', async () => {
	navigation.first = true;
	open();
	answer([]);
	const hint = page.getByText(/Geordi will create a new branch/);
	await expect
		.element(hint)
		.toHaveTextContent('new branch from main and check it out in a separate Git worktree');
	await button(/^Start from: /).click();
	await option(/^topic/).click();
	answer([]);
	await expect
		.element(hint)
		.toHaveTextContent('new branch from topic and check it out in a separate Git worktree');
});

it('treats a restored image alone as a task', async () => {
	sessionStorage.setItem('geordi:draft:new', JSON.stringify({ text: '', images: ['photo'] }));
	open();
	answer([]);
	const image = page.getByRole('img', { name: 'Attached image 1' }).element() as HTMLImageElement;
	await image.decode();
	await expect.element(button(/^Start workspace$/)).toBeEnabled();
	expect(page.getByText(/Geordi will create a new branch/).query()).toBeNull();
});
