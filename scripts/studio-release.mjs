// A recorded snapshot is immutable. A failed copy may be resumed only if all
// its paths belong to this build; otherwise recovery and uploads are separate.
function snapshot(store, commit, files) {
	const existing = store.snapshotFiles(commit);
	const wanted = new Set(files);
	const unexpected = existing.some((file) => !wanted.has(file));
	if (store.recorded(commit)) {
		if (unexpected || existing.length !== files.length || !files.every((file) => store.identical(commit, file))) {
			throw new Error('Build differs from the recorded studio release; retry with the original artifact');
		}
		return;
	}
	if (unexpected) {
		// Never delete in an attempt that could subsequently fail an upload.
		store.discardCopy(commit);
		throw new Error('Removed an incompatible unfinished studio copy. Retry the publish to upload this build.');
	}
	for (const file of files) store.saveFile(commit, file);
	store.record(commit, files);
}

function prune(store, live) {
	const { releases, copies } = store.inventory();
	releases.sort((a, b) => b.time - a.time);
	const keep = new Set([live, ...releases.slice(0, 20).map(({ commit }) => commit)]);
	// Withdraw records first. A remaining copy is enough to retry interrupted cleanup.
	for (const { commit } of releases) if (!keep.has(commit)) store.withdraw(commit);
	for (const commit of copies) if (!keep.has(commit)) store.discardCopy(commit);
}

const phase = (file) => file.startsWith('_astro/') ? 0 : file.endsWith('.html') ? 2 : 1;

// Serialized jobs retain their GitHub run number on retry. Only the latest may resume.
function checkFreshness(store, run) {
	if (run < store.lastDeployment()) throw new Error('Refusing to retry a superseded studio deployment');
}

export async function publish(commit, files, { store, isAncestor, invalidate, wait, run }) {
	checkFreshness(store, run);
	const stale = new Set(store.liveFiles());
	const deployed = stale.has('index.html') && store.liveCommit();
	if (deployed && deployed !== commit && store.recorded(deployed) && !isAncestor(deployed, commit)) {
		throw new Error('Refusing to replace a newer or unrelated studio release');
	}
	snapshot(store, commit, files);
	deploy(run, files, stale, store, (file) => store.publishFile(file));
	invalidate();
	prune(store, commit);
	await wait(commit);
}

// Frozen inventory of the studio shipped by the publisher before it recorded file lists.
// Some emitted objects (including the logo) are not referenced by either page.
const legacyFiles = [
	'404.html', 'index.html',
	'_astro/commit-mono.wzhe4RuD.woff2',
	'_astro/favicon-180.BSU7mXKP.png',
	'_astro/favicon.BBgfq6S1.ico',
	'_astro/gate-tall.BkOLIB8C.avif',
	'_astro/gate-wide.D6_2UmNa.avif',
	'_astro/horizontal-on-dark.D-xG4fL5.svg',
	'_astro/social-preview.Bs4zulVg.png',
	'_astro/sora.CKiMYrM-.woff2',
	'_astro/winter-1800.BvbyI28I.avif',
	'_astro/winter-900.BCmxdhmW.avif',
];

function verifiedFiles(store, { commit, manifest = legacyFiles }) {
	const files = store.snapshotFiles(commit);
	const paths = new Set(files);
	if (!paths.has('index.html') || !Array.isArray(manifest) || manifest.length !== files.length ||
		new Set(manifest).size !== files.length || !manifest.every((path) => paths.has(path))) return;
	if (store.validSnapshot(commit)) return files;
}

export async function rollback(prefix, { store, invalidate, wait, run }) {
	const { releases } = store.inventory({ skipInvalid: true, prefix: prefix.toLowerCase() });
	const target = prefix && releases.length === 1 && releases[0];
	const files = target && verifiedFiles(store, target);
	if (!files) {
		const all = store.inventory({ skipInvalid: true });
		const list = all.releases.filter((release) => verifiedFiles(store, release))
			.sort((a, b) => b.time - a.time)
			.map(({ commit, time }) => `${commit} ${new Date(time).toISOString()}`);
		throw new Error(`Unknown, incomplete or ambiguous release. Available releases (newest first):\n${list.join('\n') || 'None'}`);
	}
	const { commit } = target;
	checkFreshness(store, run);
	deploy(run, files, new Set(store.liveFiles()), store, (file) => store.restoreFile(commit, file));
	invalidate();
	await wait(commit);
}

function deploy(run, files, stale, store, write) {
	store.markDeployment(run);
	for (const file of files.toSorted((a, b) => phase(a) - phase(b))) {
		write(file);
		stale.delete(file);
	}
	for (const file of stale) store.removeLive(file);
}
