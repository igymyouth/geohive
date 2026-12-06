import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";

export default defineConfig({
  site: "https://geohive.i-gymyouth.org",
  output: "server",
  adapter: cloudflare({
    imageService: "compile",
  }),
  integrations: [react()],
});
