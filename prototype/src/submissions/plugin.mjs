import { join, resolve } from "node:path";
import { definePlugin, PluginRouteError } from "emdash";
import { importSubmission, listSubmissionFiles } from "../../scripts/import-submission.mjs";
import { assertSlug, readSubmission } from "../../scripts/lib/submission.mjs";

export function createPlugin({
  admin,
  submissions = resolve("../submissions"),
  staticDirectory = resolve("../static"),
  database = process.env.DATABASE_PATH || resolve("data.db"),
}) {

  return definePlugin({
    id: "markdown-submissions",
    version: "1.0.0",
    admin,
    routes: {
      queue: {
        permission: "import:execute", methods: ["GET"],
        async handler() {
          const rows = [];
          for (const file of listSubmissionFiles(submissions)) {
            try {
              const post = readSubmission(join(submissions, file), staticDirectory);
              const plan = await importSubmission(post, database);
              rows.push({ file, title: post.title, status: plan.status, id: plan.id, sourceChanged: plan.sourceChanged });
            } catch (error) {
              rows.push({ file, status: "blocked", message: error.message });
            }
          }
          return rows;
        },
      },
      import: {
        permission: "import:execute", methods: ["POST"], request: { body: "json", maxBytes: 1024 },
        async handler({ input }) {
          let slug;
          try { slug = assertSlug(input?.slug); }
          catch { throw PluginRouteError.badRequest("Choose a submission from the queue."); }
          const file = slug + ".md";
          if (!listSubmissionFiles(submissions).includes(file)) throw PluginRouteError.notFound("Submission unavailable.");
          const post = readSubmission(join(submissions, file), staticDirectory);
          const result = await importSubmission(post, database, { apply: true });
          return { status: result.status, id: result.id };
        },
      },
    },
  });
}
