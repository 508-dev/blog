# 508.dev EmDash blog

Coolify serves the public blog at `https://blog.508.dev`. Editors sign in at `https://blog.508.dev/_emdash/admin`. GitHub Pages serves the Hugo archive at `https://blog-old.508.dev`. The bootstrap seed contains all 17 Hugo posts on `main`, including their original slugs, author credits, tags, categories, publication dates, and referenced static images. Existing databases need the explicit catch-up import below. It uses EmDash 1.7.1 on Astro, with drafts, revisions, scheduling, search, and full-text RSS.

## Edit a post together

Sign in to EmDash in two browser sessions and open the same draft. After a
deployment, check that edits appear in both sessions without a reload and
survive reopening the draft. The standalone Node process hosts the editing
rooms. The reverse proxy must forward WebSocket upgrades for the room URLs.

API tokens can read saved revisions and update individual fields. They cannot
join a live editing room. Fetch the latest draft and send its `_rev` with only
the fields you intend to change. For example, send just `data.excerpt` while
someone edits the body. Treat the entire body as one field, even when working
on different paragraphs. Coordinate before changing the same field, since
pending edits in the room can supersede an API write. On a revision conflict,
fetch the latest draft and review the changes before retrying.

## Plan social posts

Save a post and choose [**Plan social posts**](postbox-editor.png) in the editor’s Postbox panel.
Authors can share their own posts. Editors and administrators can share any
post. EmDash checks the account that owns the saved entry, independent of
the public byline. Postbox receives the saved title, excerpt and link, using
the live version for an already published article. Sharing creates no approval
to queue or publish on social channels.

Sign in to Postbox with a separately authorized account to open the linked
idea. Reopening it preserves your social copy. To match a writer, the private
brief includes the current owner’s verified email as `authorEmail` when the
owner is active. If ownership changes, share the article again. Articles shared
before ownership tracking also need a fresh share for writer access.

Set the same randomly generated `POSTBOX_BRIEF_TOKEN` in both apps’ runtime
secret stores. Set `POSTBOX_EMDASH_ORIGIN=https://blog.508.dev` and
`POSTBOX_EMDASH_BRAND_ID` to the target brand ID on Postbox. Postbox fetches
only explicitly shared briefs via `GET /api/postbox/{id}` with the bearer token.
The browser goes through the usual Cloudflare Access login with just the article
ID. See [Postbox setup and review](https://github.com/508-dev/postbox/blob/main/docs/providers.md#emdash-articles).

### Notify Postbox when a shared article goes live

EmDash calls `content:afterPublish` for manual publication and when the scheduler
publishes a due article. A saved draft or a future schedule sends nothing.
The plugin checks that the post is live and still shared with Postbox, then
sends one HTTPS `POST /api/v1/emdash/published` with JSON `{"id":"<entry id>"}`.
The request has a two-second deadline, follows no redirects and never delays
publication waiting for a response. Postbox returns `202` for an accepted
notification. This only asks Postbox to check the article now.

Postbox still checks the authenticated brief, URL, public visibility and
explicit approval for each channel. Its 60-second poll recovers missed
notifications and delayed public visibility. EmDash does not retry or contact
Buffer. A failed notification cannot undo publication.

#### Rollout

1. Deploy the receiver in Postbox first. Set `POSTBOX_EMDASH_WEBHOOK_TOKEN`
   to the same dedicated random secret (at least 32 random bytes) in **both**
   apps' server runtime environments. Keep `POSTBOX_BRIEF_TOKEN` separate for
   the existing Postbox → EmDash reads. Keep all credentials out of builds,
   browser code, URLs and logs.
2. On 508, Cloudflare Access protects the webhook. Configure a [path-specific
   application](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)
   for `postbox.508.dev/api/v1/emdash/published` with a **Service Auth** policy
   allowing only a dedicated [service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/).
   Keep the rest of Postbox behind its existing policies. Preserve the
   `Authorization: Bearer` header for Postbox.
3. Set `POSTBOX_CF_ACCESS_CLIENT_ID` and `POSTBOX_CF_ACCESS_CLIENT_SECRET`
   on **EmDash only**. The sender supplies `CF-Access-Client-Id` and
   `CF-Access-Client-Secret` on each request. Omit both only on installations
   without Access. A partial pair disables sending.
4. Set `POSTBOX_ORIGIN=https://postbox.508.dev` on EmDash (HTTPS origin only,
   no path or trailing slash) and restart the app. This setting controls
   server notifications only. Leave the existing editor link unchanged.
5. From the EmDash server, probe the exact path with an empty JSON object,
   the Access headers and **no bearer**. Expect Postbox's authentication
   rejection. A redirect to Access, a login page or an Access denial means
   the request did not reach Postbox. Never use a real article to test routing.
   Verify `202` with a disposable article in an isolated fixture and a fake
   delivery provider. Run `corepack pnpm test` from `prototype/` for the
   sender's manual publication, scheduler and failure tests.

To disable notifications, unset `POSTBOX_ORIGIN` and restart EmDash. Keep the
brief connection and the Postbox poll running.

## Local development

For occasional contributors, [Markdown submissions](../submissions/README.md) provide
a PR workflow alongside the CMS editor. Approved files are manually imported as
drafts; subsequent CMS edits are preserved on repeated imports.

From `prototype/`:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm exec emdash secrets generate --write .env
ln -s ../static public
corepack pnpm exec emdash seed seed/seed.json --database ./data.db
ASTRO_TELEMETRY_DISABLED=1 corepack pnpm dev
```

Open `http://localhost:4321/_emdash/admin` to create the first administrator. The local database, uploads, and `.env` are ignored by Git. `corepack pnpm seed:generate` regenerates the bootstrap seed from every Markdown post in `../content/posts/`. New databases use this seed; existing databases use the explicit catch-up import below.

## Refresh an existing preview with newer blog posts

After deploying this prototype revision, open the application container terminal
in `/app/prototype` and preview the catch-up import:

```sh
node scripts/import-blog-posts.mjs
```

Confirm the `missing` list, then run `node scripts/import-blog-posts.mjs --apply`.
The script uses `DATABASE_PATH`; locally, use `--database ./your-preview.db` to
select an already initialized database. It backs up SQLite, then imports only
missing posts, their bylines and taxonomy terms in one transaction. Published
Hugo articles retain their original publication dates; source drafts remain
drafts. Existing CMS posts (including trash), settings, users and navigation are
preserved. Receipts prevent newly imported posts from being recreated after a
CMS slug rename. Repeated runs are safe, and a failed transaction rolls back.
The script refuses missing databases and mismatched migration versions.

This replaces the older fixed-count import commands below for routine catch-up.
For later source updates, regenerate and commit the seed, deploy the reviewed
revision, and explicitly run this importer again. It does not synchronize edits
back into existing CMS posts or run automatically on deployment.

## RSS

`/rss.xml` includes full sanitized post HTML in `content:encoded`, excerpts in
`description`, tags as categories, and public bylines as `dc:creator`. Pages
advertise it with RSS autodiscovery. Feed links and GUIDs keep EmDash's slashless
URLs; Hugo subscribers can see articles once more after cutover because
Hugo's GUIDs have trailing slashes. Hugo remains the public site for now.

Run `corepack pnpm test` to cover the feed, authentication and import scripts;
`corepack pnpm typecheck` and `corepack pnpm build` verify the Astro app.

## Email sign-in

EmDash uses its built-in SMTP transport. In Coolify, set `EMAIL_SMTP_HOST=smtp-relay.brevo.com`, `EMAIL_SMTP_PORT=587`, `EMAIL_SMTP_SECURE=starttls`, and `EMAIL_SMTP_FROM_EMAIL=hello@508.dev`. Set the Brevo SMTP login and key as runtime secrets `EMAIL_SMTP_USER` and `EMAIL_SMTP_PASS`. Restart the app after changing them. The production Astro session store lives in `/data/sessions` so a rolling deployment can finish a sign-in started on the previous container.

## 508 SSO through Authentik

The EmDash admin has an additive Authentik OIDC login provider. Passkey login remains available. Create an OAuth2/OIDC application in Authentik with the exact redirect URI `https://blog.508.dev/_emdash/api/auth/authentik/callback` and a signing key. Give the provider `openid`, `email`, and `profile` scope mappings. The `profile` mapping must return group names in the `groups` claim at the UserInfo endpoint. The `email` mapping must return the user's current `@508.dev` address. See [Authentik's scope mapping guide](https://docs.goauthentik.io/add-secure-apps/providers/property-mappings/). Ensure EmDash can reach Authentik's discovery, JWKS, token, and UserInfo endpoints without an interactive Cloudflare challenge.

Set these runtime environment variables in the destination's secret manager, then restart the app:

| Variable | Value |
| --- | --- |
| `EMDASH_AUTHENTIK_ISSUER` | Authentik provider issuer, e.g. `https://<authentik-host>/application/o/<application-slug>/` |
| `EMDASH_AUTHENTIK_CLIENT_ID` | OAuth2/OIDC client ID |
| `EMDASH_AUTHENTIK_CLIENT_SECRET` | OAuth2/OIDC client secret |
| `EMDASH_AUTHENTIK_ADMIN_GROUP` | Optional override; defaults to `authentik Admins`, whose members become EmDash Admins |
| `EMDASH_AUTHENTIK_MEMBER_GROUP` | Defaults to `508 Blog Members`, which allows sign-in and gives new accounts the Subscriber role |

Keep `EMDASH_SITE_URL=https://blog.508.dev` as the admin origin. Set up the
first EmDash administrator with a passkey before enabling SSO. Authentik
must control ownership of `@508.dev` addresses. Prevent users from setting
another person’s address because the first login can link an existing account
by email even without an `email_verified` claim. Newly provisioned users
retain the actual verification flag.

Invite contributors, authors and editors through EmDash and add them to
`508 Blog Members` for SSO. Keep this Authentik group unprivileged. When
there is a pending invitation, accept it by registering a passkey before
signing in with 508 SSO. Members keep their assigned editorial role on later
logins. A new member without an invitation starts as a read-only Subscriber.

The admin group takes precedence. An Admin who loses that group and signs
in as a member becomes a Subscriber. Users outside both groups cannot sign
in via Authentik. Existing EmDash sessions and passkeys remain independent,
so revoke those separately when removing access.

## GitHub login for 508 administrators

The second login button checks active membership in the GitHub `508-dev/Admins` team on every GitHub sign-in, then grants the EmDash Admin role. It does not use EmDash's general GitHub provider, which does not enforce a team restriction. Register a GitHub OAuth app with callback URL `https://blog.508.dev/_emdash/api/auth/github-admin/callback`. In the Coolify runtime environment, set `EMDASH_GITHUB_ADMIN_CLIENT_ID` and `EMDASH_GITHUB_ADMIN_CLIENT_SECRET` from that app; do not put the secret in Git. The sign-in flow requests GitHub's `read:org` and `user:email` scopes. The OAuth app may need authorization for the `508-dev` organization.

The callback requires an active team membership and a verified GitHub email; that email does **not** need to be `@508.dev`. It prefers a verified `@508.dev` address when one is already on the GitHub account, then a verified primary address. A matching email links the existing EmDash account. If the emails differ, sign in to the existing EmDash Admin account first, then visit `/_emdash/api/auth/github-admin/login?link=1` on `blog.508.dev` to explicitly link GitHub. GitHub login does not silently create a second Admin account; a new team member first needs an EmDash account through the existing setup or invitation flow. Team removal blocks the next GitHub login, while existing EmDash sessions and passkeys still need separate revocation.

## Coolify deployment

Create a Dockerfile application from this repository's `main` branch, with the repository root as the build context and `prototype/Dockerfile` as the Dockerfile path. Set the domains to `https://blog.508.dev` and `https://emdash.508.dev`, the application port to `4321`, and the health path to `/health`. Set `EMDASH_SITE_URL=https://blog.508.dev` at build time and runtime before initial admin setup. Mount a persistent volume at `/data` for SQLite, uploaded media, and the deployment encryption key. If no `EMDASH_ENCRYPTION_KEY` environment variable is provided, the entrypoint generates a fresh key at `/data/.emdash-encryption-key` with owner-only permissions and loads it into the server environment. Preserve this file with `/data/data.db` and `/data/uploads` in backups and restores; losing it makes encrypted plugin settings unreadable. The local development key is never used for this deployment. The entrypoint seeds only when the database file is absent.

Before starting a public deployment, restrict the preview hostname with Cloudflare Access, proxy authentication, or an IP allowlist. The first visitor to `/_emdash/admin` can create the initial administrator, and the email used for passkey setup is not verified. Keep the restriction active until you have created and tested the administrator account. Reapply it before restoring a database without an administrator. Do not expose the Coolify preview while initial setup is open.

EmDash 1.7.1 adds migrations 092 through 100 to the 1.4 database. Stop the old Coolify app and wait for its container to exit before deploying this upgrade, so it cannot write to SQLite after the backup. Before the upgraded server starts, the entrypoint makes a consistent SQLite backup in `/data/backups` if a known migration is pending and checks its integrity. Preserve that backup with the volume until the upgraded site and editor are verified. The entrypoint stops if the backup fails; it leaves existing database content untouched. To roll back after a migration, stop all database users, move `/data/data.db` and any `data.db-journal`, `data.db-wal`, and `data.db-shm` files aside, then copy the standalone pre-upgrade backup to `/data/data.db` and start the matching older application version. Restoring that snapshot discards edits made after it was taken.

Older deployments used `node scripts/import-remaining-posts.mjs` with the original migration seed. Use `import-blog-posts.mjs` above for the refreshed seed; the older fixed-count script remains for historical recovery only. It imports the original 15 posts. It makes a consistent SQLite backup under `/data/backups`, applies only posts, bylines, and taxonomy terms with `--on-conflict skip`, aligns the imported posts' internal publication timestamps with their original dates, and writes `/data/.all-posts-imported-v1` only after successful verification. It leaves the administrator, existing post content, site settings, and navigation in place. Back up `/data/backups` with the rest of `/data` until the import is verified. If an import fails after seeding starts, stop the app, restore the backup named in `/data/.all-posts-import-pending-v1`, remove that pending file, and rerun; do not overwrite a live SQLite database. If you restore a pre-import database after a successful run, remove `/data/.all-posts-imported-v1` after checking the restored database, then rerun.

EmDash serves `/sitemap.xml` as a sitemap index, with post URLs in `/sitemap-posts.xml`. For the public cutover, set `EMDASH_CANONICAL_SITE_URL=https://blog.508.dev` at runtime. The entrypoint updates the existing database's `site:url` setting from `https://emdash.508.dev` to that address once, and refuses to overwrite any unexpected value. Set `EMDASH_SITE_URL=https://blog.508.dev` for the editor and OAuth callbacks. After moving from the preview host, sign in with SSO or a magic link and register a new passkey on the blog hostname. The preview host stays `noindex`. Verify the public canonical links, RSS feed, and both sitemap files use `blog.508.dev` after deployment. Legacy Hugo `/tags/<slug>/` and `/categories/<slug>/` URLs redirect to EmDash's singular taxonomy routes. The old `/index.xml`, `/posts/index.xml`, and taxonomy feeds redirect to the global `/rss.xml` feed; subscribers to a taxonomy feed will receive all posts. The old taxonomy indexes and empty collections page redirect to `/posts`.

To add the Hotwire Native article from blog PR #24 to an existing preview, deploy the updated image, then run `node scripts/import-hotwire-post.mjs` once in the application container. It backs up the live database, imports only `hotwire-native-coscup` with its byline and terms, verifies existing posts remain unchanged, and records `/data/.hotwire-post-imported-v1`. If the import fails, stop the app and restore the backup named in `/data/.hotwire-post-import-pending-v1` before retrying. A restored pre-import database needs its import marker removed after checking the database. The article's Hugo YouTube shortcode becomes an EmDash video embed.

### Verify the Hugo archive before moving public traffic

Keep the GitHub Pages deployment for the old Hugo site at `https://blog-old.508.dev`.
EmDash serves the article pages and images on `blog.508.dev`. Its permanent
redirects cover Hugo directory indexes, paginated archives, category and tag
pages, and feed subscriptions. Numbered list pages go to the matching archive.
Existing article section bookmarks use Hugo's heading IDs. Original
`/posts/<slug>/index.md` downloads and Hugo theme files come from the Pages
archive so they retain their original formats.

Before switching the public hostname, compare the Hugo sitemap's published post
slugs with EmDash's `/sitemap-posts.xml`. Check the newest article on the live
EmDash instance and confirm the archive serves a real Markdown download and
Hugo stylesheet. After switching, follow a legacy article, taxonomy, feed and
Markdown URL from `blog.508.dev` through to its final response. Keep
`emdash.508.dev` available for old editor links.
