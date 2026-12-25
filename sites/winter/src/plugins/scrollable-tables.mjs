// Starlight lets wide tables scroll horizontally. Keyboard readers need to reach them without a script.
export function rehypeScrollableTables() {
	const visit = (node) => {
		if (node.tagName === 'table') node.properties.tabIndex = 0;
		node.children?.forEach(visit);
	};
	return visit;
}
