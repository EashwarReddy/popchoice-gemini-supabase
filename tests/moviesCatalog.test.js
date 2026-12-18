import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import contentEntries from "../content.js";
import {
  buildMovieCatalog,
  extractGenres,
  parseRuntimeMinutes
} from "../moviesCatalog.js";

describe("moviesCatalog", () => {
  it("parses runtime strings into minutes", () => {
    expect(parseRuntimeMinutes("3h")).toBe(180);
    expect(parseRuntimeMinutes("1h 41m")).toBe(101);
    expect(parseRuntimeMinutes("2 hr 22 min")).toBe(142);
    expect(parseRuntimeMinutes("")).toBeNull();
  });

  it("extracts genres from descriptions and explicit arrays", () => {
    expect(extractGenres("A Sci-Fi Action thriller")).toEqual([
      "Action",
      "Sci-Fi",
      "Thriller"
    ]);
    expect(extractGenres("Some text", ["Comedy", "Drama"])).toEqual([
      "Comedy",
      "Drama"
    ]);
  });

  it("merges movies.txt and content.js without duplicates and includes classics", () => {
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), "movies.txt"),
      "utf-8"
    );
    const catalog = buildMovieCatalog(raw, contentEntries);

    expect(catalog.length).toBe(34);
    const titles = catalog.map((m) => m.title.toLowerCase());
    expect(new Set(titles).size).toBe(catalog.length);

    const oppenheimer = catalog.find((m) => m.title === "Oppenheimer");
    expect(oppenheimer.release_year_int).toBe(2023);
    expect(oppenheimer.runtime_minutes).toBe(180);

    const shawshank = catalog.find(
      (m) => m.title === "The Shawshank Redemption"
    );
    expect(shawshank.release_year_int).toBe(1994);
    expect(shawshank.runtime_minutes).toBe(142);
    expect(shawshank.genres).toContain("Drama");
  });
});
