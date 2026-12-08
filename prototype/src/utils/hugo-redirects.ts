// The archive retains Hugo's original Markdown downloads and theme assets.
export const hugoArchive = "https://blog-old.508.dev";

export function hugoRedirect({ pathname, search }: URL): string | undefined {
	if (/^\/posts\/[\w-]+\/index\.md$/.test(pathname) ||
		/^\/(?:lib\/(?:animate|fontawesome-free|katex|lightgallery|webfonts)\/[\w./-]+|css\/style\.min\.css(?:\.map)?|js\/(?:theme|head\/color-scheme)\.min\.js)$/.test(pathname)) {
		return hugoArchive + pathname;
	}
	if (pathname === "/favicon.ico") return "/508logo.png";
	if (pathname === "/404.html") return "/404" + search;
	if (/^\/(?:posts\/|(?:tags|categories)\/[^/]+\/)?index\.xml$/.test(pathname)) {
		return "/rss.xml" + search;
	}

	// GitHub Pages served both the directory and the explicit index filename.
	const page = pathname.replace(/\/(?:index\.html)?$/, "");
	if (!page || page === "/offline" || page === "/page/1") {
		return pathname === "/" ? undefined : "/" + search;
	}
	if (/^\/(?:archives(?:\/page\/[1-9]\d*)?|(?:posts\/)?page\/[1-9]\d*|tags|categories|collections)$/.test(page)) {
		return "/posts" + search;
	}
	const taxonomy = page.match(/^\/(tags|categories)\/([^/]+?)(?:\/page\/[1-9]\d*)?$/);
	if (taxonomy) {
		return `/${taxonomy[1] === "tags" ? "tag" : "category"}/${taxonomy[2]}${search}`;
	}
	if (page !== pathname && /^\/posts(?:\/[\w-]+)?$/.test(page)) return page + search;
}
