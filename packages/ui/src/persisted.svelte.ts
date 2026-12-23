/**
 * A value remembered in this browser's localStorage. Starts as `initial` (also during
 * server rendering) and picks up the stored value once mounted. Call during component setup.
 */
export function persisted<T>(key: string, initial: T) {
	let value = $state.raw(initial);

	$effect(() => {
		try {
			const stored = localStorage.getItem(key);
			if (stored !== null) value = JSON.parse(stored);
		} catch {
			// storage unavailable or corrupt: keep the initial value
		}
	});

	return {
		get current() {
			return value;
		},
		set current(next: T) {
			value = next;
			try {
				localStorage.setItem(key, JSON.stringify(next));
			} catch {
				// storage unavailable (private mode): the value lasts for this page only
			}
		}
	};
}

/** Remember only rows whose open state differs from their initial state.
 * Lists that start open store the folded keys, as in the repository sidebar. */
export function rowFolds(
	saved: { current: string[] },
	initiallyOpen: (key: string) => boolean = () => true
) {
	function isOpen(key: string) {
		return saved.current.includes(key) !== initiallyOpen(key);
	}
	function setOpen(key: string, open: boolean) {
		if (open === isOpen(key)) return;
		saved.current =
			open === initiallyOpen(key)
				? saved.current.filter((other) => other !== key)
				: [...saved.current, key];
	}
	function fold(key: string, count: number) {
		return { count, folded: !isOpen(key), toggle: () => setOpen(key, !isOpen(key)) };
	}
	function state(key: string) {
		return {
			get current() {
				return isOpen(key);
			},
			set current(open: boolean) {
				setOpen(key, open);
			}
		};
	}
	return { isOpen, setOpen, fold, state };
}
