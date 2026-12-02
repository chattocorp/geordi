import { error } from '@sveltejs/kit';
import { repos } from '#lib/server/app.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	if (!/^\d{1,10}$/.test(params.number)) error(404, 'No such issue or pull request');
	const { id, name } = repos().get(params.id);
	return {
		id,
		name,
		kind: params.kind === 'pulls' ? 'pull' : 'issue',
		number: params.number
	} as const;
};
