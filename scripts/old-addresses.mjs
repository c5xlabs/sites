export const manifest = new URL('../sites/winter/old-addresses.txt', import.meta.url);
export const winter = 'https://winter.c5xlabs.com';
export const directory = /^\/(?:[\w-]+\/)*$/;

// Directory paths relative to the old mount, with / for the documentation home.
export function addresses(text) {
	const paths = text.trimEnd().split(/\r?\n/);
	for (const path of paths) {
		if (!directory.test(path)) throw new Error(`invalid documentation path: ${path}`);
	}
	if (!paths.includes('/')) throw new Error('missing documentation home');
	if (paths.some((path, i) => i > 0 && path <= paths[i - 1])) {
		throw new Error('old addresses must be sorted and unique');
	}
	return paths;
}
