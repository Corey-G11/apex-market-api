# apex-market-api

The AutoAPEX backend. Holds API keys server-side, fetches nationwide US car
listings, and returns a market summary:

```json
{ "low": 0, "average": 0, "high": 0, "currency": "USD", "asOf": "...", "note": "...", "sources": ["..."], "cached": false }
```

## Endpoint

```
GET /api/market?year=&make=&model=&trim=&condition=&mileage=
GET /health
```

At least one of `year`, `make`, `model` is required.

## Files

| File | Purpose |
|------|---------|
| `server.js` | Express app, `/api/market` + `/health`, TTL cache, CORS |
| `cache.js` | Redis when `REDIS_URL` is set, in-memory fallback |
| `providers/index.js` | Picks the provider from `DATA_PROVIDER` |
| `providers/autodev.js` | Auto.dev listings → IQR-filtered summary |
| `providers/marketcheck.js` | MarketCheck `stats=price` → summary |

## Environment

```
DATA_PROVIDER=autodev      # "autodev" (default) or "marketcheck"
AUTO_DEV_API_KEY=          # free at auto.dev — 1,000 calls/month
MARKETCHECK_API_KEY=       # paid, every US/CA dealer, daily refresh
REDIS_URL=                 # optional — persistent cache
ALLOWED_ORIGIN=*           # set to frontend URL(s) in production
CACHE_TTL_MIN=360          # cache TTL in minutes
PORT=8787
```

## Run locally

```bash
npm install
cp .env.example .env   # fill in AUTO_DEV_API_KEY
npm run dev            # node --watch
# → http://localhost:8787/health
```

## Deploy

- **Render:** `render.yaml` blueprint — New → Blueprint → connect this repo →
  enter `AUTO_DEV_API_KEY` → deploy. Free web service (sleeps after 15 min idle).
- **CI/CD:** `.github/workflows/deploy.yml` runs install + syntax check + boot/health
  on every push; on `main` it fires the Render deploy hook if
  `RENDER_DEPLOY_HOOK_URL` is set as a repo secret.
- **Railway / Docker:** `railway.json`, `Dockerfile`, and `Procfile` are included.

## Switch provider

```
DATA_PROVIDER=autodev      # default — free tier
DATA_PROVIDER=marketcheck  # every dealer, daily, uses stats=price aggregate
```
