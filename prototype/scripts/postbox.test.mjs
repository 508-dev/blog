import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { shareBrief, readBrief } from "../src/postbox/brief.mjs";

test("only shared snapshots are readable and publication follows the saved post ID", async t => {
  const directory = mkdtempSync(join(tmpdir(), "postbox-"));
  const file = join(directory, "blog.db");
  const db = new DatabaseSync(file);
  const previous = process.env.POSTBOX_BRIEF_TOKEN;
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true });
    if (previous === undefined) delete process.env.POSTBOX_BRIEF_TOKEN;
    else process.env.POSTBOX_BRIEF_TOKEN = previous;
  });
  db.exec(`
    CREATE TABLE options (name TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE ec_posts (id, title, excerpt, status, slug, draft_revision_id, deleted_at);
    CREATE TABLE revisions (id, collection, entry_id, data);
    INSERT INTO ec_posts VALUES ('entry', 'Original', 'Intro', 'scheduled', 'old', 'revision', NULL);
    INSERT INTO revisions VALUES ('revision', 'posts', 'entry',
      '{"title":"Saved","excerpt":"Brief","_slug":"new","content":"private"}');
  `);
  const token = randomUUID();
  const get = (bearer = token) => readBrief(new Request("https://blog.508.dev/api/postbox/entry",
    { headers: { Authorization: "Bearer " + bearer } }), "entry", file);
  delete process.env.POSTBOX_BRIEF_TOKEN;
  assert.equal(get().status, 401);
  process.env.POSTBOX_BRIEF_TOKEN = token;
  assert.equal(get().status, 404);
  assert.equal(shareBrief("missing", file), false);
  assert.ok(shareBrief("entry", file));
  assert.equal(get(randomUUID()).status, 401);
  assert.match(get().headers.get("cache-control"), /no-store/);
  assert.deepEqual(await get().json(), {
    id: "entry", title: "Saved", summary: "Brief", url: "https://blog.508.dev/posts/new", live: false,
  });
  db.exec(`UPDATE revisions SET data = '{"title":"Private changes","_slug":"private-slug"}'`);
  assert.equal((await get().json()).url, "https://blog.508.dev/posts/new");
  db.exec("UPDATE ec_posts SET status='published', slug='final'");
  assert.deepEqual(await get().json(), {
    id: "entry", title: "Saved", summary: "Brief", url: "https://blog.508.dev/posts/final", live: true,
  });
  assert.ok(shareBrief("entry", file));
  assert.equal((await get().json()).title, "Original");
  db.exec("UPDATE ec_posts SET deleted_at = CURRENT_TIMESTAMP");
  assert.equal(get().status, 404);
});
