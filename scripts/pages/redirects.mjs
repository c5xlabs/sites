import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'parse5';
import { folderAddress, hostedFile } from './serve.mjs';

// Walk the document, not comments, script text or the separate contents of a template.
function refresh(html) {
	let base;
	let delayed;
	function visit(node) {
		if (node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
			const attr = (name) => node.attrs.find((item) => item.name === name)?.value;
			if (node.tagName === 'base') base ??= attr('href');
			if (node.tagName === 'meta' && attr('http-equiv')?.toLowerCase() === 'refresh') {
				const match = attr('content')?.match(/^\s*(\d+)(?:\.\d*)?\s*[;,]\s*(?:url\s*=\s*)?([\s\S]+)$/i);
				if (match) {
					let target = match[2].trim();
					if (/^['"]/.test(target)) target = target.slice(1).split(target[0])[0];
					if (Number(match[1]) === 0) return { base, target, immediate: true };
					delayed ??= { base, target, immediate: false };
				}
			}
		}
		for (const child of node.childNodes ?? []) {
			const result = visit(child);
			if (result) return result;
		}
	}
	return visit(parse(html)) ?? delayed;
}

// Only a folder address resolves to an index. The next relative refresh uses the canonical address.
function destination(url, site, pages) {
	if (url?.origin !== site) return;
	try {
		const file = hostedFile(url.pathname);
		if (pages.has(file)) return file;
	} catch {
		// A malformed escape cannot name a built page.
		return;
	}
}

// A chain may leave the shard. Resolve against all built files, tracking their names rather than URL aliases.
export function checkRedirects(dist, site, pages, files) {
	const cache = new Map();
	function targetOf(file) {
		if (!cache.has(file)) cache.set(file, refresh(readFileSync(join(dist, file), 'utf8')));
		return cache.get(file);
	}
	const redirects = [];
	const targets = new Map();
	const failures = [];
	for (const file of files) {
		let link = targetOf(file);
		if (!link) continue;
		if (link.immediate) redirects.push(file);
		const seen = new Set([file]);
		let url = new URL(file.replace(/(^|\/)index\.html$/, '$1'), site);
		while (link) {
			const { target, base } = link;
			url = URL.parse(target, URL.parse(base ?? '', url) ?? url);
			if (!link.immediate) {
				// Delayed refreshes remain content pages. The link checker still follows local targets.
				if (seen.size === 1 && url?.origin === site) targets.set(file, url);
				break;
			}
			const next = destination(url, site, pages);
			if (!target || !next) {
				failures.push(`${file}: redirect: invalid target ${target}`);
				break;
			}
			if (seen.has(next)) {
				failures.push(`${file}: redirect: cycle at ${next}`);
				break;
			}
			if (seen.size === 1) targets.set(file, url);
			url = new URL(url);
			url.pathname = folderAddress(url.pathname);
			seen.add(next);
			link = targetOf(next);
		}
	}
	return { redirects, targets, failures };
}
