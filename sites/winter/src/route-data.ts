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
	// Sections share page names such as Quick start. Give their previews the section too.
	const [, section, page] = route.entry.id.split('/');
	const title = route.entry.data.title;
	if (!section || page) {
		const label = section === 'winter' ? 'Launcher' : section && section[0].toUpperCase() + section.slice(1);
		const qualified = page ? `${title} | ${label}` : 'Winter documentation';
		for (const item of route.head) {
			if (item.tag === 'title') item.content = `${qualified} | Winter`;
			if (item.attrs?.property === 'og:title') item.attrs.content = qualified;
		}
	}
	if (!has('description')) {
		const description = describe(route.entry.body ?? '') || `${title}, in the Winter documentation.`;
		add({ name: 'description', content: description });
		add({ property: 'og:description', content: description });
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
