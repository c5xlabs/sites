import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { waitForRelease } from './publish.mjs';

const commit = 'f'.repeat(40);
const page = `<meta name="release" content="${commit}">`;
const files = {
	'_astro/a.woff2': 'font/woff2', '_astro/b.avif': 'image/avif', '_astro/c.mjs': 'text/javascript',
	'a.webp': 'image/webp', 'robots.txt': 'text/plain', 'map.xml': 'application/xml',
	'pagefind/data.pf_index': 'application/octet-stream', 'index.html': 'text/html', '404.html': 'text/html',
};
const id = (n) => String(n).padStart(40, '0');

function run(t, fail = '', history = false) {
	const cwd = mkdtempSync(join(tmpdir(), 'studio-'));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	function write(file, body) {
		const path = join(cwd, file);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, body, { mode: 0o700 });
	}
	for (const file of Object.keys(files)) write(`sites/studio/dist/${file}`, file === 'index.html' ? page : file);
	write('sites/winter/dist/index.html', 'Winter');
	write('fetch.mjs', `import { appendFileSync } from 'node:fs';
globalThis.fetch = async (url) => {
	appendFileSync('calls', JSON.stringify([['fetch', url]]) + '\\n');
	return new Response('<meta name="release" content="' + process.env.RELEASE + '">');
};`);
	// The live record sorts last by time. The other records arrive oldest first.
	const ids = history ? [] : Array.from({ length: 21 }, (_, i) => id(21 - i));
	write('state', JSON.stringify({ records: ids, copies: ids, objects: { 'live/index.html': page.replace(commit, id(99)) } }));
	write('aws', `#!/usr/bin/env python3
import json, os, sys
a = sys.argv[1:]
body = sys.stdin.read() if a[2] == '-' else None
with open('calls', 'a') as log:
    print(json.dumps([a, body]), file=log)
state = json.load(open('state'))
if a[1] == 'list-objects-v2':
    assert '--no-paginate' in a and int(a[a.index('--max-keys') + 1]) <= 100
    if a[5] == 'live/':
        print(json.dumps({'Contents': [{'Key': key} for key in ['live/index.html', 'live/seed.html', 'live/_astro/old.js']]}))
    elif a[5].endswith('.json'):
        print(json.dumps({'Contents': [{'Key': a[5]}] if a[5] in state['objects'] else []}))
    else:
        assert a[5] == 'releases/' and a[a.index('--delimiter') + 1] == '/'
        if '--continuation-token' not in a:
            print(json.dumps({'CommonPrefixes': [{'Prefix': 'releases/'+s+'/'} for s in state['copies']],
                              'NextContinuationToken': 'records'}))
        else:
            assert a[a.index('--continuation-token') + 1] == 'records'
            print(json.dumps({'Contents': [{'Key': 'releases/'+s+'.json'} for s in state['records']]}))
elif a[1] == 'delete-object' and a[5].startswith('releases/'):
    state['records'].remove(a[5].split('/')[1][:-5])
    json.dump(state, open('state', 'w'))
elif a[1] == 'rm':
    if os.environ['FAIL_KEY'] == 'prune':
        sys.exit(1)
    state['copies'].remove(a[2].split('/')[-2])
    json.dump(state, open('state', 'w'))
elif a[1] == 'cp' and a[3] == '-':
    key = a[2].split('/', 3)[3]
    if key in state['objects']:
        sys.stdout.write(state['objects'][key])
        sys.exit()
    sha = a[2].split('/')[-1][:-5]
    day = 23 - int(sha)
    print(json.dumps(dict(commit=sha, published_at='2099-01-%02dT00:00:00Z' % day)))
elif a[1] == 'cp' and a[3].endswith('/' + os.environ['FAIL_KEY']):
    sys.exit(a[3])
elif a[1] == 'cp':
    key = a[3].split('/', 3)[3]
    state['objects'][key] = body if body is not None else open(a[2]).read()
    if key.startswith('releases/'):
        group = 'records' if body is not None else 'copies'
        sha = key.split('/')[1].removesuffix('.json')
        if sha not in state[group]:
            state[group].append(sha)
    json.dump(state, open('state', 'w'))
`);
	const bucket = randomUUID();
	const distribution = randomUUID();
	function publish(fail, sha = commit) {
		write('sites/studio/dist/index.html', page.replace(commit, sha));
		write('calls', '');
		return spawnSync(process.execPath, ['--import', './fetch.mjs', resolve('scripts/publish.mjs')], {
			cwd, encoding: 'utf8', timeout: 30000,
			env: { PATH: `${cwd}:/usr/bin:/bin`, RELEASE: sha, STUDIO_BUCKET: bucket, STUDIO_DISTRIBUTION_ID: distribution, FAIL_KEY: fail },
		});
	}
	const state = () => JSON.parse(readFileSync(join(cwd, 'state'), 'utf8'));
	if (history) return { cwd, publish, state };
	const result = publish(fail);
	assert.ok(!result.error);
	for (const secret of [bucket, distribution]) assert.ok(!(result.stdout + result.stderr).includes(secret));
	const calls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
	return { result, calls, bucket, distribution, retry: () => publish(''),
		state: () => ({ records: state().records, copies: state().copies }) };
}

test('a partial first publish can retry, but a stale rerun cannot replace its successor', (t) => {
	const { cwd, publish, state } = run(t, '', true);
	const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
	git('init', '-q');
	function revision(name) {
		git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '--allow-empty', '-qm', name);
		return git('rev-parse', 'HEAD');
	}
	const a = revision('A');
	const b = revision('B');
	assert.equal(publish(`releases/${a}/index.html`, a).status, 1);
	assert.deepEqual(state().records, []);
	assert.deepEqual(state().copies, [a]);
	for (const sha of [a, b, b]) {
		const result = publish('', sha);
		assert.equal(result.status, 0, result.stderr);
		const { objects } = state();
		assert.equal(objects['live/index.html'], page.replace(commit, sha));
		assert.equal(JSON.parse(objects[`releases/${sha}.json`]).commit, sha);
		const prefix = `releases/${sha}/`;
		assert.deepEqual(Object.keys(objects).filter((key) => key.startsWith(prefix)).sort(),
			Object.keys(files).map((file) => prefix + file).sort());
	}
	const before = state();
	const stale = publish('', a);
	assert.equal(stale.status, 1);
	assert.match(stale.stderr, /Refusing to replace/);
	assert.deepEqual(state(), before);
	const calls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)[0]);
	assert.ok(calls.every((args) => args[1] === 'list-objects-v2' || (args[1] === 'cp' && args[3] === '-')));
});

test('only studio is copied, recorded, made live, invalidated and pruned', (t) => {
	const { result, calls, bucket, distribution } = run(t);
	assert.equal(result.status, 0, result.stderr);
	const writes = calls.filter(([args]) => args[1] !== 'list-objects-v2' && args[3] !== '-');
	const uri = `s3://${bucket}/`;
	const record = `releases/${commit}.json`;
	const uploads = Object.keys(files).map((file) => `releases/${commit}/${file}`).sort();
	uploads.push(record, ...Object.keys(files).map((file) => `live/${file}`));
	const seen = [];
	for (const [args, body] of writes.splice(0, uploads.length)) {
		const key = args[3].slice(uri.length);
		seen.push(key);
		const file = key.replace(/^(live|releases\/[^/]+)\//, '');
		const cache = file.startsWith('_astro/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate';
		assert.deepEqual(args, ['s3', 'cp', key === record ? '-' : `sites/studio/dist/${file}`, uri + key,
			'--cache-control', cache, '--content-type', key === record ? 'application/json' : files[file]]);
		if (key === record) {
			const data = JSON.parse(body);
			assert.equal(data.commit, commit);
			assert.ok(Number.isFinite(Date.parse(data.published_at)));
		}
	}
	const group = (key) => key === record ? 1 : key.startsWith('releases/') ? 0 :
		key.startsWith('live/_astro/') ? 2 : key.endsWith('.html') ? 4 : 3;
	assert.deepEqual(seen.map(group), uploads.map(group));
	assert.deepEqual(seen.sort(), uploads.sort());
	const remove = (key) => ['s3api', 'delete-object', '--bucket', bucket, '--key', key];
	assert.deepEqual(writes.map(([args]) => args), [remove('live/seed.html'), remove('live/_astro/old.js'),
		['cloudfront', 'create-invalidation', '--distribution-id', distribution, '--paths', '/*'],
		remove(`releases/${id(21)}.json`), ['s3', 'rm', `${uri}releases/${id(21)}/`, '--recursive', '--only-show-errors'],
		['fetch', 'https://c5xlabs.com/']]);
});

test('another publish finishes an interrupted prune without removing protected copies', (t) => {
	const { result, state, retry, calls } = run(t, 'prune');
	assert.equal(result.status, 1);
	assert.equal(calls.at(-1)[0][1], 'rm');
	const kept = [...Array.from({ length: 20 }, (_, i) => id(20 - i)), commit];
	assert.deepEqual(state(), { records: kept, copies: [id(21), ...kept] });
	const next = retry();
	assert.equal(next.status, 0, next.stderr);
	assert.deepEqual(state(), { records: kept, copies: kept });
});

for (const key of [`releases/${commit}/index.html`, 'live/index.html']) {
	test(`failed upload of ${key} stops before deletion`, (t) => {
		const { result, calls } = run(t, key);
		assert.equal(result.status, 1);
		assert.ok(calls.at(-1)[0][3].endsWith('/' + key));
		assert.ok(calls.every(([args]) => ['cp', 'list-objects-v2'].includes(args[1])));
	});
}

test('readiness retries errors and stale tags, and stops at five minutes', async () => {
	let now = 0;
	const sleep = (ms) => { now += ms; };
	const responses = [null, new Response(page, { status: 503 }), new Response(page.replace(commit, 'old')), new Response(page)];
	const urls = [];
	await waitForRelease(commit, (url) => { urls.push(url); return responses.shift(); }, sleep, () => now);
	assert.deepEqual(urls, Array(4).fill('https://c5xlabs.com/'));
	now = 0;
	await assert.rejects(waitForRelease(commit, () => new Response(commit), sleep, () => now), /five minutes/);
	assert.equal(now, 300000);
});
