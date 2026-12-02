/**
 * The host a remote URL points to: `https://host/…`, `ssh://user@host:22/…` or scp-like
 * `user@host:path`. `null` for a local path or `file://` URL, which no forge is behind.
 */
export function hostOf(url: string): string | null {
	const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url);
	if (scheme) {
		if (scheme[1].toLowerCase() === 'file') return null;
		try {
			return new URL(url).hostname || null;
		} catch {
			return null;
		}
	}
	// scp-like: a colon before any slash
	const scp = /^(?:[^@/:]+@)?([^/:]+):/.exec(url);
	return scp ? scp[1] : null;
}

/** A remote URL fit to show: without the user name and password a URL may carry. */
export function withoutCredentials(remote: string): string {
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(remote)) return remote;
	try {
		const url = new URL(remote);
		url.username = '';
		url.password = '';
		return url.toString();
	} catch {
		return remote.replace(/\/\/[^/@]*@/, '//');
	}
}
