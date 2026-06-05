// providers/index.js — selects the active provider from the DATA_PROVIDER env var.

import * as autodev from "./autodev.js";
import * as marketcheck from "./marketcheck.js";

const PROVIDERS = {
  autodev,
  marketcheck,
};

export function getProvider() {
  const name = (process.env.DATA_PROVIDER || "autodev").toLowerCase();
  const provider = PROVIDERS[name];
  if (!provider) {
    throw new Error(
      `Unknown DATA_PROVIDER "${name}". Valid options: ${Object.keys(PROVIDERS).join(", ")}`
    );
  }
  return { name, getMarket: provider.getMarket };
}
