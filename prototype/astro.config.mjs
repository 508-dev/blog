import { fileURLToPath } from "node:url";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";
import { authentik } from "./src/auth/authentik/provider.mjs";
import { githubAdmins } from "./src/auth/github-admin/provider.mjs";

export default defineConfig({
	output: "server",
	adapter: node({
		mode: "standalone",
	}),
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		react(),
		emdash({
			fonts: false,
			plugins: [{
				id: "brevo-smtp",
				version: "1.0.0",
				entrypoint: fileURLToPath(new URL("./src/email/brevo.mjs", import.meta.url)),
			}],
			authProviders: [authentik(), githubAdmins()],
			database: sqlite({ url: `file:${process.env.DATABASE_PATH || "./data.db"}` }),
			storage: local({
				directory: process.env.MEDIA_DIRECTORY || "./uploads",
				baseUrl: "/_emdash/api/media/file",
			}),
		}),
	],
	devToolbar: { enabled: false },
});
