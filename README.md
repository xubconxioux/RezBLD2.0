# Resume Builder

AI-powered resume builder with voice input, version control, timeline visualization, and CV export.

## Development

```bash
# 1. Install dependencies
npm install

# 2a. Run WITHOUT AI features (pure Vite hot-reload, no proxy)
npm run dev

# 2b. Run WITH AI features locally (runs the api/ serverless functions)
npm install -g vercel
cp .env.local.example .env.local   # fill in your ANTHROPIC_API_KEY
vercel dev
```

> **Note:** `npm run dev` renders the full app but AI buttons (AI Bullets,
> AI Summary, Voice commands) will return 404 because `/api/claude` isn't
> running. Use `vercel dev` locally for a complete experience.

## Build

```bash
npm run build    # outputs to dist/
npm run preview  # preview the production build locally
```

---

## How to deploy on Vercel

### Step 1 — Add your Anthropic API key

```bash
vercel env add ANTHROPIC_API_KEY
# Paste sk-ant-... when prompted. Select: Production, Preview, Development.
```

Or in the **Vercel Dashboard**: Project → Settings → Environment Variables.

### Step 2 — Deploy

**CLI:**
```bash
npm install -g vercel
vercel login
vercel --prod
```

**GitHub integration:**
1. Push this repo to GitHub.
2. Import at https://vercel.com/new.
3. Add `ANTHROPIC_API_KEY` environment variable.
4. Deploy.

### How the proxy works

```
Browser → /api/claude → Vercel Edge Function (api/claude.js)
                              ↓  injects x-api-key from env var
                         api.anthropic.com/v1/messages
```

Your API key never reaches the browser.

---

## Project structure

```
resume-builder-vite/
├── api/
│   └── claude.js          # Vercel Edge Function — Anthropic proxy
├── public/
│   └── favicon.svg
├── src/
│   ├── App.jsx            # Full application (~3,800 lines)
│   └── main.jsx           # React root mount
├── .env.local.example
├── .gitignore
├── index.html
├── package.json
├── vercel.json
└── vite.config.js
```

---

## Remaining limitations

| # | Issue | Status |
|---|-------|--------|
| 1 | **Speech Recognition** is Chrome/Edge only | App detects this and falls back to typed input on other browsers |
| 2 | **Data is localStorage only** | Export/Import buttons added — users can back up to a `.json` file |
| 3 | **Large single bundle** (~300 KB gz) | Acceptable for a tool app; split with `React.lazy` if load time matters |
| 4 | **No rate limiting on `/api/claude`** | Add Vercel KV / Upstash Redis for IP-based rate limiting before public launch |
| 5 | **No authentication** | Anyone with the URL uses your API quota — add Vercel password protection or Clerk for accounts |
