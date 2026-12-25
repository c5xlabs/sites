import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'parse5';
import { folderRedirect, hostedFile } from './addresses.mjs';

// Walk the document, not comments, script text or the separate contents of a template.
export function refresh(html) {
	let base;
	let delayed;
	function visit(node, fallback = false) {
		if (node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
			const attr = (name) => node.attrs.find((item) => item.name === name)?.value;
			if (node.tagName === 'base') base ??= attr('href');
			if (node.tagName === 'meta' && attr('http-equiv')?.toLowerCase() === 'refresh') {
				const match = attr('content')?.match(/^\s*(\d+)(?:\.\d*)?\s*[;,]\s*(?:url\s*=\s*)?([\s\S]+)$/i);
				if (match) {
					let target = match[2].trim();
					if (/^['"]/.test(target)) target = target.slice(1).split(target[0])[0];
					if (Number(match[1]) === 0) {
						return { base, target, immediate: true, fallback };
					}
					delayed ??= { base, target, immediate: false };
				}
			}
		}
		for (const child of node.childNodes ?? []) {
			const result = visit(child, fallback || node.tagName === 'noscript');
			if (result) return result;
		}
	}
	// In a script forwarder the refresh belongs to the no-script document. Chromium must also
	// confirm navigation with scripts on before the page can pass as a forwarder.
	return visit(parse(html, { scriptingEnabled: false })) ?? delayed;
}

// A no-script destination alone says nothing about what readers with scripts enabled see.
export function isStaticRedirect(link) {
	return link?.immediate && !link.fallback;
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
	const fallbacks = new Set();
	const targets = new Map();
	const chains = new Map();
	const failures = [];
	for (const file of files) {
		let link = targetOf(file);
		if (!link) continue;
		if (isStaticRedirect(link)) redirects.push(file);
		if (link.fallback) fallbacks.add(file);
		const seen = new Set([file]);
		let url = new URL(file.replace(/(^|\/)index\.html$/, '$1'), site);
		const chain = [url.href];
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
			url = folderRedirect(url);
			chain.push(url.href);
			seen.add(next);
			link = targetOf(next);
		}
		if (chain.length > 1 && !link?.immediate) {
			chains.set(file, chain);
			// Anchors belong to the document readers reach, not an intermediate forwarder.
			targets.set(file, new URL(chain.at(-1)));
		}
	}
	return { redirects, targets, chains, fallbacks, failures };
}
