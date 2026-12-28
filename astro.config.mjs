import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import vercel from "@astrojs/vercel";

export default defineConfig({
  output: "server",
  // onnxruntime-web memuat file WASM via import.meta.url; jangan di-prebundle oleh Vite.
  vite: { optimizeDeps: { exclude: ["onnxruntime-web"] } },
  adapter: vercel({
  })
});