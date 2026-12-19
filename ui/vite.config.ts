import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // During development, talk to a running `samebook ui --port 4317` (pass its token in VITE_SAMEBOOK_TOKEN).
  server: { proxy: { "/api": { target: "http://127.0.0.1:4317", changeOrigin: true } } },
  build: { emptyOutDir: true, chunkSizeWarningLimit: 1000 },
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
      "@core": resolve(import.meta.dirname, "../src"),
    },
  },
})
