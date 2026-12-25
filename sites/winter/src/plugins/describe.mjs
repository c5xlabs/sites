// A description made from the first paragraph of a page's Markdown, for a page that has none of its own.

const limit = 160;

/** @param {string} body The Markdown or MDX of a page, without its frontmatter. */
export function describe(body) {
	const text = body.replace(/```[\s\S]*?```/g, '').replace(/<!--[\s\S]*?-->/g, '');
	// The first block with words of its own. A block that is only a picture is passed over, with a caption about it
	// that follows.
	let plain = '';
	let afterPicture = false;
	// An indented block continues a list item, so it is no paragraph of the page.
	for (const part of text.split(/\n\s*\n/)) {
		const block = part.trim();
		if (!block || /^[ \t]/.test(part.replace(/^\n+/, '')) || /^(#|import |export |<|\||[-*+] |\d+\. |>|:::|---)/.test(block)) continue;
		// Skip a standalone cross-reference, but keep any page-specific sentences that follow it.
		if (/^See \[[^\]]+\]\([^)]+\)[^.!?]*\.$/.test(block)) continue;
		const words = clean(block);
		if (!words) {
			afterPicture = true;
			continue;
		}
		if (afterPicture && /^The picture\b/.test(words)) {
			afterPicture = false;
			continue;
		}
		plain = words;
		break;
	}
	if (!plain) return '';
	if (plain.length <= limit) return plain;
	const sentence = plain.slice(0, limit + 1).match(/^.*[.!?](?=\s)/)?.[0];
	if (sentence && sentence.length >= 60) return sentence;
	return `${plain.slice(0, limit).replace(/\s+\S*$/, '')}…`;
}

/** @param {string} block One block of Markdown, as plain words. */
function clean(block) {
	// Code spans are kept aside while tags are removed, so a placeholder such as `<chunk_id>` stays.
	const code = [];
	return block
		.replace(/`([^`]*)`/g, (_, span) => `\u0000${code.push(span) - 1}\u0000`)
		.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/<[^>]+>/g, '')
		// Emphasis with `_` only where it starts and ends a word, so a name such as `USER_ID` keeps its underscore.
		.replace(/(\*\*|\*)(\S(?:.*?\S)?)\1/g, '$2')
		.replace(/(?<![\w])(__|_)(\S(?:.*?\S)?)\1(?![\w])/g, '$2')
		.replace(/\s+/g, ' ')
		.replace(/\u0000(\d+)\u0000/g, (_, index) => code[Number(index)])
		.trim();
}
