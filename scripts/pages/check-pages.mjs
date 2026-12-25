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
import { LINGER_MS, reader, runJobs, WIDTHS, withBrowser } from './browser.mjs';
import { classifyRedirects } from './redirects.mjs';

export { WIDTHS };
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
	if (javaScriptEnabled) {
		// Playwright blocks service workers before their requests can be observed. Report attempts too.
		await context.exposeBinding('reportWorkerRegistration', (_, url) => fail('unsupported service worker registration', url));
		await context.addInitScript(() => {
			if (!navigator.serviceWorker) return;
			const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
			navigator.serviceWorker.register = (url, options) => {
				window.reportWorkerRegistration(String(url));
				return register(url, options);
			};
		});
	}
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
async function decodes(page, src) {
	const decoding = page.evaluate(async (url) => {
		const image = new Image();
		image.src = url;
		try {
			await image.decode();
			return image.naturalWidth > 0 && image.naturalHeight > 0;
		} catch {
			return false;
		}
	}, src);
	// Page code can replace decode() with a promise that never settles. Time it outside the page.
	let timer;
	try {
		return await Promise.race([decoding, new Promise((resolve) => {
			timer = setTimeout(() => resolve(null), 5000);
		})]);
	} finally {
		clearTimeout(timer);
	}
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
		} else {
			const decoded = await decodes(page, head.image);
			if (!decoded) fail('link preview', `preview picture ${head.image} ${decoded === null ? 'decode timed out' : 'cannot be decoded'}`);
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
	return withBrowser(dist, site, async (browser, server) => {
		const { redirects, failures } = await classifyRedirects(dist, site, pagesOnDisk, files, browser);
		const jobs = files.filter((file) => !redirects.includes(file)).flatMap((file) => WIDTHS.map((width) => ({ file, width })));
		// Keep the animated studio front page from competing with other tabs during image decoding.
		const concurrency = site === 'https://c5xlabs.com' ? 1 : undefined;
		const results = await runJobs(jobs, async ({ file, width }) => ({
			file, width, ...(await checkPage(browser, server, site, file, width)),
		}), concurrency);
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
	if (process.env.PAGE_INVENTORY !== undefined) {
		const inventory = JSON.parse(process.env.PAGE_INVENTORY);
		if (JSON.stringify(inventory) !== JSON.stringify(reports[0].pages)) {
			throw new Error('Page coverage differs from the release build inventory');
		}
		if (dist === '--combine' && (!process.env.PAGE_ARTIFACT_ID || reports[0].artifact !== process.env.PAGE_ARTIFACT_ID)) {
			throw new Error('Page reports do not match the expected release artifact');
		}
	}
	for (const line of failures) console.error(line);
	console.log(`${dist === '--combine' ? address : dist}: ${total} pages checked (${total - redirects} at ${WIDTHS.join(' and ')} px, ${redirects} redirects), ${failures.length} failures`);
	return failures.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await runPages(process.argv.slice(2));
