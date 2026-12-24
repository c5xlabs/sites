// A description made from the first paragraph of a page's Markdown, for a page that has none of its own.

const limit = 160;

/** @param {string} body The Markdown or MDX of a page, without its frontmatter. */
export function describe(body) {
	const text = body.replace(/```[\s\S]*?```/g, '').replace(/<!--[\s\S]*?-->/g, '');
	const paragraph = text
		.split(/\n\s*\n/)
		.map((block) => block.trim())
		.find((block) => block && !/^(#|import |export |<|\||[-*+] |\d+\. |>|:::|---|!\[)/.test(block));
	if (!paragraph) return '';
	// Code spans are kept aside while tags are removed, so a placeholder such as `<chunk_id>` stays.
	const code = [];
	const plain = paragraph
		.replace(/`([^`]*)`/g, (_, span) => `\u0000${code.push(span) - 1}\u0000`)
		.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/<[^>]+>/g, '')
		.replace(/(\*\*|__|\*|_)(\S(?:.*?\S)?)\1/g, '$2')
		.replace(/\s+/g, ' ')
		.replace(/\u0000(\d+)\u0000/g, (_, index) => code[Number(index)])
		.trim();
	if (plain.length <= limit) return plain;
	const sentence = plain.slice(0, limit + 1).match(/^.*[.!?](?=\s)/)?.[0];
	if (sentence && sentence.length >= 60) return sentence;
	return `${plain.slice(0, limit).replace(/\s+\S*$/, '')}…`;
}
