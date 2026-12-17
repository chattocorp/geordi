import { error } from '@sveltejs/kit';
import { hub, workspaces } from '#lib/server/app.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	const path = url.searchParams.get('path');
	if (!path) error(400, 'Which file?');
	const where = workspaces().ref(params.id);
	const read = (offset: number) => hub().request({ kind: 'download', path, offset, ...where });
	const first = await read(0);
	if (!first) error(404, 'There is no such file in the worktree');
	const { size, version } = first;
	let offset = 0;
	const body = new ReadableStream({
		async pull(controller) {
			const chunk = offset === 0 ? first : await read(offset);
			if (chunk?.version !== version) throw new Error('The file changed during download');
			const bytes = Buffer.from(chunk.data, 'base64');
			controller.enqueue(bytes);
			offset += bytes.length;
			if (offset === size) controller.close();
		}
	});
	const name = encodeURIComponent(path.split('/').pop()!).replaceAll("'", '%27');
	return new Response(body, {
		headers: {
			'Content-Type': 'application/octet-stream',
			'Content-Disposition': `attachment; filename*=UTF-8''${name}`,
			'Content-Length': String(size),
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'; sandbox"
		}
	});
};
