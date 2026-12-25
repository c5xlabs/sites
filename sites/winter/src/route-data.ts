// What every documentation page's head carries besides Starlight's own: a description, the `release` tag, the
// site's preview picture, and its icons.
import preview from '@c5xlabs/look/marks/social-preview.png?url';
import ico from '@c5xlabs/look/marks/winter-favicon.ico?url';
import touch from '@c5xlabs/look/marks/winter-favicon-180.png?url';
import icon from '@c5xlabs/look/marks/winter-favicon.svg?url';
import { release } from '@c5xlabs/look/release';
import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { describe } from './plugins/describe.mjs';

export const onRequest = defineRouteMiddleware((context) => {
	const route = context.locals.starlightRoute;
	const has = (key: string) => route.head.some(({ attrs }) => attrs?.name === key || attrs?.property === key);
	const add = (attrs: Record<string, string>) => route.head.push({ tag: 'meta', attrs });
	if (!has('description')) {
		const description = describe(route.entry.body ?? '') || `${route.entry.data.title}, in the Winter documentation.`;
		add({ name: 'description', content: description });
		add({ property: 'og:description', content: description });
	}
	// The not-found page answers every missing address, so it names none of its own.
	if (/^\/404(\.html|\/)?$/.test(context.url.pathname)) {
		route.head = route.head.filter(({ tag, attrs }) => !(tag === 'link' && attrs?.rel === 'canonical') && attrs?.property !== 'og:url');
	}
	if (!context.site) throw new Error('set `site` in the Astro config: the preview picture needs its address');
	add({ property: 'og:image', content: new URL(preview, context.site).href });
	add({ name: 'release', content: release() });
	add({ name: 'color-scheme', content: 'dark' });
	// Winter's icons, linked as `Page.astro` links them, in place of the one Starlight expects in `public/`.
	route.head = route.head.filter(({ tag, attrs }) => !(tag === 'link' && attrs?.rel === 'shortcut icon'));
	route.head.push(
		{ tag: 'link', attrs: { rel: 'icon', href: ico, sizes: '32x32' } },
		{ tag: 'link', attrs: { rel: 'icon', href: icon, type: 'image/svg+xml' } },
		{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: touch } },
	);
});
