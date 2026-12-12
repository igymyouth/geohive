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
  security: {
    // Astro generates the response CSP header (per-page inline-script
    // hashes for island bootstraps + these resources) and it REPLACES any
    // middleware-set policy, so the full policy lives here: `directives`
    // carry every non-script/style directive, and script/style resources
    // must include 'self' for bundled _astro assets.
    csp: {
      directives: [
        "default-src 'self'",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://*.googleusercontent.com https://www.gstatic.com https://cdn.jsdelivr.net",
        "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://challenges.cloudflare.com https://cloudflareinsights.com https://*.backblazeb2.com",
        "frame-src 'self' https://challenges.cloudflare.com https://igym-geohive.firebaseapp.com https://accounts.google.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'",
      ],
      scriptDirective: {
        resources: [
          "'self'",
          "https://challenges.cloudflare.com",
          "https://apis.google.com",
          "https://www.gstatic.com",
          "https://static.cloudflareinsights.com",
        ],
      },
      styleDirective: { resources: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"] },
    },
  },
});
