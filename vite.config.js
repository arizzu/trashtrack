import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// GitHub Pages serves the site from /trashtrack/
export default defineConfig({
  base: "/trashtrack/",
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon.svg", "icons/icon-192.png"],
      manifest: {
        name: "TrashTrack",
        short_name: "TrashTrack",
        description: "Log your litter pickups, hit your daily goal and team up at clean-up events.",
        start_url: "./#home",
        scope: "./",
        display: "standalone",
        orientation: "portrait",
        background_color: "#f3faf5",
        theme_color: "#16a34a",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [{ name: "Log pickup", url: "./#add", icons: [{ src: "icons/icon-192.png", sizes: "192x192" }] }],
      },
      workbox: {
        // only the Latin font files are needed offline
        globPatterns: ["**/*.{js,css,html,svg,png}", "**/*-latin-*.woff2"],
        cleanupOutdatedCaches: true,
        navigateFallback: "index.html",
      },
    }),
  ],
});
