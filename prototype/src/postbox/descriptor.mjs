import { fileURLToPath } from "node:url";

const adminEntry = fileURLToPath(new URL("./admin.tsx", import.meta.url));

export const postbox = {
  id: "postbox",
  displayName: "Postbox",
  version: "1.0.0",
  format: "native",
  entrypoint: fileURLToPath(new URL("./plugin.mjs", import.meta.url)),
  adminEntry,
  options: { admin: { entry: adminEntry } },
};
