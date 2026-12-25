import { persisted } from '@geordi/ui/persisted';
import { reviewPreferences } from './comparison.ts';

type ItemState = {
	view: 'list' | 'tree';
	folds: { sections: string[]; dirs: string[] };
};

/** How the files of each comparison are shown, in this browser. */
export function workPreferences(id: string) {
	const saved = persisted<Record<string, Partial<ItemState>>>(`geordi:work:${id}`, {});
	const defaults = reviewPreferences(id);

	// The review tab can switch items without remounting. Resolve the key on each read and write.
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
		view: field(key, 'view', () => defaults.view.current),
		folds: field(key, 'folds', () => defaults.folds.current)
	});
}
