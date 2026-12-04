import * as v from 'valibot';

/**
 * Something this browser keeps for each workspace, like the arrangement of a window: in
 * localStorage under `prefix` and the workspace's ID, shared by its windows, and gone when
 * it is `empty` again. What is stored and no longer fits `schema` reads as `empty`.
 */
export function perWorkspace<T>(
	prefix: string,
	schema: v.GenericSchema<unknown, T>,
	empty: () => T,
	isEmpty: (value: T) => boolean
) {
	const values = $state<Record<string, T>>({});

	const load = (key: string): T => {
		try {
			const parsed = v.safeParse(schema, JSON.parse(localStorage.getItem(key) ?? 'null'));
			return parsed.success ? parsed.output : empty();
		} catch {
			return empty();
		}
	};

	if (typeof window !== 'undefined') {
		try {
			for (let i = 0; i < localStorage.length; i++) {
				const key = localStorage.key(i);
				if (key?.startsWith(prefix)) values[key.slice(prefix.length)] = load(key);
			}
		} catch {
			// storage unavailable: kept as long as the page
		}
		// what another window keeps shows here too
		window.addEventListener('storage', ({ key }) => {
			if (key?.startsWith(prefix)) values[key.slice(prefix.length)] = load(key);
		});
	}

	return {
		get: (workspaceId: string): T => values[workspaceId] ?? empty(),
		set(workspaceId: string, value: T) {
			values[workspaceId] = value;
			try {
				if (isEmpty(value)) localStorage.removeItem(prefix + workspaceId);
				else localStorage.setItem(prefix + workspaceId, JSON.stringify(value));
			} catch {
				// storage unavailable: kept for this page only
			}
		}
	};
}
