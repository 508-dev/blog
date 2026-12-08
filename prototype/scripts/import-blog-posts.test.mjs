import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Kysely } from "kysely";
import { createDialect } from "emdash/db/sqlite";
import { runMigrations } from "emdash/db";
import { applySeed } from "emdash/seed";
import { parse } from "yaml";
import { importBlogPosts } from "./import-blog-posts.mjs";

const scratch = mkdtempSync(join(tmpdir(), "emdash-blog-refresh-"));
const baseline = join(scratch, "baseline.db");
const seed = JSON.parse(readFileSync(new URL("../seed/seed.json", import.meta.url), "utf8"));
const latestSlug = "microsoft-outage-self-hosting";

before(async () => {
  const db = new Kysely({ dialect: createDialect({ url: `file:${baseline}` }) });
  try {
    await runMigrations(db);
    const previous = structuredClone(seed);
    previous.content.posts = previous.content.posts.filter((post) => post.slug !== latestSlug);
    for (const taxonomy of previous.taxonomies) {
      const usedSlugs = new Set(previous.content.posts.flatMap((post) => post.taxonomies[taxonomy.name] ?? []));
      taxonomy.terms = taxonomy.terms.filter((term) => usedSlugs.has(term.slug));
    }
    await applySeed(db, previous, { includeContent: true });
    await db.updateTable("ec_posts").set({ title: "Edited in CMS" }).where("slug", "=", "hotwire-native-coscup").execute();
  } finally { await db.destroy(); }
});
after(() => rmSync(scratch, { recursive: true, force: true }));

function database() {
  const directory = mkdtempSync(join(scratch, "case-"));
  const path = join(directory, "data.db");
  copyFileSync(baseline, path);
  return path;
}

function query(path, run) {
  const db = new DatabaseSync(path);
  try { return run(db); } finally { db.close(); }
}

test("the committed seed contains all current Hugo posts with source status and dates", () => {
  const directory = new URL("../../content/posts/", import.meta.url);
  const sources = readdirSync(directory).filter((name) => name.endsWith(".md")).map((name) => {
    const raw = readFileSync(new URL(name, directory), "utf8");
    return parse(raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
  });
  assert.equal(seed.content.posts.length, sources.length);
  for (const source of sources) {
    const post = seed.content.posts.find((post) => post.slug === source.slug);
    assert.ok(post, source.slug);
    assert.equal(post.data.title, source.title);
    assert.equal(post.status, source.draft ? "draft" : "published");
    assert.equal(post.data.original_date, new Date(source.date).toISOString());
  }
});

test("preview lists only the new article and leaves the database and backups untouched", async () => {
  const path = database();
  const before = readFileSync(path);
  const result = await importBlogPosts(seed, path);
  assert.deepEqual(result.missing, [latestSlug]);
  assert.equal(result.skipped, 16);
  assert.deepEqual(readFileSync(path), before);
  assert.equal(existsSync(join(path, "../backups")), false);
});

test("catch-up preserves CMS posts, settings and users; retries preserve renamed posts", async () => {
  const path = database();
  const before = query(path, (db) => ({
    posts: db.prepare("SELECT * FROM ec_posts ORDER BY id").all(),
    settings: db.prepare("SELECT * FROM options ORDER BY name").all(),
    users: db.prepare("SELECT * FROM users ORDER BY id").all(),
    tags: db.prepare("SELECT slug FROM taxonomies WHERE name = 'tag' ORDER BY slug").all().map(({ slug }) => slug),
  }));
  assert.ok(!before.tags.includes("devops") && !before.tags.includes("self-hosting"));
  const result = await importBlogPosts(seed, path, { apply: true });
  assert.deepEqual(result.imported, [latestSlug]);
  assert.equal(statSync(result.backupPath).mode & 0o777, 0o600);
  query(path, (db) => {
    const source = seed.content.posts.find((post) => post.slug === latestSlug);
    const post = db.prepare("SELECT * FROM ec_posts WHERE slug = ?").get(latestSlug);
    assert.equal(post.status, "published");
    assert.equal(post.published_at, source.data.original_date);
    assert.equal(post.original_date, source.data.original_date);
    assert.equal(post.title, source.data.title);
    const tags = db.prepare(`
      SELECT taxonomies.slug
      FROM content_taxonomies
      JOIN taxonomies ON taxonomies.translation_group = content_taxonomies.taxonomy_id
      WHERE content_taxonomies.collection = 'posts' AND content_taxonomies.entry_id = ? AND taxonomies.name = 'tag'
      ORDER BY taxonomies.slug
    `).all(post.translation_group).map(({ slug }) => slug);
    assert.deepEqual(tags, ["devops", "self-hosting"]);
    assert.deepEqual(db.prepare("SELECT * FROM ec_posts WHERE slug != ? ORDER BY id").all(latestSlug), before.posts);
    assert.deepEqual(db.prepare("SELECT * FROM options WHERE name NOT LIKE '508:blog-source:%' ORDER BY name").all(), before.settings);
    assert.deepEqual(db.prepare("SELECT * FROM users ORDER BY id").all(), before.users);
    db.prepare("UPDATE ec_posts SET title = 'New CMS edit', slug = 'renamed-in-cms' WHERE id = ?").run(post.id);
  });
  const retry = await importBlogPosts(seed, path, { apply: true });
  assert.deepEqual(retry.imported, []);
  assert.equal(retry.skipped, 17);
  assert.equal(query(path, (db) => db.prepare("SELECT title FROM ec_posts WHERE slug = 'renamed-in-cms'").get().title), "New CMS edit");
});

test("source drafts stay unpublished and a failed catch-up rolls back the batch", async () => {
  const draftPath = database();
  const draftSeed = structuredClone(seed);
  draftSeed.content.posts.find((post) => post.slug === latestSlug).status = "draft";
  await importBlogPosts(draftSeed, draftPath, { apply: true });
  query(draftPath, (db) => {
    const post = db.prepare("SELECT status, published_at FROM ec_posts WHERE slug = ?").get(latestSlug);
    assert.equal(post.status, "draft");
    assert.equal(post.published_at, null);
  });
  const path = database();
  query(path, (db) => db.exec(`CREATE TRIGGER fail_import BEFORE INSERT ON ec_posts WHEN NEW.slug = '${latestSlug}' BEGIN SELECT RAISE(ABORT, 'test import failure'); END`));
  await assert.rejects(importBlogPosts(seed, path, { apply: true }), /test import failure/);
  query(path, (db) => {
    assert.equal(db.prepare("SELECT count(*) AS n FROM ec_posts").get().n, 16);
    assert.equal(db.prepare("SELECT count(*) AS n FROM options WHERE name LIKE '508:blog-source%'").get().n, 0);
  });
});

test("missing databases and incompatible migrations fail without initialization", async () => {
  const missing = join(scratch, "missing.db");
  await assert.rejects(importBlogPosts(seed, missing, { apply: true }));
  assert.equal(existsSync(missing), false);
  const path = database();
  query(path, (db) => db.exec("DELETE FROM _emdash_migrations WHERE name = '091_redirect_artifacts'"));
  await assert.rejects(importBlogPosts(seed, path, { apply: true }), /migrations do not match/);
});
