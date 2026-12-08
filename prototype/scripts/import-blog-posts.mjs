import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { backup, DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { Kysely } from "kysely";
import { createDialect } from "emdash/db/sqlite";
import { MIGRATION_NAMES } from "emdash/db";
import { applySeed, validateSeed } from "emdash/seed";
import { OptionsRepository } from "emdash/api/route-utils";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const receiptKey = (slug) => `508:blog-source:${slug}`;
const lockKey = "508:blog-source-import-lock";

function planImport(posts, rows, receipts) {
  const missing = posts.filter((post) => {
    const receipt = receipts.find((row) => row.name === receiptKey(post.slug));
    if (receipt) {
      const { id } = JSON.parse(receipt.value);
      if (!rows.some((row) => row.id === id)) throw new Error(`Imported post ${post.slug} is missing; check the database restore before retrying`);
      return false;
    }
    return !rows.some((row) => row.slug === post.slug);
  });
  return { missing, skipped: posts.length - missing.length };
}

/** Add only missing source posts; keep all existing CMS content and configuration. */
export async function importBlogPosts(seed, databasePath, { apply = false } = {}) {
  const valid = validateSeed(seed);
  if (!valid.valid) throw new Error(valid.errors.join("; "));
  const posts = seed.content?.posts;
  if (!Array.isArray(posts) || !posts.length || new Set(posts.map((post) => post.slug)).size !== posts.length) {
    throw new Error("Expected a non-empty seed with unique post slugs");
  }
  for (const post of posts) {
    if (!post.slug || !["draft", "published"].includes(post.status) || typeof post.data.original_date !== "string" ||
      Number.isNaN(new Date(post.data.original_date).getTime())) throw new Error(`Invalid source post: ${post.slug}`);
  }
  databasePath = resolve(databasePath);
  const check = new DatabaseSync(databasePath, { readOnly: true });
  let backupPath;
  try {
    const applied = check.prepare("SELECT name FROM _emdash_migrations").all().map((row) => row.name);
    if (applied.length !== MIGRATION_NAMES.length || MIGRATION_NAMES.some((name) => !applied.includes(name))) {
      throw new Error("Database migrations do not match this EmDash version; upgrade the app separately before importing");
    }
    const plan = planImport(posts, check.prepare("SELECT id, slug FROM ec_posts").all(),
      check.prepare("SELECT name, value FROM options WHERE name LIKE '508:blog-source:%'").all());
    if (!apply || !plan.missing.length) return { imported: [], missing: plan.missing.map((post) => post.slug), skipped: plan.skipped };
    const backupDir = join(dirname(databasePath), "backups");
    mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    backupPath = join(backupDir, `before-blog-post-import-${randomUUID()}.db`);
    writeFileSync(backupPath, "", { flag: "wx", mode: 0o600 });
    await backup(check, backupPath);
  } finally { check.close(); }

  const db = new Kysely({ dialect: createDialect({ url: `file:${databasePath}` }) });
  try {
    return await db.transaction().execute(async (trx) => {
      const options = new OptionsRepository(trx);
      if (!await options.setIfAbsent(lockKey, true)) throw new Error("Another blog import is in progress");
      const plan = planImport(posts, await trx.selectFrom("ec_posts").select(["id", "slug"]).execute(),
        await trx.selectFrom("options").select(["name", "value"]).where("name", "like", "508:blog-source:%").execute());
      const wantedBylines = new Set(plan.missing.flatMap((post) => post.bylines?.map((credit) => credit.byline) ?? []));
      const contentOnly = {
        version: "1",
        bylines: seed.bylines?.filter((byline) => wantedBylines.has(byline.id)),
        taxonomies: seed.taxonomies?.map((taxonomy) => ({ ...taxonomy,
          terms: taxonomy.terms?.filter((term) => plan.missing.some((post) => post.taxonomies?.[taxonomy.name]?.includes(term.slug))),
        })),
        content: { posts: plan.missing },
      };
      const result = await applySeed(trx, contentOnly, { includeContent: true, onConflict: "skip", skipMediaDownload: true });
      if (result.content.created !== plan.missing.length) throw new Error("Not all missing posts were imported; rolling back");
      for (const source of plan.missing) {
        const post = await trx.selectFrom("ec_posts").select(["id", "status"]).where("slug", "=", source.slug).executeTakeFirstOrThrow();
        if (post.status !== source.status) throw new Error(`Imported status differs from source: ${source.slug}`);
        // Only newly inserted published posts get their original internal date.
        if (source.status === "published") await trx.updateTable("ec_posts")
          .set({ published_at: source.data.original_date }).where("id", "=", post.id).execute();
        await options.set(receiptKey(source.slug), { id: post.id, importedAt: new Date().toISOString() });
      }
      await options.delete(lockKey);
      return { imported: plan.missing.map((post) => post.slug), missing: [], skipped: plan.skipped, backupPath };
    });
  } finally { await db.destroy(); }
}

async function main() {
  const { values } = parseArgs({ options: { apply: { type: "boolean" }, database: { type: "string" } } });
  const seed = JSON.parse(readFileSync(join(project, "seed/seed.json"), "utf8"));
  const result = await importBlogPosts(seed, values.database || process.env.DATABASE_PATH || join(project, "data.db"), { apply: values.apply });
  console.log(JSON.stringify(result, null, 2));
  if (!values.apply && result.missing.length) console.log("Preview only. Rerun with --apply to add these posts with their source publication status and dates.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
