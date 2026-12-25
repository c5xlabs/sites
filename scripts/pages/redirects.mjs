import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'parse5';

// Walk the document, not comments, script text or the separate contents of a template.
function refresh(node) {
	if (node.tagName === 'meta' && node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
		const attr = (name) => node.attrs.find((item) => item.name === name)?.value;
		if (attr('http-equiv')?.toLowerCase() === 'refresh') {
			return attr('content')?.match(/^\s*0+\s*;\s*url\s*=\s*(.*?)\s*$/i)?.[1];
		}
	}
	for (const child of node.childNodes ?? []) {
		const target = refresh(child);
		if (target !== undefined) return target;
	}
}

// Resolve the same directory indexes as the local static server, with or without a trailing slash.
function destination(url, site, pages) {
	if (url?.origin !== site) return;
	let path;
	try {
		path = decodeURIComponent(url.pathname.slice(1));
	} catch {
		return;
	}
	if (pages.has(path)) return path;
	const index = join(path, 'index.html');
	if (pages.has(index)) return index;
}

// A chain may leave the shard. Resolve against all built files, tracking their names rather than URL aliases.
export function checkRedirects(dist, site, pages, files) {
	const cache = new Map();
	function targetOf(file) {
		if (!cache.has(file)) cache.set(file, refresh(parse(readFileSync(join(dist, file), 'utf8'))));
		return cache.get(file);
	}
	const redirects = [];
	const failures = [];
	for (const file of files) {
		let target = targetOf(file);
		if (target === undefined) continue;
		redirects.push(file);
		const seen = new Set([file]);
		let url = new URL(file, site);
		while (target !== undefined) {
			url = URL.parse(target, url);
			const next = destination(url, site, pages);
			if (!target || !next) {
				failures.push(`${file}: redirect: invalid target ${target}`);
				break;
			}
			if (seen.has(next)) {
				failures.push(`${file}: redirect: cycle at ${next}`);
				break;
			}
			seen.add(next);
			target = targetOf(next);
		}
	}
	return { redirects, failures };
}
