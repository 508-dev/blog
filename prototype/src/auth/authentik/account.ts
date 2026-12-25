import { Role, type RoleLevel } from "@emdash-cms/auth";
import { createKyselyAdapter } from "@emdash-cms/auth/adapters/kysely";
import type { Database } from "emdash";
import type { Kysely } from "kysely";
import type { identityFromClaims } from "./policy";

type Identity = NonNullable<ReturnType<typeof identityFromClaims>>;

export class PendingInviteError extends Error {}

export function resolveAccount(db: Kysely<Database>, identity: Identity, role: RoleLevel) {
	return db.transaction().execute((tx) => linkOrCreate(tx, identity, role));
}

async function linkOrCreate(db: Kysely<Database>, identity: Identity, role: RoleLevel) {
	const adapter = createKyselyAdapter(db);
	const linked = await adapter.getOAuthAccount("authentik", identity.id);
	let user = linked ? await adapter.getUserById(linked.userId) : await adapter.getUserByEmail(identity.email);
	if (linked && !user) throw new Error("Linked EmDash account missing");
	if (user?.disabled) throw new Error("EmDash account disabled");
	if (!linked) {
		if (user) {
			const accounts = await adapter.getOAuthAccountsByUserId(user.id);
			if (accounts.some((account) => account.provider === "authentik")) {
				throw new Error("EmDash account already linked to another Authentik identity");
			}
		} else {
			// Creating this account would prevent EmDash from accepting the invitation.
			const invite = await db.selectFrom("auth_tokens")
				.select("type")
				.where("type", "=", "invite")
				.where((eb) => eb(eb.fn<string>("lower", ["email"]), "=", identity.email))
				.where("expires_at", ">", new Date().toISOString())
				.executeTakeFirst();
			if (invite) throw new PendingInviteError();
			user = await adapter.createUser({
				email: identity.email,
				name: identity.name,
				role,
				emailVerified: identity.emailVerified,
			});
		}
		await adapter.createOAuthAccount({
			provider: "authentik",
			providerAccountId: identity.id,
			userId: user.id,
		});
	}
	if (!user) throw new Error("EmDash account unavailable");
	// The membership group permits sign-in. EmDash owns editorial assignments.
	// An account leaving the admin group still loses its administrator role.
	if (role === Role.SUBSCRIBER && user.role > Role.SUBSCRIBER && user.role < Role.ADMIN) {
		return user;
	}
	if (user.role !== role) await adapter.updateUser(user.id, { role });
	return { ...user, role };
}
