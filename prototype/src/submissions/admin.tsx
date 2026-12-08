import { useEffect, useState } from "react";

type Submission = {
  file: string;
  status: "ready" | "already-imported" | "blocked";
  title?: string;
  id?: string;
  sourceChanged?: boolean;
  message?: string;
};

async function request<T>(route: string, slug?: string): Promise<T> {
  const response = await fetch("/_emdash/api/plugins/markdown-submissions/" + route, {
    method: slug ? "POST" : "GET",
    headers: { "X-EmDash-Request": "1", ...(slug && { "Content-Type": "application/json" }) },
    body: slug ? JSON.stringify({ slug }) : undefined,
  });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error?.message || "Could not load submissions.");
  return result.data;
}

function ImportMarkdown() {
  const [rows, setRows] = useState<Submission[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let active = true;
    request<Submission[]>("queue").then(
      (data) => { if (active) setRows(data); },
      (err) => { if (active) setError(err.message); },
    );
    return () => { active = false; };
  }, []);

  async function importFile(file: string) {
    setBusy(file);
    setError("");
    try {
      await request("import", file.slice(0, -3));
      setRows(await request<Submission[]>("queue"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import this submission.");
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="max-w-3xl space-y-5 p-6">
      <h1 className="text-2xl font-semibold">Import Markdown</h1>
      <p>Import a reviewed file from <code>submissions/</code> as an unpublished draft. Files appear after their pull request is merged and deployed.</p>
      <a className="underline" href="https://github.com/508-dev/blog/blob/main/submissions/examples/hello-508.md">View sample Markdown on GitHub</a>
      {error && <p role="alert">{error}</p>}
      {!rows && !error && <p role="status">Loading submissions…</p>}
      {rows && !rows.some((row) => row.status === "ready") && <p role="status">No posts to import.</p>}
      {!!rows?.length && <ul className="divide-y">{rows.map((row) => (
        <li key={row.file} className="space-y-1 py-3">
          <strong>{row.title || row.file}</strong>{row.title && <p><code>{row.file}</code></p>}
          {row.status === "ready" && <button className="rounded border px-3 py-1" disabled={!!busy}
            onClick={() => importFile(row.file)}>{busy === row.file ? "Importing…" : "Import as draft"}</button>}
          {row.status === "already-imported" && <p>Already imported. <a className="underline"
            href={"/_emdash/admin/content/posts/" + encodeURIComponent(row.id!)}>Open in EmDash</a>
            {row.sourceChanged && " · Markdown changed since import."}</p>}
          {row.status === "blocked" && <p>Cannot import this file. {row.message}</p>}
        </li>
      ))}</ul>}
    </section>
  );
}

export const pages = { "/queue": ImportMarkdown };
