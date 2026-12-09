import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";

// Tauri expects a fixed dev port. Desktop windows are separate pages of one Vite app;
// phones use mobile.html, which shows both.
export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: "localhost" },
  envPrefix: ["VITE_"],
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        overlay: fileURLToPath(new URL("./overlay.html", import.meta.url)),
        chat: fileURLToPath(new URL("./chat.html", import.meta.url)),
        mobile: fileURLToPath(new URL("./mobile.html", import.meta.url)),
      },
    },
  },
});
