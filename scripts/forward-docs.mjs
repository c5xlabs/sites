import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyRedirects } from './pages/check-pages.mjs';
import { addresses, directory, manifest, winter } from './old-addresses.mjs';

const output = process.argv[2];
if (!output) throw new Error('name a directory for the forwarding pages');

const dist = 'sites/winter/dist';
const pages = new Set(readdirSync(dist, { recursive: true }).filter((file) => file.endsWith('.html')));
const { redirects, chains } = await classifyRedirects(dist, winter, pages);

// Follow only confirmed hops. A static redirect can lead to ordinary content with a noscript fallback.
function destination(path) {
	let page = `/docs${path}`;
	while (true) {
		const file = `${page.slice(1)}index.html`;
		if (!pages.has(file)) throw new Error(`missing documentation page ${page}`);
		if (!redirects.includes(file)) return winter + page;
		const hop = chains.get(file)?.[1];
		if (!hop) throw new Error(`invalid redirect chain at ${page}`);
		const next = new URL(hop);
		page = next.pathname;
		if (next.origin !== winter || next.search || next.hash || !page.startsWith('/docs/') || !directory.test(page)) {
			throw new Error(`unexpected redirect to ${next.href}`);
		}
	}
}

for (const path of addresses(readFileSync(manifest, 'utf8'))) {
	const url = destination(path);
	const folder = join(output, path);
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, 'index.html'), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Winter documentation has moved</title>
<link rel="canonical" href="${url}">
<script>location.replace("${url}" + location.search + location.hash)</script>
<noscript><meta http-equiv="refresh" content="0;url=${url}"></noscript>
<a href="${url}">Read this page at its new address</a>
</html>
`);
}
writeFileSync(join(output, '404.html'), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Page not found</title>
<h1>Page not found</h1>
<a href="${winter}/docs/">Open the Winter documentation</a>
</html>
`);
for (const name of ['llms.txt', 'llms-small.txt', 'llms-full.txt']) {
	writeFileSync(join(output, name), `${winter}/${name}\n`);
}
