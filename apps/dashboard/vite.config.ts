import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { createLlmProxyPlugin } from "./llm-proxy.ts";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const appDir = import.meta.dirname;
  const repoDir = path.resolve(appDir, "../..");
  const repoEnv = loadEnv(mode, repoDir, "");
  const appEnv = loadEnv(mode, appDir, "");
  const env = { ...repoEnv, ...appEnv };

  const apiKey = (process.env.LLM_API_KEY || env.LLM_API_KEY || "").trim();
  const baseUrl = (
    process.env.LLM_BASE_URL ||
    env.LLM_BASE_URL ||
    "https://llm.iforteai.app/v1"
  ).replace(/\/+$/, "");
  const model = process.env.LLM_MODEL || env.LLM_MODEL || "qwen4-35b-a3b";
  const dbPath = path.resolve(appDir, ".data", "llm-playground.sqlite");

  return {
    plugins: [react(), tailwindcss(), createLlmProxyPlugin({ baseUrl, model, apiKey, dbPath })],
    optimizeDeps: {
      exclude: ["maplibre-gl"],
    },
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
  };
});
