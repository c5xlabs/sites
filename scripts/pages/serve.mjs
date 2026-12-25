// Serves a built site on a free local port, as its host would: a directory answers with its `index.html`, and a
// missing address with `404.html` and status 404.
// `delays` maps a path to the milliseconds its response waits, so a test can hold back one file.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { extname, join, normalize } from 'node:path';

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.gif': 'image/gif',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.txt': 'text/plain; charset=utf-8',
	'.xml': 'application/xml',
};

// Hosting adds a slash only to extensionless final segments. A dotted name without a slash is an object.
export function folderAddress(pathname) {
	const last = pathname.slice(pathname.lastIndexOf('/') + 1);
	return last && !last.includes('.') ? `${pathname}/` : pathname;
}

// The object key after the host canonicalizes a folder address.
export function hostedFile(pathname) {
	const canonical = folderAddress(pathname);
	return decodeURIComponent(canonical.slice(1)) + (canonical.endsWith('/') ? 'index.html' : '');
}

// Match the published protocol without writing a certificate or installing a trusted root.
function listener(secure) {
	if (!secure) return createServer();
	const pem = execFileSync('openssl', [
		'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
		'-subj', '/CN=localhost', '-keyout', '-', '-out', '-',
	], { stdio: 'pipe', timeout: 5000 });
	return createSecureServer({ key: pem, cert: pem });
}

/** Starts the server. Resolves to its `origin` and a `close` function. */
export async function serve(dist, { delays = {}, secure = false } = {}) {
	const server = listener(secure);
	server.on('request', (request, response) => {
		let path;
		let file;
		try {
			const url = new URL(request.url, 'http://site');
			const canonical = folderAddress(url.pathname);
			if (canonical !== url.pathname) {
				response.writeHead(301, { location: canonical + url.search }).end();
				return;
			}
			path = decodeURIComponent(url.pathname);
			file = join(dist, normalize('/' + hostedFile(url.pathname)));
		} catch {
			response.writeHead(400).end();
			return;
		}
		let status = 200;
		if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
			file = join(dist, '404.html');
			status = 404;
		}
		const send = () => {
			if (!existsSync(file)) {
				response.writeHead(404).end();
				return;
			}
			response.writeHead(status, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
			createReadStream(file).pipe(response);
		};
		const delay = delays[path];
		if (delay) setTimeout(send, delay);
		else send();
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return {
		origin: `${secure ? 'https' : 'http'}://127.0.0.1:${server.address().port}`,
		close: () => new Promise((resolve) => server.close(resolve)),
	};
}
