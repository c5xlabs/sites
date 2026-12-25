// Checks every internal link and anchor of a built site, the head of each page, and that no page loads a picture,
// video, script, style, or font from another host.
// Usage: node scripts/check-links.mjs <dist directory> <site address>
//
// Every page but a redirect says which commit it is built from: `RELEASE` in the environment, or "development". It also
// has a title, a description, a canonical address that is its own (none on `404.html`) on the site's domain, and a
// preview picture on that domain that the site serves.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'parse5';
import { hostedFile } from './pages/addresses.mjs';
import { classifyRedirects } from './pages/redirects.mjs';
import { addresses, manifest, winter } from './old-addresses.mjs';

const [dist, address] = process.argv.slice(2);
if (!dist || !address) throw new Error('name the directory of a built site and its address');
const origin = new URL(address).origin;
const release = process.env.RELEASE?.trim() || 'development';
const files = readdirSync(dist, { recursive: true });
const pages = files.filter((file) => file.endsWith('.html'));
if (!pages.length) throw new Error(`no pages in ${dist}: build the site first`);
const decode = (text) => text.replaceAll('&amp;', '&').replaceAll('&#38;', '&');
const html = new Map(pages.map((page) => [page, readFileSync(join(dist, page), 'utf8')]));
const { redirects, targets, failures } = await classifyRedirects(dist, origin, new Set(pages));
// Read actual attributes once, excluding comments, script text and inert template contents.
const modes = [true, false];
const cache = new Map(modes.map((mode) => [mode, new Map()]));
function documentOf(page, scriptingEnabled) {
	const documents = cache.get(scriptingEnabled);
	if (!documents.has(page)) {
		const ids = new Set();
		const links = [];
		let base;
		function visit(node) {
			const attr = (name) => node.attrs?.find((item) => item.name === name)?.value;
			const id = attr('id');
			if (id) ids.add(id);
			if (node.tagName === 'base') base ??= attr('href');
			if (['a', 'img', 'link', 'script', 'source'].includes(node.tagName)) {
				const raw = attr('href') ?? attr('src');
				if (raw !== undefined) links.push(raw);
			}
			for (const child of node.childNodes ?? []) visit(child);
		}
		visit(parse(html.get(page), { scriptingEnabled }));
		const own = new URL(`/${page.replace(/(^|\/)index\.html$/, '$1')}`, origin);
		documents.set(page, { ids, links, url: URL.parse(base ?? '', own) ?? own });
	}
	return documents.get(page);
}

// What a page loads as it opens. A link a reader follows is no request, and neither is a `link` that only names an
// address, such as the canonical one.
// A tag runs to the first `>` outside a quoted value.
const TAG = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*>`;
const LOADED = new RegExp(String.raw`<(?:img|image|video|audio|source|track|iframe|embed|object|input|script|use|feImage)\b${TAG}`, 'gi');
const LOADED_LINK = /\brel=["']?[^"'>]*\b(?:stylesheet|preload|modulepreload|prefetch|icon|apple-touch-icon|manifest|preconnect|dns-prefetch)\b/i;
const attributes = (tag, names) =>
	[...tag.matchAll(new RegExp(String.raw`\s(${names})=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, 'gi'))].flatMap(([, name, ...values]) => {
		const value = values.find((v) => v !== undefined);
		return name.toLowerCase().endsWith('srcset') ? value.split(',').map((entry) => entry.trim().split(/\s+/)[0]) : [value];
	});
const unquote = (text) => decode(text).replace(/&quot;|&#34;|&#x22;/gi, '"').replace(/&#39;|&#x27;|&apos;/gi, "'");
const cssUrls = (css) => [...css.matchAll(/@import\s+(?:url\()?\s*['"]?([^'")\s;]+)|(?:url|image-set)\(\s*['"]?([^'")]+)/g)].map((m) => m[1] ?? m[2]);
/** The addresses among `raws` that are on another host. */
const remote = (raws, base) =>
	raws.filter((raw) => {
		if (!URL.canParse(decode(raw), base)) return false;
		const target = new URL(decode(raw), base);
		return /^https?:$/.test(target.protocol) && target.origin !== origin;
	});

// A stylesheet's off-host addresses, reported on each page that uses it.
const sheets = new Map(
	files.filter((name) => name.endsWith('.css')).map((file) => [
		file,
		remote(cssUrls(readFileSync(join(dist, file), 'utf8')), new URL(`/${file}`, origin)),
	]),
);
const foreign = [];

const broken = [...failures];
if (origin === winter) {
	for (const path of addresses(readFileSync(manifest, 'utf8'))) {
		if (!html.has(`docs${path}index.html`)) broken.push(`old address ${path}: missing /docs${path}`);
	}
}
const checked = new Set();
for (const page of pages) {
	const { url } = documentOf(page, true);
	const text = html.get(page);
	const loaded = [
		...[...text.matchAll(LOADED)].flatMap(([tag]) => attributes(tag, 'src|srcset|poster|data|href|xlink:href')),
		...[...text.matchAll(new RegExp(String.raw`<link\b${TAG}`, 'gi'))].filter(([tag]) => LOADED_LINK.test(tag)).flatMap(([tag]) =>
			attributes(tag, 'href|imagesrcset')
		),
		...[...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].flatMap(([, css]) => cssUrls(css)),
		...[...text.matchAll(/\sstyle=(?:"([^"]*)"|'([^']*)')/gi)].flatMap(([, a, b]) => cssUrls(unquote(a ?? b))),
	];
	for (const raw of remote(loaded, url)) foreign.push(`${page}: ${raw} (on another host)`);
	for (const [file, raws] of sheets) {
		if (raws.length && text.includes(`/${file}`)) {
			for (const raw of raws) foreign.push(`${page}: ${raw} (on another host, in ${file})`);
		}
	}
	for (const mode of modes) {
		const { links, url } = documentOf(page, mode);
		const refresh = targets.get(page);
		// Refresh URLs have already been decoded by the HTML parser.
		const local = [];
		if (refresh) local.push({ raw: refresh.pathname + refresh.hash, target: refresh });
		for (const raw of links) {
			// Help text holds placeholders such as `http://HOST:PORT`, which are no address at all.
			const target = URL.parse(raw, url);
			if (target?.origin === origin) local.push({ raw, target });
		}
		for (const { raw, target } of local) {
			checked.add(JSON.stringify([page, raw, target.href]));
			const file = join(dist, hostedFile(target.pathname));
			if (!existsSync(file) || !statSync(file).isFile()) {
				broken.push(`${page}: ${raw}`);
			} else if (target.hash && file.endsWith('.html')) {
				const id = decodeURIComponent(target.hash.slice(1));
				const key = file.slice(join(dist, '/').length);
				if (id !== '_top' && !documentOf(key, mode).ids.has(id)) broken.push(`${page}: ${raw} (no such anchor)`);
			}
		}
	}
}

const tag = (source, pattern) => source.match(pattern)?.[1];
const meta = (source, key) =>
	tag(source, new RegExp(`<meta\\s+(?:name|property)="${key}"\\s+content="([^"]*)"`));
let heads = 0;
for (const page of pages) {
	const source = html.get(page);
	if (redirects.includes(page)) continue;
	const said = meta(source, 'release');
	if (said !== release) broken.push(`${page}: release says ${JSON.stringify(said)}, not ${JSON.stringify(release)}`);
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
		else if (!statSync(join(dist, hostedFile(picture.pathname)), { throwIfNoEntry: false })?.isFile() || picture.pathname.endsWith('/')) {
			broken.push(`${page}: preview picture ${image} is no file of the site`);
		}
	}
}

for (const line of new Set([...broken, ...foreign])) console.error(line);
console.log(
	`${dist}: ${checked.size} distinct internal links on ${pages.length} pages, ${heads} heads, release ${release}, `
		+ `${new Set(broken).size} broken, ${new Set(foreign).size} resources on another host`,
);
process.exit(broken.length || foreign.length ? 1 : 0);
