import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { completeInvite, createInviteToken, Role, type RoleLevel } from "@emdash-cms/auth";
import { createKyselyAdapter } from "@emdash-cms/auth/adapters/kysely";
import type { Database } from "emdash";
import { runMigrations } from "emdash/db";
import { createDialect } from "emdash/db/sqlite";
import { Kysely } from "kysely";
import { PendingInviteError, resolveAccount } from "./account.ts";

const db = new Kysely<Database>({ dialect: createDialect({ url: ":memory:" }) });
const adapter = createKyselyAdapter(db);
const identity = { id: "authentik-123", email: "writer@508.dev", emailVerified: false, name: "Writer", groups: ["508 Blog Members"] };
const login = (role: RoleLevel = Role.SUBSCRIBER) => resolveAccount(db, identity, role);

before(async () => { await runMigrations(db); });
beforeEach(async () => {
	await db.deleteFrom("oauth_accounts").execute();
	await db.deleteFrom("auth_tokens").execute();
	await db.deleteFrom("users").execute();
});
after(() => db.destroy());

test("a member matching an existing admin loses administrator privileges", async () => {
	const prior = await adapter.createUser({ email: identity.email, role: Role.ADMIN });
	const user = await login();
	assert.equal(user.id, prior.id);
	assert.equal(user.role, Role.SUBSCRIBER);
	assert.equal((await adapter.getOAuthAccount("authentik", identity.id))?.userId, prior.id);
});

test("admin group provisions a new admin and reuses its stable subject on later login", async () => {
	const first = await login(Role.ADMIN);
	const second = await login(Role.ADMIN);
	assert.equal(first.id, second.id);
	assert.equal(first.role, Role.ADMIN);
	assert.equal(first.emailVerified, false);
	assert.equal((await db.selectFrom("users").select("id").execute()).length, 1);
});

test("disabled EmDash accounts cannot sign in or acquire a new link", async () => {
	const prior = await adapter.createUser({ email: identity.email, role: Role.ADMIN });
	await adapter.updateUser(prior.id, { disabled: true });
	await assert.rejects(login(Role.ADMIN), /disabled/);
	assert.equal(await adapter.getOAuthAccount("authentik", identity.id), null);
});

test("a second Authentik subject cannot claim the same EmDash email", async () => {
	await login();
	await assert.rejects(resolveAccount(db, { ...identity, id: "another-subject" }, Role.SUBSCRIBER), /already linked/);
	assert.equal(await adapter.getOAuthAccount("authentik", "another-subject"), null);
});

for (const role of [Role.SUBSCRIBER, Role.CONTRIBUTOR, Role.AUTHOR, Role.EDITOR] as const) {
	test(`members keep EmDash role ${role} on first and subsequent logins`, async () => {
		const invited = await adapter.createUser({ email: identity.email, role, emailVerified: true });
		for (let i = 0; i < 2; i++) {
			const user = await login();
			assert.equal(user.id, invited.id);
			assert.equal(user.role, role);
			assert.equal(user.emailVerified, true);
			assert.equal((await adapter.getUserById(invited.id))?.role, role);
		}
	});
}

test("a pending invitation blocks account creation until accepted, then SSO links the verified author", async () => {
	const inviter = await adapter.createUser({ email: "editor@508.dev", role: Role.ADMIN });
	const invite = await createInviteToken({ baseUrl: "https://example.org" }, adapter, "Writer@508.dev", Role.AUTHOR, inviter.id);
	await assert.rejects(login(), PendingInviteError);
	assert.equal(await adapter.getUserByEmail(identity.email), null);
	assert.equal(await adapter.getOAuthAccount("authentik", identity.id), null);
	const token = new URL(invite.url).searchParams.get("token");
	assert.ok(token);
	const accepted = await completeInvite(adapter, token, {});
	const user = await login();
	assert.equal(user.id, accepted.id);
	assert.equal(user.role, Role.AUTHOR);
	assert.equal(user.emailVerified, true);
});

test("expired invitations do not grant or block access, and dropping admin membership revokes admin", async () => {
	const inviter = await adapter.createUser({ email: "editor@508.dev", role: Role.ADMIN });
	await createInviteToken({ baseUrl: "https://example.org" }, adapter, identity.email, Role.EDITOR, inviter.id);
	await db.updateTable("auth_tokens").set({ expires_at: new Date(0).toISOString() }).execute();
	assert.equal((await login()).role, Role.SUBSCRIBER);
	assert.equal((await login(Role.ADMIN)).role, Role.ADMIN);
	assert.equal((await login()).role, Role.SUBSCRIBER);
});
