// providers/autodev.js — Auto.dev listings API → IQR-filtered market summary.
//
// Auto.dev exposes a nationwide US listings search. We pull a page of listings
// for the requested vehicle, extract prices, strip outliers with an IQR filter,
// and reduce to { low, average, high }.
//
// Docs: https://www.auto.dev/  (Starter tier = 1,000 calls/month, free)

const BASE_URL = "https://api.auto.dev/listings";

// ---- Model-name normalization -------------------------------------------
// Auto.dev is strict about canonical model names: "F-150" matches 100+
// listings but "F150" matches nothing. Users type either form, so we build a
// short list of candidate spellings and try them in order (raw first, so a
// correct query still costs a single API call).

// Known specific cases, keyed by a normalized form (lowercased, no spaces/dashes).
const MODEL_ALIASES = {
  f150: "F-150",
  f250: "F-250",
  f350: "F-350",
  f450: "F-450",
  mache: "Mustang Mach-E", // Auto.dev catalogs it under the full name
  "mustangmache": "Mustang Mach-E",
  cx3: "CX-3",
  cx5: "CX-5",
  cx9: "CX-9",
  cx30: "CX-30",
  cx50: "CX-50",
  cx90: "CX-90",
  mx5: "MX-5",
  model3: "Model 3",
  modely: "Model Y",
  models: "Model S",
  modelx: "Model X",
  crv: "CR-V",
  hrv: "HR-V",
  brv: "BR-V",
  gtr: "GT-R",
  wrx: "WRX",
};

const normKey = (s) => String(s || "").toLowerCase().replace(/[\s-]/g, "");

// Returns an ordered, de-duplicated list of model spellings to try.
export function modelCandidates(model) {
  const raw = String(model || "").trim();
  if (!raw) return [];
  const out = [raw];
  const push = (v) => {
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  };

  // 1. Explicit alias map (covers irregular cases like Mach-E, Model 3, CR-V).
  push(MODEL_ALIASES[normKey(raw)]);

  // 2. General letters+digits split: "F150" -> "F-150" / "F 150"; "CX5" -> "CX-5".
  const m = raw.match(/^([A-Za-z]+)[\s-]?(\d+)([A-Za-z]*)$/);
  if (m) {
    const [, letters, digits, tail] = m;
    push(`${letters}-${digits}${tail}`);
    push(`${letters} ${digits}${tail}`);
    push(`${letters}${digits}${tail}`);
  }

  // 3. Collapse an existing dash/space as a last resort ("F-150" -> "F150").
  push(raw.replace(/[\s-]/g, ""));

  return out;
}
// -------------------------------------------------------------------------

// Interquartile-range outlier filter. Removes prices outside
// [Q1 - 1.5*IQR, Q3 + 1.5*IQR]. Returns the original array if too small.
function iqrFilter(values) {
  const nums = values.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (nums.length < 4) return nums;
  const q = (p) => {
    const idx = (nums.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return nums[lo];
    return nums[lo] + (nums[hi] - nums[lo]) * (idx - lo);
  };
  const q1 = q(0.25);
  const q3 = q(0.75);
  const iqr = q3 - q1;
  const lower = q1 - 1.5 * iqr;
  const upper = q3 + 1.5 * iqr;
  const filtered = nums.filter((n) => n >= lower && n <= upper);
  return filtered.length ? filtered : nums;
}

function summarize(prices) {
  const filtered = iqrFilter(prices);
  if (!filtered.length) return null;
  const low = Math.min(...filtered);
  const high = Math.max(...filtered);
  const average = Math.round(filtered.reduce((a, b) => a + b, 0) / filtered.length);
  return { low: Math.round(low), average, high: Math.round(high), count: filtered.length };
}

// Pull a numeric price out of a listing regardless of field naming.
// Auto.dev nests the price under retailListing.price; older/flat shapes are
// kept as fallbacks so the provider is resilient to response changes.
function extractPrice(listing) {
  const candidates = [
    listing.retailListing?.price,
    listing.retailListing?.priceUnformatted,
    listing.price,
    listing.priceUnformatted,
    listing.price_unformatted,
    listing.retailPrice,
    listing.listPrice,
    listing.dealer_price,
  ];
  for (const c of candidates) {
    if (c == null) continue;
    const n = typeof c === "string" ? Number(c.replace(/[^0-9.]/g, "")) : Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

// Fetch listings for one specific model spelling. Returns a price summary, or
// null when the API responded fine but matched no listings. Throws (with a
// status) only on a real API/network error.
async function fetchSummary({ apiKey, year, make, model, trim, condition }) {
  const params = new URLSearchParams();
  if (year) params.set("vehicle.year", String(year));
  if (make) params.set("vehicle.make", make);
  if (model) params.set("vehicle.model", model);
  if (trim) params.set("vehicle.trim", trim);
  // CPO is the only condition-like filter Auto.dev exposes.
  if (condition === "cpo" || condition === "certified") params.set("retailListing.cpo", "true");

  const url = `${BASE_URL}?${params.toString()}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw Object.assign(new Error(`Auto.dev API ${res.status}: ${body.slice(0, 200)}`), {
      status: res.status === 429 ? 429 : 502,
    });
  }

  const data = await res.json();
  const listings = data.data || data.records || data.listings || data.results || [];
  const prices = listings.map(extractPrice).filter((n) => n != null);
  return summarize(prices); // null when no listings matched
}

export async function getMarket({ year, make, model, trim, condition, mileage }) {
  const apiKey = process.env.AUTO_DEV_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error("AUTO_DEV_API_KEY is not set"), { status: 503 });
  }

  // Try the raw model first (correct queries cost one call), then canonical
  // variants like F150 -> F-150. Trim only narrows; if a trimmed query finds
  // nothing we also retry the same model without a trim.
  const candidates = model ? modelCandidates(model) : [null];

  let summary = null;
  let matchedModel = model;
  for (const cand of candidates) {
    summary = await fetchSummary({ apiKey, year, make, model: cand, trim, condition });
    if (!summary && trim) {
      summary = await fetchSummary({ apiKey, year, make, model: cand, trim: "", condition });
    }
    if (summary) {
      matchedModel = cand;
      break;
    }
  }

  if (!summary) {
    throw Object.assign(new Error("No market data for this vehicle"), { status: 404 });
  }

  const corrected =
    matchedModel && model && matchedModel.toLowerCase() !== String(model).toLowerCase()
      ? ` Matched as "${matchedModel}".`
      : "";

  return {
    low: summary.low,
    average: summary.average,
    high: summary.high,
    currency: "USD",
    asOf: new Date().toISOString(),
    note: `Based on ${summary.count} nationwide listings (IQR-filtered).${corrected}${
      mileage ? ` Mileage ${mileage} not used to narrow set.` : ""
    }`,
    sources: ["auto.dev"],
  };
}
