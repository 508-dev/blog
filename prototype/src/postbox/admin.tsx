import { useState } from "react";

type Panel = { entry: { id: string; authorId: string | null } };

async function isVisible({ entry }: Panel) {
  const response = await fetch("/_emdash/api/auth/me", { cache: "no-store" });
  if (!response.ok) return false;
  const { data: user } = await response.json();
  return user?.role >= 40 || (user?.role === 30 && user.id === entry.authorId);
}

function PostboxPanel({ entry }: Panel) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");

  async function plan() {
    setBusy(true);
    setError("");
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const response = await fetch("/_emdash/api/plugins/postbox/plan", {
        method: "POST",
        headers: { "X-EmDash-Request": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error?.message || "Could not share this post with Postbox.");
      }
      if (tab && !tab.closed) tab.location.replace(result.data.url);
      else setLink(result.data.url);
    } catch (err) {
      tab?.close();
      setError(err instanceof Error ? err.message : "Could not open Postbox.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <p>Share the saved title, excerpt and link. Postbox uses the author’s verified email to match their account.</p>
      <button type="button" className="rounded-lg border px-3 py-2 font-medium" onClick={plan} disabled={busy}>
        {busy ? "Opening Postbox…" : "Plan social posts ↗"}
      </button>
      {link && <p><a className="underline" href={link} target="_blank" rel="noreferrer">Open Postbox</a></p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export const contentEditorPanels = [
  { id: "social", title: "Postbox", collections: ["posts"], minRole: 30, isVisible, component: PostboxPanel },
];
