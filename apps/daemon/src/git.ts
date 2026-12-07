import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { RepoOrigin } from '@geordi/protocol';

const run = promisify(execFile);
export const CHECKOUT_TIMEOUT = 120_000;

export async function git(
	cwd: string,
	args: string[],
	{
		env = process.env,
		timeout = 10_000,
		encoding = 'utf8',
		input
	}: { env?: NodeJS.ProcessEnv; timeout?: number; encoding?: BufferEncoding; input?: string } = {}
): Promise<string> {
	try {
		const command = run('git', args, {
			cwd,
			env,
			timeout,
			killSignal: 'SIGKILL',
			encoding,
			maxBuffer: 64 * 1024 * 1024
		});
		if (input !== undefined) {
			command.child.stdin?.on('error', () => {}); // an early Git exit is reported below
			command.child.stdin?.end(input);
		}
		return (await command).stdout;
	} catch (error) {
		if (
			error instanceof Error &&
			'killed' in error &&
			error.killed &&
			'signal' in error &&
			error.signal === 'SIGKILL'
		)
			throw new Error(`git ${args.join(' ')} timed out after ${timeout} ms`, { cause: error });
		throw error;
	}
}

export async function quietGit(cwd: string, ...args: string[]) {
	try {
		return (await git(cwd, args)).trim();
	} catch (error) {
		if (error instanceof Error && 'code' in error && typeof error.code === 'number') return null;
		throw error;
	}
}

/**
 * Where a repository's `origin` remote points, for the forge to ask upstream (ADR-018):
 * `null` where it has none, and a problem where Git could not say.
 */
export async function originOf(repoPath: string): Promise<RepoOrigin> {
	try {
		const url = await quietGit(repoPath, 'remote', 'get-url', 'origin');
		if (url) return { url };
		const remotes = await quietGit(repoPath, 'remote');
		return remotes !== null && !remotes.split('\n').includes('origin')
			? { url: null }
			: { url: null, problem: 'Could not read the origin remote' };
	} catch {
		return { url: null, problem: 'Could not read the origin remote' };
	}
}

const SHA = /^[0-9a-f]{40}$/;

/**
 * Whether each pair's first commit is in the history of its second: whether one pull request
 * builds on another that has merged, now that the forge has moved its base (FDR-024). A commit
 * the repository lacks (a deleted branch's) is fetched from `origin`. `null` where a commit is
 * still missing, so Git can't tell yet: the fetch may have failed for now.
 */
export async function ancestry(
	repoPath: string,
	pairs: [string, string][]
): Promise<(boolean | null)[]> {
	const commits = [...new Set(pairs.flat())].filter((sha) => SHA.test(sha));
	const present = async (sha: string) =>
		(await quietGit(repoPath, 'cat-file', '-e', `${sha}^{commit}`)) !== null;
	const missing = new Set<string>();
	for (const sha of commits) if (!(await present(sha))) missing.add(sha);
	// all at once; where one can't be had, which fails the fetch, each on its own
	const fetch = (shas: string[]) =>
		git(repoPath, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', 'origin', ...shas], {
			timeout: 60_000
		}).then(
			() => true,
			() => false
		);
	if (missing.size && !(await fetch([...missing])) && missing.size > 1)
		for (const sha of missing) await fetch([sha]);
	for (const sha of missing) if (await present(sha)) missing.delete(sha);
	const answers: (boolean | null)[] = [];
	for (const [below, above] of pairs) {
		if (!SHA.test(below) || !SHA.test(above)) answers.push(false);
		else if (missing.has(below) || missing.has(above)) answers.push(null);
		else
			answers.push(
				(await quietGit(repoPath, 'merge-base', '--is-ancestor', below, above)) !== null
			);
	}
	return answers;
}
