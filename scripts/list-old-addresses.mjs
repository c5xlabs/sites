import { readdirSync, writeFileSync } from 'node:fs';
import { sep } from 'node:path';
import { addresses, manifest } from './old-addresses.mjs';

const dist = process.argv[2];
if (!dist) throw new Error('name the directory of a winter-docs build');
const paths = readdirSync(dist, { recursive: true })
	.filter((file) => file.endsWith('.html') && file !== '404.html')
	.map((file) => `/${file.split(sep).join('/')}`.replace(/\/index\.html$/, '/'))
	.sort();
const text = paths.join('\n') + '\n';
addresses(text);
writeFileSync(manifest, text);
