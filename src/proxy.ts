import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { randomBytes } from "node:crypto";
import { buildCsp, CSP_HEADER } from "@/lib/csp";

/**
 * Applies the CSP to a response object.
 *
 * This exists as a helper, called immediately before EVERY return, because of a
 * trap in this file: `supabase.auth.getUser()` can refresh the token, and the
 * `setAll` callback REPLACES the whole `response` object (see line ~35). A header
 * set before that point is silently discarded along with the old object — there
 * is no error, no warning, the response just ships without a policy. Two of the
 * three exits below also return different objects (a redirect here). Reading the
 * value from a `response` variable captured earlier would reintroduce exactly
 * that bug, so the caller always passes the object it is about to return.
 */
function applyCsp(response: NextResponse, nonce: string) {
  response.headers.set(CSP_HEADER, buildCsp(nonce));
  return response;
}

/**
 * Marks a list page's search-result URL (`/feed?q=…`) as a non-indexable
 * duplicate of the list page it belongs to.
 *
 * `buildMetadata` already canonicalises every `?q=` URL to its parent list
 * page, but a canonical is a hint. `noindex` is the directive form, and Bing
 * plus most AI crawlers do not consolidate duplicates as reliably as Google
 * does. `follow` is deliberate: the rows listed in a result page must keep
 * passing credit to their own canonical detail pages, which is where the
 * content actually lives. `noindex, nofollow` would cut that path.
 *
 * Scope is a non-empty `q` on a page route, so this can never de-index a
 * detail page or an endpoint.
 */
function applySearchNoindex(response: NextResponse, request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const query = searchParams.get("q");

  if (!query || !query.trim() || pathname.startsWith("/api")) {
    return response;
  }

  response.headers.set("X-Robots-Tag", "noindex, follow");
  return response;
}

export async function proxy(request: NextRequest) {
  // A fresh nonce per request. Reusing one across responses would let an
  // attacker reuse a nonce they have already seen, which is most of what the
  // nonce buys.
  const nonce = randomBytes(16).toString("base64");
  const csp = buildCsp(nonce);

  let response = NextResponse.next({
    request: {
      // TWO headers are forwarded, and the second one is load-bearing.
      //
      //   `x-nonce` — read back by `layout.tsx` so our own inline PWA capture
      //   script can carry `nonce={...}`.
      //
      //   `Content-Security-Policy` (REQUEST side) — this is how Next.js learns
      //   the nonce and applies it to ITS OWN bootstrap scripts (the RSC payload
      //   and hydration inline scripts). `x-nonce` alone is NOT consulted.
      //
      // Getting this wrong is invisible under report-only and catastrophic
      // under enforcement: every framework script would be blocked and the app
      // would render as a blank page. Verified by reading the served response,
      // not assumed.
      headers: new Headers({
        ...Object.fromEntries(request.headers),
        "x-nonce": nonce,
        "Content-Security-Policy": csp,
      }),
    },
  });

  // 1. Detect whether the incoming request is hitting a staging or preview domain
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host;

  const isStagingOrPreview =
    host.startsWith("staging.") ||
    host.startsWith("prod.") ||
    host.startsWith("dev.") ||
    host.startsWith("preview.");

  const hasAuthCookie = request.cookies
    .getAll()
    .some(
      (cookie) =>
        cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
    );

  let user: { id: string } | null = null;

  if (hasAuthCookie) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            // 1. Update the request cookies so downstream Server Components see the refreshed session
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value),
            );

            // 2. Re-create the response with the updated request headers,
            //    keeping the forwarded nonce/CSP request headers (a bare
            //    `{ request }` silently drops them).
            const forwarded = new Headers(request.headers);
            forwarded.set("x-nonce", nonce);
            forwarded.set("Content-Security-Policy", csp);
            response = NextResponse.next({
              request: { headers: forwarded },
            });

            // 3. Write the cookies to the response for the browser
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options),
            );
          },
        },
      },
    );

    // Refreshes the auth token if expired
    const { data } = await supabase.auth.getUser();
    user = data.user;
  }

  const pathname = request.nextUrl.pathname;

  // Define paths that strictly require authentication. The workspace holds
  // private manuscripts and editorial decisions, and protecting it here (rather
  // than only in the layout) preserves the destination in `callbackUrl`, so a
  // signed-out author returns to the submission form after logging in.
  const isProtectedPath =
    pathname.startsWith("/admin") || pathname.startsWith("/workspace");

  if (!user && isProtectedPath) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    const originalPath = request.nextUrl.pathname + request.nextUrl.search;
    url.searchParams.set("callbackUrl", originalPath);

    // Create redirect response while PRESERVING session cookies (e.g. cleared tokens)
    const redirectResponse = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie.name, cookie.value, cookie);
    });

    // Apply SEO shield to redirects if on staging/preview
    if (isStagingOrPreview) {
      redirectResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    }

    // Path 1 of 3: the auth redirect, which returns a DIFFERENT object from the
    // normal path. Applying the policy only to `response` here would leave
    // every unauthenticated /admin navigation without one.
    return applyCsp(redirectResponse, nonce);
  }

  // 2. SEARCH-RESULT URLs: `/feed?q=…` is a duplicate of `/feed` to a crawler.
  // Applied BEFORE the staging shield below so that, on staging, the stronger
  // `noindex, nofollow` wins rather than being overwritten by `follow`.
  applySearchNoindex(response, request);

  // 3. SEO SHIELD: Tell Googlebot and all web crawlers never to index staging/preview URLs
  if (isStagingOrPreview) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  // Every remaining path arrives here: one that was never rewritten, and one
  // whose `response` was REPLACED by the token-refresh callback above. Passing the
  // variable (not a saved reference) is what guarantees the header lands on
  // whichever object is actually being returned.
  return applyCsp(response, nonce);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - api/health (the container healthcheck; see below)
     * - Static asset extensions
     *
     * `/api/health` is excluded on purpose. Everything that reaches this proxy
     * awaits `supabase.auth.getUser()`, which is a network call to Supabase
     * Auth. A health probe that stalls whenever Auth or the database stalls
     * cannot answer "is the Node process itself alive?" — and that is the
     * exact question it exists for (a Cloudflare 524 during an origin
     * saturation incident). The route returns text/plain, so it loses nothing
     * by not getting a CSP.
     */
    "/((?!_next/static|_next/image|favicon.ico|api/health|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff|woff2)$).*)",
  ],
};
