import { defineMiddleware } from "astro:middleware";
import { hugoRedirect } from "./utils/hugo-redirects";

export const onRequest = defineMiddleware((context, next) => {
	if (context.request.method !== "GET" && context.request.method !== "HEAD") return next();
	const { hostname, pathname, search } = context.url;
	if (hostname === "emdash.508.dev" && (
		pathname === "/_emdash/admin" || pathname.startsWith("/_emdash/admin/") ||
		pathname === "/_emdash/api/auth/authentik/login" || pathname === "/_emdash/api/auth/github-admin/login"
	)) {
		return new Response(null, {
			status: 302,
			headers: { Location: `https://blog.508.dev${pathname}${search}`, "Cache-Control": "no-store" },
		});
	}
	const destination = hugoRedirect(context.url);
	if (!destination) return next();
	return new Response(null, { status: 301, headers: { Location: destination } });
});
