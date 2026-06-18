// providers/marketcheck.js — MarketCheck active-search stats=price → market summary.
//
// MarketCheck covers every US/CA dealer with a daily refresh. Instead of paging
// through listings we ask for the price aggregate (stats=price), which returns
// min / mean / max / percentiles computed server-side.
//
// Docs: https://www.marketcheck.com/apis  (paid)

const BASE_URL = "https://mc-api.marketcheck.com/v2/search/car/active";

export async function getMarket({ year, make, model, trim, condition, mileage }) {
  const apiKey = process.env.MARKETCHECK_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error("MARKETCHECK_API_KEY is not set"), { status: 503 });
  }

  const params = new URLSearchParams();
  params.set("api_key", apiKey);
  params.set("stats", "price");
  params.set("rows", "0"); // we only want the aggregate, not the rows
  params.set("country", "US");
  if (year) params.set("year", String(year));
  if (make) params.set("make", make);
  if (model) params.set("model", model);
  if (trim) params.set("trim", trim);
  if (condition === "new" || condition === "used") params.set("car_type", condition);

  const url = `${BASE_URL}?${params.toString()}`;

  const res = await fetch(url, { headers: { Accept: "application/json" } });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw Object.assign(new Error(`MarketCheck API ${res.status}: ${body.slice(0, 200)}`), {
      status: res.status === 429 ? 429 : 502,
    });
  }

  const data = await res.json();
  const priceStats = data?.stats?.price;
  if (!priceStats || priceStats.min == null) {
    throw Object.assign(new Error("No price stats found for that vehicle"), { status: 404 });
  }

  const low = Math.round(priceStats.min);
  const high = Math.round(priceStats.max);
  // Prefer mean; fall back to median if mean is absent.
  const average = Math.round(priceStats.mean ?? priceStats.median ?? (low + high) / 2);
  const count = data?.num_found ?? priceStats.count ?? null;

  return {
    low,
    average,
    high,
    currency: "USD",
    asOf: new Date().toISOString(),
    note: `Based on the MarketCheck price aggregate${count != null ? ` across ${count} listings` : ""}${
      mileage ? `; mileage ${mileage} not used to narrow set` : ""
    }.`,
    sources: ["marketcheck.com"],
  };
}
