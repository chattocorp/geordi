import { persisted } from '@geordi/ui/persisted';
import { reviewPreferences } from './comparison.ts';

type ItemState = {
	description: boolean;
	checks: boolean;
	otherChecks: boolean;
	changes: boolean;
	height: number | undefined;
	view: 'list' | 'tree';
	folds: { sections: string[]; dirs: string[] };
	[task: `tasks:${string}`]: boolean;
	[task: `taskHeight:${string}`]: number | undefined;
	[tree: `release:${string}`]: boolean;
	[tree: `releaseHeight:${string}`]: number | undefined;
};

// Cards and the review tab can show the same item, and the tab can switch
// items without remounting. Resolve the key on each read and write.
export function workPreferences(id: string) {
	const saved = persisted<Record<string, Partial<ItemState>>>(`geordi:work:${id}`, {});
	const defaults = reviewPreferences(id);

	function field<K extends keyof ItemState>(
		key: () => string,
		name: K,
		fallback: () => ItemState[K]
	) {
		return {
			get current(): ItemState[K] {
				return saved.current?.[key()]?.[name] ?? fallback();
			},
			set current(value: ItemState[K]) {
				const item = key();
				const previous = saved.current?.[item];
				if (previous?.[name] === value) return;
				saved.current = { ...saved.current, [item]: { ...previous, [name]: value } };
			}
		};
	}

	return (key: () => string) => ({
		description: field(key, 'description', () => false),
		checks: field(key, 'checks', () => false),
		otherChecks: field(key, 'otherChecks', () => false),
		changes: field(key, 'changes', () => false),
		height: field(key, 'height', () => undefined),
		view: field(key, 'view', () => defaults.view.current),
		folds: field(key, 'folds', () => defaults.folds.current),
		tasks: (tree: string) => field(key, `tasks:${tree}`, () => false),
		taskHeight: (tree: string) => field(key, `taskHeight:${tree}`, () => undefined),
		release: (tree: string) => field(key, `release:${tree}`, () => false),
		releaseHeight: (tree: string) => field(key, `releaseHeight:${tree}`, () => undefined)
	});
}
