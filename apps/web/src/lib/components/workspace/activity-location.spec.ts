import { expect, it } from 'vitest';
import { readActivity, withActivity, type Activity } from './activity-location.ts';

it.each<[string, Activity]>([
	['?thread=7', { input: 7, expanded: false }],
	['?thread=7&expanded=true', { input: 7, expanded: true }],
	['?agent=Grace', { session: 'Grace', expanded: true }],
	['?agent=Grace&expanded=false', { session: 'Grace', expanded: false }],
	[
		'?agent=Grace&input=7&child=audit&expanded=false',
		{ session: 'Grace', target: { input: 7, child: 'audit' }, expanded: false }
	],
	['?agent=Grace&child=audit', { session: 'Grace', target: { child: 'audit' }, expanded: true }]
])('keeps %s in the address', (search, activity) => {
	expect(readActivity(search)).toEqual(activity);
	expect(withActivity('', activity)).toBe(search);
});

it('leaves the rest of the address alone', () => {
	expect(withActivity('?changes=one', { input: 7, expanded: false })).toBe('?changes=one&thread=7');
	expect(withActivity('?changes=one&agent=Grace&expanded=false')).toBe('?changes=one');
	expect(withActivity('?thread=7')).toBe('');
});

it('ignores a thread that is not a number', () => {
	expect(readActivity('?thread=')).toBeUndefined();
	expect(readActivity('?thread=seven')).toBeUndefined();
	expect(readActivity('?changes=one')).toBeUndefined();
});
