import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Role } from "@emdash-cms/auth";
import { shareBrief, readBrief } from "../src/postbox/brief.mjs";

const author = { id: "writer", role: Role.AUTHOR };
const editor = { id: "editor", role: Role.EDITOR };

function fixture(t) {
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
    CREATE TABLE users (id, email, email_verified, disabled);
    INSERT INTO users VALUES ('writer', 'Writer@example.org', 1, 0), ('other', 'other@example.org', 1, 0);
    CREATE TABLE ec_posts (id, title, excerpt, status, slug, draft_revision_id, deleted_at, author_id);
    CREATE TABLE revisions (id, collection, entry_id, data);
    INSERT INTO ec_posts VALUES ('entry', 'Original', 'Intro', 'scheduled', 'old', 'revision', NULL, 'writer');
    INSERT INTO revisions VALUES ('revision', 'posts', 'entry',
      '{"title":"Saved","excerpt":"Brief","_slug":"new","content":"private"}');
  `);
  const token = randomUUID();
  const get = (bearer = token) => readBrief(new Request("https://blog.508.dev/api/postbox/entry",
    { headers: { Authorization: "Bearer " + bearer } }), "entry", file);
  process.env.POSTBOX_BRIEF_TOKEN = token;
  return { db, get, file, token };
}

test("only shared snapshots are readable and publication follows the saved post ID", async t => {
  const { db, get, file, token } = fixture(t);
  delete process.env.POSTBOX_BRIEF_TOKEN;
  assert.equal(get().status, 401);
  process.env.POSTBOX_BRIEF_TOKEN = token;
  assert.equal(get().status, 404);
  assert.equal(shareBrief("missing", editor, file), false);
  assert.ok(shareBrief("entry", author, file));
  assert.equal(get(randomUUID()).status, 401);
  assert.match(get().headers.get("cache-control"), /no-store/);
  assert.deepEqual(await get().json(), {
    id: "entry", title: "Saved", summary: "Brief", url: "https://blog.508.dev/posts/new", live: false,
    authorEmail: "writer@example.org",
  });
  db.exec(`UPDATE revisions SET data = '{"title":"Private changes","_slug":"private-slug"}'`);
  assert.equal((await get().json()).url, "https://blog.508.dev/posts/new");
  db.exec("UPDATE ec_posts SET status='published', slug='final'");
  assert.deepEqual(await get().json(), {
    id: "entry", title: "Saved", summary: "Brief", url: "https://blog.508.dev/posts/final", live: true,
    authorEmail: "writer@example.org",
  });
  assert.ok(shareBrief("entry", editor, file));
  assert.equal((await get().json()).title, "Original");
  db.exec("UPDATE ec_posts SET deleted_at = CURRENT_TIMESTAMP");
  assert.equal(get().status, 404);
});

test("only the owner at Author level or an Editor or Admin may share", async t => {
  const { db, get, file } = fixture(t);
  for (const caller of [undefined, { ...author, role: Role.SUBSCRIBER },
    { ...author, role: Role.CONTRIBUTOR }, { ...author, id: "other" }, { role: Role.AUTHOR }]) {
    assert.equal(shareBrief("entry", caller, file), false);
    assert.equal(get().status, 404);
  }
  assert.ok(shareBrief("entry", author, file));
  db.exec("UPDATE revisions SET data = '{}'");
  assert.equal(shareBrief("entry", { ...author, id: "other" }, file), false);
  assert.equal((await get().json()).title, "Saved");
  for (const caller of [editor, { id: "admin", role: Role.ADMIN }]) {
    assert.ok(shareBrief("entry", caller, file));
    assert.equal((await get().json()).authorEmail, "writer@example.org");
  }
  assert.doesNotMatch(db.prepare("SELECT value FROM options").get().value, /@/);
});

test("writer identity requires a verified active account and unchanged ownership since sharing", async t => {
  const { db, get, file } = fixture(t);
  assert.ok(shareBrief("entry", editor, file));
  db.exec("UPDATE users SET email_verified = 0 WHERE id = 'writer'");
  assert.equal((await get().json()).authorEmail, undefined);
  db.exec("UPDATE users SET email_verified = 1, disabled = 1 WHERE id = 'writer'");
  assert.equal((await get().json()).authorEmail, undefined);
  db.exec("UPDATE ec_posts SET author_id = 'other'");
  assert.equal(get().status, 404);
  assert.ok(shareBrief("entry", editor, file));
  assert.equal((await get().json()).authorEmail, "other@example.org");
  db.exec("UPDATE options SET value = json_remove(value, '$.authorId')");
  assert.equal((await get().json()).authorEmail, undefined);
});
