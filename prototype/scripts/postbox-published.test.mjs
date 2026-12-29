import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Role } from "@emdash-cms/auth";
import { sqlite } from "emdash/db";
import { createDialect } from "emdash/db/sqlite";
import { applySeed } from "emdash/seed";
import { shareBrief } from "../src/postbox/brief.mjs";
import { postbox } from "../src/postbox/descriptor.mjs";
import { createPlugin } from "../src/postbox/plugin.mjs";
import { notifyPublished } from "../src/postbox/published.mjs";

// The EmDash test runtime imports two Astro virtual modules and reads Vite's
// DEV flag. Supply just those build-time values when running with node --test.
const vite = registerHooks({
  resolve(name, context, next) {
    if (name === "virtual:emdash/build") return { url: "data:text/javascript,export const devServer=false", shortCircuit: true };
    if (name === "virtual:emdash/config") return { url: "data:text/javascript,export default {}", shortCircuit: true };
    return next(name, context);
  },
  load(url, context, next) {
    const module = next(url, context);
    if (url.includes("/emdash/dist/emdash-runtime-")) {
      module.source = "import.meta.env = { DEV: false };\n" + Buffer.from(module.source).toString();
    }
    return module;
  },
});
const { EmDashRuntime, waitForDeferredTasks } = await import("emdash/internal/plugin-test-runtime");
vite.deregister();

const origin = "https://postbox.example.test";
const endpoint = origin + "/api/v1/emdash/published";
const token = randomUUID();
const env = { POSTBOX_ORIGIN: origin, POSTBOX_EMDASH_WEBHOOK_TOKEN: token };

test("EmDash manual and scheduled publishes wake Postbox only for shared posts", { timeout: 15000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), "postbox-publish-"));
  const file = join(directory, "fixture.db");
  const previous = process.env;
  process.env = { ...previous, ...env, DATABASE_PATH: file, POSTBOX_BRIEF_TOKEN: randomUUID(),
    POSTBOX_CF_ACCESS_CLIENT_ID: "", POSTBOX_CF_ACCESS_CLIENT_SECRET: "" };
  let runtime;
  const pending = Promise.withResolvers();
  const requests = t.mock.method(globalThis, "fetch", () => pending.promise);
  t.after(async () => {
    pending.resolve(new Response(null, { status: 202 }));
    try {
      await waitForDeferredTasks();
      await runtime?.shutdown();
      await runtime?.db.destroy();
    } finally {
      process.env = previous;
      rmSync(directory, { recursive: true, force: true });
    }
  });
  let now = new Date();
  runtime = await EmDashRuntime.create({
    config: { database: sqlite({ url: "file:" + file }) },
    createDialect, createStorage: null, plugins: [createPlugin(postbox.options)],
    sandboxedPluginEntries: [], sandboxEnabled: false, createSandboxRunner: null,
    now: () => now,
  });
  const { collections } = JSON.parse(readFileSync(new URL("../seed/seed.json", import.meta.url)));
  await applySeed(runtime.db, { version: "1", collections });
  async function draft(slug) {
    const result = await runtime.handleContentCreate("posts", {
      slug, data: { title: "Private title", excerpt: "Private excerpt", content: [] },
    });
    assert.ok(result.success, result.error?.message);
    return result.data.item.id;
  }
  const manual = await draft("manual");
  const scheduled = await draft("scheduled");
  const unshared = await draft("unshared");
  for (const id of [manual, scheduled]) {
    assert.ok(shareBrief(id, { id: "editor", role: Role.EDITOR }));
  }
  const due = new Date(now.getTime() + 120_000);
  assert.ok((await runtime.handleContentSchedule("posts", scheduled, due.toISOString())).success);
  assert.ok((await runtime.handleContentPublish("posts", unshared)).success);
  await waitForDeferredTasks();
  assert.equal(requests.mock.callCount(), 0);

  // The receiver has not responded, yet the CMS finishes the entire publish path.
  assert.ok((await runtime.handleContentPublish("posts", manual)).success);
  await waitForDeferredTasks();
  assert.equal(requests.mock.callCount(), 1);
  pending.resolve(new Response(null, { status: 202 }));
  const warnings = t.mock.method(console, "warn", () => {});
  requests.mock.mockImplementation(async () => { throw new Error("proxy failure"); });
  now = due;
  const { published } = await runtime.runScheduledTasks();
  await waitForDeferredTasks();
  assert.deepEqual(published, [{ collection: "posts", id: scheduled }]);
  assert.equal(requests.mock.callCount(), 2);
  assert.ok(warnings.mock.calls.some(c => c.arguments[0]?.includes("[postbox]")));
  for (const [i, id] of [manual, scheduled].entries()) {
    const [url, init] = requests.mock.calls[i].arguments;
    assert.equal(url, endpoint);
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.deepEqual(init.headers, { "Content-Type": "application/json", Authorization: "Bearer " + token });
    assert.deepEqual(JSON.parse(init.body), { id });
  }
  const afterPublish = createPlugin(postbox.options).hooks["content:afterPublish"].handler;
  const event = { collection: "posts", content: { id: manual } };
  await afterPublish({ ...event, collection: "pages" });
  await runtime.db.updateTable("options").set({ value: "invalid" })
    .where("name", "=", "508:postbox:" + manual).execute();
  await afterPublish(event);
  assert.equal(requests.mock.callCount(), 2);
});

test("the Access proxy receives its own credentials and forwards the bearer unchanged", async () => {
  const clientId = randomUUID();
  const clientSecret = randomUUID();
  const proxy = { ...env, POSTBOX_CF_ACCESS_CLIENT_ID: clientId, POSTBOX_CF_ACCESS_CLIENT_SECRET: clientSecret };
  let received;
  const accepted = await notifyPublished("entry", proxy, async (url, init) => {
    received = { url, ...init };
    return new Response(null, { status: 202 });
  });
  assert.ok(accepted);
  assert.equal(received.url, endpoint);
  assert.equal(received.redirect, "error");
  assert.equal(received.headers["CF-Access-Client-Id"], clientId);
  assert.equal(received.headers["CF-Access-Client-Secret"], clientSecret);
  assert.equal(received.headers.Authorization, "Bearer " + token);
  assert.equal(received.body, '{"id":"entry"}');
});

test("missing or unsafe configuration sends nothing", async t => {
  t.mock.method(console, "warn", () => {});
  const request = t.mock.fn();
  for (const override of [
    { POSTBOX_ORIGIN: "" }, { POSTBOX_EMDASH_WEBHOOK_TOKEN: " " },
    { POSTBOX_CF_ACCESS_CLIENT_ID: randomUUID() }, { POSTBOX_CF_ACCESS_CLIENT_SECRET: randomUUID() },
    { POSTBOX_BRIEF_TOKEN: token },
    ...["invalid", "http://example.test", "https://user@example.test", origin + "/path",
      origin + "?query", origin + "#hash"].map(POSTBOX_ORIGIN => ({ POSTBOX_ORIGIN })),
  ]) {
    assert.equal(await notifyPublished("entry", { ...env, ...override }, request), false);
  }
  assert.equal(request.mock.callCount(), 0);
});

test("redirects, bad responses and network failures stay local and logs omit secrets", async t => {
  const warnings = t.mock.method(console, "warn", () => {});
  for (const status of [200, 302, 401, 503]) {
    const response = new Response(token, { status });
    assert.equal(await notifyPublished("entry", env, async () => response), false);
    assert.ok(response.bodyUsed);
  }
  assert.equal(await notifyPublished("entry", env, async () => { throw new Error(token); }), false);
  assert.equal(warnings.mock.callCount(), 5);
  assert.ok(!warnings.mock.calls.flatMap(c => c.arguments).join(" ").includes(token));
});

test("a stalled receiver gets a two-second deadline and no retry", async t => {
  t.mock.method(console, "warn", () => {});
  const controller = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => controller.signal);
  const request = t.mock.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  const result = notifyPublished("entry", env, request);
  assert.deepEqual(timeout.mock.calls[0].arguments, [2000]);
  controller.abort();
  assert.equal(await result, false);
  assert.equal(request.mock.callCount(), 1);
});
