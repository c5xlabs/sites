// Site and preview hosting canonicalize folder URLs with a same-host 301, preserving the query.
// Only a trailing slash maps to an index; a slashless dotted name is an object key.
export function folderAddress(pathname) {
	const last = pathname.slice(pathname.lastIndexOf('/') + 1);
	return last && !last.includes('.') ? `${pathname}/` : pathname;
}

// The object key after the host canonicalizes a folder address.
export function hostedFile(pathname) {
	const canonical = folderAddress(pathname);
	return decodeURIComponent(canonical.slice(1)) + (canonical.endsWith('/') ? 'index.html' : '');
}
