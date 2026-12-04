<script module lang="ts">
	import { expect, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import type { PullRequest } from '@geordi/protocol';
	import Markdown from '#lib/components/Markdown.svelte';
	import PullRequestPane from '@geordi/ui/PullRequestPane.svelte';
	import PullRequestTab from '@geordi/ui/PullRequestTab.svelte';
	import PullRequestList, { type BranchPull } from '@geordi/ui/PullRequestList.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Pull request', component: PullRequestPane });

	function resetChecksPreference() {
		localStorage.removeItem('geordi:checks-expanded');
	}

	const pull: PullRequest = {
		number: '42',
		body: 'Keep workspace diffs fast by skipping submodule contents.\n\n- Show changes to the recorded commit.\n- Leave nested working trees alone.',
		title: 'Never look inside submodules when diffing a workspace',
		url: 'https://github.com/acme/widgets/pull/42',
		state: 'open',
		draft: false,
		base: 'main',
		checks: {
			state: 'success',
			total: 18,
			failed: 0,
			counts: { passed: 14, failed: 0, pending: 0, skipped: 4 },
			url: 'https://github.com/acme/widgets/pull/42/checks'
		},
		review: 'approved'
	};
	const withPull = (overrides: Partial<PullRequest> = {}) => ({ ...pull, ...overrides });

	/** A workspace's pull requests (FDR-022), the newest first. */
	const of = (number: string, title: string, branch: string, rest: Partial<PullRequest> = {}) =>
		({
			...withPull({ number, title, url: `https://github.com/acme/widgets/pull/${number}` }),
			review: null,
			branch,
			...rest
		}) satisfies BranchPull;
	const passing = pull.checks;
	const stack: BranchPull[] = [
		of('4', 'Invite members by email', 'feat/invites', {
			base: 'feat/dev-port',
			checks: {
				...passing!,
				state: 'pending',
				counts: { passed: 4, pending: 2, failed: 0, skipped: 0 }
			}
		}),
		of('3', 'Dev server on its own port', 'feat/dev-port', { base: 'feat/org-switcher' }),
		of('2', 'Organization switcher', 'feat/org-switcher', {
			base: 'feat/provisioning',
			state: 'merged'
		}),
		of('1', 'Organizations and server provisioning', 'feat/provisioning', { state: 'merged' })
	];
	const apart: BranchPull[] = [
		of('12', 'Billing settings page', 'feat/billing', {
			checks: { ...passing!, state: 'failure', failed: 1 }
		}),
		of('11', 'Fix the slug check', 'fix/slug', { state: 'merged' })
	];
	const picked = $state({ stack: '4', apart: '12' });
	const merged = (pulls: BranchPull[]) => ({
		done: pulls.filter((pull) => pull.state === 'merged' || pull.state === 'closed').length,
		of: pulls.length
	});
</script>

{#snippet pane(pull: PullRequest)}
	<div class="w-96 sheet">
		<div class="pane-bar px-2">
			<span class="flex items-center gap-2 tab-active px-2 py-1"><PullRequestTab {pull} /></span>
		</div>
		<PullRequestPane {pull}>
			{#snippet description(text: string)}<Markdown {text} />{/snippet}
		</PullRequestPane>
	</div>
{/snippet}

<Story name="Ready to merge" asChild>{@render pane(withPull())}</Story>

<Story name="One passed check" asChild>
	{@render pane(
		withPull({
			checks: {
				state: 'success',
				total: 1,
				failed: 0,
				items: [{ id: 'test', name: 'Tests', state: 'success', status: 'success' }],
				url: null
			}
		})
	)}
</Story>

<Story name="Checks failing, changes requested" asChild>
	{@render pane(
		withPull({
			checks: {
				state: 'failure',
				total: 18,
				failed: 2,
				counts: { passed: 9, failed: 2, pending: 3, skipped: 4 },
				url: null
			},
			review: 'changes_requested'
		})
	)}
</Story>

<Story
	name="Checks under way"
	beforeEach={resetChecksPreference}
	asChild
	play={async ({ canvas, userEvent }) => {
		const summary = canvas.getByRole('button', { name: /^Checks 6/ });
		await expect(summary).toHaveAttribute('aria-expanded', 'false');
		await userEvent.click(canvas.getByRole('img', { name: /1 queued/ }));
		const browser = canvas.getByRole('link', { name: /^Browser tests Running/ });
		await expect(browser).toBeVisible();
		await expect(canvas.getAllByRole('listitem')[0]).toHaveTextContent('Unit tests');
		await expect(canvas.getByText('Lint')).toBeVisible();
		await userEvent.click(summary);
		await expect(browser).not.toBeVisible();
		await expect(localStorage.getItem('geordi:checks-expanded')).toBe('false');
		await userEvent.click(summary);
		await expect(canvas.getByText('2m 14s')).toBeVisible();
		await expect(localStorage.getItem('geordi:checks-expanded')).toBe('true');
	}}
>
	{@render pane(
		withPull({
			checks: {
				state: 'failure',
				total: 6,
				failed: 1,
				counts: { passed: 2, failed: 1, pending: 2, skipped: 1 },
				items: [
					{
						id: 'lint',
						name: 'Lint',
						state: 'success',
						status: 'success',
						startedAt: 1000,
						completedAt: 135000
					},
					{
						id: 'browser',
						name: 'Browser tests',
						state: 'pending',
						status: 'in_progress',
						startedAt: Date.now() - 45000,
						url: 'https://github.com/acme/widgets/actions/runs/123'
					},
					{
						id: 'test',
						name: 'Unit tests',
						state: 'failure',
						status: 'failure',
						startedAt: 1000,
						completedAt: 20000,
						url: 'https://github.com/acme/widgets/actions/runs/124'
					},
					{ id: 'preview', name: 'Deploy preview', state: 'pending', status: 'queued' },
					{ id: 'types', name: 'Type check', state: 'success', status: 'success' },
					{ id: 'docs', name: 'Build docs', state: 'neutral', status: 'skipped' }
				],
				url: 'https://github.com/acme/widgets/pull/42/checks'
			},
			review: null
		})
	)}
</Story>

<Story
	name="Running checks in Graphite"
	globals={{ theme: 'dark' }}
	beforeEach={resetChecksPreference}
	asChild
	play={async ({ canvas, userEvent }) => {
		const bar = canvas.getByRole('img', { name: '1 running, 1 passed' });
		const ring = canvas.getByRole('img', { name: 'Checks: 1 running, 1 passed' });
		await userEvent.click(canvas.getByRole('button', { name: /^Checks 2/ }));
		const icon = canvas.getByText('Browser tests').closest('li')!.querySelector('span')!;

		await expect(getComputedStyle(bar.lastElementChild!).backgroundColor).toBe('rgb(247, 183, 51)');
		await expect(getComputedStyle(ring.querySelector('circle:last-child')!).stroke).toBe(
			'rgb(247, 183, 51)'
		);
		await expect(getComputedStyle(icon).color).toBe('rgb(250, 201, 95)');
	}}
>
	<div data-palette="Graphite" class="inline-block rounded-card bg-frame p-2">
		{@render pane(
			withPull({
				checks: {
					state: 'pending',
					total: 2,
					failed: 0,
					counts: { passed: 1, failed: 0, pending: 1, skipped: 0 },
					items: [
						{ id: 'browser', name: 'Browser tests', state: 'pending', status: 'in_progress' },
						{ id: 'types', name: 'Type check', state: 'success', status: 'success' }
					],
					url: pull.checks!.url
				},
				review: null
			})
		)}
	</div>
</Story>

<Story
	name="Many running checks"
	beforeEach={resetChecksPreference}
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: /^Checks 37/ }));
		const list = canvas.getByRole('region', { name: 'Checks' }).querySelector('ul')!;
		await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
		await expect(list.firstElementChild).toHaveTextContent(/\d+[smh]$/);
		list.scrollTop = list.scrollHeight;
		await expect(list.scrollTop).toBeGreaterThan(0);
		list.scrollTop = 0;
	}}
>
	{@render pane(
		withPull({
			checks: {
				state: 'pending',
				total: 37,
				failed: 0,
				url: pull.checks!.url,
				counts: { passed: 4, failed: 0, pending: 33, skipped: 0 },
				items: Array.from({ length: 37 }, (_, index) => ({
					id: String(index),
					name: `Integration tests (${index + 1}/37)`,
					state: index < 33 ? 'pending' : 'success',
					status: index < 33 ? 'in_progress' : 'success',
					startedAt: Date.now() - (134 + index) * 1000
				}))
			}
		})
	)}
</Story>

<Story
	name="Draft, checks running"
	asChild
	play={async ({ canvas, canvasElement }) => {
		const bar = canvas.getByRole('img', { name: 'Running' });
		const segment = bar.firstElementChild!;
		await expect(getComputedStyle(segment).visibility).toBe('visible');
		// Workspace tabs hide their mounted panels with inherited visibility.
		canvasElement.classList.add('invisible');
		try {
			await expect(getComputedStyle(segment).visibility).toBe('hidden');
		} finally {
			canvasElement.classList.remove('invisible');
		}
	}}
>
	{@render pane(
		withPull({
			draft: true,
			checks: { state: 'pending', total: null, failed: null, url: null },
			review: 'pending'
		})
	)}
</Story>

<Story name="Merged" asChild>
	{@render pane(withPull({ state: 'merged', checks: null, review: null }))}
</Story>

<Story
	name="Long URL in a narrow pane"
	asChild
	play={async ({ canvas }) => {
		const pane = canvas.getByRole('region', { name: 'Pull request' });
		await expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth);
	}}
>
	<div class="w-64 sheet">
		<PullRequestPane
			pull={withPull({
				body: 'Build report: https://example.test/' + 'a'.repeat(180),
				checks: null,
				review: null
			})}
		>
			{#snippet description(text: string)}<Markdown {text} />{/snippet}
		</PullRequestPane>
	</div>
</Story>

<!-- A workspace whose agent opened several pull requests (FDR-022): listed on a rail above the one picked. -->
{#snippet several(pulls: BranchPull[], key: 'stack' | 'apart')}
	{@const shown = pulls.find((pull) => pull.number === picked[key])!}
	<div class="flex h-120 w-96 flex-col sheet">
		<div class="pane-bar px-2">
			<span class="flex items-center gap-2 tab-active px-2 py-1">
				<PullRequestTab pull={shown} merged={merged(pulls)} />
			</span>
		</div>
		<PullRequestList {pulls} picked={shown.number} onpick={(number) => (picked[key] = number)} />
		{#key shown.number}
			<PullRequestPane pull={shown}>
				{#snippet description(text: string)}<Markdown {text} />{/snippet}
			</PullRequestPane>
		{/key}
	</div>
{/snippet}

<Story
	name="Several that build on each other"
	asChild
	play={async ({ canvasElement, userEvent }) => {
		const canvas = within(canvasElement);
		const rows = within(canvas.getByRole('list', { name: 'Pull requests' })).getAllByRole('button');
		await expect(rows).toHaveLength(4);
		await expect(canvas.getByText('2 of 4 merged')).toBeVisible();
		await userEvent.click(rows[3]);
		await expect(
			canvas.getByRole('heading', { name: 'Organizations and server provisioning' })
		).toBeVisible();
		await expect(rows[3]).toHaveAttribute('aria-current', 'true');
		await userEvent.click(rows[0]);
		rows[0].blur();
	}}
>
	{@render several(stack, 'stack')}
</Story>

<Story name="Several side by side" asChild>
	{@render several(apart, 'apart')}
</Story>
