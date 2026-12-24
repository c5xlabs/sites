// Checks every internal link and anchor of a built site, and that no page loads a picture, video, script, style, or
// font from another host.
// Usage: node scripts/check-links.mjs <dist directory>
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [dist] = process.argv.slice(2);
if (!dist) throw new Error('name the directory of a built site');
const files = readdirSync(dist, { recursive: true });
const pages = files.filter((file) => file.endsWith('.html'));
if (!pages.length) throw new Error(`no pages in ${dist}: build the site first`);
const decode = (text) => text.replaceAll('&amp;', '&').replaceAll('&#38;', '&');
const html = new Map(pages.map((page) => [page, readFileSync(join(dist, page), 'utf8')]));
const ids = new Map();
const idsOf = (page) => {
	if (!ids.has(page)) {
		ids.set(page, new Set([...html.get(page).matchAll(/\sid="([^"]+)"/g)].map((match) => decode(match[1]))));
	}
	return ids.get(page);
};

// What a page loads as it opens. A link a reader follows is no request, and neither is a `link` that only names an
// address, such as the canonical one.
// A tag runs to the first `>` outside a quoted value.
const TAG = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*>`;
const LOADED = new RegExp(String.raw`<(?:img|image|video|audio|source|track|iframe|embed|object|input|script|use)\b${TAG}`, 'gi');
const LOADED_LINK = /\brel=["']?[^"'>]*\b(?:stylesheet|preload|modulepreload|prefetch|icon|apple-touch-icon|manifest)\b/i;
const attributes = (tag, names) =>
	[...tag.matchAll(new RegExp(String.raw`\s(${names})=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, 'gi'))].flatMap(([, name, ...values]) => {
		const value = values.find((v) => v !== undefined);
		return name.toLowerCase().endsWith('srcset') ? value.split(',').map((entry) => entry.trim().split(/\s+/)[0]) : [value];
	});
const cssUrls = (css) => [...css.matchAll(/@import\s+(?:url\()?\s*['"]?([^'")\s;]+)|(?:url|image-set)\(\s*['"]?([^'")]+)/g)].map((m) => m[1] ?? m[2]);
/** The addresses among `raws` that are on another host. */
const remote = (raws, base) =>
	raws.filter((raw) => {
		if (!URL.canParse(decode(raw), base)) return false;
		const target = new URL(decode(raw), base);
		return /^https?:$/.test(target.protocol) && target.host !== 'site';
	});

const foreign = [];
for (const file of files.filter((name) => name.endsWith('.css'))) {
	for (const raw of remote(cssUrls(readFileSync(join(dist, file), 'utf8')), new URL(`http://site/${file}`))) {
		foreign.push(`${file}: ${raw} (on another host)`);
	}
}

const broken = [];
let checked = 0;
for (const page of pages) {
	const url = new URL(`http://site/${page.replace(/index\.html$/, '')}`);
	const text = html.get(page);
	const loaded = [
		...[...text.matchAll(LOADED)].flatMap(([tag]) => attributes(tag, 'src|srcset|poster|data|href|xlink:href')),
		...[...text.matchAll(new RegExp(String.raw`<link\b${TAG}`, 'gi'))].filter(([tag]) => LOADED_LINK.test(tag)).flatMap(([tag]) =>
			attributes(tag, 'href|imagesrcset')
		),
		...[...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].flatMap(([, css]) => cssUrls(css)),
		...[...text.matchAll(/\sstyle=(?:"([^"]*)"|'([^']*)')/gi)].flatMap(([, a, b]) => cssUrls(decode(a ?? b))),
	];
	for (const raw of remote(loaded, url)) foreign.push(`${page}: ${raw} (on another host)`);
	const links = [
		...html.get(page).matchAll(/<(?:a|img|link|script|source)\b[^>]*?\s(?:href|src)="([^"]*)"/g),
		...html.get(page).matchAll(/http-equiv="refresh" content="\d+;\s*url=([^"]*)"/g),
	];
	for (const [, raw] of links) {
		// Help text holds placeholders such as `http://HOST:PORT`, which are no address at all.
		if (!URL.canParse(decode(raw), url)) continue;
		const target = new URL(decode(raw), url);
		if (target.host !== 'site') continue;
		checked += 1;
		const path = decodeURIComponent(target.pathname);
		let file = join(dist, path);
		if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
		if (!existsSync(file)) {
			broken.push(`${page}: ${raw}`);
		} else if (target.hash && file.endsWith('.html')) {
			const id = decodeURIComponent(target.hash.slice(1));
			const key = file.slice(join(dist, '/').length);
			if (id !== '_top' && !idsOf(key).has(id)) broken.push(`${page}: ${raw} (no such anchor)`);
		}
	}
}

for (const line of new Set([...broken, ...foreign])) console.error(line);
console.log(
	`${dist}: ${checked} internal links on ${pages.length} pages, ${new Set(broken).size} broken, `
		+ `${new Set(foreign).size} resources on another host`,
);
process.exit(broken.length || foreign.length ? 1 : 0);
