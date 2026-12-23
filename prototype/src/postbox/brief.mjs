import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const key = id => "508:postbox:" + id;

function article(db, id) {
  const post = db.prepare(`
    SELECT p.slug, p.title, p.excerpt, p.status, r.data
    FROM ec_posts p LEFT JOIN revisions r
      ON r.id = p.draft_revision_id AND r.entry_id = p.id AND r.collection = 'posts'
    WHERE p.id = ? AND p.deleted_at IS NULL
  `).get(id);
  if (!post) return;
  // A live entry can have a separate unpublished revision. Share the live version.
  const live = post.status === "published";
  const draft = !live && post.data ? JSON.parse(post.data) : {};
  const slug = draft._slug ?? post.slug;
  if (!slug || /[\/\\?#]/.test(slug) || slug === "." || slug === "..") return;
  return {
    title: (draft.title ?? post.title ?? "").trim(),
    summary: (draft.excerpt ?? post.excerpt ?? "").trim().slice(0, 6000),
    url: "https://blog.508.dev/posts/" + encodeURIComponent(slug),
    live,
  };
}

// Only the editor action can opt in an article. Subsequent edits to unpublished
// copy stay private until the editor shares a fresh snapshot.
export function shareBrief(id, database = process.env.DATABASE_PATH || "data.db") {
  if (!validId(id)) return false;
  const db = new DatabaseSync(database);
  try {
    db.exec("PRAGMA busy_timeout = 1000; BEGIN IMMEDIATE");
    const post = article(db, id);
    if (!post?.title) return false;
    db.prepare(`INSERT INTO options (name, value) VALUES (?, ?)
      ON CONFLICT(name) DO UPDATE SET value = excluded.value`)
      .run(key(id), JSON.stringify({ title: post.title, summary: post.summary, url: post.url }));
    db.exec("COMMIT");
    return true;
  } finally {
    db.close();
  }
}

export function readBrief(request, id, database = process.env.DATABASE_PATH || "data.db") {
  const headers = { "Cache-Control": "private, no-store" };
  const token = process.env.POSTBOX_BRIEF_TOKEN?.trim();
  const actual = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + token);
  if (!token || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return new Response(null, { status: 401, headers });
  }
  const missing = () => new Response(null, { status: 404, headers });
  if (!validId(id)) return missing();
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const saved = db.prepare("SELECT value FROM options WHERE name = ?").get(key(id));
    if (!saved) return missing();
    const post = article(db, id);
    if (!post) return missing();
    const { title, summary, url } = JSON.parse(saved.value);
    if (!post.live && !url) return missing();
    return Response.json({ id, title, summary, url: post.live ? post.url : url, live: post.live }, { headers });
  } finally {
    db.close();
  }
}
