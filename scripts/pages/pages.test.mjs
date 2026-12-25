// `sites:pages-test`: representative page and speed faults, plus passing controls.
// Run with `node --test scripts/pages/pages.test.mjs`.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { describe as description } from '../../sites/winter/src/plugins/describe.mjs';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
import { addresses, manifest, winter } from '../old-addresses.mjs';
import { checkPages, runPages, scan, summarize } from './check-pages.mjs';
import { measureSpeed } from './check-speed.mjs';

const ADDRESS = 'https://example.test';
const PICTURE = new URL('../../sites/studio/src/images/winter-900.avif', import.meta.url);
// A 1×1 PNG, enough for a preview picture that loads.
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
	'base64',
);

const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** A built site of one page. Each option swaps one part of a page that passes for a faulty one. */
function site(options = {}) {
	const {
		description = '<meta name="description" content="A page that passes every check.">',
		preview = `<meta property="og:image" content="${ADDRESS}/preview.png">`,
		head = '',
		body = '<p>Words a reader can read.</p>',
		writePreview = true,
		files = {},
	} = options;
	const dist = mkdtempSync(join(tmpdir(), 'sites-pages-'));
	roots.push(dist);
	writeFileSync(
		join(dist, 'index.html'),
		`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>A fixture page</title>
${description}
${preview}
${head}
<style>body { background: #0c0616; color: #f2eefa; font: 18px/1.5 sans-serif; margin: 0; padding: 24px; } a { color: #ffc82e; }</style>
</head>
<body>
<main>
<h1>A fixture page</h1>
<a href="/">Home</a>
${body}
</main>
</body>
</html>
`,
	);
	if (writePreview) writeFileSync(join(dist, 'preview.png'), PNG);
	// A file given as `null` is a copy of the page.
	for (const [name, text] of Object.entries(files)) {
		writeFileSync(join(dist, name), text ?? readFileSync(join(dist, 'index.html')));
	}
	return dist;
}

const rules = (failures) => failures.map((line) => line.replace(/^.*? px: /, ''));

// The link gate may launch Chromium. Keep the event loop free for concurrent browser fixtures.
function checkLinks(dist, address = ADDRESS) {
	return runCli(dist, '../check-links.mjs', [dist, address]);
}

function runCli(dist, script, args, env = {}) {
	const cli = fileURLToPath(new URL(script, import.meta.url));
	return new Promise((resolve, reject) => {
		execFile(process.execPath, [cli, ...args], {
			cwd: dist, env: { TMPDIR: tmpdir(), ...env }, encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 16384,
		}, (error, stdout, stderr) => {
			if (error && error.code !== 1) reject(error);
			else resolve({ status: error?.code ?? 0, stdout, stderr });
		});
	});
}

async function combineFailure(dist) {
	const reports = join(dist, 'reports');
	mkdirSync(reports);
	// Keep browser ownership in the test process. Only the report reader needs a real exit status.
	for (const index of ['0', '1']) {
		assert.equal(await runPages([dist, ADDRESS, '--shard', index, '2', join(reports, `${index}.json`)]), 0);
	}
	const cli = fileURLToPath(new URL('./check-pages.mjs', import.meta.url));
	const result = spawnSync(process.execPath, [cli, '--combine', reports], {
		cwd: dist, env: {}, encoding: 'utf8', timeout: 15000, killSignal: 'SIGKILL', maxBuffer: 16384,
	});
	assert.ifError(result.error);
	assert.equal(result.status, 1, result.stderr);
	return result;
}

describe('sites:pages', { concurrency: 2 }, () => {
	test('descriptions skip standalone references but retain an explanation in the same paragraph', () => {
		const reference = 'See [settings resolution](/settings/) for precedence and the tuning inventory.';
		assert.equal(description(`${reference}\n\nA forge hosts repositories.`), 'A forge hosts repositories.');
		assert.equal(description(`${reference} These keys belong to the graph.`),
			'See settings resolution for precedence and the tuning inventory. These keys belong to the graph.');
	});

	test('the combined CLI audits phone content behind a desktop-only forwarder', async () => {
		const dist = site({ files: {
			'conditional.html': `<script>if (innerWidth >= 1000) location.replace('/')</script>
				<noscript><meta http-equiv="refresh" content="0;url=/"></noscript><img src="/preview.png">`,
		} });
		const { stderr } = await combineFailure(dist);
		assert.match(stderr, /conditional\.html at 390 px: accessibility image-alt:/);
		assert.match(stderr, /conditional\.html: redirect: at 390 px: .*scripts enabled/);
		assert.doesNotMatch(stderr, /conditional\.html: redirect: at 1440 px/);
	});

	test('passes a page without faults', async () => {
		assert.deepEqual(await checkPages(site(), ADDRESS), []);
	});

	test('uses the published origin for absolute assets and origin-dependent requests', async () => {
		const dist = site({
			head: `<link rel="stylesheet" href="${ADDRESS}/local.css">`,
			files: { 'local.css': 'body { --loaded: yes; }' },
			body: `<script>
				if (location.origin === '${ADDRESS}' && getComputedStyle(document.body).getPropertyValue('--loaded').trim() === 'yes') {
					fetch('https://elsewhere.test/tracking');
				}
			</script>`,
		});
		assert.deepEqual(await checkPages(dist, ADDRESS), [390, 1440].map((width) =>
			`index.html at ${width} px: request to another host: https://elsewhere.test/tracking`));
	});

	const faults = [
		['a service worker registration', {
			head: `<script>navigator.serviceWorker.register('/worker.js')</script>`,
			files: { 'worker.js': `self.addEventListener('install', () => fetch('https://elsewhere.test/review'))` },
		}, /unsupported service worker registration: \/worker.js/],
		['too little contrast', { body: '<p style="color: #2a2236">Words nobody can read.</p>' }, /accessibility color-contrast/],
		['a picture without a text equivalent', { body: '<img src="/preview.png" width="40" height="40">' }, /accessibility image-alt/],
		['no description', { description: '' }, /link preview: no description/],
		['a startup history change', { head: `<script>history.replaceState(null, '', '/other.html')</script>` }, /unexpected navigation: https:\/\/example.test\/other.html/],
		['a corrupt PNG', { files: { 'preview.png': 'not an image' } }, /link preview: preview picture .* cannot be decoded/],
		['a preview picture that is missing', { writePreview: false }, /link preview: preview picture .* does not load \(404/],
		['a request to another host', { head: '<link rel="stylesheet" href="https://elsewhere.test/style.css">' }, /request to another host: https:\/\/elsewhere\.test\/style\.css/],
		['a request to another host with scripts blocked', { body: '<noscript><img src="https://elsewhere.test/t.gif" alt=""></noscript>' }, /request to another host: https:\/\/elsewhere\.test\/t\.gif \(with scripts blocked\)/],
		['a lazy picture from another host', { body: '<div style="height: 4000px"></div><img src="https://elsewhere.test/late.png" loading="lazy" alt="Late">' }, /request to another host: https:\/\/elsewhere\.test\/late\.png/],
		['words only a script reveals', { body: '<p id="late" style="opacity: 0">Revealed later.</p><script>document.getElementById("late").style.opacity = 1;</script>' }, /no scripts: words only appear with scripts: Revealed later\./],
		[
			'words a script reveals while hidden from screen readers',
			{ body: '<p id="late" aria-hidden="true" style="opacity: 0">Revealed later.</p><script>document.getElementById("late").style.opacity = 1;</script>' },
			/no scripts: words only appear with scripts: Revealed later\./,
		],
		['a request to another host a little after load', { body: '<script>setTimeout(() => fetch("https://elsewhere.test/late"), 2000);</script>' }, /request to another host: https:\/\/elsewhere\.test\/late/],
		['a picture from another host only a dense screen asks for', { body: '<picture><source media="(min-resolution: 2dppx)" srcset="https://elsewhere.test/dense.png"><img src="/preview.png" width="40" height="40" alt="A dot"></picture>' }, /request to another host: https:\/\/elsewhere\.test\/dense\.png/, [390]],
		['a page with the title and description of another', { files: { 'copy.html': null } }, /^(copy|index)\.html at (390|1440) px: link preview: same title as (index|copy)\.html/],
		['a connection hint to another host', { head: '<link rel="preconnect" href="https://elsewhere.test">' }, /request to another host: https:\/\/elsewhere\.test\/ \(a connection hint\)/],
		['a page that refreshes itself later, still checked', { head: '<meta http-equiv="refresh" content="600">', description: '' }, /link preview: no description/],
		[
			'a link that only a script adds',
			{ body: '<script>const a = document.createElement("a"); a.href = "/later"; a.textContent = "Later"; document.querySelector("main").append(a);</script>' },
			/no scripts: link to .*\/later only appears with scripts/,
		],
	];
	test('names a nested documentation page and the rule it broke at both widths', async () => {
		const dist = site();
		mkdirSync(join(dist, 'docs/guide'), { recursive: true });
		const file = 'docs/guide/index.html';
		writeFileSync(join(dist, file), readFileSync(join(dist, 'index.html'), 'utf8').replace(/<meta name="description".*>/, ''));
		const reports = await Promise.all([0, 1].map((index) => scan(dist, ADDRESS, [], index, 2)));
		assert.throws(() => summarize(reports.slice(1)), /Incomplete/);
		assert.throws(() => summarize([{ ...reports[0], artifact: '123' }, { ...reports[1], artifact: '456' }]), /different release artifacts/);
		const missingDesktop = { ...reports[0], results: reports[0].results.filter(({ width }) => width !== 1440) };
		assert.throws(() => summarize([missingDesktop, reports[1]]), /Incomplete .*1440 px/);
		assert.throws(() => summarize([...reports, reports[0]]), /overlapping/);
		assert.throws(() => summarize([reports[0], { ...reports[1], pages: [file] }]), /different files/);
		const { total, failures } = summarize(reports);
		assert.equal(total, 2);
		for (const width of [390, 1440]) assert.ok(failures.includes(`${file} at ${width} px: link preview: no description`));
		assert.ok(failures.includes(`index.html at 390 px: link preview: same title as ${file}`));
	});

	test('only active redirects skip viewport checks, and chains must end at a page', async () => {
		const redirect = (target) => `<meta content="0;url=${target}" http-equiv="refresh">`;
		const dist = site({ files: {
			'old.html': redirect('/docs/guide'),
			'broken.html': redirect('/gone/'),
			'a.html': redirect('b.html'),
			'b.html': redirect('a.html'),
			'inert.html': '<!-- <meta http-equiv="refresh" content="0;url=/"> -->'
				+ '<template><meta http-equiv="refresh" content="0;url=/"></template><h1>Visible</h1>',
		} });
		mkdirSync(join(dist, 'docs/guide'), { recursive: true });
		writeFileSync(join(dist, 'docs/guide/index.html'), redirect('/'));
		const { total, redirects, failures } = summarize([await scan(dist, ADDRESS)]);
		assert.equal(total, 7);
		assert.equal(redirects, 5);
		assert.deepEqual(failures.filter((line) => line.includes(': redirect:')), [
			'a.html: redirect: cycle at a.html', 'b.html: redirect: cycle at b.html', 'broken.html: redirect: invalid target /gone/',
		]);
		for (const width of [390, 1440]) assert.ok(failures.includes(`inert.html at ${width} px: link preview: no title`));
	});

	test('a no-script refresh without a scripted forward still gets viewport checks', async () => {
		const dist = site({ head: '<noscript><meta http-equiv="refresh" content="0;url=/other.html"></noscript>',
			body: '<img src="/preview.png">', files: { 'other.html': '<title>Other</title>' } });
		const report = await scan(dist, ADDRESS, ['index.html']);
		assert.deepEqual(report.redirects, []);
		for (const width of [390, 1440]) {
			assert.ok(summarize([report]).failures.some((line) => line.startsWith(`index.html at ${width} px: accessibility image-alt:`)));
		}
	});

	test('link-only checks agree with Chromium on bases and immediate refresh syntax', async () => {
		const dist = site({ files: {
			'base.html': '<base href="/gone/"><meta http-equiv="refresh" content="0;url=index.html">',
			'quoted.html': `<meta http-equiv="refresh" content="0;url='/'">`,
			'bare.html': '<meta http-equiv="refresh" content="0;/">',
			'decimal.html': '<meta http-equiv="refresh" content="0.0;url=/">',
		} });
		const files = ['base.html', 'quoted.html', 'bare.html', 'decimal.html'];
		const report = await scan(dist, ADDRESS, files);
		assert.equal(report.results.length, 0);
		assert.deepEqual(report.failures, ['base.html: redirect: invalid target index.html']);
		const server = await serve(dist);
		const browser = await chromium.launch().catch(async (error) => {
			await server.close();
			throw error;
		});
		try {
			const page = await browser.newPage({ javaScriptEnabled: false });
			for (const file of files) {
				const expected = file === 'base.html' ? '/gone/index.html' : '/';
				const [response] = await Promise.all([
					page.waitForResponse(server.origin + expected, { timeout: 5000 }),
					page.goto(`${server.origin}/${file}`, { waitUntil: 'commit' }),
				]);
				await page.waitForURL(server.origin + expected, { timeout: 5000 });
				assert.equal(response.status(), file === 'base.html' ? 404 : 200);
			}
		} finally {
			await browser.close();
			await server.close();
		}
	});

	test('slashless dotted names are objects, while folder addresses serve the index', async () => {
		const dist = site({ files: {
			'bad.html': '<meta http-equiv="refresh" content="0;url=/docs/v1.0">',
			'good.html': '<meta http-equiv="refresh" content="0;url=/docs/v1.0/">',
		} });
		mkdirSync(join(dist, 'docs/v1.0'), { recursive: true });
		copyFileSync(join(dist, 'index.html'), join(dist, 'docs/v1.0/index.html'));
		assert.deepEqual(await checkPages(dist, ADDRESS, ['bad.html', 'good.html']), ['bad.html: redirect: invalid target /docs/v1.0']);
		const server = await serve(dist);
		try {
			const empty = await fetch(`${server.origin}/docs?from=&x=1&from=next`, { redirect: 'manual' });
			assert.equal(empty.headers.get('location'), `${server.origin}/docs/?from&from=next&x=1`);
			const folder = await fetch(`${server.origin}/docs?from=old`, { redirect: 'manual' });
			assert.equal(folder.status, 301);
			assert.equal(folder.headers.get('location'), `${server.origin}/docs/?from=old`);
			assert.equal((await fetch(`${server.origin}/docs/v1.0`)).status, 404);
			assert.equal((await fetch(`${server.origin}/docs/v1.0/`)).status, 200);
		} finally {
			await server.close();
		}
	});

	test('no-script links, images, anchors and bases use the matching document mode', async () => {
		const dist = site({
			body: `<a href="/#only-plain">Not available with scripts</a>
				<noscript><base href="/fallback/"><h2 id="only-plain">Heading</h2>
				<h2 id="fallback-anchor">Local</h2><a href="/#fallback-anchor">Available</a><a href="preview.png">Based</a>
				<a href="missing/">Missing</a><a href="/#absent">Absent</a><img src="missing.png" alt="Missing">
				<template><a href="/inert/">Inert</a></template></noscript>`,
		});
		const { stderr, status } = await checkLinks(dist);
		assert.equal(status, 1);
		for (const detail of ['missing/', 'preview.png', '/#absent (no such anchor)', '/#only-plain (no such anchor)', 'missing.png']) {
			assert.ok(stderr.includes(`index.html: ${detail}`), stderr);
		}
		assert.doesNotMatch(stderr, /inert|fallback-anchor/);
	});

	test('published absolute links and relative links under a base must resolve', async () => {
		const dist = site({
			head: `<base href="${ADDRESS}/guide/">`,
			body: `<a href="${ADDRESS}/missing/">Missing</a><a href="${ADDRESS}/#absent">Absent</a>
				<a href="preview.png">Relative</a><a href="https://other.test/missing/">External</a>`,
		});
		const { stderr, status } = await checkLinks(dist);
		assert.equal(status, 1);
		assert.ok(stderr.includes(`index.html: ${ADDRESS}/missing/`), stderr);
		assert.ok(stderr.includes(`index.html: ${ADDRESS}/#absent (no such anchor)`), stderr);
		assert.ok(stderr.includes('index.html: preview.png'), stderr);
		assert.doesNotMatch(stderr, /other\.test/);
	});

	test('combine requires the producer inventory and release identity even when shards agree', async () => {
		const dist = site();
		const reports = join(dist, 'reports');
		mkdirSync(reports);
		for (const index of [0, 1]) {
			const output = join(reports, `${index}.json`);
			const result = await runCli(dist, './check-pages.mjs', [dist, ADDRESS, '--shard', String(index), '2', output],
				{ PAGE_ARTIFACT_ID: '100' });
			assert.equal(result.status, 0, result.stderr);
		}
		const cli = fileURLToPath(new URL('./check-pages.mjs', import.meta.url));
		const combine = (pages, artifact) => spawnSync(process.execPath, [cli, '--combine', reports], {
			cwd: dist, env: { PAGE_INVENTORY: JSON.stringify(pages), PAGE_ARTIFACT_ID: artifact },
			encoding: 'utf8', timeout: 15000, killSignal: 'SIGKILL', maxBuffer: 16384,
		});
		const valid = combine(['index.html'], '100');
		assert.equal(valid.status, 0, valid.stderr);
		assert.match(valid.stdout, /1 pages checked .*0 failures/);
		assert.match(combine(['index.html', 'lost.html'], '100').stderr, /release build inventory/);
		assert.match(combine(['index.html'], '200').stderr, /expected release artifact/);
	});

	test('an unsettled image decode reports a bounded preview failure at each width', { timeout: 30000 }, async () => {
		const dist = site({ head: '<script>HTMLImageElement.prototype.decode = () => new Promise(() => {})</script>' });
		const failures = await checkPages(dist, ADDRESS);
		for (const width of [390, 1440]) {
			assert.ok(failures.includes(`index.html at ${width} px: link preview: preview picture ${ADDRESS}/preview.png decode timed out`));
		}
	});

	test('refresh chains check the terminal fragment on the terminal document', async () => {
		const dist = site({
			head: `<meta name="release" content="development"><link rel="canonical" href="${ADDRESS}/">`,
			body: '<h2 id="intro">Introduction</h2><a href="#intro">Jump</a>',
		});
		for (const [folder, target] of [['old', '/middle?from=#intro'], ['middle', '/#intro']]) {
			mkdirSync(join(dist, folder));
			writeFileSync(join(dist, folder, 'index.html'), `<meta http-equiv="refresh" content="0;url=${target}">`);
		}
		const valid = await checkLinks(dist);
		assert.equal(valid.status, 0, valid.stderr);
		assert.deepEqual(await checkPages(dist, ADDRESS, ['old/index.html', 'middle/index.html']), []);
		const page = join(dist, 'index.html');
		const original = readFileSync(page, 'utf8');
		writeFileSync(page, original.replace('id="intro"', 'id="other"')
			+ '<!-- <p id="intro"> --><template><p id="intro"></p></template><script>const markup = `<p id="intro">`</script>');
		writeFileSync(join(dist, 'later.html'), '<meta http-equiv="refresh" content="60;url=/#intro">');
		const missing = await checkLinks(dist);
		assert.equal(missing.status, 1);
		assert.ok(missing.stderr.includes('index.html: #intro (no such anchor)'));
		assert.ok(missing.stderr.includes('later.html: /#intro (no such anchor)'));
		for (const folder of ['old', 'middle']) {
			assert.ok(missing.stderr.includes(`${folder}/index.html: /#intro (no such anchor)`), missing.stderr);
		}
	});

	test('both gates accept a confirmed fallback and a once-decoded fragment', async () => {
		const dist = site({
			head: `<meta name="release" content="development"><link rel="canonical" href="${ADDRESS}/">`,
			body: '<h2 id="x&amp;amp;y">Introduction</h2>',
			files: {
				'paired.html': `<script>location.replace('/#x&amp;y')</script>
					<noscript><meta http-equiv="refresh" content="0;url=/#x&amp;amp;y"></noscript>`,
			},
		});
		const result = await checkLinks(dist);
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /2 pages, 1 heads/);
		assert.deepEqual(summarize([await scan(dist, ADDRESS)]), { total: 2, redirects: 1, failures: [] });
	});

	test('the link check names a missing old address even without an incoming link', async () => {
		const dist = mkdtempSync(join(tmpdir(), 'sites-pages-'));
		roots.push(dist);
		for (const path of addresses(readFileSync(manifest, 'utf8'))) {
			mkdirSync(join(dist, 'docs', path), { recursive: true });
			writeFileSync(join(dist, 'docs', path, 'index.html'), `<title>${path}</title>
				<meta name="release" content="development">
				<meta name="description" content="${path}"><link rel="canonical" href="${winter}/docs${path}">
				<meta property="og:image" content="${winter}/preview.png">`);
		}
		writeFileSync(join(dist, 'preview.png'), PNG);
		const intact = await checkLinks(dist, winter);
		assert.equal(intact.status, 0, intact.stderr);
		rmSync(join(dist, 'docs/getting-started/index.html'));
		const missing = await checkLinks(dist, winter);
		assert.equal(missing.status, 1);
		assert.equal(missing.stderr, 'old address /getting-started/: missing /docs/getting-started/\n');
	});

	test('both gates reject divergent targets and a downstream script that stops only on arrival', async () => {
		const downstream = `<script>if (!location.search) location.replace('/')</script>
			<noscript><meta http-equiv="refresh" content="0;url=/"></noscript>`;
		for (const [html, diagnostic] of [
			[`<script>location.replace('/')</script><meta http-equiv="refresh" content="0;url=/middle.html">`, /reached .* instead of .*middle\.html/],
			['<meta http-equiv="refresh" content="0;url=/middle.html?from=old">', /could not confirm/],
		]) {
			const dist = site({ files: { 'old.html': html, 'middle.html': downstream } });
			const links = await checkLinks(dist);
			assert.equal(links.status, 1);
			for (const report of [links.stderr, (await checkPages(dist, ADDRESS, ['old.html'])).join('\n')]) {
				assert.ok(report.includes('old.html: redirect:'), report);
				assert.match(report, diagnostic);
			}
		}
	});

	test('the link checker requires metadata on inert, fallback and delayed refresh pages', async () => {
		const dist = site({ files: {
			'inert.html': '<template><meta http-equiv="refresh" content="0;url=/absent/"></template>',
			'nested.html': '<body><noscript><div><meta http-equiv="refresh" content="0;url=/"></div></noscript>',
			'ordinary.html': '<noscript><meta http-equiv="refresh" content="0;url=/"></noscript><h1>Content</h1>',
			'later.html': '<meta http-equiv="refresh" content="10;url=/missing/">',
			'old.html': '<base href="/absent/"><meta http-equiv="refresh" content="0;url=index.html">',
		} });
		const result = await checkLinks(dist);
		assert.equal(result.status, 1);
		assert.match(result.stderr, /inert.html: release says/);
		assert.match(result.stderr, /ordinary.html: release says/);
		assert.match(result.stderr, /nested.html: release says/);
		assert.match(result.stderr, /ordinary.html: canonical address/);
		const report = await scan(dist, ADDRESS, ['ordinary.html']);
		assert.deepEqual(report.redirects, []);
		assert.ok(summarize([report]).failures.some((line) => line.includes('ordinary.html at 390 px: link preview: no title')));
		assert.doesNotMatch(result.stderr, /inert.html: .*absent/);
		assert.match(result.stderr, /later.html: release says/);
		assert.ok(result.stderr.includes('later.html: /missing/'));
		assert.match(result.stderr, /old.html: redirect: invalid target index.html/);
		assert.doesNotMatch(result.stderr, /old.html: release says/);
	});

	test('the combined CLI catches script-masked and desktop-only duplicates across shards', async () => {
		const dist = site({ head: '<meta property="og:title" content="First"><meta property="og:description" content="Shared">' });
		const html = readFileSync(join(dist, 'index.html'), 'utf8');
		writeFileSync(join(dist, 'other.html'), html.replace('content="First"', 'content="Second"').replace('</head>', `<script>
			document.title = 'Other title';
			document.querySelector('meta[name="description"]').content = 'Other description';
			document.querySelector('meta[property="og:description"]').content = 'Other preview';
			if (innerWidth === 1440) document.querySelector('meta[property="og:title"]').content = 'First';
		</script></head>`));
		mkdirSync(join(dist, 'docs/old'), { recursive: true });
		writeFileSync(join(dist, 'docs/old/index.html'), `<script>location.replace('/missing/')</script>
			<meta http-equiv="refresh" content="0;url=/">`);
		writeFileSync(join(dist, 'docs/delayed.html'), html
			.replace('A fixture page', 'Delayed')
			.replace('A page that passes every check.', 'Delayed description')
			.replace('content="First"', 'content="Delayed"')
			.replace('content="Shared"', 'content="Delayed preview"')
			.replace('</head>', '<meta http-equiv="refresh" content="2;url=/?from=docs"></head>')
			.replace('</main>', '<img src="/preview.png"></main>'));
		writeFileSync(join(dist, 'docs/paired.html'), `<script>location.replace('/')</script>
			<noscript><meta http-equiv="refresh" content="0;url=/"></noscript><a href="/">Moved</a>`);
		mkdirSync(join(dist, 'docs/guide'));
		writeFileSync(join(dist, 'start.html'), '<meta http-equiv="refresh" content="0;url=/docs/guide?from=start#intro">');
		writeFileSync(join(dist, 'docs/guide/index.html'), `<script>
			if (location.pathname === '/docs/guide/' && location.search === '?from=start' && location.hash === '#intro') {
				location.replace('/missing/');
			}
		</script><meta http-equiv="refresh" content="0;url=/">`);
		const result = await combineFailure(dist);
		assert.match(result.stdout, /7 pages checked .* 4 redirects/);
		assert.doesNotMatch(result.stderr, /docs\/paired\.html|docs\/guide\/index\.html/);
		assert.match(result.stderr, /start\.html: redirect: .*missing\/ \(404\).*scripts enabled/);
		assert.doesNotMatch(result.stderr, /start\.html: redirect: .*scripts blocked/);
		assert.match(result.stderr, /docs\/old\/index.html: redirect: .*missing\/ \(404\).*scripts enabled/);
		assert.doesNotMatch(result.stderr, /docs\/old\/index.html: redirect: .*scripts blocked/);
		for (const width of [390, 1440]) {
			assert.ok(result.stderr.includes(`docs/delayed.html at ${width} px: unexpected navigation:`), result.stderr);
			assert.ok(result.stderr.includes(`docs/delayed.html at ${width} px: accessibility image-alt:`), result.stderr);
			for (const key of ['title', 'description', 'og:description']) {
				assert.ok(result.stderr.includes(`other.html at ${width} px: link preview: same ${key} as index.html (with scripts blocked)`), result.stderr);
			}
		}
		assert.doesNotMatch(result.stderr, /^other\.html at 390 px: link preview: same og:title as index\.html$/m);
		assert.match(result.stderr, /^other.html at 1440 px: link preview: same og:title as index.html$/m);
	});

	test('the combined CLI catches departures after the final commit in each script mode', async () => {
		const dist = site({
			head: `<script>
				if (location.search === '?fragment') { location.hash = 'temporary'; history.replaceState(null, '', '?fragment'); }
				if (location.search === '?from=old' && location.hash === '#intro') {
					addEventListener('load', () => setTimeout(() => location.replace('/missing/'), 100));
				}
			</script>`,
			files: {
				'old.html': '<meta http-equiv="refresh" content="0;url=/?from=old#intro">',
				'fragment.html': '<meta http-equiv="refresh" content="0;url=/?fragment">',
				'plain.html': '<meta http-equiv="refresh" content="0;url=/destination.html">',
			},
		});
		const html = readFileSync(join(dist, 'index.html'), 'utf8');
		writeFileSync(join(dist, 'destination.html'), html
			.replace('A fixture page', 'Destination')
			.replace('A page that passes every check.', 'Another page.')
			.replace('</head>', '<noscript><meta http-equiv="refresh" content="2;url=/missing-plain/"></noscript></head>'));
		const { stderr } = await combineFailure(dist);
		assert.match(stderr, /fragment\.html: redirect: .*#temporary .*scripts enabled/);
		assert.match(stderr, /old\.html: redirect: .*\?from=old#intro .*missing\/ \(404\) \(scripts enabled\)/);
		assert.doesNotMatch(stderr, /old\.html: redirect: .*scripts blocked/);
		assert.match(stderr, /plain\.html: redirect: .*missing-plain\/ \(404\) \(scripts blocked\)/);
		assert.doesNotMatch(stderr, /plain\.html: redirect: .*scripts enabled/);
	});

	test('passes words a script reveals in an element marked data-scripted', async () => {
		const body = '<button type="button" hidden data-scripted>Pause</button><script>document.querySelector("button").hidden = false;</script>';
		assert.deepEqual(await checkPages(site({ body }), ADDRESS), []);
	});

	test('checks only the pages it is given', async () => {
		const faulty = '<!DOCTYPE html><html lang="en"><title>Faulty</title><p>No description.</p></html>';
		assert.deepEqual(await checkPages(site({ files: { 'other.html': faulty } }), ADDRESS, ['index.html']), []);
		await assert.rejects(checkPages(site(), ADDRESS, ['missing.html']), /no page missing\.html/);
	});

	test('still checks a page whose picture has a malformed address', async () => {
		const failures = await checkPages(site({ body: '<img src="/100%.png" width="40" height="40" alt="A dot">' }), ADDRESS);
		assert.deepEqual(failures.filter((line) => /could not be checked/.test(line)), []);
	});

	for (const [name, options, rule, widths = [390, 1440]] of faults) {
		test(`fails ${name} and names it`, async () => {
			const failures = await checkPages(site(options), ADDRESS);
			assert.ok(failures.length, `no failure for ${name}`);
			for (const line of failures) assert.match(line, /^\w+\.html( at (390|1440) px)?: /);
			for (const width of [390, 1440]) {
				const atWidth = failures.filter((line) => line.includes(` at ${width} px: `));
				const found = [...atWidth, ...rules(atWidth)].some((line) => rule.test(line));
				assert.equal(found, widths.includes(width), `${name} at ${width} px:\n${failures.join('\n')}`);
			}
		});
	}
});

describe('sites:speed', () => {
	/** A front page whose main content is one large picture. */
	const pictured = () => {
		const dist = site({ body: '<img src="/main.avif" width="900" height="500" alt="The main picture." style="width: 100%; height: auto">' });
		copyFileSync(PICTURE, join(dist, 'main.avif'));
		return dist;
	};

	test('passes the page when its main picture arrives at once', async () => {
		const { median, passed } = await measureSpeed(pictured());
		assert.ok(passed, `main content in ${median} ms`);
	});

	test('fails the page when its main picture is delayed by three seconds', async () => {
		const { median, passed } = await measureSpeed(pictured(), { delays: { '/main.avif': 3000 } });
		assert.ok(!passed, `main content in ${median} ms despite the delay`);
	});
});
