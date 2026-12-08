import { defineMiddleware } from "astro:middleware";
import { hugoRedirect } from "./utils/hugo-redirects";

export const onRequest = defineMiddleware((context, next) => {
	if (context.request.method !== "GET" && context.request.method !== "HEAD") return next();
	const destination = hugoRedirect(context.url);
	if (!destination) return next();
	return new Response(null, { status: 301, headers: { Location: destination } });
});
