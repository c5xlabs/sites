// Checks every internal link and anchor of a built site, and the head of each page.
// Usage: node scripts/check-links.mjs <dist directory> <site address>
//
// Every page but a redirect says which commit it is built from: `RELEASE` in the environment, or "development". Every
// page Starlight does not make, as it makes the documentation with a head of its own, also has a title, a description, a canonical address
// that is its own (none on `404.html`) on the site's domain, and a preview picture on that domain that the site serves.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [dist, address] = process.argv.slice(2);
if (!dist || !address) throw new Error('name the directory of a built site and its address');
const origin = new URL(address).origin;
const release = process.env.RELEASE?.trim() || 'development';
const pages = readdirSync(dist, { recursive: true }).filter((file) => file.endsWith('.html'));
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

const broken = [];
let checked = 0;
for (const page of pages) {
	const url = new URL(`http://site/${page.replace(/index\.html$/, '')}`);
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

const tag = (source, pattern) => source.match(pattern)?.[1];
const meta = (source, key) =>
	tag(source, new RegExp(`<meta\\s+(?:name|property)="${key}"\\s+content="([^"]*)"`));
const fileOf = (path) => {
	const file = join(dist, decodeURIComponent(path));
	return existsSync(file) && statSync(file).isDirectory() ? join(file, 'index.html') : file;
};
let heads = 0;
for (const page of pages) {
	const source = html.get(page);
	if (/<meta\b[^>]*\shttp-equiv="refresh"/.test(source)) continue;
	const said = meta(source, 'release');
	if (said !== release) broken.push(`${page}: release says ${JSON.stringify(said)}, not ${JSON.stringify(release)}`);
	if (/<meta name="generator" content="Starlight\b/.test(source)) continue;
	heads += 1;
	const own = `${origin}/${page.replace(/index\.html$/, '')}`;
	if (!tag(source, /<title>([^<]+)<\/title>/)) broken.push(`${page}: no title`);
	if (!meta(source, 'description')) broken.push(`${page}: no description`);
	const canonical = tag(source, /<link\s+rel="canonical"\s+href="([^"]*)"/);
	// A 404 page answers every missing address, so it names none.
	if (page === '404.html' ? canonical !== undefined : canonical !== own) broken.push(`${page}: canonical address ${canonical}, not ${own}`);
	const image = meta(source, 'og:image');
	if (!image || !URL.canParse(decode(image))) {
		broken.push(`${page}: no preview picture`);
	} else {
		const picture = new URL(decode(image));
		if (picture.origin !== origin) broken.push(`${page}: preview picture ${image} is not on ${origin}`);
		else if (!existsSync(fileOf(picture.pathname)) || picture.pathname.endsWith('/')) {
			broken.push(`${page}: preview picture ${image} is no file of the site`);
		}
	}
}

for (const line of new Set(broken)) console.error(line);
console.log(
	`${dist}: ${checked} internal links on ${pages.length} pages, ${heads} heads, release ${release}, `
		+ `${new Set(broken).size} broken`,
);
process.exit(broken.length ? 1 : 0);
