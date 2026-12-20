import {
  Redis,
  type Requester,
  type UpstashRequest,
  type UpstashResponse,
} from "@upstash/redis";
import { Agent, request as httpsRequest } from "node:https";

const globalForRedis = globalThis as unknown as {
  upstashRedis?: Redis | null;
};

/** Reused across requests so the transport keeps connections warm. */
const httpsAgent = new Agent({ keepAlive: true, maxSockets: 32 });

/**
 * Upstash REST transport built on `node:https` instead of the global `fetch`.
 *
 * Some networks (observed on a laptop after resume: 4 of 10 `fetch` calls to
 * the Upstash host timed out while `node:https`/`net` reached the same host
 * every time) make undici's connection attempts hang. The Upstash node client
 * always uses the global `fetch`, so the only way to route around it is to
 * supply a `Requester`. Opt-in via `UPSTASH_HTTPS_TRANSPORT=1`; the default
 * stays `Redis.fromEnv()`.
 */
function createHttpsRequester(baseUrl: string, token: string): Requester {
  const origin = new URL(baseUrl);

  return {
    request: <TResult>(
      req: UpstashRequest,
    ): Promise<UpstashResponse<TResult>> =>
      new Promise((resolve, reject) => {
        const body =
          req.body === undefined ? undefined : JSON.stringify(req.body);
        const request = httpsRequest(
          {
            hostname: origin.hostname,
            port: origin.port || undefined,
            path: `/${(req.path ?? []).join("/")}`,
            method: "POST",
            agent: httpsAgent,
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${token}`,
              ...(body === undefined
                ? {}
                : { "content-length": Buffer.byteLength(body) }),
              ...(req.headers ?? {}),
            },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on("data", (chunk: Buffer) => chunks.push(chunk));
            response.on("error", reject);
            response.on("end", () => {
              const text = Buffer.concat(chunks).toString("utf8");
              let payload: UpstashResponse<TResult>;
              try {
                payload = JSON.parse(text) as UpstashResponse<TResult>;
              } catch {
                reject(
                  new Error(
                    `Upstash returned non-JSON (HTTP ${response.statusCode})`,
                  ),
                );
                return;
              }
              if ((response.statusCode ?? 0) >= 400 || payload.error) {
                reject(
                  new Error(
                    payload.error ??
                      `Upstash request failed (HTTP ${response.statusCode})`,
                  ),
                );
                return;
              }
              resolve(payload);
            });
          },
        );
        request.setTimeout(10_000, () =>
          request.destroy(new Error("Upstash request timed out")),
        );
        request.on("error", reject);
        if (body !== undefined) request.write(body);
        request.end();
      }),
  };
}

/**
 * Shared lazy Upstash Redis singleton so modules reuse one client instance
 * instead of each calling `Redis.fromEnv()` independently. Returns `null` when
 * Redis env vars are absent so callers can degrade gracefully.
 */
export function getRedisClient(): Redis | null {
  if (globalForRedis.upstashRedis) {
    return globalForRedis.upstashRedis;
  }

  try {
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    const client =
      process.env.UPSTASH_HTTPS_TRANSPORT === "1" && url && token
        ? new Redis(createHttpsRequester(url, token))
        : Redis.fromEnv();
    globalForRedis.upstashRedis = client;
    return client;
  } catch {
    return null;
  }
}
