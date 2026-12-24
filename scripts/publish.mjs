import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const dist = 'sites/studio/dist';
const immutable = 'public, max-age=31536000, immutable';
const revalidate = 'public, max-age=0, must-revalidate';
const types = {
	'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
	'.txt': 'text/plain', '.xml': 'application/xml', '.json': 'application/json', '.woff2': 'font/woff2',
	'.avif': 'image/avif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png',
	'.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};

// CLI diagnostics and command lines can contain production identifiers.
function aws(args, input) {
	const result = spawnSync('aws', args, { input, encoding: 'utf8', timeout: 60000 });
	if (result.status !== 0) throw new Error(`AWS ${args[0]} ${args[1]} failed`);
	return result.stdout;
}

function storage(bucket) {
	const uri = (key) => `s3://${bucket}/${key}`;
	return {
		list(prefix, topLevel = false) {
			const keys = [];
			const prefixes = [];
			let token;
			do {
				const args = ['s3api', 'list-objects-v2', '--bucket', bucket, '--prefix', prefix,
					'--output', 'json', '--no-paginate', '--max-keys', '100'];
				if (topLevel) args.push('--delimiter', '/');
				if (token) args.push('--continuation-token', token);
				const page = JSON.parse(aws(args));
				for (const { Key } of page.Contents ?? []) keys.push(Key);
				for (const { Prefix } of page.CommonPrefixes ?? []) prefixes.push(Prefix);
				token = page.NextContinuationToken;
			} while (token);
			return { keys, prefixes };
		},
		upload(prefix, file) {
			aws(['s3', 'cp', join(dist, file), uri(prefix + file),
				'--cache-control', file.startsWith('_astro/') ? immutable : revalidate,
				'--content-type', types[extname(file)] ?? 'application/octet-stream']);
		},
		record(commit) {
			aws(['s3', 'cp', '-', uri(`releases/${commit}.json`), '--cache-control', revalidate,
				'--content-type', 'application/json'], JSON.stringify({ commit, published_at: new Date().toISOString() }));
		},
		read(key) { return aws(['s3', 'cp', uri(key), '-']); },
		remove(key) { aws(['s3api', 'delete-object', '--bucket', bucket, '--key', key]); },
		removeTree(prefix) { aws(['s3', 'rm', uri(prefix), '--recursive', '--only-show-errors']); },
	};
}

function prune(store, live) {
	const { keys, prefixes } = store.list('releases/', true);
	const releases = keys.filter((key) => /^releases\/[a-f0-9]{40}\.json$/.test(key)).map((key) => {
		const { commit, published_at } = JSON.parse(store.read(key));
		const time = Date.parse(published_at);
		if (key !== `releases/${commit}.json` || !Number.isFinite(time)) throw new Error('Invalid release record');
		return { key, commit, time };
	});
	releases.sort((a, b) => b.time - a.time);
	const keep = new Set([live, ...releases.slice(0, 20).map(({ commit }) => commit)]);
	// Withdraw records before deleting files. A remaining prefix is enough to retry an interrupted deletion.
	for (const { key, commit } of releases) {
		if (!keep.has(commit)) store.remove(key);
	}
	for (const prefix of prefixes) {
		const match = /^releases\/([a-f0-9]{40})\/$/.exec(prefix);
		if (match && !keep.has(match[1])) store.removeTree(prefix);
	}
}

const releaseOf = (html) => /<meta\s+name="release"\s+content="([^"]+)"/.exec(html)?.[1];
const matches = (html, commit) => releaseOf(html) === commit;

// Reruns keep the original SHA. Check the origin, not a possibly cached public page.
function checkForward(store, commit) {
	const deployed = releaseOf(store.read('live/index.html'));
	if (deployed === commit || !/^[a-f0-9]{40}$/.test(deployed)) return;
	const record = `releases/${deployed}.json`;
	if (!store.list(record).keys.includes(record)) return; // Hand-seeded page.
	const ancestry = spawnSync('git', ['merge-base', '--is-ancestor', deployed, commit]);
	if (ancestry.status !== 0) throw new Error('Refusing to replace a newer or unrelated studio release');
}

export async function waitForRelease(commit, request = fetch, sleep = delay, now = () => performance.now()) {
	const deadline = now() + 300000;
	while (now() < deadline) {
		const timeout = Math.max(1, Math.ceil(Math.min(10000, deadline - now())));
		try {
			const response = await request('https://c5xlabs.com/', { signal: AbortSignal.timeout(timeout) });
			const html = await response.text();
			if (response.ok && matches(html, commit) && now() < deadline) return;
		} catch {
			// A temporary connection failure is retryable until the same deadline.
		}
		await sleep(Math.max(0, Math.min(5000, deadline - now())));
	}
	throw new Error(`Studio did not serve ${commit} within five minutes`);
}

const phase = (file) => file.startsWith('_astro/') ? 0 : file.endsWith('.html') ? 2 : 1;

async function publish() {
	const { RELEASE: commit, STUDIO_BUCKET: bucket, STUDIO_DISTRIBUTION_ID: distribution } = process.env;
	if (!bucket || !distribution || !/^[a-f0-9]{40}$/.test(commit)) throw new Error('Missing publishing configuration');
	if (!matches(readFileSync(join(dist, 'index.html'), 'utf8'), commit)) throw new Error('Unexpected studio build');
	const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name).slice(dist.length + 1));
	const store = storage(bucket);
	const stale = new Set(store.list('live/').keys);
	if (stale.has('live/index.html')) checkForward(store, commit);
	for (const file of files) store.upload(`releases/${commit}/`, file);
	store.record(commit);

	for (const file of files.sort((a, b) => phase(a) - phase(b))) {
		store.upload('live/', file);
		stale.delete(`live/${file}`);
	}
	for (const key of stale) store.remove(key);
	aws(['cloudfront', 'create-invalidation', '--distribution-id', distribution, '--paths', '/*']);
	prune(store, commit);
	await waitForRelease(commit);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await publish();
