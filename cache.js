// cache.js — Redis when REDIS_URL is set, in-memory Map fallback otherwise.
// Exposes a tiny async interface: get(key), set(key, value, ttlSeconds).

let backend = null;

function createMemoryBackend() {
  const store = new Map(); // key -> { value, expiresAt }
  return {
    kind: "memory",
    async get(key) {
      const hit = store.get(key);
      if (!hit) return null;
      if (hit.expiresAt && hit.expiresAt < Date.now()) {
        store.delete(key);
        return null;
      }
      return hit.value;
    },
    async set(key, value, ttlSeconds) {
      const expiresAt = ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0;
      store.set(key, { value, expiresAt });
    },
  };
}

async function createRedisBackend(url) {
  // Lazy-import so the package is only needed when REDIS_URL is configured.
  const { default: Redis } = await import("ioredis");
  const client = new Redis(url, {
    lazyConnect: false,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: true,
  });
  client.on("error", (err) => {
    console.error("[cache] redis error:", err.message);
  });
  return {
    kind: "redis",
    client,
    async get(key) {
      const raw = await client.get(key);
      return raw == null ? null : JSON.parse(raw);
    },
    async set(key, value, ttlSeconds) {
      const raw = JSON.stringify(value);
      if (ttlSeconds) {
        await client.set(key, raw, "EX", ttlSeconds);
      } else {
        await client.set(key, raw);
      }
    },
  };
}

// Initialize the chosen backend once. Falls back to memory if Redis fails.
export async function initCache() {
  if (backend) return backend;
  const url = process.env.REDIS_URL;
  if (url) {
    try {
      backend = await createRedisBackend(url);
      console.log("[cache] using Redis");
      return backend;
    } catch (err) {
      console.error("[cache] Redis init failed, falling back to memory:", err.message);
    }
  }
  backend = createMemoryBackend();
  console.log("[cache] using in-memory store");
  return backend;
}

export async function cacheGet(key) {
  const b = await initCache();
  try {
    return await b.get(key);
  } catch (err) {
    console.error("[cache] get failed:", err.message);
    return null;
  }
}

export async function cacheSet(key, value, ttlSeconds) {
  const b = await initCache();
  try {
    await b.set(key, value, ttlSeconds);
  } catch (err) {
    console.error("[cache] set failed:", err.message);
  }
}

export function cacheKind() {
  return backend ? backend.kind : "uninitialized";
}
