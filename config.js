import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const FALLBACK_GEMINI_MODELS = [
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash"
];
export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;

const STORAGE_KEY = "popchoice_runtime_config_v1";

function readEnv(key) {
  if (typeof import.meta !== "undefined" && import.meta.env) {
    if (import.meta.env[key]) return import.meta.env[key];
    if (import.meta.env[`VITE_${key}`]) return import.meta.env[`VITE_${key}`];
  }
  if (typeof process !== "undefined" && process.env) {
    if (process.env[key]) return process.env[key];
    if (process.env[`VITE_${key}`]) return process.env[`VITE_${key}`];
  }
  return "";
}

function readRuntimeStorage() {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getRuntimeConfig() {
  const stored = readRuntimeStorage();
  const geminiApiKey = (
    stored.geminiApiKey ||
    readEnv("GEMINI_API_KEY") ||
    ""
  ).trim();
  const geminiModel = (
    stored.geminiModel ||
    readEnv("GEMINI_MODEL") ||
    DEFAULT_GEMINI_MODEL
  ).trim();
  const supabaseUrl = (
    stored.supabaseUrl ||
    readEnv("SUPABASE_URL") ||
    ""
  ).trim();
  const supabaseApiKey = (
    stored.supabaseApiKey ||
    readEnv("SUPABASE_API_KEY") ||
    readEnv("SUPABASE_ANON_KEY") ||
    ""
  ).trim();
  const recommendApiUrl = (
    stored.recommendApiUrl ||
    readEnv("RECOMMEND_API_URL") ||
    ""
  ).trim();

  return {
    geminiApiKey,
    geminiModel,
    supabaseUrl,
    supabaseApiKey,
    recommendApiUrl
  };
}

export function saveRuntimeConfig(values) {
  if (typeof window === "undefined" || !window.localStorage) return;
  const next = {
    geminiApiKey: (values.geminiApiKey || "").trim(),
    geminiModel: (values.geminiModel || DEFAULT_GEMINI_MODEL).trim(),
    supabaseUrl: (values.supabaseUrl || "").trim(),
    supabaseApiKey: (values.supabaseApiKey || "").trim(),
    recommendApiUrl: (values.recommendApiUrl || "").trim()
  };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export function clearRuntimeConfig() {
  if (typeof window === "undefined" || !window.localStorage) return;
  window.localStorage.removeItem(STORAGE_KEY);
}

export function getConfigStatus() {
  const cfg = getRuntimeConfig();
  return {
    hasGeminiKey: Boolean(cfg.geminiApiKey && !cfg.geminiApiKey.includes("your_gemini_api_key")),
    hasBackendProxy: Boolean(cfg.recommendApiUrl),
    hasSupabase: Boolean(
      cfg.supabaseUrl &&
        cfg.supabaseApiKey &&
        !cfg.supabaseUrl.includes("your-project-ref") &&
        !cfg.supabaseApiKey.includes("your_supabase")
    ),
    geminiModel: cfg.geminiModel
  };
}

export function getGeminiClient() {
  const { geminiApiKey } = getRuntimeConfig();
  if (!geminiApiKey || geminiApiKey.includes("your_gemini_api_key")) {
    throw new Error(
      "Missing Gemini API key. Add GEMINI_API_KEY to your .env file or configure it in Settings."
    );
  }
  return new GoogleGenAI({ apiKey: geminiApiKey });
}

export function getSupabaseClient() {
  const { supabaseUrl, supabaseApiKey } = getRuntimeConfig();
  if (
    !supabaseUrl ||
    !supabaseApiKey ||
    supabaseUrl.includes("your-project-ref") ||
    supabaseApiKey.includes("your_supabase")
  ) {
    return null;
  }
  return createClient(supabaseUrl, supabaseApiKey);
}
