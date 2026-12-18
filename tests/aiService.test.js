import { describe, expect, it } from "vitest";
import {
  cosineSimilarity,
  enrichRecommendations,
  filterCatalogCandidates,
  normalizeVector,
  parseRecommendationJson
} from "../aiService.js";

describe("aiService helpers", () => {
  it("normalizes vectors to unit length and computes cosine similarity", () => {
    const unit = normalizeVector([3, 4]);
    expect(unit[0]).toBeCloseTo(0.6, 6);
    expect(unit[1]).toBeCloseTo(0.8, 6);
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6);
  });

  it("filters candidates by era, max runtime, and excluded titles", () => {
    const sample = [
      { title: "Oppenheimer", release_year_int: 2023, runtime_minutes: 180 },
      { title: "Elemental", release_year_int: 2023, runtime_minutes: 101 },
      { title: "Toy Story", release_year_int: 1995, runtime_minutes: 81 },
      { title: "The Dark Knight", release_year_int: 2008, runtime_minutes: 152 }
    ];

    const classicShort = filterCatalogCandidates(sample, {
      eraFilter: "classic",
      maxRuntime: 120
    });
    expect(classicShort.map((m) => m.title)).toEqual(["Toy Story"]);

    const newExcludingElemental = filterCatalogCandidates(sample, {
      eraFilter: "new",
      excludedTitles: ["elemental"]
    });
    expect(newExcludingElemental.map((m) => m.title)).toEqual(["Oppenheimer"]);
  });

  it("parses JSON recommendations even when wrapped in prose", () => {
    const recs = parseRecommendationJson(
      'Here you go:\n{"recommendations":[{"title":"Inception","releaseYear":"2010","tagline":"Dream heist","reason":"Great fit"}]}'
    );
    expect(recs).toHaveLength(1);
    expect(recs[0].title).toBe("Inception");
  });

  it("enriches and deduplicates recommendations against matched catalog items", () => {
    const matches = [
      {
        title: "Inception",
        release_year: "2010",
        age_rating: "PG-13",
        runtime: "2 hr 28 min",
        runtime_minutes: 148,
        imdb_rating: "8.8",
        genres: ["Action", "Sci-Fi"],
        similarity: 0.91
      }
    ];

    const enriched = enrichRecommendations(
      [
        { title: "Inception", tagline: "Mind-bending heist", reason: "Fits sci-fi" },
        { title: "Inception", tagline: "Duplicate", reason: "Should skip" }
      ],
      matches
    );

    expect(enriched).toHaveLength(1);
    expect(enriched[0].genres).toEqual(["Action", "Sci-Fi"]);
    expect(enriched[0].imdbRating).toBe("8.8");
  });
});
