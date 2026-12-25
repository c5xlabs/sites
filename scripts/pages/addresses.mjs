// Site and preview hosting canonicalize folder URLs with a same-host 301, rebuilding the query.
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

// The host groups repeated query keys and emits empty values without an equals sign.
// Keep the original encoding of names and values.
export function folderRedirect(url) {
	const pathname = folderAddress(url.pathname);
	if (pathname === url.pathname) return url;
	const next = new URL(url);
	next.pathname = pathname;
	const groups = Object.groupBy(url.search.slice(1).split('&'), (part) => part.split('=', 1)[0]);
	next.search = Object.values(groups).flat().map((part) => part.replace(/^([^=]*)=$/, '$1')).join('&');
	return next;
}
