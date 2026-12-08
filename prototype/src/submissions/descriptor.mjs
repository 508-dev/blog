import { fileURLToPath } from "node:url";

const admin = {
  entry: fileURLToPath(new URL("./admin.tsx", import.meta.url)),
  pages: [{ path: "/queue", label: "Import Markdown", icon: "upload" }],
};

export const importer = {
  id: "markdown-submissions",
  displayName: "Import Markdown",
  version: "1.0.0",
  format: "native",
  entrypoint: fileURLToPath(new URL("./plugin.mjs", import.meta.url)),
  adminEntry: admin.entry,
  adminPages: admin.pages,
  options: { admin },
};
