import { dirname, join } from "node:path";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig, sessionDrivers } from "astro/config";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";
import { authentik } from "./src/auth/authentik/provider.mjs";
import { githubAdmins } from "./src/auth/github-admin/provider.mjs";

import { importer } from "./src/submissions/descriptor.mjs";
import { postbox } from "./src/postbox/descriptor.mjs";

export default defineConfig({
	output: "server",
	session: {
		driver: sessionDrivers.fsLite({
			base: process.env.DATABASE_PATH ? join(dirname(process.env.DATABASE_PATH), "sessions") : ".astro/sessions",
		}),
	},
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
			coEditing: true,
			fonts: false,
			plugins: [importer, postbox],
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
