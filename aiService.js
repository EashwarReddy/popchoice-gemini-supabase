import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  FALLBACK_GEMINI_MODELS,
  getGeminiClient,
  getRuntimeConfig,
  getSupabaseClient
} from "./config.js";

/**
 * Normalizes an embedding vector to unit L2 length for cosine similarity.
 */
export function normalizeVector(values) {
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    sumSq += values[i] * values[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!norm) return values;
  return values.map((v) => v / norm);
}

export function cosineSimilarity(a, b) {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom ? dot / denom : 0;
}

function formatGeminiError(err) {
  const raw = String(err?.message || err || "Unknown Gemini API error");
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      return `Gemini API (${parsed.error.code || parsed.error.status || "Error"}): ${parsed.error.message}`;
    }
  } catch {
    // Not raw JSON; check for embedded JSON
    const match = raw.match(/\{[\s\S]*"error"[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        if (parsed?.error?.message) {
          return `Gemini API (${parsed.error.code || parsed.error.status || "Error"}): ${parsed.error.message}`;
        }
      } catch {
        // Ignore parse error
      }
    }
  }
  return raw;
}

function isRetryableOrFallbackError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  const status = err?.status || err?.code;
  return (
    status === 404 ||
    status === 429 ||
    status === 500 ||
    status === 503 ||
    msg.includes("404") ||
    msg.includes("not found") ||
    msg.includes("is not supported") ||
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("429") ||
    msg.includes("resource_exhausted")
  );
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createEmbedding(text, taskType = "RETRIEVAL_QUERY") {
  const ai = getGeminiClient();
  let lastError;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: text,
        config: {
          outputDimensionality: EMBEDDING_DIMENSIONS,
          taskType
        }
      });

      const values = response?.embeddings?.[0]?.values;
      if (!values || !values.length) {
        throw new Error("Gemini returned an empty embedding vector.");
      }
      return normalizeVector(values);
    } catch (err) {
      lastError = err;
      if (attempt < 2 && isRetryableOrFallbackError(err)) {
        await delay(600 * (attempt + 1));
        continue;
      }
      throw new Error(formatGeminiError(err));
    }
  }
  throw new Error(formatGeminiError(lastError));
}

async function generateWithFallback(ai, params) {
  const { geminiModel } = getRuntimeConfig();
  const candidates = [
    geminiModel,
    ...FALLBACK_GEMINI_MODELS.filter((m) => m !== geminiModel)
  ];

  let lastError;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const response = await ai.models.generateContent({
        ...params,
        model
      });
      return { response, modelUsed: model };
    } catch (err) {
      lastError = err;
      if (!isRetryableOrFallbackError(err)) {
        throw new Error(formatGeminiError(err));
      }
      if (i < candidates.length - 1) {
        console.warn(`Model ${model} unavailable, falling back to ${candidates[i + 1]}:`, err?.message || err);
        await delay(250);
      }
    }
  }
  throw new Error(formatGeminiError(lastError));
}

export function filterCatalogCandidates(items, filters = {}) {
  const {
    eraFilter = "any",
    maxRuntime = null,
    excludedTitles = []
  } = filters;

  const excludedSet = new Set(
    (excludedTitles || []).map((t) => String(t).toLowerCase().trim())
  );

  const notExcluded = items.filter(
    (m) => !excludedSet.has(String(m.title || "").toLowerCase().trim())
  );
  const pool = notExcluded.length > 0 ? notExcluded : items;

  const filtered = pool.filter((m) => {
    const year = m.release_year_int ?? Number.parseInt(m.release_year, 10);
    if (eraFilter === "new" && Number.isFinite(year) && year < 2020) {
      return false;
    }
    if (eraFilter === "classic" && Number.isFinite(year) && year >= 2020) {
      return false;
    }
    if (
      typeof maxRuntime === "number" &&
      maxRuntime > 0 &&
      typeof m.runtime_minutes === "number" &&
      m.runtime_minutes > maxRuntime
    ) {
      return false;
    }
    return true;
  });

  return filtered.length > 0 ? filtered : pool;
}

export function parseRecommendationJson(text) {
  const raw = String(text || "").trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("Gemini returned an unexpected response format.");
    }
    parsed = JSON.parse(jsonMatch[0]);
  }
  const recommendations = Array.isArray(parsed?.recommendations)
    ? parsed.recommendations
    : [];
  if (!recommendations.length) {
    throw new Error("No movie recommendations were returned by Gemini.");
  }
  return recommendations;
}

export function enrichRecommendations(rawRecommendations, matches) {
  const usedTitles = new Set();
  const enriched = [];

  for (const rec of rawRecommendations) {
    const match =
      matches.find(
        (m) => m.title.toLowerCase() === String(rec.title || "").toLowerCase()
      ) ||
      matches.find((m) => !usedTitles.has(m.title.toLowerCase())) ||
      matches[0];

    const title = match?.title || rec.title;
    const key = String(title).toLowerCase();
    if (usedTitles.has(key)) continue;
    usedTitles.add(key);

    enriched.push({
      title,
      releaseYear: match?.release_year || rec.releaseYear || "",
      ageRating: match?.age_rating || "",
      runtime: match?.runtime || "",
      runtimeMinutes: match?.runtime_minutes ?? null,
      imdbRating: match?.imdb_rating || "",
      genres: Array.isArray(match?.genres) ? match.genres : [],
      similarity: match?.similarity,
      tagline: rec.tagline || "",
      reason: rec.reason || match?.content || ""
    });
  }

  return enriched;
}

/**
 * Queries Supabase pgvector via match_movies RPC (with hybrid filters).
 * Falls back gracefully to the legacy 3-arg RPC or local semantic search.
 */
export async function retrieveMatchingMovies(
  queryText,
  localCatalog,
  options = {}
) {
  const {
    count = 6,
    eraFilter = "any",
    maxRuntime = null,
    excludedTitles = [],
    textQuery = queryText
  } = options;

  const queryEmbedding = await createEmbedding(queryText, "RETRIEVAL_QUERY");
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data, error } = await supabase.rpc("match_movies", {
      query_embedding: queryEmbedding,
      match_threshold: 0.15,
      match_count: count,
      era_filter: eraFilter,
      max_runtime: maxRuntime,
      excluded_titles: excludedTitles,
      text_query: textQuery
    });

    if (!error && Array.isArray(data) && data.length > 0) {
      return {
        source: "supabase",
        matches: data
      };
    }

    // Fallback to legacy 3-arg RPC if remote SQL hasn't been upgraded yet
    if (error && String(error.message || "").includes("function")) {
      const legacy = await supabase.rpc("match_movies", {
        query_embedding: queryEmbedding,
        match_threshold: 0.15,
        match_count: 15
      });
      if (!legacy.error && Array.isArray(legacy.data) && legacy.data.length > 0) {
        const filtered = filterCatalogCandidates(legacy.data, {
          eraFilter,
          maxRuntime,
          excludedTitles
        }).slice(0, count);
        return {
          source: "supabase",
          matches: filtered
        };
      }
    } else if (error) {
      console.warn("Supabase match_movies RPC error, using local fallback:", error.message);
    } else {
      console.warn("Supabase match_movies returned 0 rows for filters; using local catalog fallback.");
    }
  }

  // Local fallback using Gemini embeddings cached in memory for the session
  const candidatePool = filterCatalogCandidates(localCatalog, {
    eraFilter,
    maxRuntime,
    excludedTitles
  });

  const scored = [];
  for (const movie of candidatePool) {
    if (!movie._embedding) {
      movie._embedding = await createEmbedding(movie.content, "RETRIEVAL_DOCUMENT");
    }
    const similarity = cosineSimilarity(queryEmbedding, movie._embedding);
    scored.push({
      ...movie,
      similarity
    });
  }

  scored.sort((a, b) => b.similarity - a.similarity);
  return {
    source: supabase ? "local-fallback (seed Supabase for DB search)" : "local-catalog",
    matches: scored.slice(0, count)
  };
}

export async function generateMovieRecommendation(userPrompt, matches) {
  const ai = getGeminiClient();

  const contextBlock = matches
    .map(
      (m, idx) =>
        `[${idx + 1}] Title: ${m.title} (${m.release_year || "N/A"})\nMetadata: ${[
          m.age_rating,
          m.runtime,
          Array.isArray(m.genres) && m.genres.length ? m.genres.join(", ") : "",
          m.imdb_rating ? `Rating ${m.imdb_rating}` : ""
        ]
          .filter(Boolean)
          .join(" | ")}\nSimilarity: ${typeof m.similarity === "number" ? m.similarity.toFixed(3) : "N/A"}\nDescription: ${m.content}`
    )
    .join("\n\n");

  const systemInstruction = `You are PopChoice, an enthusiastic, sharp movie recommendation assistant.
You MUST recommend movies ONLY from the provided candidate context list. Do not invent movies outside the context.
Return strictly valid JSON matching this schema:
{
  "recommendations": [
    {
      "title": "Exact movie title from context",
      "releaseYear": "Year string",
      "tagline": "Short punchy 6-10 word hook",
      "reason": "2-3 warm, specific sentences explaining why this movie fits the viewer(s)' preferences based on the context."
    }
  ]
}
Order "recommendations" from best fit (index 0) to runner-ups (up to 3 items total).`;

  const prompt = `Viewer Preferences:
${userPrompt}

Candidate Movies from Vector Search:
${contextBlock}`;

  const { response, modelUsed } = await generateWithFallback(ai, {
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      temperature: 0.65
    }
  });

  const rawRecs = parseRecommendationJson(response?.text || "");
  return {
    modelUsed,
    recommendations: enrichRecommendations(rawRecs, matches)
  };
}

export async function recommendMovies({
  userPrompt,
  localCatalog,
  filters = {},
  onStage
}) {
  const { recommendApiUrl, supabaseApiKey } = getRuntimeConfig();

  if (recommendApiUrl) {
    if (onStage) onStage("Requesting recommendation from backend proxy...");
    const headers = { "Content-Type": "application/json" };
    if (supabaseApiKey) {
      headers.apikey = supabaseApiKey;
      if (!supabaseApiKey.startsWith("sb_publishable_")) {
        headers.Authorization = `Bearer ${supabaseApiKey}`;
      }
    }

    const res = await fetch(recommendApiUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ userPrompt, filters })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `Backend proxy failed (${res.status})`);
    }
    return {
      source: data.source || "supabase-edge",
      modelUsed: data.modelUsed || "gemini",
      recommendations: enrichRecommendations(data.recommendations || [], data.matches || [])
    };
  }

  if (onStage) onStage("Creating Gemini preference embedding...");
  const { source, matches } = await retrieveMatchingMovies(
    userPrompt,
    localCatalog,
    { count: 6, ...filters }
  );

  if (onStage) onStage("Asking Gemini for your best movie match...");
  const { modelUsed, recommendations } = await generateMovieRecommendation(
    userPrompt,
    matches
  );

  return {
    source,
    modelUsed,
    recommendations
  };
}

function isMissingColumnError(error) {
  if (!error) return false;
  const msg = String(error.message || "").toLowerCase();
  return (
    error.code === "PGRST204" ||
    msg.includes("schema cache") ||
    (msg.includes("column") && msg.includes("does not exist"))
  );
}

/**
 * Upserts movie rows into Supabase `public.movies`, falling back to base
 * columns if the upgraded metadata columns haven't been migrated yet.
 */
export async function upsertMoviesToSupabase(supabase, rows) {
  const { error } = await supabase
    .from("movies")
    .upsert(rows, { onConflict: "title" });

  if (!error) {
    return { usedBaseSchema: false, count: rows.length };
  }

  if (isMissingColumnError(error)) {
    const baseRows = rows.map(
      ({ release_year_int, runtime_minutes, genres, ...rest }) => rest
    );
    const { error: baseError } = await supabase
      .from("movies")
      .upsert(baseRows, { onConflict: "title" });

    if (!baseError) {
      return { usedBaseSchema: true, count: baseRows.length };
    }
    const extra = [baseError.code, baseError.details, baseError.hint]
      .filter(Boolean)
      .join(" | ");
    throw new Error(
      `Supabase upsert failed: ${baseError.message}${extra ? ` (${extra})` : ""}`
    );
  }

  const extra = [error.code, error.details, error.hint].filter(Boolean).join(" | ");
  throw new Error(
    `Supabase upsert failed: ${error.message}${extra ? ` (${extra})` : ""}`
  );
}
