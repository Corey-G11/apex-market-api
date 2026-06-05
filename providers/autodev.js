// providers/autodev.js — Auto.dev listings API → IQR-filtered market summary.
//
// Auto.dev exposes a nationwide US listings search. We pull a page of listings
// for the requested vehicle, extract prices, strip outliers with an IQR filter,
// and reduce to { low, average, high }.
//
// Docs: https://www.auto.dev/  (Starter tier = 1,000 calls/month, free)

const BASE_URL = "https://api.auto.dev/listings";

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

export async function getMarket({ year, make, model, trim, condition, mileage }) {
  const apiKey = process.env.AUTO_DEV_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error("AUTO_DEV_API_KEY is not set"), { status: 503 });
  }

  // Auto.dev uses dotted field paths. Year accepts a single value or a
  // dash range (e.g. "2018-2024"); a single year is an inclusive 1-element range.
  const params = new URLSearchParams();
  if (year) params.set("vehicle.year", String(year));
  if (make) params.set("vehicle.make", make);
  if (model) params.set("vehicle.model", model);
  if (trim) params.set("vehicle.trim", trim);
  // CPO is the only condition-like filter Auto.dev exposes.
  if (condition === "cpo" || condition === "certified") params.set("retailListing.cpo", "true");

  const url = `${BASE_URL}?${params.toString()}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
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

  const summary = summarize(prices);
  if (!summary) {
    throw Object.assign(new Error("No listings found for that vehicle"), { status: 404 });
  }

  return {
    low: summary.low,
    average: summary.average,
    high: summary.high,
    currency: "USD",
    asOf: new Date().toISOString(),
    note: `Based on ${summary.count} nationwide listings (IQR-filtered)${
      mileage ? `; mileage ${mileage} not used to narrow set` : ""
    }.`,
    sources: ["auto.dev"],
  };
}
