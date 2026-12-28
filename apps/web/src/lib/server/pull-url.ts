/** Where a pull request is within its repository, as forges write it, and its number. */
const PULL_PATH = String.raw`\/(?:pulls?|-\/merge_requests|pull-requests)\/(\d{1,10})\b`;
const LINK = new RegExp(String.raw`^(https?:\/\/[^?#]+?)${PULL_PATH}`);
const IN_TEXT = new RegExp(String.raw`(https?:\/\/[^\s"'<>()]+?)${PULL_PATH}`, 'g');

const parts = ([url, origin, number]: RegExpExecArray) => ({ url, origin, number });

/** The pull request a link leads to: its address, its repository's, and its number. */
export function pullUrl(link: string) {
	const match = LINK.exec(link);
	return match ? parts(match) : undefined;
}

/** The pull requests a text names by their addresses. */
export const pullUrlsIn = (text: string) => [...text.matchAll(IN_TEXT)].map(parts);
