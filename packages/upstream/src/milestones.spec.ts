import { afterEach, describe, expect, it, vi } from 'vitest';

/** The module with a forge that has these milestones, and these threads in them. */
async function withForge(milestones: object[], threads: object[] = []) {
	vi.resetModules();
	const listed: object[] = [];
	const provider = {
		authKind: 'token',
		can: () => true,
		urlFor: () => null,
		repos: { milestones: () => ({ page: async () => ({ items: milestones }) }) },
		threads: {
			list: (_repo: unknown, query: object) => {
				listed.push(query);
				return { page: async () => ({ items: threads }) };
			}
		}
	};
	vi.doMock('./registry.ts', () => ({
		forges: async () => ({
			parseUrl: () => ({ provider, repo: { owner: 'acme', name: 'widgets' } })
		})
	}));
	return { ...(await import('./milestones.ts')), listed };
}

const milestone = (id: string, state: string, due?: string, raw: object = {}) => ({
	id,
	title: `M${id}`,
	state,
	...(due && { dueOn: new Date(due) }),
	url: `https://github.com/acme/widgets/milestone/${id}`,
	raw
});

describe('milestones', () => {
	afterEach(() => {
		vi.doUnmock('./registry.ts');
		vi.resetModules();
	});

	it('lists the open ones first, the soonest due first, with what the forge counts', async () => {
		const { repositoryMilestones } = await withForge([
			milestone('1', 'closed', '2026-01-01'),
			milestone('2', 'open'),
			milestone('3', 'open', '2026-12-20', { open_issues: 4, closed_issues: 6 }),
			milestone('4', 'open', '2026-12-10'),
			milestone('5', 'closed', '2026-06-01')
		]);
		const list = await repositoryMilestones('git@github.com:acme/widgets.git');
		expect(list.map((m) => m.id)).toEqual(['4', '3', '2', '5', '1']);
		expect(list[1]).toMatchObject({ open: 4, closed: 6, dueOn: '2026-12-20T00:00:00.000Z' });
	});

	it("reads a milestone's issues and pull requests, open and closed", async () => {
		const thread = (kind: string, number: string, state: string) => ({
			ref: { kind, number },
			title: `${kind} ${number}`,
			url: `https://github.com/acme/widgets/x/${number}`,
			state,
			isDraft: false
		});
		const { milestoneItems, listed } = await withForge(
			[],
			[thread('issue', '1', 'open'), thread('pull_request', '2', 'merged')]
		);
		const { items } = await milestoneItems('git@github.com:acme/widgets.git', 'M1');
		expect(items.map((i) => `${i.kind}#${i.number}:${i.state}`)).toEqual([
			'issue#1:open',
			'pull#2:merged'
		]);
		expect(listed).toEqual([expect.objectContaining({ milestone: 'M1', state: 'all' })]);
	});

	it("reads the open milestones' items ahead, the soonest due first, at most ten", async () => {
		const many = Array.from({ length: 12 }, (_, i) =>
			milestone(String(i + 1), 'open', `2027-01-${String(i + 1).padStart(2, '0')}`)
		);
		const { warmMilestones, listed } = await withForge([...many, milestone('99', 'closed')]);
		await warmMilestones('git@github.com:acme/widgets.git');
		const read = listed.map((query) => (query as { milestone: string }).milestone);
		expect(read).toEqual(many.slice(0, 10).map((m) => m.title));
	});
});
