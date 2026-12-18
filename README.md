# PopChoice — AI Movie Recommender (Gemini + Supabase)

PopChoice is an AI-powered movie recommendation app built with **Vite**, **Google Gemini API (`@google/genai`)**, and **Supabase (`pgvector`)**.

## Features

- **Solo Pick & Group Night Modes**: Recommend a movie for one person or combine preferences from 2–4 friends.
- **34-Movie Catalog Spanning 1972–2023**: Combines `movies.txt` and `content.js` (including 2022–2023 releases and classic films) via `moviesCatalog.js` with structured year, runtime, and genre metadata.
- **Hybrid Vector + Metadata + Full-Text Search**: Embeds viewer preferences with `gemini-embedding-001` (768 dimensions) and queries Supabase `match_movies` RPC with era filtering (`New (2020+)` / `Classic (Pre-2020)`), runtime limits, excluded seen titles, and Postgres `tsvector` full-text boost.
- **Automatic Gemini Model Fallback**: Uses `gemini-3.8-flash` and automatically falls back across `gemini-3.6-flash`, `gemini-3.5-flash`, `gemini-3.5-flash-lite`, and `gemini-2.5-flash` on `503`/`429`/`404` errors.
- **Watchlist, Seen Tracking & Follow-Up Refinement**: Save picks to a Watchlist, skip movies you've already seen (excluded from future picks), open trailer links, or refine recommendations conversationally.
- **Optional Production Backend Proxy**: Includes a Supabase Edge Function (`supabase/functions/recommend/index.ts`) to keep `GEMINI_API_KEY` server-side in production.

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` and fill in your keys:

   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3.8-flash
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_API_KEY=your_supabase_anon_or_publishable_key_here
   ```

3. **Set up / upgrade Supabase `pgvector` schema**

   Run `supabase/schema.sql` in your Supabase project's **SQL Editor**.

4. **Seed the movie embeddings into Supabase**

   ```bash
   npm run seed
   ```

   *(Or use **API Setup → Seed Movies to Supabase** inside the web app.)*

5. **Run tests & start the app**

   ```bash
   npm test
   npm start
   ```

## Optional: Keeping `GEMINI_API_KEY` Server-Side (Production)

To avoid exposing `GEMINI_API_KEY` in client builds:

1. Deploy `supabase/functions/recommend/index.ts` via Supabase CLI (`supabase functions deploy recommend`).
2. Set Edge Function secrets (`GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
3. Set `RECOMMEND_API_URL=https://your-project-ref.supabase.co/functions/v1/recommend` in `.env` (or in **API Setup**).
