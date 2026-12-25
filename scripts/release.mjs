const phase = (file) => file.startsWith('_astro/') ? 0 : file.endsWith('.html') ? 2 : 1;

// Serialized jobs retain their GitHub run number on retry. Only the latest may resume.
function checkFreshness(store, run) {
	if (run < store.lastDeployment()) throw new Error('Refusing to retry a superseded deployment');
}

export async function publish(commit, files, { store, isAncestor, invalidate, wait, run }) {
	checkFreshness(store, run);
	const stale = new Set(store.liveFiles());
	const deployed = stale.has('index.html') && store.liveCommit();
	if (deployed && deployed !== commit && isAncestor(commit, deployed)) {
		throw new Error('Refusing to replace a newer release');
	}
	store.markDeployment(run);
	for (const group of [0, 1, 2]) {
		const batch = files.filter((file) => phase(file) === group);
		store.publishFiles(batch);
		for (const file of batch) stale.delete(file);
	}
	for (const file of stale) store.removeLive(file);
	invalidate();
	await wait(commit);
}
