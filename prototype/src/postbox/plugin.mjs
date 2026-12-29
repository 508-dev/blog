import { definePlugin, PluginRouteError } from "emdash";
import { shareBrief, sharedBrief } from "./brief.mjs";
import { notifyPublished } from "./published.mjs";

export function createPlugin({ admin }) {
  return definePlugin({
    id: "postbox",
    version: "1.1.0",
    capabilities: ["content:read"],
    admin,
    hooks: {
      // EmDash fires this after both editor publication and the scheduler sweep.
      async "content:afterPublish"({ collection, content }) {
        if (collection !== "posts" || !process.env.POSTBOX_ORIGIN ||
            !process.env.POSTBOX_EMDASH_WEBHOOK_TOKEN) return;
        try {
          const brief = sharedBrief(content.id);
          if (brief?.live) void notifyPublished(brief.id);
        } catch {
          console.warn("[postbox] Could not check the shared article. Postbox will poll again.");
        }
      },
    },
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
