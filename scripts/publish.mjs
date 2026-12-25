import { publish } from './release.mjs';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const homes = { studio: 'https://c5xlabs.com/', winter: 'https://winter.c5xlabs.com/' };
const immutable = 'public, max-age=31536000, immutable';
const revalidate = 'public, max-age=0, must-revalidate';
const types = {
	'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
	'.txt': 'text/plain', '.xml': 'application/xml', '.json': 'application/json', '.woff2': 'font/woff2',
	'.avif': 'image/avif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png',
	'.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};

// CLI diagnostics and command lines can contain production identifiers.
function aws(args, input, timeout = 60000) {
	const result = spawnSync('aws', args, { input, encoding: 'utf8', timeout });
	if (result.status !== 0) throw new Error(`AWS ${args[0]} ${args[1]} failed`);
	return result.stdout;
}

function storage(bucket, site) {
	const dist = `sites/${site}/dist`;
	const uri = (key) => `s3://${bucket}/${key}`;
	function list(prefix) {
		const keys = [];
		let token;
		do {
			const args = ['s3api', 'list-objects-v2', '--bucket', bucket, '--prefix', prefix,
				'--output', 'json', '--no-paginate', '--max-keys', '100'];
			if (token) args.push('--continuation-token', token);
			const page = JSON.parse(aws(args));
			for (const { Key } of page.Contents ?? []) keys.push(Key);
			token = page.NextContinuationToken;
		} while (token);
		return keys;
	}
	// Within one phase, each recursive CLI transfer shares one pair of headers.
	function upload(prefix, files, source = dist, preview = false) {
		const cacheFor = (file) => !preview && file.startsWith('_astro/') ? immutable : revalidate;
		const typeFor = (file) => types[extname(file)] ?? 'application/octet-stream';
		for (const [cache, paths] of Object.entries(Object.groupBy(files, cacheFor))) {
			for (const [type, group] of Object.entries(Object.groupBy(paths, typeFor))) {
				copyGroup(source, prefix, group, ['--cache-control', cache, '--content-type', type]);
			}
		}
	}
	function copyGroup(source, prefix, files, headers) {
		const single = (file) => aws(['s3', 'cp', `${source}/${file}`, uri(prefix + file), ...headers]);
		// Include only literal manifest paths. Never pass a glob or option as a filter.
		const literals = [];
		for (const file of files) {
			if (/[*?\[\r\n]/.test(file) || file.startsWith('-')) single(file);
			else literals.push(file);
		}
		for (let i = 0; i < literals.length; i += 128) {
			const batch = literals.slice(i, i + 128);
			if (batch.length === 1) {
				single(batch[0]);
				continue;
			}
			// An unmatched include succeeds, and the destination may already contain an
			// older object. Require a completion line for every transfer in this invocation.
			const output = aws(['s3', 'cp', `${source}/`, uri(prefix), '--recursive', '--no-progress', '--exclude', '*',
				...batch.flatMap((file) => ['--include', file]), ...headers]);
			const completed = new Set(output.split(/\r?\n/));
			for (const file of batch) {
				if (!completed.has(`upload: ${source}/${file} to ${uri(prefix + file)}`)) {
					throw new Error('Incomplete AWS transfer batch');
				}
			}
		}
	}
	const read = (key) => aws(['s3', 'cp', uri(key), '-']);
	const remove = (key) => aws(['s3api', 'delete-object', '--bucket', bucket, '--key', key]);
	const files = (prefix) => list(prefix).map((key) => key.slice(prefix.length));
	const deploymentKey = `${site}-deployment-run`;
	return {
		lastDeployment() {
			if (!list(deploymentKey).includes(deploymentKey)) return 0;
			const run = Number(read(deploymentKey));
			if (!Number.isSafeInteger(run) || run < 1) throw new Error('Invalid deployment run');
			return run;
		},
		markDeployment(run) {
			aws(['s3', 'cp', '-', uri(deploymentKey), '--content-type', 'text/plain'], String(run));
		},
		uploadPreview: (prefix, source, file) => upload(prefix, [file], source, true),
		cleanPreview(prefix, current) {
			for (const file of files(prefix)) {
				if (!current.has(file)) remove(prefix + file);
			}
		},
		liveFiles: () => files('live/'),
		liveCommit() {
			const sha = releaseOf(read('live/index.html'));
			return /^[a-f0-9]{40}$/.test(sha) ? sha : undefined;
		},
		publishFiles: (files) => upload('live/', files),
		removeLive: (file) => remove(`live/${file}`),
	};
}

const releaseOf = (html) => /<meta\s+name="release"\s+content="([^"]+)"/.exec(html)?.[1];
const matches = (html, commit) => releaseOf(html) === commit;

export async function waitForRelease(site, commit, request = fetch, sleep = delay, now = () => performance.now(),
	timeoutSignal = AbortSignal.timeout) {
	const deadline = now() + 300000;
	while (now() < deadline) {
		const timeout = Math.max(1, Math.ceil(Math.min(10000, deadline - now())));
		try {
			const response = await request(homes[site], { signal: timeoutSignal(timeout) });
			const html = await response.text();
			if (response.ok && matches(html, commit) && now() < deadline) return;
		} catch {
			// A temporary connection failure is retryable until the same deadline.
		}
		await sleep(Math.max(0, Math.min(5000, deadline - now())));
	}
	throw new Error(`${site} did not serve ${commit} within five minutes`);
}

function buildFiles(source, commit) {
	if (!matches(readFileSync(join(source, 'index.html'), 'utf8'), commit)) throw new Error(`Unexpected build in ${source}`);
	return readdirSync(source, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name).slice(source.length + 1));
}

function requireCurrentHead() {
	const { GITHUB_REPOSITORY, PR_NUMBER, RELEASE } = process.env;
	if (!GITHUB_REPOSITORY) throw new Error('Missing preview repository');
	const result = spawnSync('gh', ['api', `repos/${GITHUB_REPOSITORY}/pulls/${PR_NUMBER}`, '--jq', '.head.sha'],
		{ encoding: 'utf8', timeout: 30000 });
	if (result.status !== 0) throw new Error('Cannot verify preview head');
	if (result.stdout.trim() !== RELEASE) throw new Error('Preview superseded by another commit');
}

function preview() {
	const { RELEASE, PR_NUMBER, PREVIEW_BUCKET, PREVIEW_DISTRIBUTION_ID } = process.env;
	if (!PREVIEW_BUCKET || !PREVIEW_DISTRIBUTION_ID || !/^[a-f0-9]{40}$/.test(RELEASE) || !/^[1-9]\d*$/.test(PR_NUMBER)) {
		throw new Error('Missing preview configuration');
	}
	const sites = ['studio', 'winter'].map((site) => {
		const source = `sites/${site}/dist`;
		return { source, prefix: `pr-${PR_NUMBER}-${site}/`, files: new Set(buildFiles(source, RELEASE)) };
	});
	const store = storage(PREVIEW_BUCKET);
	for (const pages of [false, true]) {
		let uploaded = 0;
		for (const { prefix, source, files } of sites) {
			for (const file of files) {
				if (file.endsWith('.html') !== pages) continue;
				if (uploaded++ % 25 === 0) requireCurrentHead();
				store.uploadPreview(prefix, source, file);
			}
		}
	}
	requireCurrentHead();
	for (const { prefix, files } of sites) store.cleanPreview(prefix, files);
	const distribution = ['--distribution-id', PREVIEW_DISTRIBUTION_ID];
	const result = JSON.parse(aws(['cloudfront', 'create-invalidation', ...distribution,
		'--paths', ...sites.map(({ prefix }) => `/${prefix}*`), '--output', 'json']));
	// The CLI waiter polls every 20 seconds for up to 30 attempts.
	aws(['cloudfront', 'wait', 'invalidation-completed', ...distribution, '--id', result.Invalidation.Id],
		undefined, 660000);
}

async function main() {
	if (process.argv[2] === 'preview') return preview();
	const site = process.argv[2];
	if (!Object.hasOwn(homes, site)) throw new Error('Unknown publishing mode');
	if (site === 'winter' && process.env.WINTER_SITE !== 'open') {
		console.log('Winter was not published: WINTER_SITE is not open.');
		return;
	}
	const commit = process.env.RELEASE;
	const bucket = process.env[`${site.toUpperCase()}_BUCKET`];
	const distribution = process.env[`${site.toUpperCase()}_DISTRIBUTION_ID`];
	if (!bucket || !distribution || !/^[a-f0-9]{40}$/.test(commit)) throw new Error('Missing publishing configuration');
	const run = Number(process.env.GITHUB_RUN_NUMBER);
	if (!Number.isSafeInteger(run) || run < 1) throw new Error('Missing workflow run number');
	const services = {
		run,
		store: storage(bucket, site),
		isAncestor: (from, to) => spawnSync('git', ['merge-base', '--is-ancestor', from, to]).status === 0,
		invalidate: () => aws(['cloudfront', 'create-invalidation', '--distribution-id', distribution, '--paths', '/*']),
		wait: (sha) => waitForRelease(site, sha),
	};
	await publish(commit, buildFiles(`sites/${site}/dist`, commit), services);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
