// Opens every page of a built site in Chromium, in its one dark appearance, at 390 and 1440 pixels wide, and checks
// what the spec asks of a page to be published:
//   accessibility  axe finds no WCAG 2.2 A or AA violation
//   link preview   a title, a description, and a preview picture on the site's address that loads from the site
//   requests       none to another host
//   no scripts     every word and link is still there with scripts blocked
// Usage: node scripts/pages/check-pages.mjs <dist directory> <site address>
// Each failure is printed as `<page> at <width> px: <rule>: <detail>`.
import AxeBuilder from '@axe-core/playwright';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

export const WIDTHS = [390, 1440];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** The words and the link targets a reader can see on the open page: hidden or transparent ones do not count. */
const content = (page) =>
	page.evaluate(() => {
		const seen = (element) =>
			element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
		const words = [];
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (parent && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName) && seen(parent)) {
				words.push(...node.textContent.split(/\s+/).filter(Boolean));
			}
		}
		const links = [...document.querySelectorAll('a[href]')].filter(seen).map((a) => a.href);
		return { words, links };
	});

/** Opens `path` in a fresh context; every request to another host is recorded and refused. */
async function open(browser, origin, path, width, javaScriptEnabled) {
	const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'dark', javaScriptEnabled });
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
	return { context, page, foreign };
}

/** Checks the built site in `dist`, published at `address`. Resolves to the failures, one line each. */
export async function checkPages(dist, address) {
	dist = resolve(dist);
	const site = new URL(address).origin;
	const pages = readdirSync(dist, { recursive: true }).filter((file) => file.endsWith('.html')).sort();
	if (!pages.length) throw new Error(`no pages in ${dist}: build the site first`);
	const server = await serve(dist);
	const browser = await chromium.launch();
	const failures = [];
	try {
		for (const file of pages) {
			const path = `/${file.replace(/(^|\/)index\.html$/, '$1')}`;
			for (const width of WIDTHS) {
				const fail = (rule, detail) => failures.push(`${file} at ${width} px: ${rule}: ${detail}`);
				const { context, page, foreign } = await open(browser, server.origin, path, width, true);
				try {
					for (const url of new Set(foreign)) fail('request to another host', url);

					const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
					for (const violation of axe.violations) {
						const where = violation.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ');
						fail(`accessibility ${violation.id}`, `${violation.help} (${where})`);
					}

					const head = await page.evaluate(() => ({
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
			}
		}
	} finally {
		await browser.close();
		await server.close();
	}
	return failures;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [dist, address] = process.argv.slice(2);
	if (!dist || !address) throw new Error('name the directory of a built site and its address');
	const failures = await checkPages(dist, address);
	for (const line of failures) console.error(line);
	console.log(`${dist}: pages checked at ${WIDTHS.join(' and ')} px, ${failures.length} failures`);
	process.exit(failures.length ? 1 : 0);
}
