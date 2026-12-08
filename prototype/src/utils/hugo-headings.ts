import type { PortableTextBlock } from "emdash";

export function withHugoHeadings(blocks: PortableTextBlock[]) {
	const used = new Set<string>();
	let tocIndex = 0;
	const headings = blocks.map((block) => {
		if (block._type !== "block" || !/^h[1-6]$/.test(String(block.style)) || !Array.isArray(block.children)) return block;
		const text = block.children.map((span) => span.text ?? "").join("").trim();
		// Hugo's GitHub-style heading IDs keep hyphens and replace each space.
		const base = text.toLowerCase().replace(/ /g, "-").replace(/[^\p{L}\p{N}_-]/gu, "") || "heading";
		let id = base;
		for (let suffix = 1; used.has(id); suffix++) id = `${base}-${suffix}`;
		used.add(id);
		const oldTocId = block.style === "h2" || block.style === "h3" ? `heading-${tocIndex++}` : undefined;
		return { ...block, hugoHeadingId: id, oldTocId };
	});
	// The original Hugo bookmark wins if a numbered preview alias names another heading.
	return headings.map((block) => typeof block.oldTocId === "string" && used.has(block.oldTocId)
		? { ...block, oldTocId: undefined }
		: block);
}
