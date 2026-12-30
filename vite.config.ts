import { createHash } from "node:crypto";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig, type Plugin } from "vite";

const analyzeBundle = process.env.ANALYZE === "true";

/**
 * The GitHub token lives in localStorage, so a script that isn't ours must
 * never run here. Builds get a policy that allows our bundles, the inline
 * scripts in index.html by hash, and analytics; nothing else. Dev is left
 * alone: Vite's refresh preamble is inline and changes.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: "githut-csp",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          ([, code]) => `'sha256-${createHash("sha256").update(code ?? "").digest("base64")}'`,
        );
        const policy = [
          "default-src 'self'",
          `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(" ")} https://cloud.umami.is https://static.cloudflareinsights.com`,
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' https: data: blob:",
          "media-src 'self' https: blob:",
          "font-src 'self' data:",
          "connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://*.umami.is https://*.umami.dev https://cloudflareinsights.com",
          "worker-src 'self' blob:",
          "frame-src 'none'",
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'self'",
        ].join("; ");
        return html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
        );
      },
    },
  };
}

export default defineConfig({
  plugins: [
    contentSecurityPolicy(),
    tanstackRouter({
      target: "react",
      routesDirectory: "src/app/routes",
      generatedRouteTree: "src/app/routeTree.gen.ts",
    }),
    react(),
    tailwindcss(),
    analyzeBundle &&
      visualizer({
        filename: "dist/bundle-analysis.html",
        gzipSize: true,
        brotliSize: true,
        template: "treemap",
      }),
  ],
  resolve: {
    alias: {
      "@/app": path.resolve(import.meta.dirname, "src/app"),
      "@/worker": path.resolve(import.meta.dirname, "src/worker"),
      "@/shared": path.resolve(import.meta.dirname, "src/shared"),
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});
