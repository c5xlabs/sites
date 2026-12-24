// Measures how soon a built site's front page shows its main content, as the spec states it: Lighthouse's largest
// contentful paint on its simulated mid-range phone, the median of three runs, within 2.5 s.
// Usage: node scripts/pages/check-speed.mjs <dist directory>
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

export const LIMIT_MS = 2500;
const RUNS = 3;

/** Runs Lighthouse three times on the front page of `dist`. `delays` holds back files, as `serve` takes them. */
export async function measureSpeed(dist, { delays } = {}) {
	const server = await serve(resolve(dist), { delays });
	const chrome = await chromeLauncher.launch({
		chromePath: chromium.executablePath(),
		chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'],
	});
	const runs = [];
	try {
		for (let run = 0; run < RUNS; run += 1) {
			// Lighthouse's default device is the mid-range phone: its screen, a slow 4G network, and a CPU four times
			// slower. Its throttling is applied while the page loads rather than estimated afterwards, because the
			// estimate replaces each file's own response time with its host's typical one and so misses one slow file.
			const result = await lighthouse(`${server.origin}/`, {
				port: chrome.port,
				output: 'json',
				logLevel: 'error',
				onlyCategories: ['performance'],
				throttlingMethod: 'devtools',
			});
			const audit = result.lhr.audits['largest-contentful-paint'];
			if (typeof audit?.numericValue !== 'number') {
				throw new Error(`Lighthouse measured no main content: ${result.lhr.runtimeError?.message ?? audit?.errorMessage ?? 'no value'}`);
			}
			runs.push(audit.numericValue);
		}
	} finally {
		await chrome.kill();
		await server.close();
	}
	const median = [...runs].sort((a, b) => a - b)[Math.floor(RUNS / 2)];
	return { runs, median, passed: median <= LIMIT_MS };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [dist] = process.argv.slice(2);
	if (!dist) throw new Error('name the directory of a built site');
	const { runs, median, passed } = await measureSpeed(dist);
	const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
	const line = `${dist}: index.html: speed: main content in ${seconds(median)} (median of ${runs.map(seconds).join(', ')}), limit ${seconds(LIMIT_MS)}`;
	if (passed) console.log(line);
	else console.error(line);
	process.exit(passed ? 0 : 1);
}
