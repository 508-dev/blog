import assert from "node:assert/strict";
import test from "node:test";
import { hugoArchive, hugoRedirect } from "./hugo-redirects.ts";
import { withHugoHeadings } from "./hugo-headings.ts";

test("Hugo content URLs redirect directly to their equivalent, carrying the query", () => {
	for (const [from, to] of [
		["/index.html", "/"], ["/page/1/", "/"], ["/page/2/index.html", "/posts"],
		["/archives/page/1/", "/posts"], ["/posts/page/1/", "/posts"],
		["/posts/index.html", "/posts"], ["/collections/", "/posts"],
		["/posts/0b69f01/", "/posts/0b69f01"], ["/posts/0b69f01/index.html", "/posts/0b69f01"],
		["/categories/python/page/1/", "/category/python"], ["/tags/devops/index.html", "/tag/devops"],
		["/index.xml", "/rss.xml"], ["/posts/index.xml", "/rss.xml"], ["/tags/devops/index.xml", "/rss.xml"],
	]) {
		assert.equal(hugoRedirect(new URL(from + "?ref=old", "https://blog.508.dev")), to + "?ref=old", from);
	}
});

test("only original downloads and theme assets go to the fixed Hugo archive", () => {
	for (const path of ["/posts/0b69f01/index.md", "/lib/katex/fonts/KaTeX_Main-Regular.woff2", "/css/style.min.css", "/js/theme.min.js"]) {
		assert.equal(hugoRedirect(new URL(path + "?preview=private", "https://blog.508.dev")), hugoArchive + path);
	}
	for (const path of ["/", "/posts", "/posts/0b69f01", "/rss.xml", "/tag/python", "/images/photo.png", "/missing/index.html", "/_emdash/admin/"]) {
		assert.equal(hugoRedirect(new URL(path, "https://blog.508.dev")), undefined, path);
	}
});

test("Hugo section links survive punctuation and repeated headings", () => {
	const headings = ["📚 Further Reading", "📚 Further Reading", "Rails & Cloud"].map((text, i) => ({
		_type: "block", _key: String(i), style: "h2", children: [{ _type: "span", text }],
	}));
	const blocks = withHugoHeadings(headings);
	assert.deepEqual(blocks.map((block) => block.hugoHeadingId), ["-further-reading", "-further-reading-1", "rails--cloud"]);
	assert.deepEqual(blocks.map((block) => block.oldTocId), ["heading-0", "heading-1", "heading-2"]);
});

test("a Hugo heading ID takes precedence over a colliding preview alias", () => {
	const blocks = withHugoHeadings(["Heading 1", "Second"].map((text, i) => ({
		_type: "block", _key: String(i), style: "h2", children: [{ _type: "span", text }],
	})));
	assert.deepEqual(blocks.map((block) => block.hugoHeadingId), ["heading-1", "second"]);
	assert.deepEqual(blocks.map((block) => block.oldTocId), ["heading-0", undefined]);
});
