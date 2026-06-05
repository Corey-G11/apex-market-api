// server.js — AutoAPEX market pricing backend.
// Holds API keys server-side, fetches nationwide US listings, returns a
// market summary { low, average, high, currency, asOf, note, sources }.

import "dotenv/config";
import express from "express";
import cors from "cors";

import { getProvider } from "./providers/index.js";
import { cacheGet, cacheSet, cacheKind, initCache } from "./cache.js";

const PORT = process.env.PORT || 8787;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "*";
const CACHE_TTL_MIN = Number(process.env.CACHE_TTL_MIN || 360);
const CACHE_TTL_SEC = Math.max(0, Math.round(CACHE_TTL_MIN * 60));

const app = express();
app.disable("x-powered-by");
app.use(
  cors({
    origin: ALLOWED_ORIGIN === "*" ? true : ALLOWED_ORIGIN.split(",").map((s) => s.trim()),
  })
);

// Build a stable cache key from the normalized query.
function cacheKeyFor(q) {
  const parts = [q.year, q.make, q.model, q.trim, q.condition, q.mileage]
    .map((v) => (v == null ? "" : String(v).trim().toLowerCase()))
    .join("|");
  return `market:${process.env.DATA_PROVIDER || "autodev"}:${parts}`;
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, cache: cacheKind(), provider: process.env.DATA_PROVIDER || "autodev" });
});

app.get("/api/market", async (req, res) => {
  const { year, make, model, trim, condition, mileage } = req.query;

  if (!make && !model && !year) {
    return res
      .status(400)
      .json({ error: "Provide at least one of: year, make, model." });
  }

  const query = { year, make, model, trim, condition, mileage };
  const key = cacheKeyFor(query);

  // Cache hit?
  const cached = await cacheGet(key);
  if (cached) {
    return res.json({ ...cached, cached: true });
  }

  try {
    const provider = getProvider();
    const summary = await provider.getMarket(query);
    await cacheSet(key, summary, CACHE_TTL_SEC);
    res.json({ ...summary, cached: false });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("[market] error:", err.message);
    res.status(status).json({ error: err.message });
  }
});

// 404 fallback
app.use((_req, res) => res.status(404).json({ error: "Not found" }));

// Warm the cache backend, then listen.
initCache().finally(() => {
  app.listen(PORT, () => {
    console.log(`apex-market-api listening on :${PORT}`);
    console.log(`  provider=${process.env.DATA_PROVIDER || "autodev"} cacheTTL=${CACHE_TTL_MIN}min`);
  });
});

export default app;
