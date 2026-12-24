// Documentation pages link to each other from the documentation's own root (`/workspace/quick-start/`). This adds the
// path the documentation is served under, so that no page has to know it.
export function rehypeBaseLinks({ base }) {
	const prefix = base.replace(/\/$/, '');
	const visit = (node) => {
		for (const name of ['href', 'src']) {
			const value = node.properties?.[name];
			if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')) {
				node.properties[name] = prefix + value;
			}
		}
		node.children?.forEach(visit);
	};
	return visit;
}
