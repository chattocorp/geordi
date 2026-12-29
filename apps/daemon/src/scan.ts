import { BRANCH_NAME } from '@geordi/protocol';
import { git, originOf, quietGit } from './git.ts';

/** Shared only by the background reads in one startup scan. Never used for an explicit look. */
async function readRepository(path: string) {
	const [origin, listing, refs, config] = await Promise.all([
		originOf(path),
		git(path, ['worktree', 'list', '--porcelain', '-z']),
		git(path, [
			'for-each-ref',
			'--format=%(refname)%00%(objectname)%00%(symref)',
			'refs/heads',
			'refs/remotes',
			'refs/tags'
		]),
		quietGit(path, 'config', '--null', '--get-regexp', '^branch\\..*\\.(remote|merge)$')
	]);
	const notBranches = new Set<string>();
	const tips = new Map<string, string>();
	let start: string | undefined;
	for (const line of refs.trimEnd().split('\n')) {
		const [name, sha, target] = line.split('\0');
		if (name === 'refs/remotes/origin/HEAD') start = target || undefined;
		if (sha) tips.set(name, sha);
		if (name.startsWith('refs/remotes/') || name.startsWith('refs/tags/'))
			notBranches.add(name.split('/').slice(2).join('/'));
	}
	const settings = new Map<string, string>();
	for (const entry of config?.split('\0') ?? []) {
		const split = entry.indexOf('\n');
		if (split >= 0) settings.set(entry.slice(0, split), entry.slice(split + 1));
	}
	const defaultBranch = start?.replace(/^refs\/remotes\/origin\//, '') ?? null;
	function branch(local: string) {
		const remote = settings.get(`branch.${local}.remote`);
		const merge = settings.get(`branch.${local}.merge`);
		const name = merge?.startsWith('refs/heads/') && merge.slice('refs/heads/'.length);
		const branch =
			remote === 'origin' && name && name !== defaultBranch && BRANCH_NAME.test(name)
				? name
				: local;
		return {
			local,
			branch,
			tracked: !!remote,
			defaultBranch,
			sha: tips.get('refs/remotes/origin/' + branch) ?? null
		};
	}
	return { origin, listing, branch, start, tips, defaultBranch, notBranches };
}

export type RepositoryScan = Awaited<ReturnType<typeof readRepository>>;
const scans = new Map<string, { id: string; result: Promise<RepositoryScan | undefined> }>();

export function repositoryScan(path: string, id?: string) {
	if (!id) return;
	const previous = scans.get(path);
	if (previous?.id === id) return previous.result;
	// If a bulk read failed, let the individual commands give their usual answers.
	const result = readRepository(path).catch(() => undefined);
	scans.set(path, { id, result });
	setTimeout(() => {
		if (scans.get(path)?.result === result) scans.delete(path);
	}, 15_000).unref();
	return result;
}
