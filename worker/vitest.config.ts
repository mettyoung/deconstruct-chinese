import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// "cloudflare:workers" exists only in the Workers runtime.
export default defineConfig({
  test: { alias: { "cloudflare:workers": fileURLToPath(new URL("./test/cloudflare-workers.ts", import.meta.url)) } },
});
