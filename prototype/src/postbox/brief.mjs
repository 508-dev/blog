import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Role } from "@emdash-cms/auth";

const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const key = id => "508:postbox:" + id;

function article(db, id, requiredOwner = null) {
  const post = db.prepare(`
    SELECT p.slug, p.title, p.excerpt, p.status, p.author_id, u.email, r.data
    FROM ec_posts p LEFT JOIN revisions r
      ON r.id = p.draft_revision_id AND r.entry_id = p.id AND r.collection = 'posts'
    LEFT JOIN users u ON u.id = p.author_id AND u.email_verified = 1 AND u.disabled = 0
    WHERE p.id = ? AND p.deleted_at IS NULL AND (? IS NULL OR p.author_id = ?)
  `).get(id, requiredOwner, requiredOwner);
  if (!post) return;
  // A live entry can have a separate unpublished revision. Share the live version.
  const live = post.status === "published";
  const draft = !live && post.data ? JSON.parse(post.data) : {};
  const slug = draft._slug ?? post.slug;
  if (!slug || /[\/\\?#]/.test(slug) || slug === "." || slug === "..") return;
  return {
    authorId: post.author_id,
    authorEmail: post.email?.trim().toLowerCase() || undefined,
    title: (draft.title ?? post.title ?? "").trim(),
    summary: (draft.excerpt ?? post.excerpt ?? "").trim().slice(0, 6000),
    url: "https://blog.508.dev/posts/" + encodeURIComponent(slug),
    live,
  };
}

// Only the editor action can opt in an article. Subsequent edits to unpublished
// copy stay private until the editor shares a fresh snapshot.
export function shareBrief(id, user, database = process.env.DATABASE_PATH || "data.db") {
  if (!validId(id) || !user?.id || ![Role.AUTHOR, Role.EDITOR, Role.ADMIN].includes(user.role)) return false;
  const db = new DatabaseSync(database);
  try {
    db.exec("PRAGMA busy_timeout = 1000; BEGIN IMMEDIATE");
    // EmDash attests the caller. The saved owner controls access independently of the byline.
    const post = article(db, id, user.role === Role.AUTHOR ? user.id : null);
    if (!post?.title) return false;
    const { title, summary, url, authorId } = post;
    db.prepare(`INSERT INTO options (name, value) VALUES (?, ?)
      ON CONFLICT(name) DO UPDATE SET value = excluded.value`)
      .run(key(id), JSON.stringify({ title, summary, url, authorId }));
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
  const brief = sharedBrief(id, database);
  return brief ? Response.json(brief, { headers }) : missing();
}

// The hook and the authenticated read endpoint use the same opt-in and owner checks.
export function sharedBrief(id, database = process.env.DATABASE_PATH || "data.db") {
  if (!validId(id)) return;
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const saved = db.prepare("SELECT value FROM options WHERE name = ?").get(key(id));
    if (!saved) return;
    const post = article(db, id);
    if (!post) return;
    const { title, summary, url, authorId } = JSON.parse(saved.value);
    if (!post.live && !url) return;
    // Ownership transfers require a fresh share. Legacy snapshots have no writer grant.
    if (authorId !== undefined && authorId !== post.authorId) return;
    const authorEmail = authorId ? post.authorEmail : undefined;
    return { id, title, summary, url: post.live ? post.url : url, live: post.live, authorEmail };
  } finally {
    db.close();
  }
}
