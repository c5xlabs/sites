import { chromium } from 'playwright';
import { serve } from './serve.mjs';

export const WIDTHS = [390, 1440];
// A phone's screen is dense, and some pictures are only requested by one.
const DENSITY = { 390: 3, 1440: 1 };
// How long a page stays open once its network is idle, so that a request made a little later is seen.
export const LINGER_MS = 3000;
// How many pages are open at once.
const CONCURRENCY = 8;

// Forwarding and content audits must see the same media queries and script settings.
export function reader(width, javaScriptEnabled) {
	return {
		viewport: { width, height: 900 },
		deviceScaleFactor: DENSITY[width],
		colorScheme: 'dark',
		ignoreHTTPSErrors: true,
		serviceWorkers: 'block',
		javaScriptEnabled,
	};
}

// Bound the number of open tabs while keeping diagnostics in manifest order.
export async function runJobs(jobs, run, concurrency = CONCURRENCY) {
	const results = [];
	let next = 0;
	const worker = async () => {
		while (next < jobs.length) {
			const index = next++;
			results[index] = await run(jobs[index]);
		}
	};
	await Promise.all(Array.from({ length: concurrency }, worker));
	return results;
}

export async function withBrowser(dist, site, run) {
	// Keep the real document origin and let Chromium handle HTTP redirects. Only this browser
	// maps the declared host to the local build. All other DNS lookups fail closed.
	const { hostname, protocol } = new URL(site);
	const server = await serve(dist, { secure: protocol === 'https:' });
	const browser = await chromium.launch({ args: [
		`--host-resolver-rules=MAP ${hostname} ${new URL(server.origin).host}, MAP * ~NOTFOUND`,
		'--no-proxy-server',
	] }).catch(async (error) => {
		await server.close();
		throw error;
	});
	try {
		return await run(browser, server);
	} finally {
		await browser.close();
		await server.close();
	}
}
