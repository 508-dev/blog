# blog

508.dev's blog.

508.dev LLC is a USA-based company that helps organizations find the best offshore talent. On the flip side, we help the best local talent connect with roles that are befitting their experience. As a co-op, 508.dev can offer unprecedented levels of ownership to our members, while offering highly motivated talent to our clients at unbeatable margins. Learn more at [508.dev](https://508.dev).

## Publish a post

Editors can [sign in to EmDash](https://blog.508.dev/_emdash/admin) to edit, preview, and publish on [blog.508.dev](https://blog.508.dev). Contributors can [submit Markdown through a GitHub PR](submissions/README.md). After merge and deployment, an admin can [import the Markdown as a draft](https://blog.508.dev/_emdash/admin/plugins/markdown-submissions/queue).

## Deployment

Coolify runs the EmDash app from `prototype/`. Its SQLite database and uploads live on the persistent volume. See the [EmDash setup and deployment guide](prototype/README.md) for local development, content imports, and backups.

GitHub Pages rebuilds the [Hugo archive](https://blog-old.508.dev) on pushes to `main`. The archive serves the original Markdown downloads and theme assets that old links still reference.

## Local development for the Hugo archive

1. Ensure you have `hugo` installed. See: https://gohugo.io/getting-started/quick-start/
2. Clone this repo
3. In the new directory to which you cloned this repo, run `git submodule update --init --recursive` to initialize [FixIt](https://github.com/hugo-fixit/FixIt) submodule inside themes folder, then you can run `hugo serve` to create a local webserver running on `localhost:1313`, where you can view a hot-reloading version of the blog.

## Editing the Hugo archive

After following the steps in Local Development, open a new terminal window.

1. Create a new git branch for your post.
2. Run `hugo new content posts/your-post-title.md`
3. Open the newly created file, `posts/your-post-title.md`
4. Modify the frontmatter as needed. See: https://pre.fixit.lruihao.cn/documentation/content-management/introduction/ Important: Make sure to include your author info so you properly receive credit for the post!
5. Write your blog post using Markdown syntax. See https://pre.fixit.lruihao.cn/documentation/content-management/markdown-syntax/
6. Ensure you change the `draft` frontmatter property to `false`
7. When you're done writing, commit your changes and issues a pull request.
