import dns from "node:dns";
import dnsPromises from "node:dns/promises";

/**
 * Local dev/CI hosts can have a broken IPv6 DNS path where AAAA lookups hang
 * for the full resolver timeout even though IPv4 works instantly. Node's
 * Happy Eyeballs then stalls every outbound fetch on the AAAA query. Forcing
 * the default lookup family to IPv4 avoids that without touching system DNS.
 *
 * Enabled by default in development, or explicitly with SYNTH_FORCE_IPV4=1;
 * set SYNTH_FORCE_IPV4=0 to disable.
 */
let installed = false;

export function installIpv4Dns(): void {
  if (installed) return;
  const enabled =
    process.env.SYNTH_FORCE_IPV4 === "1" ||
    (process.env.NODE_ENV === "development" && process.env.SYNTH_FORCE_IPV4 !== "0");
  if (!enabled) return;
  installed = true;

  const originalLookup = dns.lookup.bind(dns) as (...args: unknown[]) => void;
  (dns as unknown as { lookup: (...args: unknown[]) => void }).lookup = (
    hostname: unknown,
    optionsOrCallback: unknown,
    maybeCallback?: unknown,
  ) => {
    if (typeof optionsOrCallback === "function") {
      return originalLookup(hostname, { family: 4 }, optionsOrCallback);
    }
    const options =
      typeof optionsOrCallback === "number"
        ? { family: optionsOrCallback }
        : optionsOrCallback && typeof optionsOrCallback === "object"
          ? { ...(optionsOrCallback as Record<string, unknown>) }
          : {};
    if (!options.family) options.family = 4;
    return originalLookup(hostname, options, maybeCallback);
  };

  const originalPromiseLookup = dnsPromises.lookup.bind(dnsPromises) as (
    hostname: string,
    options?: unknown,
  ) => Promise<unknown>;
  (dnsPromises as unknown as { lookup: (hostname: string, options?: unknown) => Promise<unknown> }).lookup = (
    hostname: string,
    options?: unknown,
  ) => {
    const normalized =
      typeof options === "number"
        ? { family: options }
        : options && typeof options === "object"
          ? { ...(options as Record<string, unknown>) }
          : {};
    if (!normalized.family) normalized.family = 4;
    return originalPromiseLookup(hostname, normalized);
  };
}
