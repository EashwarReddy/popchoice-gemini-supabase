/**
 * Parses movies.txt blocks and merges them with content.js entries
 * into a unified, deduplicated catalog of movie records with structured metadata.
 */

const KNOWN_GENRES = [
  "Action",
  "Adventure",
  "Animation",
  "Biography",
  "Comedy",
  "Crime",
  "Drama",
  "Fantasy",
  "History",
  "Horror",
  "Musical",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Thriller"
];

export function parseRuntimeMinutes(runtimeStr) {
  if (!runtimeStr) return null;
  const text = String(runtimeStr).toLowerCase();
  const hoursMatch = text.match(/(\d+)\s*(?:h|hr|hrs|hour|hours)/);
  const minsMatch = text.match(/(\d+)\s*(?:m|min|mins|minute|minutes)/);
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0;
  const mins = minsMatch ? Number(minsMatch[1]) : 0;
  const total = hours * 60 + mins;
  return total > 0 ? total : null;
}

export function extractGenres(text, explicitGenres) {
  if (Array.isArray(explicitGenres) && explicitGenres.length > 0) {
    return explicitGenres;
  }
  const lower = String(text || "").toLowerCase();
  const found = KNOWN_GENRES.filter((genre) => {
    const gLower = genre.toLowerCase();
    if (gLower === "sci-fi") {
      return lower.includes("sci-fi") || lower.includes("science fiction");
    }
    return new RegExp(`\\b${gLower}\\b`, "i").test(lower);
  });
  return found.length > 0 ? found : ["Feature Film"];
}

function parseMoviesTxt(rawText) {
  if (!rawText) return [];

  const blocks = rawText
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  return blocks.map((block) => {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const header = lines[0] || "";
    const synopsis = lines.slice(1).join(" ");

    // Expected header: "Oppenheimer: 2023 | R | 3h | 8.6 rating"
    const colonIdx = header.lastIndexOf(":");
    let title = header;
    let releaseYear = "";
    let ageRating = "";
    let runtime = "";
    let imdbRating = "";

    if (colonIdx !== -1) {
      const candidateMeta = header.slice(colonIdx + 1).trim();
      if (candidateMeta.includes("|")) {
        title = header.slice(0, colonIdx).trim();
        const parts = candidateMeta.split("|").map((p) => p.trim());
        releaseYear = parts[0] || "";
        ageRating = parts[1] || "";
        runtime = parts[2] || "";
        imdbRating = (parts[3] || "").replace(/\s*rating$/i, "").trim();
      }
    }

    const fullContent = `${title} (${releaseYear}${ageRating ? `, ${ageRating}` : ""}${runtime ? `, ${runtime}` : ""}${imdbRating ? `, Rated ${imdbRating}` : ""}): ${synopsis}`;
    const releaseYearInt = Number.parseInt(releaseYear, 10);

    return {
      title,
      release_year: releaseYear,
      release_year_int: Number.isFinite(releaseYearInt) ? releaseYearInt : null,
      age_rating: ageRating,
      runtime,
      runtime_minutes: parseRuntimeMinutes(runtime),
      imdb_rating: imdbRating,
      genres: extractGenres(fullContent),
      content: fullContent
    };
  });
}

function parseContentEntry(entry) {
  const content = entry.content || "";
  const runtimeMatch = content.match(/\(([^)]+)\)/);
  const ratingMatch = content.match(/Rated\s+([\d.]+)\s+on\s+IMDB/i);
  const runtime = runtimeMatch ? runtimeMatch[1].trim() : "";
  const releaseYear = entry.releaseYear || "";
  const releaseYearInt = Number.parseInt(releaseYear, 10);

  return {
    title: entry.title,
    release_year: releaseYear,
    release_year_int: Number.isFinite(releaseYearInt) ? releaseYearInt : null,
    age_rating: entry.ageRating || "",
    runtime,
    runtime_minutes: parseRuntimeMinutes(runtime),
    imdb_rating: ratingMatch ? ratingMatch[1].trim() : "",
    genres: extractGenres(content, entry.genres),
    content
  };
}

export function buildMovieCatalog(moviesTxtRaw, contentEntries = []) {
  const byKey = new Map();

  for (const item of parseMoviesTxt(moviesTxtRaw)) {
    byKey.set(item.title.toLowerCase(), item);
  }

  for (const rawEntry of contentEntries) {
    const item = parseContentEntry(rawEntry);
    const key = item.title.toLowerCase();
    if (!byKey.has(key)) {
      byKey.set(key, item);
    }
  }

  return Array.from(byKey.values());
}
