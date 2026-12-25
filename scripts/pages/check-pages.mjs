// Opens every page of a built site in Chromium, in its one dark appearance, at 390 and 1440 pixels wide, and checks
// what the spec asks of a page to be published:
//   accessibility  axe finds no WCAG 2.2 A or AA violation
//   link preview   a title, a description, and a preview picture on the site's address that loads from the site
//   requests       none to another host
//   no scripts     every word and link is still there with scripts blocked
// Usage: node scripts/pages/check-pages.mjs <dist directory> <site address> [page ...]
// Naming pages, as files under the directory such as `index.html` or `404.html`, checks only those.
// CI runs <dist> <address> --shard <zero-based index> <count> <report.json> for each shard, then
// --combine <report directory> to judge the site as a whole.
// Each failure is printed as `<page> at <width> px: <rule>: <detail>`.
import AxeBuilder from '@axe-core/playwright';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { checkRedirects } from './redirects.mjs';
import { serve } from './serve.mjs';

export const WIDTHS = [390, 1440];
// A phone's screen is dense, and some pictures are only requested by one.
const DENSITY = { 390: 3, 1440: 1 };
// How long a page stays open once its network is idle, so that a request made a little later is seen.
const LINGER_MS = 3000;
// How many pages are open at once.
const CONCURRENCY = 6;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/**
 * The words and the link targets a reader can see on the open page: hidden or transparent ones do not count, nor words
 * inside an element marked `data-scripted`, which a page shows only with scripts on purpose, as a control that needs them.
 */
const content = (page) =>
	page.evaluate(() => {
		const seen = (element) =>
			element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
		const words = [];
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (parent && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName) && !parent.closest('[data-scripted]') && seen(parent)) {
				words.push(...node.textContent.split(/\s+/).filter(Boolean));
			}
		}
		const links = [...document.querySelectorAll('a[href]')].filter(seen).map((a) => a.href);
		return { words, links };
	});

// Forwarding and content audits must see the same media queries and script settings.
function reader(width, javaScriptEnabled) {
	return {
		viewport: { width, height: 900 },
		deviceScaleFactor: DENSITY[width],
		colorScheme: 'dark',
		ignoreHTTPSErrors: true,
		serviceWorkers: 'block',
		javaScriptEnabled,
	};
}

/** Transfer ownership to the caller only after the page has opened successfully. */
async function open(browser, origin, path, width, javaScriptEnabled, fail) {
	const context = await browser.newContext(reader(width, javaScriptEnabled));
	try {
		return await load(context, origin, path, javaScriptEnabled, fail);
	} catch (error) {
		await context.close().catch(() => {});
		throw error;
	}
}

async function load(context, origin, path, javaScriptEnabled, fail) {
	const foreign = [];
	const page = await context.newPage();
	// History and fragment changes can move the reader without making a request.
	const expected = new URL(origin + path).href;
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame() && frame.url() !== expected) fail('unexpected navigation', frame.url());
	});
	let requested = false;
	await context.route('**/*', (route) => {
		const request = route.request();
		const url = request.url();
		// Never let a refresh or script substitute a different document for the one being audited.
		if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
			if (requested) {
				fail('unexpected navigation', url);
				return route.fulfill({ status: 204 });
			}
			requested = true;
		}
		if (/^https?:/.test(url) && new URL(url).origin !== origin) {
			foreign.push(url);
			return route.abort();
		}
		return route.continue();
	});
	// A WebSocket passes no route, so it is recorded as it opens.
	page.on('websocket', (socket) => {
		const url = new URL(socket.url());
		if (`${url.protocol === 'wss:' ? 'https:' : 'http:'}//${url.host}` !== origin) foreign.push(socket.url());
	});
	await page.goto(origin + path, { waitUntil: 'load' });
	// Scrolling to the end loads what waits for a reader to reach it, such as a lazy picture.
	// The waits run here, because a page with scripts blocked runs no timers.
	const height = await page.evaluate(() => document.documentElement.scrollHeight);
	for (let y = 0; y < height; y += 900) {
		await page.evaluate((top) => scrollTo(0, top), y);
		await page.waitForTimeout(50);
	}
	await page.evaluate(() => scrollTo(0, 0));
	await page.waitForLoadState('networkidle').catch(() => {});
	if (javaScriptEnabled) await page.waitForTimeout(LINGER_MS);
	return { context, page, foreign };
}

// An image content type can come from the filename alone. Ask the browser to decode the resource.
function decodes(page, src) {
	return page.evaluate(async (url) => {
		const image = new Image();
		image.src = url;
		try {
			await image.decode();
			return image.naturalWidth > 0 && image.naturalHeight > 0;
		} catch {
			return false;
		}
	}, src);
}

async function preview(page, context, origin, site, fail) {
	const head = await page.evaluate(() => ({
		title: document.title.trim(),
		description: document.querySelector('meta[name="description"]')?.content?.trim(),
		'og:title': document.querySelector('meta[property="og:title"]')?.content?.trim(),
		'og:description': document.querySelector('meta[property="og:description"]')?.content?.trim(),
		image: document.querySelector('meta[property="og:image"]')?.content?.trim(),
	}));
	if (!head.title) fail('link preview', 'no title');
	if (!head.description) fail('link preview', 'no description');
	for (const key of ['title', 'description']) {
		const share = `og:${key}`;
		if (head[share] === '') fail('link preview', `empty ${share}`);
		head[share] ??= head[key];
	}
	if (!head.image) {
		fail('link preview', 'no preview picture');
	} else if (!URL.canParse(head.image) || new URL(head.image).origin !== site) {
		fail('link preview', `preview picture ${head.image} is not on ${site}`);
	} else {
		const local = origin + new URL(head.image).pathname;
		const response = await context.request.get(local);
		const type = response.headers()['content-type'] ?? '';
		if (!response.ok() || !type.startsWith('image/')) {
			fail('link preview', `preview picture ${head.image} does not load (${response.status()} ${type})`);
		} else if (!await decodes(page, head.image)) {
			fail('link preview', `preview picture ${head.image} cannot be decoded`);
		}
	}
	return head;
}

/** Checks one page at one width. Resolves to its failures and, for comparison across pages, its title and description. */
async function checkPage(browser, server, site, file, width) {
	const failures = [];
	const fail = (rule, detail) => failures.push(`${file} at ${width} px: ${rule}: ${detail}`);
	const path = `/${file.replace(/(^|\/)index\.html$/, '$1')}`;
	let head = {};
	let plainHead = {};
	try {
		const { context, page, foreign } = await open(browser, site, path, width, true, fail);
		try {
			for (const url of new Set(foreign)) fail('request to another host', url);
			// A hint opens a connection to its host before any request, which tells that host of the reader too.
			const hints = await page.evaluate(() =>
				[...document.querySelectorAll('link[rel~="preconnect" i], link[rel~="dns-prefetch" i]')].map((link) => link.href)
			);
			for (const url of hints) {
				if (/^https?:/.test(url) && new URL(url).origin !== site) fail('request to another host', `${url} (a connection hint)`);
			}

			const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
			for (const violation of axe.violations) {
				const where = violation.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ');
				fail(`accessibility ${violation.id}`, `${violation.help} (${where})`);
			}

			head = await preview(page, context, server.origin, site, fail);
			const scripted = await content(page);
			const plain = await open(browser, site, path, width, false, fail);
			try {
				for (const url of new Set(plain.foreign)) {
					if (!foreign.includes(url)) fail('request to another host', `${url} (with scripts blocked)`);
				}
				plainHead = await preview(plain.page, plain.context, server.origin, site,
					(rule, detail) => fail(rule, `${detail} (with scripts blocked)`));
				const bare = await content(plain.page);
				const links = new Set(bare.links);
				for (const link of new Set(scripted.links)) {
					if (!links.has(link)) fail('no scripts', `link to ${link} only appears with scripts`);
				}
				const words = new Map();
				for (const word of bare.words) words.set(word, (words.get(word) ?? 0) + 1);
				const missing = [];
				for (const word of scripted.words) {
					if (words.get(word)) words.set(word, words.get(word) - 1);
					else missing.push(word);
				}
				if (missing.length) fail('no scripts', `words only appear with scripts: ${missing.slice(0, 12).join(' ')}`);
			} finally {
				await plain.context.close();
			}
		} finally {
			await context.close();
		}
	} catch (error) {
		fail('could not be checked', error.message.split('\n')[0]);
	}
	return { failures, head, plainHead };
}

/** Checks the built site in `dist`, published at `address`, or only the files `only` names. Resolves to the failures,
 * one line each. */
export async function checkPages(dist, address, only = []) {
	return summarize([await scan(dist, address, only)]).failures;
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
		return problem ?? failure(`could not confirm ${chain[index] ?? arrival}: ${error.message.split('\n')[0]}`);
	} finally {
		await page.close();
	}
}

// Bound the number of open tabs while keeping diagnostics in manifest order.
async function runJobs(jobs, run) {
	const results = [];
	let next = 0;
	const worker = async () => {
		while (next < jobs.length) {
			const index = next++;
			results[index] = await run(jobs[index]);
		}
	};
	await Promise.all(Array.from({ length: CONCURRENCY }, worker));
	return results;
}

async function withBrowser(dist, site, run) {
	// Keep the real document origin and let Chromium handle HTTP redirects. Only this browser
	// maps the declared host to the local build. All other DNS lookups fail closed.
	const { hostname, protocol } = new URL(site);
	const server = await serve(dist, { secure: protocol === 'https:' });
	const browser = await chromium.launch({ args: [
		`--host-resolver-rules=MAP ${hostname} ${new URL(server.origin).host}, MAP * ~NOTFOUND`,
		'--no-proxy-server',
	] }).catch(async (error) => {
		await server.close();
		throw error;
	});
	try {
		return await run(browser, server);
	} finally {
		await browser.close();
		await server.close();
	}
}

async function verifyChains(browser, site, { chains, fallbacks, redirects, failures }) {
	const probes = [...chains].flatMap(([file, chain]) => WIDTHS.flatMap((width) =>
		[true, false].map((enabled) => ({ file, chain, width, enabled }))));
	const diagnostics = await runJobs(probes, ({ file, chain, width, enabled }) =>
		checkNavigation(browser, site, file, chain, width, enabled));
	const confirmed = new Set(fallbacks);
	for (const [index, failure] of diagnostics.entries()) {
		if (!failure) continue;
		failures.push(failure);
		confirmed.delete(probes[index].file);
	}
	for (const file of confirmed) {
		if (chains.has(file)) redirects.push(file);
	}
}

// A noscript refresh needs browser evidence before either gate can exempt it from content checks.
export async function classifyRedirects(dist, site, pages) {
	const links = checkRedirects(dist, site, pages, pages);
	const chains = new Map([...links.chains].filter(([file]) => links.fallbacks.has(file)));
	if (chains.size) {
		await withBrowser(resolve(dist), site, (browser) => verifyChains(browser, site, { ...links, chains }));
	}
	return links;
}

export async function scan(dist, address, only = [], index = 0, count = 1) {
	if (!Number.isInteger(count) || !Number.isInteger(index) || index < 0 || index >= count) {
		throw new Error(`Invalid page shard ${index} of ${count}`);
	}
	dist = resolve(dist);
	const site = new URL(address).origin;
	const pagesOnDisk = new Set(readdirSync(dist, { recursive: true }).filter((file) => file.endsWith('.html')));
	const pages = [...pagesOnDisk]
		.filter((file) => !only.length || only.includes(file))
		.sort();
	for (const file of only) {
		if (!pages.includes(file)) throw new Error(`no page ${file} in ${dist}`);
	}
	if (!pages.length) throw new Error(`no pages in ${dist}: build the site first`);
	const files = pages.filter((_, i) => i % count === index);
	const links = checkRedirects(dist, site, pagesOnDisk, files);
	return withBrowser(dist, site, async (browser, server) => {
		await verifyChains(browser, site, links);
		const { redirects, failures } = links;
		const jobs = files.filter((file) => !redirects.includes(file)).flatMap((file) => WIDTHS.map((width) => ({ file, width })));
		const results = await runJobs(jobs, async ({ file, width }) => ({
			file, width, ...(await checkPage(browser, server, site, file, width)),
		}));
		return { pages, redirects, results, failures };
	});
}

// Check coverage and preview uniqueness across all workers, including pages in different CI jobs.
export function summarize(reports) {
	if (!reports.length) throw new Error('No page reports to combine');
	const { pages, artifact } = reports[0];
	if (reports.some((report) => report.artifact !== artifact)) {
		throw new Error('Page reports came from different release artifacts');
	}
	const manifest = JSON.stringify(pages);
	if (reports.some((report) => JSON.stringify(report.pages) !== manifest)) {
		throw new Error('Page reports came from builds with different files');
	}
	const redirects = reports.flatMap((report) => report.redirects);
	const results = reports.flatMap((report) => report.results);
	const failures = reports.flatMap((report) => report.failures).concat(results.flatMap((result) => result.failures));
	for (const width of WIDTHS) {
		const checked = results.filter((result) => result.width === width).map((result) => result.file);
		if (JSON.stringify([...checked, ...redirects].sort()) !== manifest) {
			throw new Error(`Incomplete or overlapping page checks at ${width} px`);
		}
	}
	// Compare like with like: scripts can change a preview, including at just one width.
	for (const width of WIDTHS) {
		for (const mode of ['head', 'plainHead']) {
			const owners = new Map();
			for (const result of results) {
				if (result.width !== width) continue;
				for (const key of ['title', 'description', 'og:title', 'og:description']) {
					const value = result[mode][key];
					if (!value) continue;
					const id = `${key}:${value}`;
					const first = owners.get(id);
					if (!first) owners.set(id, result.file);
					else {
						const suffix = mode === 'plainHead' ? ' (with scripts blocked)' : '';
						failures.push(`${result.file} at ${width} px: link preview: same ${key} as ${first}${suffix}`);
					}
				}
			}
		}
	}
	return { failures, total: pages.length, redirects: redirects.length };
}

export async function runPages([dist, address, ...only]) {
	let reports;
	if (dist === '--combine') {
		reports = readdirSync(address).filter((file) => file.endsWith('.json')).sort()
			.map((file) => JSON.parse(readFileSync(join(address, file), 'utf8')));
	} else if (only[0] === '--shard') {
		const [, index, count, output] = only;
		const report = await scan(dist, address, [], Number(index), Number(count));
		report.artifact = process.env.PAGE_ARTIFACT_ID;
		writeFileSync(output, JSON.stringify(report));
		console.log(`${output}: ${report.results.length} viewport checks, ${report.redirects.length} redirects`);
		return 0;
	} else {
		if (!dist || !address) throw new Error('name the directory of a built site and its address');
		reports = [await scan(dist, address, only)];
	}
	const { failures, total, redirects } = summarize(reports);
	for (const line of failures) console.error(line);
	console.log(`${dist === '--combine' ? address : dist}: ${total} pages checked (${total - redirects} at ${WIDTHS.join(' and ')} px, ${redirects} redirects), ${failures.length} failures`);
	return failures.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await runPages(process.argv.slice(2));
