// This is a wakeup, never an instruction to queue a post. The receiver checks
// the saved approval and reads the live article independently on every release.
export async function notifyPublished(id, env = process.env, request = fetch) {
  const origin = env.POSTBOX_ORIGIN?.trim();
  const token = env.POSTBOX_EMDASH_WEBHOOK_TOKEN?.trim();
  if (!origin || !token) return false;

  try {
    const url = new URL(origin);
    const clientId = env.POSTBOX_CF_ACCESS_CLIENT_ID?.trim();
    const clientSecret = env.POSTBOX_CF_ACCESS_CLIENT_SECRET?.trim();
    if (url.protocol !== "https:" || url.origin !== origin ||
        token === env.POSTBOX_BRIEF_TOKEN?.trim() || !!clientId !== !!clientSecret) {
      console.warn("[postbox] Check the publication webhook configuration.");
      return false;
    }
    const headers = {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    };
    if (clientId) {
      headers["CF-Access-Client-Id"] = clientId;
      headers["CF-Access-Client-Secret"] = clientSecret;
    }
    const response = await request(url.origin + "/api/v1/emdash/published", {
      method: "POST",
      headers,
      body: JSON.stringify({ id }),
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    });
    // Never read an Access login page or log response bodies or request errors.
    await response.body?.cancel();
    if (response.status === 202) return true;
    console.warn("[postbox] Publication webhook returned HTTP", response.status);
  } catch {
    console.warn("[postbox] Publication notification failed. Postbox will poll again.");
  }
  return false;
}
