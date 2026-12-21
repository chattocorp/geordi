import { expect, it } from 'vitest';
import { activityLink } from './activity-link.ts';

const lookup = (id: string) => {
	if (id === 'missing') return;
	const legacy = id.startsWith('old');
	return {
		legacy,
		root: legacy ? 'old' : id === 'other' ? id : 'lead',
		archived: id === 'retired'
	};
};
it('keeps the session when opening another worktree or an old activity link', () => {
	expect(activityLink('lead', null, false, lookup)).toEqual({ id: 'lead' });
	expect(activityLink('lead', null, true, lookup)).toEqual({ id: 'lead', agent: 'lead' });
	expect(activityLink('branch', null, false, lookup)).toEqual({ id: 'lead', agent: 'branch' });
	expect(activityLink('branch', 'review', true, lookup)).toEqual({ id: 'lead', agent: 'review' });
	expect(activityLink('lead', 'review', false, lookup)).toEqual({ id: 'lead', agent: 'review' });
	expect(activityLink('old-aide', null, false, lookup)).toEqual({ id: 'old', agent: 'old-aide' });
	expect(activityLink('old', null, true, lookup)).toEqual({ id: 'old' });
});
it('opens archived sessions directly and drops missing or unrelated targets', () => {
	expect(activityLink('lead', 'retired', false, lookup)).toEqual({ id: 'retired' });
	expect(activityLink('retired', null, false, lookup)).toEqual({ id: 'retired' });
	for (const key of ['other', 'missing', ''])
		expect(activityLink('branch', key, true, lookup)).toEqual({ id: 'lead' });
	expect(activityLink('missing', null, false, lookup)).toBeUndefined();
});
