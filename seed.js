import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import contentEntries from "./content.js";
import { buildMovieCatalog } from "./moviesCatalog.js";
import { createEmbedding, upsertMoviesToSupabase } from "./aiService.js";
import { getRuntimeConfig, getSupabaseClient } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const cfg = getRuntimeConfig();
  if (!cfg.geminiApiKey || cfg.geminiApiKey.includes("your_gemini_api_key")) {
    throw new Error("Missing GEMINI_API_KEY in .env");
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_API_KEY in .env");
  }

  const moviesTxtPath = path.join(__dirname, "movies.txt");
  const moviesTxtRaw = fs.readFileSync(moviesTxtPath, "utf-8");
  const catalog = buildMovieCatalog(moviesTxtRaw, contentEntries);

  console.log(`Found ${catalog.length} unique movies to embed and seed into Supabase...`);

  const rows = [];
  for (let i = 0; i < catalog.length; i++) {
    const movie = catalog[i];
    process.stdout.write(`[${i + 1}/${catalog.length}] Embedding "${movie.title}"... `);
    const embedding = await createEmbedding(movie.content, "RETRIEVAL_DOCUMENT");
    rows.push({
      ...movie,
      embedding
    });
    console.log("done");
  }

  const result = await upsertMoviesToSupabase(supabase, rows);
  if (result.usedBaseSchema) {
    console.warn(
      "Upgraded metadata columns not in Supabase schema cache yet; seeded base columns. Run supabase/schema.sql in SQL Editor to enable hybrid SQL filters."
    );
  }
  console.log(`Successfully seeded ${result.count} movies into public.movies!`);
}

main().catch((err) => {
  console.error("Seed error:", err.message || err);
  process.exit(1);
});
