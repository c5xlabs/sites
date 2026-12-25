// Opens every page of a built site in Chromium, in its one dark appearance, at 390 and 1440 pixels wide, and checks
// what the spec asks of a page to be published:
//   accessibility  axe finds no WCAG 2.2 A or AA violation
//   link preview   a title, a description, and a preview picture on the site's address that loads from the site
//   requests       none to another host
//   no scripts     every word and link is still there with scripts blocked
// Usage: node scripts/pages/check-pages.mjs <dist directory> <site address> [page ...]
// Naming pages, as files under the directory such as `index.html` or `404.html`, checks only those.
// Each failure is printed as `<page> at <width> px: <rule>: <detail>`.
import AxeBuilder from '@axe-core/playwright';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

export const WIDTHS = [390, 1440];
// A phone's screen is dense, and some pictures are only requested by one.
const DENSITY = { 390: 3, 1440: 1 };
// How long a page stays open once its network is idle, so that a request made a little later is seen.
const LINGER_MS = 3000;
// How many pages are open at once.
const CONCURRENCY = 4;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/**
 * The words and the link targets a reader can see on the open page: hidden or transparent ones do not count. Nor do a
 * button's words, since a control that works only with scripts rightly appears only with them, or words hidden from
 * screen readers, which echo words the page says elsewhere.
 */
const content = (page) =>
	page.evaluate(() => {
		const seen = (element) =>
			element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
		const words = [];
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (parent && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName) && !parent.closest('button, [aria-hidden="true"]') && seen(parent)) {
				words.push(...node.textContent.split(/\s+/).filter(Boolean));
			}
		}
		const links = [...document.querySelectorAll('a[href]')].filter(seen).map((a) => a.href);
		return { words, links };
	});

/** Opens `path` in a fresh context; every request to another host is recorded and refused. */
async function open(browser, origin, path, width, javaScriptEnabled) {
	const context = await browser.newContext({
		viewport: { width, height: 900 },
		deviceScaleFactor: DENSITY[width],
		colorScheme: 'dark',
		javaScriptEnabled,
	});
	const foreign = [];
	await context.route('**/*', (route) => {
		const url = route.request().url();
		if (/^https?:/.test(url) && new URL(url).origin !== origin) {
			foreign.push(url);
			return route.abort();
		}
		return route.continue();
	});
	const page = await context.newPage();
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

/** Checks one page at one width. Resolves to its failures and, for comparison across pages, its title and description. */
async function checkPage(browser, server, site, file, width) {
	const failures = [];
	const fail = (rule, detail) => failures.push(`${file} at ${width} px: ${rule}: ${detail}`);
	const path = `/${file.replace(/(^|\/)index\.html$/, '$1')}`;
	let head = {};
	try {
		const { context, page, foreign } = await open(browser, server.origin, path, width, true);
		try {
			for (const url of new Set(foreign)) fail('request to another host', url);
			// A hint opens a connection to its host before any request, which tells that host of the reader too.
			const hints = await page.evaluate(() =>
				[...document.querySelectorAll('link[rel~="preconnect" i], link[rel~="dns-prefetch" i]')].map((link) => link.href)
			);
			for (const url of hints) {
				if (/^https?:/.test(url) && new URL(url).origin !== server.origin) fail('request to another host', `${url} (a connection hint)`);
			}

			const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
			for (const violation of axe.violations) {
				const where = violation.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ');
				fail(`accessibility ${violation.id}`, `${violation.help} (${where})`);
			}

			head = await page.evaluate(() => ({
				title: document.title.trim(),
				description: document.querySelector('meta[name="description"]')?.content?.trim(),
				image: document.querySelector('meta[property="og:image"]')?.content?.trim(),
			}));
			if (!head.title) fail('link preview', 'no title');
			if (!head.description) fail('link preview', 'no description');
			if (!head.image) {
				fail('link preview', 'no preview picture');
			} else if (!URL.canParse(head.image) || new URL(head.image).origin !== site) {
				fail('link preview', `preview picture ${head.image} is not on ${site}`);
			} else {
				const local = server.origin + new URL(head.image).pathname;
				const response = await context.request.get(local);
				const type = response.headers()['content-type'] ?? '';
				if (!response.ok() || !type.startsWith('image/')) {
					fail('link preview', `preview picture ${head.image} does not load (${response.status()} ${type})`);
				}
			}

			const scripted = await content(page);
			const plain = await open(browser, server.origin, path, width, false);
			try {
				for (const url of new Set(plain.foreign)) {
					if (!foreign.includes(url)) fail('request to another host', `${url} (with scripts blocked)`);
				}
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
	return { failures, head };
}

/** Checks the built site in `dist`, published at `address`, or only the files `only` names. Resolves to the failures,
 * one line each. */
export async function checkPages(dist, address, only = []) {
	dist = resolve(dist);
	const site = new URL(address).origin;
	// A redirect page sends its reader to another address at once, so it has no content of its own; `sites:links` checks its target.
	const pages = readdirSync(dist, { recursive: true })
		.filter((file) => file.endsWith('.html'))
		.filter((file) => !/<meta\b[^>]*\shttp-equiv="refresh"\s+content="0;\s*url=/i.test(readFileSync(join(dist, file), 'utf8')))
		.filter((file) => !only.length || only.includes(file))
		.sort();
	for (const file of only) {
		if (!pages.includes(file)) throw new Error(`no page ${file} in ${dist}`);
	}
	if (!pages.length) throw new Error(`no pages in ${dist}: build the site first`);
	const server = await serve(dist);
	const browser = await chromium.launch();
	const jobs = pages.flatMap((file) => WIDTHS.map((width) => ({ file, width })));
	const results = new Array(jobs.length);
	try {
		let next = 0;
		const worker = async () => {
			while (next < jobs.length) {
				const index = next++;
				const { file, width } = jobs[index];
				results[index] = { file, width, ...(await checkPage(browser, server, site, file, width)) };
			}
		};
		await Promise.all(Array.from({ length: CONCURRENCY }, worker));
	} finally {
		await browser.close();
		await server.close();
	}
	const failures = results.flatMap((result) => result.failures);
	// Each page has its own title and description, so a preview tells it from the others.
	for (const key of ['title', 'description']) {
		const owners = new Map();
		for (const { file, width, head } of results) {
			if (width !== WIDTHS[0] || !head[key]) continue;
			owners.set(head[key], [...(owners.get(head[key]) ?? []), file]);
		}
		for (const files of owners.values()) {
			for (const file of files.slice(1)) failures.push(`${file}: link preview: same ${key} as ${files[0]}`);
		}
	}
	return failures;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [dist, address, ...only] = process.argv.slice(2);
	if (!dist || !address) throw new Error('name the directory of a built site and its address');
	const failures = await checkPages(dist, address, only);
	for (const line of failures) console.error(line);
	console.log(`${dist}: pages checked at ${WIDTHS.join(' and ')} px, ${failures.length} failures`);
	process.exit(failures.length ? 1 : 0);
}
