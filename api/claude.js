/**
 * api/claude.js — Vercel serverless proxy for the Anthropic API.
 *
 * Why this exists:
 *   Calling api.anthropic.com directly from the browser exposes your API key
 *   in the client bundle. This function runs on Vercel's edge/serverless
 *   infrastructure, injects the key from an environment variable, and forwards
 *   the request. The browser never sees the key.
 *
 * Setup:
 *   1. Add ANTHROPIC_API_KEY to your Vercel project environment variables:
 *      vercel env add ANTHROPIC_API_KEY
 *      (or set it in the Vercel dashboard under Project → Settings → Environment Variables)
 *
 *   2. Deploy. The app's fetch("/api/claude") calls will route here automatically.
 *
 *   3. For local dev:
 *      Create a .env.local file in the project root:
 *        ANTHROPIC_API_KEY=sk-ant-...
 *      Then run: vercel dev  (not npm run dev — vercel dev emulates the serverless functions)
 *
 * Rate limiting / abuse prevention:
 *   For a production app you should add rate limiting here. A simple approach:
 *   track requests per IP in an edge KV store (Vercel KV / Upstash Redis).
 *   This proxy intentionally keeps it minimal.
 */

export const config = {
  runtime: "edge", // Use the Edge runtime for lowest latency
};

const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";
const ALLOWED_MODELS = [
  "claude-opus-4-6",
  "claude-sonnet-4-6",
  "claude-haiku-4-5-20251001",
  // Legacy model IDs the app may still reference:
  "claude-sonnet-4-20250514",
];

export default async function handler(req) {
  // Only allow POST
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Verify we have an API key configured
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("ANTHROPIC_API_KEY environment variable is not set");
    return new Response(
      JSON.stringify({ error: "Server configuration error: API key not configured." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Guard: only forward to allowed models (prevents proxy abuse)
  if (body.model && !ALLOWED_MODELS.includes(body.model)) {
    return new Response(
      JSON.stringify({ error: `Model "${body.model}" is not permitted via this proxy.` }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // Guard: cap max_tokens to something reasonable
  if (body.max_tokens && body.max_tokens > 4096) {
    body.max_tokens = 4096;
  }

  try {
    const upstream = await fetch(ANTHROPIC_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": apiKey,
      },
      body: JSON.stringify(body),
    });

    const data = await upstream.json();

    return new Response(JSON.stringify(data), {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json",
        // Prevent the response from being cached
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Upstream Anthropic request failed:", err);
    return new Response(
      JSON.stringify({ error: "Upstream API request failed. Please try again." }),
      { status: 502, headers: { "Content-Type": "application/json" } }
    );
  }
}
