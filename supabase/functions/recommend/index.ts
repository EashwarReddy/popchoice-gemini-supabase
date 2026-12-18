// Optional Supabase Edge Function to keep GEMINI_API_KEY strictly server-side.
// Deploy with: supabase functions deploy recommend
// Set secrets:  supabase secrets set GEMINI_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...

import { GoogleGenAI } from "npm:@google/genai@1.0.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!geminiKey || !supabaseUrl || !serviceKey) {
      return new Response(
        JSON.stringify({ error: "Server secrets GEMINI_API_KEY / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { userPrompt, filters = {} } = await req.json();
    if (!userPrompt) {
      return new Response(
        JSON.stringify({ error: "userPrompt is required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const supabase = createClient(supabaseUrl, serviceKey);

    const embRes = await ai.models.embedContent({
      model: "gemini-embedding-001",
      contents: userPrompt,
      config: { outputDimensionality: 768, taskType: "RETRIEVAL_QUERY" }
    });
    const rawVec = embRes?.embeddings?.[0]?.values || [];
    const norm = Math.sqrt(rawVec.reduce((acc, v) => acc + v * v, 0)) || 1;
    const queryEmbedding = rawVec.map((v) => v / norm);

    const { data: matches, error } = await supabase.rpc("match_movies", {
      query_embedding: queryEmbedding,
      match_threshold: 0.15,
      match_count: 6,
      era_filter: filters.eraFilter || "any",
      max_runtime: filters.maxRuntime || null,
      excluded_titles: filters.excludedTitles || [],
      text_query: filters.textQuery || userPrompt
    });

    if (error) throw new Error(error.message);

    const contextBlock = (matches || [])
      .map(
        (m: Record<string, unknown>, idx: number) =>
          `[${idx + 1}] Title: ${m.title} (${m.release_year || "N/A"})\nDescription: ${m.content}`
      )
      .join("\n\n");

    const genRes = await ai.models.generateContent({
      model: Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash",
      contents: `Viewer Preferences:\n${userPrompt}\n\nCandidate Movies:\n${contextBlock}`,
      config: {
        systemInstruction:
          'Recommend up to 3 movies ONLY from the candidate list. Return JSON: {"recommendations":[{"title":"","releaseYear":"","tagline":"","reason":""}]}',
        responseMimeType: "application/json",
        temperature: 0.65
      }
    });

    const parsed = JSON.parse(genRes.text || "{}");
    return new Response(
      JSON.stringify({
        source: "supabase-edge",
        modelUsed: Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash",
        matches: matches || [],
        recommendations: parsed.recommendations || []
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
