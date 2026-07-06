import { Redis } from "@upstash/redis";

let client = null;

// Vercel's Upstash integration can expose the credentials under two
// different naming conventions depending on how the database was created:
//   - UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (classic Upstash integration)
//   - KV_REST_API_URL / KV_REST_API_TOKEN (Vercel Marketplace "Upstash for Redis")
// Support both so the app works regardless of which flow was used.
export function getRedis() {
  if (!client) {
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

    if (!url || !token) {
      throw new Error(
        "Redis is not configured: set UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN " +
          "or KV_REST_API_URL/KV_REST_API_TOKEN in the project's environment variables.",
      );
    }

    client = new Redis({ url, token });
  }

  return client;
}
