import { definePlugin, PluginRouteError } from "emdash";
import { shareBrief } from "./brief.mjs";

export function createPlugin({ admin }) {
  return definePlugin({
    id: "postbox",
    version: "1.0.0",
    admin,
    routes: {
      plan: {
        permission: "content:edit_any",
        methods: ["POST"],
        request: { body: "json", maxBytes: 512 },
        async handler({ input }) {
          if (!process.env.POSTBOX_BRIEF_TOKEN?.trim()) {
            throw PluginRouteError.badRequest("Set up the Postbox connection before sharing a brief.");
          }
          if (!shareBrief(input?.id)) {
            throw PluginRouteError.badRequest("Save a title and slug before planning social posts.");
          }
          return { url: "https://postbox.508.dev/?emdash=" + encodeURIComponent(input.id) };
        },
      },
    },
  });
}
