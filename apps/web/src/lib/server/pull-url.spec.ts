import { expect, it } from 'vitest';
import { pullUrl, pullUrlsIn } from './pull-url.ts';

it.each([
	['https://github.com/acme/app', '/pull/12'],
	['https://codeberg.org/acme/app', '/pulls/12'],
	['https://gitlab.com/acme/tools/app', '/-/merge_requests/12'],
	['https://bitbucket.org/acme/app', '/pull-requests/12']
])('knows the address of a pull request of %s', (origin, path) => {
	const pull = { url: origin + path, origin, number: '12' };
	expect(pullUrl(origin + path)).toEqual(pull);
	expect(pullUrl(`${origin}${path}/files?w=1#diff`)).toEqual(pull);
	expect(pullUrlsIn(`Opened (${origin}${path}), after ${origin}${path}.\n`)).toEqual([pull, pull]);
});

it('takes nothing else for a pull request', () => {
	for (const link of [
		'https://github.com/acme/app/issues/12',
		'https://github.com/acme/app/pull/new',
		'https://github.com/acme/app?next=/pull/12',
		'See https://github.com/acme/app/pull/12'
	])
		expect(pullUrl(link)).toBeUndefined();
	expect(pullUrlsIn('https://github.com/acme/app/pull/new and #12')).toEqual([]);
});

it('takes a number of up to ten digits that ends there', () => {
	const pulls = 'https://github.com/acme/app/pull/';
	expect(pullUrlsIn(`${pulls}1234567890`)).toMatchObject([{ number: '1234567890' }]);
	expect(pullUrlsIn(`${pulls}12345678901 ${pulls}12abc`)).toEqual([]);
});
