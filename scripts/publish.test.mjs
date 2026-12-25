import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { parse } from 'yaml';
import { waitForRelease } from './publish.mjs';

const commit = 'f'.repeat(40);
const page = `<meta name="release" content="${commit}">`;
const files = {
	'_astro/a.woff2': 'font/woff2', '_astro/b.avif': 'image/avif', '_astro/c.mjs': 'text/javascript',
	'a.webp': 'image/webp', 'client.mjs': 'text/javascript', 'robots.txt': 'text/plain', 'map.xml': 'application/xml',
	'pagefind/en.pf_meta': 'application/octet-stream', 'pagefind/chunk.pf_fragment': 'application/octet-stream',
	'pagefind/wasm.en.pagefind': 'application/octet-stream',
	'pagefind/data.pf_index': 'application/octet-stream',
	'docs/[intro]/index.html': 'text/html', 'index.html': 'text/html', '404.html': 'text/html',
};
const id = (n) => String(n).padStart(40, '0');

function run(t, fail = '', history = false, site = 'studio') {
	const cwd = mkdtempSync(join(tmpdir(), `${site}-`));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	function write(file, body) {
		const path = join(cwd, file);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, body, { mode: 0o700 });
	}
	for (const file of Object.keys(files)) write(`sites/${site}/dist/${file}`, file === 'index.html' ? page : file);
	write(`sites/${site === 'studio' ? 'winter' : 'studio'}/dist/index.html`, 'wrong site');
	write('fetch.mjs', `import { appendFileSync } from 'node:fs';
globalThis.fetch = async (url) => {
	appendFileSync('calls', JSON.stringify([['fetch', url]]) + '\\n');
	return new Response('<meta name="release" content="' + process.env.EXPECTED + '">');
};`);
	// The live record sorts last by time. The other records arrive oldest first.
	const ids = history ? [] : Array.from({ length: 21 }, (_, i) => id(21 - i));
	write('state', JSON.stringify({ records: ids, copies: ids, objects: {
		'live/index.html': page.replace(commit, id(99)), 'live/seed.html': 'seed', 'live/_astro/old.js': 'old',
	} }));
	write('aws', `#!/usr/bin/env python3
import fnmatch, json, os, sys

state_file = os.environ.get('STATE_FILE', 'state')

def command(a):
    body = sys.stdin.read() if a[2] == '-' else None
    with open('calls', 'a') as log:
        print(json.dumps([a, body]), file=log)
    if 'EXPECTED_BUCKET' in os.environ:
        bucket = os.environ['EXPECTED_BUCKET']
        if a[0] == 's3api': assert a[3] == bucket
        if a[0] == 'cloudfront': assert a[3] == os.environ['EXPECTED_DISTRIBUTION']
        for arg in a:
            if arg.startswith('s3://'): assert arg.split('/')[2] == bucket
    state = json.load(open(state_file))
    if a[1] == 'create-invalidation':
        print(json.dumps({'Invalidation': {'Id': 'pending', 'Status': 'InProgress'}}))
    elif a[1] == 'wait':
        if os.environ['FAIL_KEY'] == 'timeout':
            sys.exit(255)
    elif a[1] == 'list-objects-v2':
        assert '--no-paginate' in a and int(a[a.index('--max-keys') + 1]) <= 100
        if a[5] != 'releases/':
            keys = [key for key in state['objects'] if key.startswith(a[5])]
            page = {}
            if a[5].startswith('pr-'):
                if '--continuation-token' in a:
                    assert a[-1] == 'obsolete'
                    keys = [k for k in keys if k.endswith('/old')]
                else:
                    keys = [k for k in keys if not k.endswith('/old')]
                    page['NextContinuationToken'] = 'obsolete'
            page['Contents'] = [{'Key': key} for key in keys]
            print(json.dumps(page))
        else:
            assert a[5] == 'releases/' and a[a.index('--delimiter') + 1] == '/'
            if '--continuation-token' not in a:
                print(json.dumps({'CommonPrefixes': [{'Prefix': 'releases/'+s+'/'} for s in state['copies']],
                                  'NextContinuationToken': 'records'}))
            else:
                assert a[a.index('--continuation-token') + 1] == 'records'
                print(json.dumps({'Contents': [{'Key': 'releases/'+s+'.json'} for s in state['records']]}))
    elif a[1] == 'delete-object':
        state['objects'].pop(a[5], None)
        if a[5].startswith('releases/'):
            state['records'].remove(a[5].split('/')[1][:-5])
        json.dump(state, open(state_file, 'w'))
    elif a[1] == 'rm':
        if os.environ['FAIL_KEY'] == 'prune':
            sys.exit(1)
        state['copies'].remove(a[2].split('/')[-2])
        prefix = a[2].split('/', 3)[3]
        state['objects'] = {k: v for k, v in state['objects'].items() if not k.startswith(prefix)}
        json.dump(state, open(state_file, 'w'))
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
        if a[2].startswith('s3://'):
            state['objects'][key] = state['objects'][a[2].split('/', 3)[3]]
        else:
            state['objects'][key] = body if body is not None else open(a[2]).read()
        if key.startswith('releases/'):
            group = 'records' if body is not None else 'copies'
            sha = key.split('/')[1].removesuffix('.json')
            if sha not in state[group]:
                state[group].append(sha)
        json.dump(state, open(state_file, 'w'))

a = sys.argv[1:]
if a[:2] == ['s3', 'cp'] and '--recursive' in a:
    assert a[4:8] == ['--recursive', '--no-progress', '--exclude', '*']
    source, dest = a[2:4]
    if source.startswith('s3://'):
        prefix = source.split('/', 3)[3]
        paths = [k[len(prefix):] for k in json.load(open(state_file))['objects'] if k.startswith(prefix)]
    else:
        paths = [os.path.relpath(os.path.join(d, f), source) for d, _, files in os.walk(source) for f in files]
    i = 8
    patterns = []
    while a[i] == '--include':
        patterns.append(a[i+1])
        i += 2
    with open('batches', 'a') as log:
        print(json.dumps([dest, patterns]), file=log)
    for path in sorted(paths):
        if os.environ['FAIL_KEY'] == 'skip:' + (dest+path).split('/', 3)[3]:
            continue
        if any(fnmatch.fnmatchcase(path, pattern) for pattern in patterns):
            command(['s3', 'cp', source+path, dest+path, *a[i:]])
            print('copy:' if source.startswith('s3://') else 'upload:', source+path, 'to', dest+path)
else:
    command(a)
`);
	const bucket = randomUUID();
	const distribution = randomUUID();
	function publish(fail, sha = commit, rollback = '', expected = sha, run = 1, gate = 'open') {
		if (!rollback) write(`sites/${site}/dist/index.html`, page.replace(commit, sha));
		write('calls', '');
		return spawnSync(process.execPath, ['--import', './fetch.mjs', resolve('scripts/publish.mjs'), site], {
			cwd, encoding: 'utf8', timeout: 30000,
			env: { PATH: `${cwd}:/usr/bin:/bin`, RELEASE: sha, ROLLBACK: rollback, EXPECTED: expected, GITHUB_RUN_NUMBER: String(run),
				EXPECTED_BUCKET: bucket, EXPECTED_DISTRIBUTION: distribution,
				[`${site.toUpperCase()}_BUCKET`]: bucket, [`${site.toUpperCase()}_DISTRIBUTION_ID`]: distribution,
				...(gate === null ? {} : { WINTER_SITE: gate }), FAIL_KEY: fail },
		});
	}
	const state = () => JSON.parse(readFileSync(join(cwd, 'state'), 'utf8'));
	if (history) return { cwd, publish, state, write, bucket, distribution };
	const result = publish(fail);
	assert.ok(!result.error);
	for (const secret of [bucket, distribution]) assert.ok(!(result.stdout + result.stderr).includes(secret));
	const calls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
	return { cwd, result, calls, bucket, distribution, retry: () => publish(''),
		state: () => ({ records: state().records, copies: state().copies }) };
}

test('production workflow keeps Studio independent of Winter failure and restore', async (t) => {
	const { hosting, checks, publish } = parse(readFileSync('.github/workflows/publish.yml', 'utf8')).jobs;
	const targets = hosting.steps.find(step => step.id === 'targets');
	assert.equal(targets.if, "vars.HOSTING == 'ready'");
	assert.equal(targets.env.WINTER_SITE, '${{ vars.WINTER_SITE }}');
	assert.equal(targets.env.RESTORE, '${{ inputs.site }}');
	assert.equal(targets.env.ROLLBACK, "${{ inputs.commit != '' }}");
	assert.equal(hosting.outputs.sites, '${{ steps.targets.outputs.sites }}');
	assert.equal(checks.if, "vars.HOSTING == 'ready' && !inputs.commit");
	assert.equal(checks.uses, './.github/workflows/ci.yml');
	assert.equal(checks.with['stage-sites'], true);
	assert.deepEqual(publish.needs, ['hosting', 'checks']);
	assert.equal(publish.strategy['fail-fast'], false);
	assert.equal(publish.strategy.matrix.site, '${{ fromJSON(needs.hosting.outputs.sites) }}');
	const deploy = publish.steps.find(step => step.run?.startsWith('node scripts/publish.mjs'));
	assert.equal(deploy.run, 'node scripts/publish.mjs ${{ matrix.site }}');
	assert.equal(deploy.env.ROLLBACK, '${{ inputs.commit }}');
	assert.equal(deploy.env.WINTER_SITE, '${{ vars.WINTER_SITE }}');

	const { cwd, write, state } = run(t, '', true);
	const read = file => readFileSync(join(cwd, file), 'utf8');
	function select(gate, restore = '') {
		write('output', '');
		write('summary', '');
		execFileSync('bash', ['-e', '-c', targets.run], { cwd, timeout: 5000, env: {
			GITHUB_OUTPUT: 'output', GITHUB_STEP_SUMMARY: 'summary', WINTER_SITE: gate,
			RESTORE: restore, ROLLBACK: String(Boolean(restore)),
		} });
		return JSON.parse(read('output').replace(/^sites=/, ''));
	}
	assert.deepEqual(select(''), ['studio']);
	assert.match(read('summary'), /Winter was not published/);
	assert.deepEqual(select('OPEN'), ['studio']);
	assert.deepEqual(select('open', 'studio'), ['studio']);
	const sites = select('open');
	assert.deepEqual(sites, ['studio', 'winter']);
	const credentials = {};
	const initial = JSON.stringify(state());
	for (const site of sites) {
		const name = site.toUpperCase();
		credentials[`${name}_BUCKET`] = randomUUID();
		credentials[`${name}_DISTRIBUTION_ID`] = randomUUID();
		write(`sites/${site}/dist/index.html`, `${page} ${site}`);
		write(`sites/${site}/dist/404.html`, site);
	}
	const store = site => JSON.parse(read(credentials[`${site.toUpperCase()}_BUCKET`]));
	function job(site, fail = '', rollback = '') {
		const name = site.toUpperCase();
		const bucket = credentials[`${name}_BUCKET`];
		return promisify(execFile)(process.execPath, ['--import', './fetch.mjs', resolve('scripts/publish.mjs'), site], {
			cwd, timeout: 30000, env: {
				PATH: `${cwd}:/usr/bin:/bin`, ...credentials, RELEASE: commit, EXPECTED: commit,
				GITHUB_RUN_NUMBER: rollback ? '2' : '1', WINTER_SITE: 'open', ROLLBACK: rollback,
				STATE_FILE: bucket, EXPECTED_BUCKET: bucket, EXPECTED_DISTRIBUTION: credentials[`${name}_DISTRIBUTION_ID`],
				FAIL_KEY: fail,
			},
		});
	}
	async function publishBoth(fail) {
		write('calls', '');
		for (const site of sites) write(credentials[`${site.toUpperCase()}_BUCKET`], initial);
		const results = await Promise.allSettled(sites.map(site => job(site, site === 'winter' ? fail : '')));
		assert.deepEqual(results.map(result => result.status), ['fulfilled', fail ? 'rejected' : 'fulfilled']);
		const studio = store('studio');
		const key = `releases/${commit}.json`;
		studio.objects[key] = JSON.parse(studio.objects[key]);
		delete studio.objects[key].published_at;
		return studio;
	}
	const control = await publishBoth('');
	for (const site of sites) {
		const { objects } = store(site);
		assert.equal(objects['live/index.html'], `${page} ${site}`);
		assert.ok(!('live/seed.html' in objects) && !('live/_astro/old.js' in objects));
	}
	assert.deepEqual(await publishBoth('live/404.html'), control);
	const calls = read('calls').trim().split('\n').map(line => JSON.parse(line)[0]);
	assert.ok(calls.some(args => args[3] === `s3://${credentials.WINTER_BUCKET}/live/404.html`));
	assert.ok(!calls.some(args => args[1] === 'delete-object' && args[3] === credentials.WINTER_BUCKET));
	assert.equal(store('winter').objects['live/seed.html'], 'seed');
	const before = store('studio');
	const selected = select('open', 'winter');
	assert.deepEqual(selected, ['winter']);
	await job(selected[0], '', commit);
	assert.equal(store('winter').objects['live/404.html'], 'winter');
	assert.deepEqual(store('studio'), before);
});

for (const phase of ['snapshot', 'publish', 'restore']) {
	test(`a silently skipped ${phase} transfer stops before cleanup even over an old object`, (t) => {
		const { cwd, publish, state, write, bucket } = run(t, '', true, 'winter');
		if (phase === 'restore') assert.equal(publish('').status, 0);
		const prefix = phase === 'snapshot' ? `releases/${commit}/` : 'live/';
		const before = state();
		before.objects[prefix + '404.html'] = 'older page';
		before.objects['live/obsolete.html'] = 'keep until complete';
		write('state', JSON.stringify(before));
		const result = publish(`skip:${prefix}404.html`, commit, phase === 'restore' ? commit : '');
		assert.equal(result.status, 1);
		assert.match(result.stderr, /Incomplete AWS transfer batch/);
		assert.ok(!(result.stdout + result.stderr).includes(bucket));
		const after = state();
		assert.equal(after.objects[prefix + '404.html'], 'older page');
		assert.equal(after.objects['live/obsolete.html'], 'keep until complete');
		if (phase === 'snapshot') assert.deepEqual(after.records, []);
		const calls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map(line => JSON.parse(line)[0]);
		assert.ok(calls.every(args => ['cp', 'list-objects-v2'].includes(args[1])));
	});
}

test('closed Winter publishing and rollback make no AWS calls', (t) => {
	const { publish, cwd } = run(t, '', true, 'winter');
	for (const gate of [null, '', 'OPEN']) {
		for (const target of ['', commit]) {
			const result = publish('', commit, target, commit, 1, gate);
			assert.equal(result.status, 0, result.stderr);
			assert.match(result.stdout, /not published/);
			assert.equal(readFileSync(join(cwd, 'calls'), 'utf8'), '');
		}
	}
});

for (const site of ['studio', 'winter']) {
	const home = site === 'studio' ? 'https://c5xlabs.com/' : 'https://winter.c5xlabs.com/';
	test(`${site} validates the archive before writing and restores without a build or cleanup`, (t) => {
		const { cwd, publish, state, write, bucket } = run(t, '', true, site);
		assert.equal(publish('').status, 0);
		rmSync(join(cwd, `sites/${site}/dist`), { recursive: true });
		const archive = state();
		const older = 'ffa'.padEnd(40, '0');
		const broken = 'ffa1'.padEnd(40, '0');
		const orphan = id(2);
		const absent = id(3);
		const malformed = id(4);
		archive.records.unshift(older, broken, absent, malformed);
		archive.copies.push(older, broken, orphan, malformed);
		archive.objects[`releases/${malformed}.json`] = '{';
		archive.objects[`releases/${older}/404.html`] = 'Not found';
		for (const sha of [older, broken, orphan, absent]) {
			if (sha !== absent) archive.objects[`releases/${sha}/index.html`] = page.replace(commit, sha);
			if (sha !== orphan) archive.objects[`releases/${sha}.json`] = JSON.stringify({
				commit: sha, published_at: '2001-01-01T00:00:00Z',
				files: sha === broken ? ['index.html', 'missing.css'] : ['index.html', '404.html'],
			});
		}
		archive.objects['live/index.html'] = 'wrong';
		archive.objects['live/stale'] = 'stale';
		write('state', JSON.stringify(archive));
		const calls = () => readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)[0]);
		for (const target of ['deadbeef', 'ff', 'ffa', broken, orphan, absent, malformed]) {
			const result = publish('', older, target);
			assert.equal(result.status, 1);
			assert.match(result.stderr, new RegExp(`newest first\\):\\n${commit} .*\\n${older} `));
			for (const invalid of [broken, orphan, absent, malformed]) assert.ok(!result.stderr.includes(invalid));
			assert.deepEqual(state(), archive);
			assert.ok(calls().every((args) => args[1] === 'list-objects-v2' || (args[1] === 'cp' && args[3] === '-')));
		}
		const result = publish('', older, 'fff', commit);
		assert.equal(result.status, 0, result.stderr);
		const writes = calls().filter((args) => args[1] !== 'list-objects-v2' && args[3] !== '-');
		const root = `s3://${bucket}/`;
		assert.deepEqual(writes.shift(), ['s3', 'cp', '-', `${root}${site}-deployment-run`, '--content-type', 'text/plain']);
		archive.objects[`${site}-deployment-run`] = '1';
		assert.ok(!calls().some((args) => args[2]?.includes(`${older}.json`)));
		const restored = [];
		for (const args of writes.splice(0, Object.keys(files).length)) {
			const file = args[3].slice(`${root}live/`.length);
			restored.push(file);
			assert.deepEqual(args, ['s3', 'cp', `${root}releases/${commit}/${file}`, `${root}live/${file}`,
				'--metadata-directive', 'REPLACE', '--cache-control', file.startsWith('_astro/') ?
					'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate', '--content-type', files[file]]);
			archive.objects[`live/${file}`] = archive.objects[`releases/${commit}/${file}`];
		}
		const phase = (file) => file.startsWith('_astro/') ? 0 : file.endsWith('.html') ? 2 : 1;
		assert.deepEqual(restored.map(phase), Object.keys(files).map(phase));
		assert.deepEqual(restored.sort(), Object.keys(files).sort());
		delete archive.objects['live/stale'];
		assert.deepEqual(state(), archive);
		assert.deepEqual(writes.map((args) => args[1]), ['delete-object', 'create-invalidation', home]);
		const exact = publish('', commit, older, older);
		assert.equal(exact.status, 0, exact.stderr);
		assert.equal(state().objects['live/index.html'], page.replace(commit, older));
	});

	test(`only ${site} is copied, recorded, made live, invalidated and pruned`, (t) => {
		const { cwd, result, calls, bucket, distribution } = run(t, '', false, site);
		assert.equal(result.status, 0, result.stderr);
		const writes = calls.filter(([args]) => args[1] !== 'list-objects-v2' && args[3] !== '-');
		const uri = `s3://${bucket}/`;
		const batches = readFileSync(join(cwd, 'batches'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
		for (const prefix of [`releases/${commit}/`, 'live/']) {
			assert.ok(batches.some(([dest, paths]) => dest === uri + prefix && paths.includes('index.html') && paths.includes('404.html')));
		}
		const record = `releases/${commit}.json`;
		const uploads = Object.keys(files).map((file) => `releases/${commit}/${file}`).sort();
		assert.deepEqual(writes.splice(uploads.length + 1, 1), [
			[['s3', 'cp', '-', `${uri}${site}-deployment-run`, '--content-type', 'text/plain'], '1'],
		]);
		uploads.push(record, ...Object.keys(files).map((file) => `live/${file}`));
		const seen = [];
		for (const [args, body] of writes.splice(0, uploads.length)) {
			const key = args[3].slice(uri.length);
			seen.push(key);
			const file = key.replace(/^(live|releases\/[^/]+)\//, '');
			const cache = file.startsWith('_astro/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate';
			assert.deepEqual(args, ['s3', 'cp', key === record ? '-' : `sites/${site}/dist/${file}`, uri + key,
				'--cache-control', cache, '--content-type', key === record ? 'application/json' : files[file]]);
			if (key === record) {
				const data = JSON.parse(body);
				assert.equal(data.commit, commit);
				assert.deepEqual(data.files.sort(), Object.keys(files).sort());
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
			['fetch', home]]);
	});

	for (const key of [`releases/${commit}/index.html`, `releases/${commit}.json`, 'live/index.html']) {
		test(`failed ${site} upload of ${key} stops before deletion`, (t) => {
			const { result, calls } = run(t, key, false, site);
			assert.equal(result.status, 1);
			assert.ok(calls.at(-1)[0][3].endsWith('/' + key));
			assert.ok(calls.every(([args]) => ['cp', 'list-objects-v2'].includes(args[1])));
		});
	}
}

test('a legacy release missing a page or secondary asset is neither listed nor restored', (t) => {
	const { cwd, publish, state, write } = run(t, '', true);
	rmSync(join(cwd, 'sites/studio/dist'), { recursive: true });
	write('sites/studio/dist/404.html', 'Not found');
	for (const asset of [
		'commit-mono.wzhe4RuD.woff2', 'favicon-180.BSU7mXKP.png', 'favicon.BBgfq6S1.ico',
		'gate-tall.BkOLIB8C.avif', 'gate-wide.D6_2UmNa.avif', 'horizontal-on-dark.D-xG4fL5.svg',
		'social-preview.Bs4zulVg.png', 'sora.CKiMYrM-.woff2', 'winter-1800.BvbyI28I.avif', 'winter-900.BCmxdhmW.avif',
	]) write(`sites/studio/dist/_astro/${asset}`, asset);
	assert.equal(publish('').status, 0);
	rmSync(join(cwd, 'sites/studio/dist'), { recursive: true });
	const saved = state();
	const key = `releases/${commit}.json`;
	const { published_at } = JSON.parse(saved.objects[key]);
	saved.objects[key] = JSON.stringify({ commit, published_at });
	const winter = run(t, '', true, 'winter');
	winter.write('state', JSON.stringify(saved));
	assert.match(winter.publish('', commit, commit).stderr, /newest first\):\nNone/);
	assert.deepEqual(winter.state(), saved);
	for (const missing of ['404.html', '_astro/commit-mono.wzhe4RuD.woff2', '_astro/horizontal-on-dark.D-xG4fL5.svg']) {
		const incomplete = structuredClone(saved);
		delete incomplete.objects[`releases/${commit}/${missing}`];
		write('state', JSON.stringify(incomplete));
		for (const target of ['list', commit]) {
			const result = publish('', commit, target);
			assert.equal(result.status, 1, result.stderr);
			assert.match(result.stderr, /newest first\):\nNone/);
			assert.deepEqual(state(), incomplete);
			const calls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)[0]);
			assert.ok(calls.every((args) => args[1] === 'list-objects-v2' || (args[1] === 'cp' && args[3] === '-')));
		}
	}
	write('state', JSON.stringify(saved));
	const restored = publish('', commit, commit);
	assert.equal(restored.status, 0, restored.stderr);
	saved.objects['studio-deployment-run'] = '1';
	assert.deepEqual(state(), saved);
});

test('preview replaces only the two PR folders and revalidates even hashed assets', (t) => {
	const { cwd, write, state, bucket, distribution } = run(t, '', true);
	const untouched = { ...state().objects, 'pr-120-studio/index.html': 'other', 'pr-12-winter-old/file': 'keep' };
	write('state', JSON.stringify({ objects: { ...untouched, 'pr-12-studio/old': 'gone', 'pr-12-winter/docs/old': 'gone' } }));
	write('sites/winter/dist/docs/index.html', 'docs');
	write('sites/winter/dist/_astro/a.woff2', 'winter font');
	write('gh', `#!/bin/sh
test "$*" = 'api repos/example/sites/pulls/12 --jq .head.sha' || exit 1
if [ "$HEAD_CHANGE" = before ] || { [ "$HEAD_CHANGE" = during ] && [ -s calls ]; }; then
	echo ${id(2)}
else
	echo "$RELEASE"
fi
`);
	function preview(fail = '', change = '') {
		write('calls', '');
		return spawnSync(process.execPath, [resolve('scripts/publish.mjs'), 'preview'], {
			cwd, encoding: 'utf8', timeout: 30000,
			env: { PATH: `${cwd}:/usr/bin:/bin`, RELEASE: commit, PR_NUMBER: '12', FAIL_KEY: fail,
				GITHUB_REPOSITORY: 'example/sites', HEAD_CHANGE: change,
				PREVIEW_BUCKET: bucket, PREVIEW_DISTRIBUTION_ID: distribution },
		});
	}
	const calls = () => readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)[0]);
	assert.equal(preview().status, 1); // Wrong Winter release.
	assert.deepEqual(calls(), []);
	write('sites/winter/dist/index.html', page + ' Winter');
	// A successor arrives during the asset batch. Yield before pages or cleanup.
	assert.match(preview('', 'during').stderr, /superseded/);
	assert.ok(calls().length > 0);
	assert.ok(calls().every(args => args[1] === 'cp' && !args[3].endsWith('.html')));
	assert.equal(preview('pr-12-winter/index.html').status, 1);
	assert.equal(calls().at(-1)[3], `s3://${bucket}/pr-12-winter/index.html`);
	assert.ok(calls().every(args => args[1] === 'cp'));
	const result = preview();
	assert.equal(result.status, 0, result.stderr);
	const expected = { ...untouched, 'pr-12-winter/index.html': page + ' Winter',
		'pr-12-winter/docs/index.html': 'docs', 'pr-12-winter/_astro/a.woff2': 'winter font' };
	for (const file of Object.keys(files)) expected[`pr-12-studio/${file}`] = file === 'index.html' ? page : file;
	assert.deepEqual(state().objects, expected);
	const commands = calls();
	const wait = ['cloudfront', 'wait', 'invalidation-completed', '--distribution-id', distribution, '--id', 'pending'];
	assert.deepEqual(commands.pop(), wait);
	assert.deepEqual(commands.pop(), ['cloudfront', 'create-invalidation', '--distribution-id', distribution,
		'--paths', '/pr-12-studio/*', '/pr-12-winter/*', '--output', 'json']);
	const uploads = [];
	for (const args of commands) {
		if (args[1] === 'cp') {
			assert.equal(args[5], 'public, max-age=0, must-revalidate');
			uploads.push(args[3]);
		} else {
			assert.ok(['list-objects-v2', 'delete-object'].includes(args[1]));
			assert.equal(args[3], bucket);
			assert.match(args[5], /^pr-12-(studio|winter)\//);
		}
	}
	assert.deepEqual(uploads.sort(), Object.keys(expected).filter(key => !(key in untouched)).map(key => `s3://${bucket}/${key}`).sort());
	// A delayed first attempt admitted after the current writer cannot touch S3.
	assert.match(preview('', 'before').stderr, /superseded/);
	assert.deepEqual(calls(), []);
	assert.deepEqual(state().objects, expected);
	assert.equal(preview('timeout').status, 1);
	assert.deepEqual(calls().at(-1), wait);
});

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
	assert.equal(publish('live/index.html', b, a, a, 2).status, 1);
	const restore = publish('', b, a, a, 2);
	assert.equal(restore.status, 0, restore.stderr);
	const rolledBack = state();
	assert.equal(rolledBack.objects['live/index.html'], page.replace(commit, a));
	const retry = publish('', b);
	assert.equal(retry.status, 1);
	assert.match(retry.stderr, /superseded deployment/);
	assert.deepEqual(state(), rolledBack);
	const retryCalls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)[0]);
	assert.ok(retryCalls.every((args) => args[1] === 'list-objects-v2' || (args[1] === 'cp' && args[3] === '-')));
	assert.equal(publish('live/index.html', b, a, a, 3).status, 1);
	const c = revision('C');
	const next = publish('', c, '', c, 4);
	assert.equal(next.status, 0, next.stderr);
	const merged = state();
	assert.equal(merged.objects['live/index.html'], page.replace(commit, c));
	const staleRestore = publish('', b, a, a, 3);
	assert.equal(staleRestore.status, 1, staleRestore.stderr);
	assert.match(staleRestore.stderr, /superseded deployment/);
	assert.deepEqual(state(), merged);
	const restoreCalls = readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)[0]);
	assert.ok(restoreCalls.every((args) => args[1] === 'list-objects-v2' || (args[1] === 'cp' && args[3] === '-')));
});

test('a rebuilt SHA cannot mix an abandoned asset into the snapshot or rewrite a recorded copy', (t) => {
	const { cwd, publish, state } = run(t, '', true);
	const prefix = `releases/${commit}/`;
	const record = `releases/${commit}.json`;
	assert.equal(publish(record).status, 1);
	assert.equal(state().objects[prefix + 'a.webp'], 'a.webp');
	rmSync(join(cwd, 'sites/studio/dist/a.webp'));
	const asset = join(cwd, 'sites/studio/dist/b.webp');
	writeFileSync(asset, 'new');
	const recovery = publish('');
	assert.equal(recovery.status, 1);
	assert.match(recovery.stderr, /Removed an incompatible unfinished/);
	assert.deepEqual(state().records, []);
	assert.deepEqual(state().copies, []);
	assert.equal(publish('').status, 0);
	const before = state();
	const snapshot = (root) => Object.fromEntries(Object.entries(before.objects)
		.filter(([key]) => key.startsWith(root)).map(([key, value]) => [key.slice(root.length), value]));
	assert.deepEqual(snapshot(prefix), snapshot('live/'));
	assert.equal(snapshot(prefix)['b.webp'], 'new');
	assert.ok(!('a.webp' in snapshot(prefix)));
	assert.equal(JSON.parse(before.objects[record]).commit, commit);
	writeFileSync(asset, 'changed');
	assert.equal(publish('').status, 1);
	assert.deepEqual(state(), before);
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

test('a stalled request is aborted at the remaining deadline', { timeout: 2000 }, async () => {
	let now = 0;
	const limits = [];
	const timeoutSignal = (ms) => {
		limits.push(ms);
		const controller = new AbortController();
		queueMicrotask(() => { now += ms; controller.abort(); });
		return controller.signal;
	};
	let aborted = 0;
	const stalled = (_, { signal }) => new Promise((resolve, reject) => {
		signal.addEventListener('abort', () => { aborted++; reject(signal.reason); });
	});
	await assert.rejects(waitForRelease('studio', commit, stalled, () => { now = Math.max(now, 299750); }, () => now, timeoutSignal), /five minutes/);
	assert.deepEqual(limits, [10000, 250]);
	assert.equal(aborted, 2);
});

test('readiness retries errors and stale tags, and stops at five minutes', async () => {
	let now = 0;
	const sleep = (ms) => { now += ms; };
	const responses = [null, new Response(page, { status: 503 }), new Response(page.replace(commit, 'old')), new Response(page)];
	const urls = [];
	await waitForRelease('studio', commit, (url) => { urls.push(url); return responses.shift(); }, sleep, () => now);
	assert.deepEqual(urls, Array(4).fill('https://c5xlabs.com/'));
	now = 0;
	await assert.rejects(waitForRelease('studio', commit, () => new Response(commit), sleep, () => now), /five minutes/);
	assert.equal(now, 300000);
});
