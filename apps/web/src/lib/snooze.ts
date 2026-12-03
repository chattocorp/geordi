/** A Unix timestamp in milliseconds, an indefinite snooze, or no snooze. */
export type SnoozedUntil = number | 'indefinitely' | null;

export const snoozeOptions = [
	{ id: 'hour', label: 'In 1 hour' },
	{ id: 'tonight', label: 'Tonight' },
	{ id: 'tomorrow', label: 'Tomorrow morning' },
	{ id: 'week', label: 'Next week' },
	{ id: 'indefinitely', label: 'Indefinitely' }
] as const;

/** Calculate calendar choices in the browser's local time zone. */
export function snoozeDeadline(
	option: (typeof snoozeOptions)[number]['id'],
	now = new Date()
): Exclude<SnoozedUntil, null> {
	if (option === 'indefinitely') return option;
	if (option === 'hour') return now.getTime() + 60 * 60 * 1000;

	const until = new Date(now);
	if (option === 'tonight') {
		until.setHours(20, 0, 0, 0);
		if (until <= now) until.setDate(until.getDate() + 1);
	} else {
		until.setHours(9, 0, 0, 0);
		until.setDate(until.getDate() + (option === 'tomorrow' ? 1 : 7 - ((until.getDay() + 6) % 7)));
	}
	return until.getTime();
}

const shortWakeTime = new Intl.DateTimeFormat(undefined, {
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit'
});
const fullWakeTime = new Intl.DateTimeFormat(undefined, {
	dateStyle: 'medium',
	timeStyle: 'short'
});

export function snoozeDisplay(until: SnoozedUntil | undefined) {
	if (until == null) return undefined;
	if (until === 'indefinitely') return { label: 'Snoozed indefinitely' };
	return {
		label: `Snoozed until ${fullWakeTime.format(until)}`,
		time: shortWakeTime.format(until)
	};
}
