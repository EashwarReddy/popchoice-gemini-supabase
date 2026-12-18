-- Enable pgvector extension
create extension if not exists vector;

-- Movies table storing metadata, synopsis text, and 768-dim Gemini embeddings
create table if not exists public.movies (
  id bigserial primary key,
  title text not null unique,
  release_year text,
  release_year_int int,
  age_rating text,
  runtime text,
  runtime_minutes int,
  imdb_rating text,
  genres text[] default '{}',
  content text not null,
  embedding vector(768) not null,
  created_at timestamptz default now()
);

-- Upgrade existing installations cleanly
alter table public.movies add column if not exists release_year_int int;
alter table public.movies add column if not exists runtime_minutes int;
alter table public.movies add column if not exists genres text[] default '{}';
alter table public.movies
  add column if not exists fts tsvector
  generated always as (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))
  ) stored;

-- Similarity search index (cosine distance) & full-text index
create index if not exists movies_embedding_idx
  on public.movies
  using hnsw (embedding vector_cosine_ops);

create index if not exists movies_fts_idx
  on public.movies
  using gin (fts);

-- Demo RLS policies so seeding and querying work with Supabase anon/publishable keys.
-- For production with the Edge Function proxy, restrict INSERT/UPDATE to service_role only.
alter table public.movies enable row level security;

drop policy if exists "Allow public read movies" on public.movies;
create policy "Allow public read movies"
  on public.movies
  for select
  using (true);

drop policy if exists "Allow public insert movies" on public.movies;
create policy "Allow public insert movies"
  on public.movies
  for insert
  with check (true);

drop policy if exists "Allow public update movies" on public.movies;
create policy "Allow public update movies"
  on public.movies
  for update
  using (true)
  with check (true);

-- Drop previous 3-arg signature if upgrading
drop function if exists public.match_movies(vector(768), float, int);
drop function if exists public.match_movies(vector(768), float, int, text, int, text[], text);

-- Hybrid vector + metadata + full-text search RPC used by PopChoice
create or replace function public.match_movies (
  query_embedding vector(768),
  match_threshold float default 0.2,
  match_count int default 8,
  era_filter text default 'any',
  max_runtime int default null,
  excluded_titles text[] default '{}',
  text_query text default ''
)
returns table (
  id bigint,
  title text,
  release_year text,
  release_year_int int,
  age_rating text,
  runtime text,
  runtime_minutes int,
  imdb_rating text,
  genres text[],
  content text,
  similarity float
)
language sql stable
as $$
  with params as (
    select
      case
        when nullif(trim(text_query), '') is not null
        then websearch_to_tsquery('english', trim(text_query))
        else null::tsquery
      end as tsq
  )
  select
    movies.id,
    movies.title,
    movies.release_year,
    movies.release_year_int,
    movies.age_rating,
    movies.runtime,
    movies.runtime_minutes,
    movies.imdb_rating,
    movies.genres,
    movies.content,
    (
      (1 - (movies.embedding <=> query_embedding)) +
      case
        when params.tsq is not null and movies.fts @@ params.tsq
        then least(0.15, ts_rank_cd(movies.fts, params.tsq) * 0.15)
        else 0
      end
    ) as similarity
  from public.movies, params
  where (1 - (movies.embedding <=> query_embedding)) > match_threshold
    and (
      era_filter = 'any'
      or (era_filter = 'new' and coalesce(movies.release_year_int, 0) >= 2020)
      or (era_filter = 'classic' and coalesce(movies.release_year_int, 9999) < 2020)
    )
    and (
      max_runtime is null
      or movies.runtime_minutes is null
      or movies.runtime_minutes <= max_runtime
    )
    and not (
      lower(movies.title) = any(
        select lower(t) from unnest(coalesce(excluded_titles, '{}')) as t
      )
    )
  order by similarity desc
  limit match_count;
$$;

-- Explicit table, sequence, and function privileges for Supabase API roles
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update on table public.movies to anon, authenticated, service_role;
grant usage, select on sequence public.movies_id_seq to anon, authenticated, service_role;
grant execute on function public.match_movies(vector(768), float, int, text, int, text[], text) to anon, authenticated, service_role;

-- Refresh PostgREST schema cache so new columns & RPC signature are available immediately
notify pgrst, 'reload schema';
