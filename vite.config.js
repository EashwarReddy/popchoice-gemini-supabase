import { defineConfig } from "vite";

export default defineConfig({
  envPrefix: ["VITE_", "GEMINI_", "SUPABASE_", "RECOMMEND_"],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/@google/genai")) {
            return "vendor-genai";
          }
          if (id.includes("node_modules/@supabase")) {
            return "vendor-supabase";
          }
        }
      }
    }
  },
  plugins: []
});
