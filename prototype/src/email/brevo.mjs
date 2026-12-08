import { definePlugin } from "emdash";
import nodemailer from "nodemailer";

export function createPlugin() {
	const definition = { id: "brevo-smtp", version: "1.0.0" };
	const { BREVO_SMTP_LOGIN: user, BREVO_SMTP_KEY: pass, BREVO_FROM_EMAIL: sender } = process.env;
	if (!user || !pass || !sender) return definePlugin(definition);

	const transport = nodemailer.createTransport({
		host: "smtp-relay.brevo.com",
		port: 587,
		secure: false,
		requireTLS: true,
		tls: { minVersion: "TLSv1.2" },
		auth: { user, pass },
		connectionTimeout: 10000,
		socketTimeout: 20000,
		disableFileAccess: true,
		disableUrlAccess: true,
	});
	return definePlugin({
		...definition,
		capabilities: ["hooks.email-transport:register"],
		hooks: {
			"email:deliver": {
				exclusive: true,
				async handler({ message }) {
					const { to, cc, replyTo, subject, text, html } = message;
					await transport.sendMail({
						from: { name: "508.dev Blog", address: sender },
						to, cc, replyTo, subject, text, html,
					});
				},
			},
		},
	});
}
