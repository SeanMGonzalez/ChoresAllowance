import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Chores & Allowance",
        short_name: "Chores",
        description: "Do your chores, earn your allowance.",
        theme_color: "#4f46e5",
        background_color: "#f5f3ff",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallback: "/index.html",
        // Never cache Firebase auth handler pages.
        navigateFallbackDenylist: [/^\/__/],
      },
    }),
  ],
  server: { fs: { allow: [".."] } },
  build: { chunkSizeWarningLimit: 1500 },
});
