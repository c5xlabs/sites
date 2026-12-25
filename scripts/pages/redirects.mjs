import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LINGER_MS, reader, runJobs, WIDTHS, withBrowser } from './browser.mjs';
import { parse } from 'parse5';
import { folderRedirect, hostedFile } from './addresses.mjs';

// Walk the document, not comments, script text or the separate contents of a template.
function refresh(html) {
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
function isStaticRedirect(link) {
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
function candidates(dist, site, pages, files) {
	const cache = new Map();
	function targetOf(file) {
		if (!cache.has(file)) cache.set(file, refresh(readFileSync(join(dist, file), 'utf8')));
		return cache.get(file);
	}
	const redirects = [];
	const fallbacks = new Set();
	const targets = new Map();
	const chains = new Map();
	const invalid = new Map();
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
				invalid.set(file, `${file}: redirect: invalid target ${target}`);
				break;
			}
			if (seen.has(next)) {
				invalid.set(file, `${file}: redirect: cycle at ${next}`);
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
	return { redirects, targets, chains, fallbacks, invalid };
}

// Follow the whole chain in one tab. HTTP folder redirects happen before document commit;
// each committed document must match its canonical address, including the query and fragment.
async function checkNavigation(browser, site, file, chain, width, javaScriptEnabled) {
	const page = await browser.newPage(reader(width, javaScriptEnabled));
	const mode = javaScriptEnabled ? 'enabled' : 'blocked';
	const failure = (detail) => `${file}: redirect: at ${width} px: ${detail} (scripts ${mode})`;
	let index = 0;
	let status;
	let problem;
	let departure;
	const arrival = chain.at(-1);
	try {
		await page.route('**/*', (route) => new URL(route.request().url()).origin === site ? route.continue() : route.abort());
		// Keep observing the arrival document: a script may forward only when the incoming
		// address has a particular query or fragment. Record even a failed navigation request.
		page.on('request', (request) => {
			if (index === chain.length && request.isNavigationRequest() && request.frame() === page.mainFrame()) {
				departure ??= request.url();
			}
		});
		page.on('response', (response) => {
			if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) {
				status = response.status();
				if (index === chain.length) problem ??= failure(`left ${arrival} for ${response.url()} (${status})`);
			}
		});
		// Fragment changes can come and go without a network request.
		page.on('framenavigated', (frame) => {
			if (index === chain.length && frame === page.mainFrame() && frame.url() !== arrival) departure ??= frame.url();
		});
		const finished = page.waitForEvent('framenavigated', {
			timeout: 5000,
			predicate(frame) {
				if (frame !== page.mainFrame()) return false;
				if (frame.url() !== chain[index] || status !== 200) {
					problem = failure(`reached ${frame.url()} (${status}) instead of ${chain[index]}`);
					return true;
				}
				return ++index === chain.length;
			},
		});
		await Promise.all([finished, page.goto(chain[0], { waitUntil: 'commit' })]);
		if (problem) return problem;
		await page.waitForLoadState('load', { timeout: 10000 });
		await page.waitForTimeout(LINGER_MS);
		if (problem) return problem;
		if (departure || page.url() !== arrival) return failure(`left ${arrival} for ${departure ?? page.url()}`);
	} catch (error) {
		const detail = problem ?? failure(`could not confirm ${chain[index] ?? arrival}: ${error.message.split('\n')[0]}`);
		// A scripted reader remaining on the original document is ordinary fallback content.
		if (!problem && javaScriptEnabled && index > 0 && index < chain.length && page.url() === chain[index - 1] && error.name === 'TimeoutError') {
			return { stayed: page.url(), detail };
		}
		return detail;
	} finally {
		await page.close();
	}
}

// All consumers probe the complete chain, including the actual query and fragment on each arrival.
export async function classifyRedirects(dist, site, pages, files = pages, browser) {
	const { redirects, targets, chains, fallbacks, invalid } = candidates(dist, site, pages, files);
	const failures = [...invalid.values()];
	const probes = [...chains].flatMap(([file, chain]) =>
		WIDTHS.flatMap((width) => [true, false].map((enabled) => ({ file, chain, width, enabled }))));
	if (probes.length) {
		const run = (client) => runJobs(probes, ({ file, chain, width, enabled }) =>
			checkNavigation(client, site, file, chain, width, enabled));
		const diagnostics = browser ? await run(browser) : await withBrowser(resolve(dist), site, run);
		// Only a fallback observed staying put at its own address is ordinary content.
		// A downstream script that stops only for an incoming query is a broken chain.
		const ordinary = new Set();
		for (const [index, failure] of diagnostics.entries()) {
			const { file, chain } = probes[index];
			if (failure?.stayed === chain[0] && fallbacks.has(file)) ordinary.add(chain[0]);
		}
		for (const [index, failure] of diagnostics.entries()) {
			if (!failure) continue;
			const { file } = probes[index];
			failures.push(failure.detail ?? failure);
			if (!ordinary.has(failure.stayed)) invalid.set(file, failure.detail ?? failure);
			fallbacks.delete(file);
		}
	}
	for (const file of fallbacks) {
		if (chains.has(file)) redirects.push(file);
	}
	// Never expose a tentative hop as a forwarding destination. Stop at ordinary content.
	const accepted = new Set(redirects);
	const hops = new Map();
	for (const [file, chain] of chains) {
		if (!accepted.has(file) || invalid.has(file)) continue;
		const hop = new URL(chain[1]);
		hops.set(file, hop);
		for (const address of chain.slice(1)) {
			const target = new URL(address);
			targets.set(file, target);
			if (!accepted.has(hostedFile(target.pathname))) break;
		}
	}
	return { redirects, targets, failures, invalid, hops };
}
