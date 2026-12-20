import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import type { ConnectionOptions } from "node:tls";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  pgPool?: Pool;
};

function getDatabaseCACert(): string | undefined {
  if (process.env.SUPABASE_CA_CERT_BASE64) {
    try {
      return Buffer.from(
        process.env.SUPABASE_CA_CERT_BASE64.trim(),
        "base64"
      ).toString("utf-8");
    } catch {
      console.error("[Database SSL] Failed to decode SUPABASE_CA_CERT_BASE64");
    }
  }

  if (process.env.SUPABASE_CA_CERT) {
    return process.env.SUPABASE_CA_CERT.replace(/\\n/g, "\n");
  }

  return undefined;
}

const getPool = () => {
  if (!globalForPrisma.pgPool) {
    const caCert = getDatabaseCACert();
    
    // Internal Docker network hostnames and loopback targets communicate inside 
    // the isolated bridge network and do not require external TLS validation.
    const isInternalDb =
      process.env.DATABASE_URL?.includes("localhost") ||
      process.env.DATABASE_URL?.includes("127.0.0.1") ||
      process.env.DATABASE_URL?.includes("supabase-supavisor") ||
      process.env.DATABASE_URL?.includes("supabase-db") ||
      process.env.DATABASE_URL?.includes(".internal");

    let sslConfig: boolean | ConnectionOptions | undefined = undefined;

    if (!isInternalDb) {
      if (caCert) {
        sslConfig = { rejectUnauthorized: true, ca: caCert };
      } else {
        // Enforce strict TLS certificate verification when connecting to external/remote databases
        if (
          process.env.NODE_ENV === "production" &&
          process.env.NEXT_PHASE !== "phase-production-build"
        ) {
          throw new Error(
            "[Database SSL] Missing SUPABASE_CA_CERT_BASE64 (or SUPABASE_CA_CERT): " +
              "refusing to start in production with TLS certificate verification " +
              "disabled. Set SUPABASE_CA_CERT_BASE64 to the base64-encoded Supabase " +
              "CA certificate.",
          );
        }
        console.error(
          "[Database SSL] REFUSING TO VERIFY: no SUPABASE_CA_CERT_BASE64 or " +
            "SUPABASE_CA_CERT found, so TLS certificate verification is " +
            "DISABLED for this database connection. Set SUPABASE_CA_CERT_BASE64 " +
            "in the environment to restore verification.",
        );
        sslConfig = { rejectUnauthorized: false };
      }
    }

    // Cap every statement on this pool. Without it, one bad plan or a lock wait
    // keeps a page request open until Cloudflare kills it at 100 s with error
    // 524, and the connection is unavailable to everyone else for that whole
    // time. Failing at 30 s turns a hang into a normal error response.
    // Set DB_STATEMENT_TIMEOUT_MS=0 to opt out (e.g. a deliberately huge
    // maintenance backfill).
    //
    // Passed as a startup-packet parameter, NOT a `SET` issued from a
    // `connect` listener: pg emits `connect` synchronously and immediately
    // hands the same client to the waiting query, so the listener's query ran
    // concurrently with the first real one — triggering pg's
    // "Calling client.query() when the client is already executing a query"
    // deprecation (removed in pg@9). The startup parameter applies before any
    // query and never shares the wire with one.
    //
    // Note: under Supavisor/transaction pooling the parameter applies to the
    // backend the connection maps to; the durable equivalent is
    // `ALTER ROLE <app_role> SET statement_timeout = '30s';` — see
    // docs/launch-ops-runbook.md.
    const statementTimeoutMs = Math.trunc(
      Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? 30_000),
    );
    const statementTimeout =
      Number.isFinite(statementTimeoutMs) && statementTimeoutMs > 0
        ? statementTimeoutMs
        : undefined;

    globalForPrisma.pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      // Uses application pool limit or defaults to 10
      max: Number(process.env.DB_POOL_MAX ?? 10),
      idleTimeoutMillis: 15000,
      // Env-overridable: a local run reaches the database through an SSH
      // tunnel, where 10 s is tight under load. Production keeps the default.
      connectionTimeoutMillis: Number(
        process.env.DB_CONNECT_TIMEOUT_MS ?? 10_000,
      ),
      // Keep the tunneled/NAT'ed TCP connection alive while idle.
      keepAlive: true,
      allowExitOnIdle: true,
      ssl: sslConfig, // Stays undefined for internal Docker traffic
      ...(statementTimeout !== undefined
        ? { statement_timeout: statementTimeout }
        : {}),
    });

    globalForPrisma.pgPool.on("error", (err) => {
      console.error("[pgPool] Unexpected idle client error:", err);
    });
  }

  return globalForPrisma.pgPool;
};

const createPrismaClient = () => {
  const pool = getPool();
  const adapter = new PrismaPg(pool);

  // Only log verbose queries if explicitly requested via environment variable
  const shouldLogQueries = process.env.PRISMA_LOG_QUERIES === "true";

  return new PrismaClient({
    adapter,
    log: shouldLogQueries ? ["query", "error", "warn"] : ["error", "warn"],
  });
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

// Maintain client singleton across warm lambda executions in all environments
globalForPrisma.prisma = prisma;

export default prisma;