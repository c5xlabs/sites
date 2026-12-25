import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';

const origin = 'https://winter.c5xlabs.com';
const text = (file) => readFileSync(file, 'utf8');
function scratch(t) {
	const dir = mkdtempSync(join(tmpdir(), 'forwarding-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

// Give each manifest entry ordinary content so only the forwarders under test run browser probes.
// The mounted-site exercise below uses the complete release build.
function fixture(cwd) {
	const dist = join(cwd, 'sites/winter/dist');
	for (const path of text('sites/winter/old-addresses.txt').trim().split('\n')) {
		const folder = join(dist, 'docs', path);
		mkdirSync(folder, { recursive: true });
		writeFileSync(join(folder, 'index.html'), `<title>${path}</title>
			<meta name="release" content="${process.env.RELEASE || 'development'}">
			<meta name="description" content="${path}"><link rel="canonical" href="${origin}/docs${path}">
			<meta property="og:image" content="${origin}/picture.png">`);
	}
	writeFileSync(join(dist, 'picture.png'), 'fixture');
	return dist;
}

test('the link check names a missing old address even without an incoming link', (t) => {
	const dist = fixture(scratch(t));
	const check = () => spawnSync(process.execPath, ['scripts/check-links.mjs', dist, origin], {
		encoding: 'utf8', timeout: 30000,
	});
	const intact = check();
	assert.equal(intact.status, 0, intact.stderr);
	rmSync(join(dist, 'docs/getting-started/index.html'));
	const missing = check();
	assert.equal(missing.status, 1);
	assert.match(missing.stderr, /old address \/getting-started\/: missing \/docs\/getting-started\//);
});

test('the old-address generator follows immediate refreshes but preserves delayed content', (t) => {
	const cwd = scratch(t);
	const docs = join(fixture(cwd), 'docs');
	writeFileSync(join(docs, 'index.html'), `<meta content="0.0;url='start'" http-equiv="refresh">`);
	writeFileSync(join(docs, 'start/index.html'), '<meta http-equiv="refresh" content="60;url=/docs/">');
	writeFileSync(join(docs, 'workspace/index.html'), '<noscript><meta http-equiv="refresh" content="0;url=/docs/start/"></noscript><h1>Workspace</h1>');
	writeFileSync(join(docs, 'getting-started/index.html'), '<meta http-equiv="refresh" content="0;url=/docs/workspace/">');
	const output = join(cwd, 'old');
	execFileSync(process.execPath, [join(process.cwd(), 'scripts/forward-docs.mjs'), output], {
		cwd, env: { TMPDIR: tmpdir() }, timeout: 30000, maxBuffer: 16384,
	});
	assert.ok(text(join(output, 'index.html')).includes(`content="0;url=${origin}/docs/start/"`));
	assert.ok(text(join(output, 'getting-started/index.html')).includes(`location.replace("${origin}/docs/workspace/"`));
	assert.ok(text(join(output, 'workspace/index.html')).includes(`location.replace("${origin}/docs/workspace/"`));
});

test('both gates and the old-address generator agree on a script and noscript forwarder', (t) => {
	const cwd = scratch(t);
	const dist = fixture(cwd);
	const file = 'docs/getting-started/index.html';
	writeFileSync(join(dist, file), `<script>location.replace('/docs/start/' + location.search + location.hash)</script>
		<noscript><meta http-equiv="refresh" content="0;url=/docs/start/"></noscript>`);
	const run = (script, ...args) => execFileSync(process.execPath, [join(process.cwd(), 'scripts', script), ...args], {
		cwd, encoding: 'utf8', timeout: 60000, maxBuffer: 65536,
	});
	assert.match(run('check-links.mjs', dist, origin), /0 broken/);
	assert.match(run('pages/check-pages.mjs', dist, origin, file), /1 redirects\), 0 failures/);
	const output = join(cwd, 'old');
	run('forward-docs.mjs', output);
	const html = text(join(output, 'getting-started/index.html'));
	const target = `${origin}/docs/start/`;
	assert.ok(html.includes(`location.replace("${target}" + location.search + location.hash)`));
	assert.ok(html.includes(`content="0;url=${target}"`));
	assert.ok(html.includes(`<link rel="canonical" href="${target}">`));
	assert.ok(html.includes(`<a href="${target}">`));
});

test('all consumers reject divergent targets and a downstream script that stops only on arrival', (t) => {
	const cwd = scratch(t);
	const dist = fixture(cwd);
	const file = 'docs/getting-started/index.html';
	const output = join(cwd, 'old');
	const run = (script, ...args) => spawnSync(process.execPath, [join(process.cwd(), 'scripts', script), ...args], {
		cwd, encoding: 'utf8', timeout: 30000, maxBuffer: 65536,
	});
	for (const [html, diagnostic] of [
		[`<script>location.replace('/docs/start/')</script><meta http-equiv="refresh" content="0;url=/docs/workspace/">`, /reached .*start.*instead of .*workspace/],
		['<meta http-equiv="refresh" content="0;url=/docs/workspace/?from=old">', /could not confirm .*start/],
	]) {
		writeFileSync(join(dist, file), html);
		writeFileSync(join(dist, 'docs/workspace/index.html'), `<script>if (!location.search) location.replace('/docs/start/')</script>
			<noscript><meta http-equiv="refresh" content="0;url=/docs/start/"></noscript>`);
		for (const result of [run('check-links.mjs', dist, origin), run('pages/check-pages.mjs', dist, origin, file), run('forward-docs.mjs', output)]) {
			assert.equal(result.status, 1, result.stderr);
			assert.ok(result.stderr.includes(`${file}: redirect:`), result.stderr);
			assert.match(result.stderr, diagnostic);
		}
		assert.equal(existsSync(output), false);
	}
});

test('a broken listed fallback or reachable hop fails before any forwarding files are written', (t) => {
	const cwd = scratch(t);
	const docs = join(fixture(cwd), 'docs');
	const output = join(cwd, 'old');
	for (const target of ['/missing-destination/', '/docs/start/']) {
		writeFileSync(join(docs, 'getting-started/index.html'), `<script>location.replace('${target}')</script>
			<noscript><meta http-equiv="refresh" content="0;url=${target}"></noscript>`);
		if (target === '/docs/start/') {
			writeFileSync(join(docs, 'start/index.html'), '<meta http-equiv="refresh" content="0;url=/missing-destination/">');
		}
		const result = spawnSync(process.execPath, [join(process.cwd(), 'scripts/forward-docs.mjs'), output], {
			cwd, encoding: 'utf8', timeout: 30000, maxBuffer: 16384,
		});
		assert.equal(result.status, 1, result.stderr);
		assert.ok(result.stderr.includes('docs/getting-started/index.html: redirect: invalid target /missing-destination/'), result.stderr);
		assert.equal(existsSync(output), false);
	}
});

test('forwarding pages served under /winter-docs/', async (t) => {
	const dir = scratch(t);
	execFileSync(process.execPath, ['scripts/forward-docs.mjs', dir], { timeout: 180000 });
	for (const name of ['llms.txt', 'llms-small.txt', 'llms-full.txt']) {
		assert.equal(text(join(dir, name)), `${origin}/${name}\n`);
	}
	for (const path of text('sites/winter/old-addresses.txt').trim().split('\n')) {
		const html = text(join(dir, path, 'index.html'));
		const canonical = text(join('sites/winter/dist/docs', path, 'index.html'))
			.match(/<link rel="canonical" href="([^"]+)"/)[1];
		assert.ok(html.includes(`<link rel="canonical" href="${canonical}">`), path);
		assert.ok(html.includes(`<a href="${canonical}">`), path);
		assert.ok(html.includes(`content="0;url=${canonical}"`), path);
	}

	const server = createServer((req, res) => {
		const path = new URL(req.url, 'http://localhost').pathname;
		const file = join(dir, path.slice('/winter-docs/'.length), 'index.html');
		const found = path.startsWith('/winter-docs/') && existsSync(file);
		res.writeHead(found ? 200 : 404, { 'Content-Type': 'text/html' });
		res.end(text(found ? file : join(dir, '404.html')));
	});
	await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
	const base = `http://127.0.0.1:${server.address().port}/winter-docs/`;
	const browser = await chromium.launch().catch((error) => {
		server.close();
		throw error;
	});
	try {
		for (const javaScriptEnabled of [true, false]) {
			const page = await browser.newPage({ javaScriptEnabled });
			page.setDefaultTimeout(5000);
			// Answer the first destination locally, so an intermediate redirect cannot hide a wrong address.
			await page.route('**/*', (route) => route.request().url().startsWith(base)
				? route.continue() : route.fulfill({ contentType: 'text/html', body: 'Destination' }));
			const suffix = '?from=old&lang=en#install';
			for (const [from, to] of [
				['', ''],
				['workspace/', 'workspace/'],
				['winter/install/' + suffix, 'winter/install/' + (javaScriptEnabled ? suffix : '')],
				['getting-started/', 'legacy/getting-started/'],
			]) {
				await page.goto(base + from, { waitUntil: 'commit' });
				await page.waitForURL(`${origin}/docs/${to}`);
			}
			const response = await page.goto(base + 'unknown/');
			assert.equal(response.status(), 404);
			await page.getByRole('link', { name: 'Open the Winter documentation' }).click();
			await page.waitForURL(`${origin}/docs/`);
			await page.close();
		}
	} finally {
		await browser.close();
		server.close();
	}
});
