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
	store.record(commit);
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

export async function publish(commit, files, { store, isAncestor, invalidate, wait }) {
	const stale = new Set(store.liveFiles());
	const deployed = stale.has('index.html') && store.liveCommit();
	if (deployed && deployed !== commit && store.recorded(deployed) && !isAncestor(deployed, commit)) {
		throw new Error('Refusing to replace a newer or unrelated studio release');
	}
	snapshot(store, commit, files);
	for (const file of files.toSorted((a, b) => phase(a) - phase(b))) {
		store.publishFile(file);
		stale.delete(file);
	}
	for (const file of stale) store.removeLive(file);
	invalidate();
	prune(store, commit);
	await wait(commit);
}
