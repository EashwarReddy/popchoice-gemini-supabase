import moviesTxtRaw from "./movies.txt?raw";
import contentEntries from "./content.js";
import { buildMovieCatalog } from "./moviesCatalog.js";
import {
  clearRuntimeConfig,
  getConfigStatus,
  getRuntimeConfig,
  getSupabaseClient,
  saveRuntimeConfig
} from "./config.js";
import {
  createEmbedding,
  recommendMovies,
  upsertMoviesToSupabase
} from "./aiService.js";

const localCatalog = buildMovieCatalog(moviesTxtRaw, contentEntries);
const WATCHLIST_KEY = "popchoice_watchlist_v1";
const SEEN_KEY = "popchoice_seen_v1";

function loadTitleList(key) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTitleList(key, list) {
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

// DOM references
const geminiStatusPill = document.getElementById("gemini-status-pill");
const supabaseStatusPill = document.getElementById("supabase-status-pill");
const openLibraryBtn = document.getElementById("open-library-btn");
const openSettingsBtn = document.getElementById("open-settings-btn");

const modeTabsWrap = document.getElementById("mode-tabs");
const modeTabs = document.querySelectorAll(".mode-tab");

const soloForm = document.getElementById("solo-form");
const soloFavorite = document.getElementById("solo-favorite");
const soloEra = document.getElementById("solo-era");
const soloMood = document.getElementById("solo-mood");
const soloRuntime = document.getElementById("solo-runtime");
const soloExtra = document.getElementById("solo-extra");

const groupSection = document.getElementById("group-section");
const groupSetup = document.getElementById("group-setup");
const groupCountInput = document.getElementById("group-count");
const groupRuntimeInput = document.getElementById("group-runtime");
const startGroupBtn = document.getElementById("start-group-btn");
const groupPersonForm = document.getElementById("group-person-form");
const personBadge = document.getElementById("person-badge");
const cancelGroupBtn = document.getElementById("cancel-group-btn");
const groupFavorite = document.getElementById("group-favorite");
const groupEra = document.getElementById("group-era");
const groupMood = document.getElementById("group-mood");
const groupNextBtn = document.getElementById("group-next-btn");

const loadingSection = document.getElementById("loading-section");
const loadingText = document.getElementById("loading-text");

const resultSection = document.getElementById("result-section");
const pickRankBadge = document.getElementById("pick-rank-badge");
const similarityBadge = document.getElementById("similarity-badge");
const resultTitle = document.getElementById("result-title");
const resultDetails = document.getElementById("result-details");
const resultGenres = document.getElementById("result-genres");
const resultTagline = document.getElementById("result-tagline");
const resultReason = document.getElementById("result-reason");
const watchlistToggleBtn = document.getElementById("watchlist-toggle-btn");
const seenSkipBtn = document.getElementById("seen-skip-btn");
const trailerLink = document.getElementById("trailer-link");
const refineForm = document.getElementById("refine-form");
const refineInput = document.getElementById("refine-input");
const resultSourceNote = document.getElementById("result-source-note");
const nextMovieBtn = document.getElementById("next-movie-btn");
const goAgainBtn = document.getElementById("go-again-btn");

const errorBanner = document.getElementById("error-banner");

// Library modal
const libraryModal = document.getElementById("library-modal");
const closeLibraryBtn = document.getElementById("close-library-btn");
const watchlistListEl = document.getElementById("watchlist-list");
const seenListEl = document.getElementById("seen-list");
const clearWatchlistBtn = document.getElementById("clear-watchlist-btn");
const clearSeenBtn = document.getElementById("clear-seen-btn");

// Settings modal
const settingsModal = document.getElementById("settings-modal");
const closeSettingsBtn = document.getElementById("close-settings-btn");
const settingsForm = document.getElementById("settings-form");
const cfgGeminiKey = document.getElementById("cfg-gemini-key");
const cfgGeminiModel = document.getElementById("cfg-gemini-model");
const cfgSupabaseUrl = document.getElementById("cfg-supabase-url");
const cfgSupabaseKey = document.getElementById("cfg-supabase-key");
const cfgRecommendUrl = document.getElementById("cfg-recommend-url");
const seedBrowserBtn = document.getElementById("seed-browser-btn");
const seedStatus = document.getElementById("seed-status");
const clearSettingsBtn = document.getElementById("clear-settings-btn");

// App state
const state = {
  mode: "solo",
  groupTotal: 2,
  groupRuntime: "",
  groupAnswers: [],
  lastPrompt: "",
  lastFilters: {},
  recommendations: [],
  activeIndex: 0,
  retrievalSource: "",
  modelUsed: "",
  watchlist: loadTitleList(WATCHLIST_KEY),
  seen: loadTitleList(SEEN_KEY)
};

function refreshStatusPills() {
  const { hasGeminiKey, hasBackendProxy, hasSupabase, geminiModel } =
    getConfigStatus();

  if (hasBackendProxy) {
    geminiStatusPill.textContent = "Backend Proxy: Active";
    geminiStatusPill.className = "status-pill ok";
  } else {
    geminiStatusPill.textContent = hasGeminiKey
      ? `Gemini: ${geminiModel}`
      : "Gemini: Needs API Key";
    geminiStatusPill.className = `status-pill ${hasGeminiKey ? "ok" : "warn"}`;
  }

  supabaseStatusPill.textContent = hasSupabase
    ? "Supabase: Connected"
    : "Supabase: Local Catalog";
  supabaseStatusPill.className = `status-pill ${hasSupabase ? "ok" : ""}`;

  openLibraryBtn.textContent = `Watchlist (${state.watchlist.length})`;
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.classList.remove("hidden");
}

function clearError() {
  errorBanner.textContent = "";
  errorBanner.classList.add("hidden");
}

function setActiveView(view) {
  clearError();
  soloForm.classList.add("hidden");
  groupSection.classList.add("hidden");
  loadingSection.classList.add("hidden");
  resultSection.classList.add("hidden");

  const showTabs = view === "solo" || view === "group";
  modeTabsWrap.classList.toggle("hidden", !showTabs);

  if (view === "solo") soloForm.classList.remove("hidden");
  if (view === "group") groupSection.classList.remove("hidden");
  if (view === "loading") loadingSection.classList.remove("hidden");
  if (view === "result") resultSection.classList.remove("hidden");
}

// Wire choice-pill groups to hidden inputs
document.querySelectorAll(".pill-group").forEach((group) => {
  const targetId = group.dataset.target;
  const hiddenInput = document.getElementById(targetId);
  group.addEventListener("click", (e) => {
    const btn = e.target.closest(".choice-pill");
    if (!btn) return;
    group.querySelectorAll(".choice-pill").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    if (hiddenInput) hiddenInput.value = btn.dataset.value || "";
  });
});

function resetPillGroup(targetId) {
  const group = document.querySelector(`.pill-group[data-target="${targetId}"]`);
  const hiddenInput = document.getElementById(targetId);
  if (!group) return;
  const pills = group.querySelectorAll(".choice-pill");
  pills.forEach((p, idx) => p.classList.toggle("active", idx === 0));
  if (hiddenInput && pills[0]) {
    hiddenInput.value = pills[0].dataset.value || "";
  }
}

// Mode tab switching
modeTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const nextMode = tab.dataset.mode;
    state.mode = nextMode;
    modeTabs.forEach((t) => {
      const active = t.dataset.mode === nextMode;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
    setActiveView(nextMode);
  });
});

async function runRecommendationPipeline(userQuery, filters = {}) {
  state.lastPrompt = userQuery;
  state.lastFilters = filters;

  const mergedFilters = {
    ...filters,
    excludedTitles: state.seen
  };

  setActiveView("loading");
  try {
    const result = await recommendMovies({
      userPrompt: userQuery,
      localCatalog,
      filters: mergedFilters,
      onStage: (msg) => {
        loadingText.textContent = msg;
      }
    });

    state.recommendations = result.recommendations;
    state.activeIndex = 0;
    state.retrievalSource = result.source;
    state.modelUsed = result.modelUsed;

    renderRecommendation();
    setActiveView("result");
  } catch (err) {
    setActiveView(state.mode);
    const msg = err?.message || "Something went wrong generating recommendations.";
    showError(msg);
    if (msg.toLowerCase().includes("api key")) {
      openSettingsModal();
    }
  }
}

function renderRecommendation() {
  const rec = state.recommendations[state.activeIndex];
  if (!rec) return;

  const rankLabels = ["#1 Top Pick", "#2 Runner-Up", "#3 Alternate Pick"];
  pickRankBadge.textContent =
    rankLabels[state.activeIndex] || `#${state.activeIndex + 1} Pick`;

  if (typeof rec.similarity === "number") {
    similarityBadge.textContent = `${Math.round(rec.similarity * 100)}% match`;
  } else {
    similarityBadge.textContent = "";
  }

  resultTitle.textContent = rec.title;
  resultDetails.textContent = [
    rec.releaseYear,
    rec.ageRating,
    rec.runtime,
    rec.imdbRating ? `IMDb ${rec.imdbRating}` : ""
  ]
    .filter(Boolean)
    .join("  •  ");

  resultGenres.innerHTML = "";
  (rec.genres || []).forEach((genre) => {
    const tag = document.createElement("span");
    tag.className = "genre-tag";
    tag.textContent = genre;
    resultGenres.appendChild(tag);
  });

  resultTagline.textContent = rec.tagline || "";
  resultReason.textContent = rec.reason;

  const isSaved = state.watchlist.some(
    (t) => t.toLowerCase() === rec.title.toLowerCase()
  );
  watchlistToggleBtn.textContent = isSaved ? "Saved in Watchlist" : "+ Save to Watchlist";
  watchlistToggleBtn.classList.toggle("saved", isSaved);

  const trailerQuery = encodeURIComponent(
    `${rec.title} ${rec.releaseYear || ""} official trailer`.trim()
  );
  trailerLink.href = `https://www.youtube.com/results?search_query=${trailerQuery}`;

  let sourceLabel = "Local Movie Catalog (Gemini Embeddings)";
  if (state.retrievalSource === "supabase") {
    sourceLabel = "Supabase pgvector";
  } else if (state.retrievalSource === "supabase-edge") {
    sourceLabel = "Supabase Edge Function + pgvector";
  }
  resultSourceNote.textContent = `Retrieved from ${sourceLabel} • Generated with ${state.modelUsed}`;

  nextMovieBtn.classList.toggle("hidden", state.recommendations.length <= 1);
  nextMovieBtn.textContent =
    state.activeIndex < state.recommendations.length - 1
      ? "Next Movie"
      : "Back to #1 Pick";
}

// Solo form submit
soloForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fav = soloFavorite.value.trim();
  if (!fav) {
    showError("Tell us a favorite movie and why you liked it.");
    return;
  }

  const eraFilter = soloEra.value || "any";
  const eraLabel =
    eraFilter === "new"
      ? "Something new and recent (2020 or newer)"
      : eraFilter === "classic"
        ? "A classic film (before 2020)"
        : "Any era (new or classic)";
  const maxRuntime = soloRuntime.value ? Number(soloRuntime.value) : null;

  const query = [
    `Favorite movie and why: ${fav}`,
    `Era preference: ${eraLabel}`,
    `Mood preference: ${soloMood.value}`,
    maxRuntime ? `Runtime preference: Under ${maxRuntime} minutes` : "",
    soloExtra.value.trim() ? `Extra notes: ${soloExtra.value.trim()}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  await runRecommendationPipeline(query, {
    eraFilter,
    maxRuntime,
    textQuery: `${fav} ${soloExtra.value.trim()}`.trim()
  });
});

// Group Night flow
function updateGroupStepperUI() {
  const currentNum = state.groupAnswers.length + 1;
  personBadge.textContent = `Person ${currentNum} of ${state.groupTotal}`;
  groupNextBtn.textContent =
    currentNum === state.groupTotal ? "Find Group Movie" : "Next Person";
  groupFavorite.value = "";
  resetPillGroup("group-era");
  resetPillGroup("group-mood");
}

startGroupBtn.addEventListener("click", () => {
  clearError();
  state.groupTotal = Number(groupCountInput.value) || 2;
  state.groupRuntime = groupRuntimeInput.value || "";
  state.groupAnswers = [];
  groupSetup.classList.add("hidden");
  groupPersonForm.classList.remove("hidden");
  updateGroupStepperUI();
});

cancelGroupBtn.addEventListener("click", () => {
  groupPersonForm.classList.add("hidden");
  groupSetup.classList.remove("hidden");
});

groupPersonForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fav = groupFavorite.value.trim();
  if (!fav) {
    showError("Please enter a favorite movie and why.");
    return;
  }

  state.groupAnswers.push({
    person: state.groupAnswers.length + 1,
    favorite: fav,
    era: groupEra.value,
    mood: groupMood.value
  });

  if (state.groupAnswers.length < state.groupTotal) {
    clearError();
    updateGroupStepperUI();
    groupFavorite.focus();
    return;
  }

  const maxRuntime = state.groupRuntime ? Number(state.groupRuntime) : null;
  const eras = new Set(state.groupAnswers.map((a) => a.era));
  const eraFilter = eras.size === 1 ? Array.from(eras)[0] : "any";

  const combined = [
    `Group size: ${state.groupTotal} people`,
    maxRuntime ? `Max runtime: Under ${maxRuntime} minutes` : "",
    ...state.groupAnswers.map(
      (a) =>
        `Person ${a.person}: Favorite="${a.favorite}", Era="${a.era}", Mood="${a.mood}"`
    )
  ]
    .filter(Boolean)
    .join("\n");

  groupPersonForm.classList.add("hidden");
  groupSetup.classList.remove("hidden");
  await runRecommendationPipeline(combined, {
    eraFilter,
    maxRuntime,
    textQuery: state.groupAnswers.map((a) => a.favorite).join(" ")
  });
});

// Watchlist & Already Seen actions on result card
watchlistToggleBtn.addEventListener("click", () => {
  const rec = state.recommendations[state.activeIndex];
  if (!rec) return;
  const idx = state.watchlist.findIndex(
    (t) => t.toLowerCase() === rec.title.toLowerCase()
  );
  if (idx >= 0) {
    state.watchlist.splice(idx, 1);
  } else {
    state.watchlist.unshift(rec.title);
  }
  saveTitleList(WATCHLIST_KEY, state.watchlist);
  refreshStatusPills();
  renderRecommendation();
});

seenSkipBtn.addEventListener("click", async () => {
  const rec = state.recommendations[state.activeIndex];
  if (!rec) return;
  if (!state.seen.some((t) => t.toLowerCase() === rec.title.toLowerCase())) {
    state.seen.unshift(rec.title);
    saveTitleList(SEEN_KEY, state.seen);
  }

  // Remove from current list; if others remain, show next, otherwise re-fetch
  state.recommendations.splice(state.activeIndex, 1);
  if (state.recommendations.length > 0) {
    state.activeIndex = state.activeIndex % state.recommendations.length;
    renderRecommendation();
    return;
  }

  if (state.lastPrompt) {
    await runRecommendationPipeline(state.lastPrompt, state.lastFilters);
  } else {
    setActiveView(state.mode);
  }
});

// Follow-up refinement
refineForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const note = refineInput.value.trim();
  if (!note || !state.lastPrompt) return;
  refineInput.value = "";

  const refinedPrompt = `${state.lastPrompt}\nRefinement request: ${note}`;
  await runRecommendationPipeline(refinedPrompt, {
    ...state.lastFilters,
    textQuery: `${state.lastFilters.textQuery || ""} ${note}`.trim()
  });
});

// Result actions
nextMovieBtn.addEventListener("click", () => {
  if (!state.recommendations.length) return;
  state.activeIndex = (state.activeIndex + 1) % state.recommendations.length;
  renderRecommendation();
});

goAgainBtn.addEventListener("click", () => {
  setActiveView(state.mode);
});

// Library Modal
function renderLibraryModal() {
  watchlistListEl.innerHTML = "";
  if (state.watchlist.length === 0) {
    const li = document.createElement("li");
    li.className = "library-empty";
    li.textContent = "No saved movies yet.";
    watchlistListEl.appendChild(li);
  } else {
    state.watchlist.forEach((title, idx) => {
      const li = document.createElement("li");
      li.className = "library-item";
      const span = document.createElement("span");
      span.textContent = title;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "text-link";
      btn.textContent = "Remove";
      btn.addEventListener("click", () => {
        state.watchlist.splice(idx, 1);
        saveTitleList(WATCHLIST_KEY, state.watchlist);
        refreshStatusPills();
        renderLibraryModal();
        if (!resultSection.classList.contains("hidden")) renderRecommendation();
      });
      li.append(span, btn);
      watchlistListEl.appendChild(li);
    });
  }

  seenListEl.innerHTML = "";
  if (state.seen.length === 0) {
    const li = document.createElement("li");
    li.className = "library-empty";
    li.textContent = "No movies marked as seen.";
    seenListEl.appendChild(li);
  } else {
    state.seen.forEach((title, idx) => {
      const li = document.createElement("li");
      li.className = "library-item";
      const span = document.createElement("span");
      span.textContent = title;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "text-link";
      btn.textContent = "Unmark";
      btn.addEventListener("click", () => {
        state.seen.splice(idx, 1);
        saveTitleList(SEEN_KEY, state.seen);
        renderLibraryModal();
      });
      li.append(span, btn);
      seenListEl.appendChild(li);
    });
  }
}

openLibraryBtn.addEventListener("click", () => {
  renderLibraryModal();
  libraryModal.classList.remove("hidden");
});

closeLibraryBtn.addEventListener("click", () => {
  libraryModal.classList.add("hidden");
});

libraryModal.addEventListener("click", (e) => {
  if (e.target === libraryModal) libraryModal.classList.add("hidden");
});

clearWatchlistBtn.addEventListener("click", () => {
  state.watchlist = [];
  saveTitleList(WATCHLIST_KEY, state.watchlist);
  refreshStatusPills();
  renderLibraryModal();
  if (!resultSection.classList.contains("hidden")) renderRecommendation();
});

clearSeenBtn.addEventListener("click", () => {
  state.seen = [];
  saveTitleList(SEEN_KEY, state.seen);
  renderLibraryModal();
});

// Settings modal
function openSettingsModal() {
  const cfg = getRuntimeConfig();
  cfgGeminiKey.value = cfg.geminiApiKey;
  cfgGeminiModel.value = cfg.geminiModel;
  cfgSupabaseUrl.value = cfg.supabaseUrl;
  cfgSupabaseKey.value = cfg.supabaseApiKey;
  cfgRecommendUrl.value = cfg.recommendApiUrl;
  seedStatus.classList.add("hidden");
  settingsModal.classList.remove("hidden");
}

function closeSettingsModal() {
  settingsModal.classList.add("hidden");
}

openSettingsBtn.addEventListener("click", openSettingsModal);
closeSettingsBtn.addEventListener("click", closeSettingsModal);
settingsModal.addEventListener("click", (e) => {
  if (e.target === settingsModal) closeSettingsModal();
});

settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();
  saveRuntimeConfig({
    geminiApiKey: cfgGeminiKey.value,
    geminiModel: cfgGeminiModel.value,
    supabaseUrl: cfgSupabaseUrl.value,
    supabaseApiKey: cfgSupabaseKey.value,
    recommendApiUrl: cfgRecommendUrl.value
  });
  refreshStatusPills();
  closeSettingsModal();
});

clearSettingsBtn.addEventListener("click", () => {
  clearRuntimeConfig();
  refreshStatusPills();
  openSettingsModal();
});

seedBrowserBtn.addEventListener("click", async () => {
  saveRuntimeConfig({
    geminiApiKey: cfgGeminiKey.value,
    geminiModel: cfgGeminiModel.value,
    supabaseUrl: cfgSupabaseUrl.value,
    supabaseApiKey: cfgSupabaseKey.value,
    recommendApiUrl: cfgRecommendUrl.value
  });
  refreshStatusPills();

  const supabase = getSupabaseClient();
  if (!supabase) {
    seedStatus.textContent = "Enter both Supabase URL and Supabase API Key first.";
    seedStatus.className = "seed-status error";
    return;
  }

  seedBrowserBtn.disabled = true;
  seedStatus.className = "seed-status";
  try {
    const rows = [];
    for (let i = 0; i < localCatalog.length; i++) {
      const movie = localCatalog[i];
      seedStatus.textContent = `Embedding ${i + 1}/${localCatalog.length}: ${movie.title}...`;
      const embedding = await createEmbedding(movie.content, "RETRIEVAL_DOCUMENT");
      rows.push({
        title: movie.title,
        release_year: movie.release_year,
        release_year_int: movie.release_year_int,
        age_rating: movie.age_rating,
        runtime: movie.runtime,
        runtime_minutes: movie.runtime_minutes,
        imdb_rating: movie.imdb_rating,
        genres: movie.genres,
        content: movie.content,
        embedding
      });
    }

    seedStatus.textContent = "Uploading movie vectors to Supabase...";
    const result = await upsertMoviesToSupabase(supabase, rows);
    seedStatus.textContent = result.usedBaseSchema
      ? `Seeded ${result.count} movies (base schema). Re-run supabase/schema.sql to enable hybrid filters.`
      : `Seeded ${result.count} movies into Supabase successfully!`;
  } catch (err) {
    seedStatus.textContent = `Seed failed: ${err.message}. Ensure supabase/schema.sql has been run in your Supabase SQL Editor.`;
    seedStatus.className = "seed-status error";
  } finally {
    seedBrowserBtn.disabled = false;
  }
});

// Initialize
refreshStatusPills();
setActiveView("solo");
