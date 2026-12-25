import { definePlugin, PluginRouteError } from "emdash";
import { shareBrief } from "./brief.mjs";

export function createPlugin({ admin }) {
  return definePlugin({
    id: "postbox",
    version: "1.0.0",
    admin,
    routes: {
      plan: {
        permission: "content:edit_own",
        methods: ["POST"],
        request: { body: "json", maxBytes: 512 },
        async handler({ input, user }) {
          if (!process.env.POSTBOX_BRIEF_TOKEN?.trim()) {
            throw PluginRouteError.badRequest("Set up the Postbox connection before sharing a brief.");
          }
          if (!shareBrief(input?.id, user)) {
            throw PluginRouteError.notFound("Choose a saved post you can edit with a title and slug.");
          }
          return { url: "https://postbox.508.dev/?emdash=" + encodeURIComponent(input.id) };
        },
      },
    },
  });
}
