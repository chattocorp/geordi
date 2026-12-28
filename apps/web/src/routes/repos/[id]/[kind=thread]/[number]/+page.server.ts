import { error } from '@sveltejs/kit';
import { isThreadNumber } from '#lib/workspace-links.ts';
import { repos } from '#lib/server/app.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	if (!isThreadNumber(params.number)) error(404, 'No such issue or pull request');
	const { id, name } = repos().get(params.id);
	return {
		id,
		name,
		kind: params.kind === 'pulls' ? 'pull' : 'issue',
		number: params.number
	} as const;
};
