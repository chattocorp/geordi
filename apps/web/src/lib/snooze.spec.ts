import { expect, it } from 'vitest';
import { snoozeDeadline } from './snooze.ts';

it('sets the calendar presets using local times', () => {
	const sunday = new Date(2026, 11, 6, 17, 15);
	expect(snoozeDeadline('hour', sunday)).toBe(new Date(2026, 11, 6, 18, 15).getTime());
	expect(snoozeDeadline('tonight', sunday)).toBe(new Date(2026, 11, 6, 20).getTime());
	expect(snoozeDeadline('tomorrow', sunday)).toBe(new Date(2026, 11, 7, 9).getTime());
	expect(snoozeDeadline('week', sunday)).toBe(new Date(2026, 11, 7, 9).getTime());
	expect(snoozeDeadline('indefinitely', sunday)).toBe('indefinitely');
});

it('advances to the next evening and the next Monday after their cutoffs', () => {
	const monday = new Date(2026, 11, 7, 20);
	expect(snoozeDeadline('tonight', monday)).toBe(new Date(2026, 11, 8, 20).getTime());
	expect(snoozeDeadline('week', monday)).toBe(new Date(2026, 11, 14, 9).getTime());
});
