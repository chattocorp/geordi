import { describe, expect, it } from 'vitest';
import { hostOf, withoutCredentials } from './urls.ts';

describe('hostOf', () => {
	it('finds the host of remote URLs, and none for local ones', () => {
		expect(hostOf('https://gitea.example.com/acme/widgets.git')).toBe('gitea.example.com');
		expect(hostOf('ssh://git@gitea.example.com:2222/acme/widgets.git')).toBe('gitea.example.com');
		expect(hostOf('git@gitea.example.com:acme/widgets.git')).toBe('gitea.example.com');
		expect(hostOf('gitea.example.com:acme/widgets.git')).toBe('gitea.example.com');
		expect(hostOf('/srv/git/widgets.git')).toBeNull();
		expect(hostOf('../widgets.git')).toBeNull();
		expect(hostOf('file:///srv/git/widgets.git')).toBeNull();
	});
});

describe('withoutCredentials', () => {
	it('drops the user name and password a URL carries', () => {
		expect(withoutCredentials('https://user:secret@example.test/a/b.git')).toBe(
			'https://example.test/a/b.git'
		);
		expect(withoutCredentials('git@example.test:a/b.git')).toBe('git@example.test:a/b.git');
	});
});
