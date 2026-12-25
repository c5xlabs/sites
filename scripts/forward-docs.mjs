import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isStaticRedirect, refresh } from './pages/redirects.mjs';
import { folderAddress } from './pages/addresses.mjs';
import { addresses, directory, manifest, winter } from './old-addresses.mjs';

const output = process.argv[2];
if (!output) throw new Error('name a directory for the forwarding pages');

// Follow Astro's static redirects here so the browser makes only one hop.
function destination(path) {
	const seen = new Set();
	let page = `/docs${path}`;
	while (true) {
		if (seen.has(page)) throw new Error(`redirect cycle at ${page}`);
		seen.add(page);
		const html = readFileSync(join('sites/winter/dist', page, 'index.html'), 'utf8');
		const link = refresh(html);
		if (!isStaticRedirect(link)) return winter + page;
		const url = new URL(page, winter);
		const next = new URL(link.target, URL.parse(link.base ?? '', url) ?? url);
		page = folderAddress(next.pathname);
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
