import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const securityHeaders = [
  // Prevent clickjacking by forbidding embedding in iframes
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  // Prevent MIME-sniffing vulnerabilities
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  // Control referrer information sent in outbound links
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  // Enforce HTTPS and preloading across domains and subdomains
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  // Restrict access to device hardware/APIs
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  // Optimize DNS lookups for outbound external links
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
];

// next/file tracing cannot follow the `createRequire(import.meta.url)` call that
// transformers uses for its native ONNX backend. Include only the current
// platform's runtime so the standalone image does not ship every OS/arch
// binary (the full onnxruntime-node package is ~550 MB).
const onnxRuntimePlatform = `${process.platform}/${process.arch}`;

const nextConfig: NextConfig = {
  // Keep the repository's project-specific AGENTS.md authoritative. Next dev
  // otherwise rewrites its managed agent-rules block when it detects an AI
  // coding agent.
  agentRules: false,
  output: "standalone",
  outputFileTracingIncludes: {
    "/api/cron/embed-content": [
      "./node_modules/onnxruntime-node/package.json",
      "./node_modules/onnxruntime-node/dist/**/*",
      "./node_modules/onnxruntime-common/**/*",
      `./node_modules/onnxruntime-node/bin/napi-v6/${onnxRuntimePlatform}/**/*`,
    ],
    "/api/cron/import-openalex-journals": ["./data/**/*"],
  },
  // Model files are downloaded at runtime into EMBEDDING_CACHE_DIR. A local
  // developer cache under node_modules must not leak into the image or make
  // the build non-reproducible.
  outputFileTracingExcludes: {
    "/api/cron/embed-content": [
      "./node_modules/@huggingface/transformers/.cache/**/*",
    ],
  },
  // Bots that parse metadata from the initial HTML `head` instead of waiting
  // for streamed metadata. This mirrors Next.js' built-in list and adds
  // Telegram, which is not included by default: without it Telegram unfurls
  // the root layout's generic title/image instead of the post's own OG tags
  // (WhatsApp is already in the default list, which is why the two apps showed
  // different previews for the same URL).
  //
  // It also adds the AI answer-engine crawlers. They were the largest gap here:
  // they are not in Next's default list, so they received streamed metadata
  // that arrives after the body — and most of them read the initial `<head>`
  // only, which left the canonical and OG titles effectively invisible to
  // exactly the crawlers that feed AI answers. `Google-Extended` and
  // `Applebot-Extended` are already covered by `Google-[\w-]+` and `applebot`.
  htmlLimitedBots:
    /[\w-]+-Google|Google-[\w-]+|GoogleOther|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|Telegram|GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|anthropic-ai|PerplexityBot|Perplexity-User|CCBot|Amazonbot|Bytespider|meta-externalagent|cohere-ai|YouBot/i,
  // Pins client bundles to the build that served them, so Server Action requests
  // from an already-open tab reach the matching build after a redeploy.
  // SOURCE_COMMIT is set by the Dockerfile from the git commit being built.
  deploymentId: process.env.SOURCE_COMMIT,
  turbopack: {
    root: __dirname,
    // journal-source-data reads the versioned catalogs in data/ at runtime.
    // Turbopack resolves that directory statically and warns that it matches
    // every file in data/ (including the untracked papers corpus, tens of
    // thousands of files); the files that actually ship are pinned by
    // outputFileTracingIncludes above, so the warning is noise here.
    ignoreIssue: [
      {
        path: "**/src/lib/openalex/journal-source-data.ts",
        description: /Overly broad patterns/,
      },
    ],
  },
  experimental: {
    // ImageUploadField accepts source files up to 5 MB. Server Actions include
    // multipart metadata in their raw request body, so leave headroom above
    // that limit; otherwise Next rejects valid uploads before uploadImage runs.
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  async redirects() {
    return [
      // Vacancies became Academic Positions; keep old links, bookmarks and
      // search results working.
      {
        source: "/vacancies",
        destination: "/academic-positions",
        permanent: true,
      },
      {
        source: "/vacancies/:path*",
        destination: "/academic-positions/:path*",
        permanent: true,
      },
      // Results and Exams & Results became Exams; keep old links, bookmarks and
      // search results working.
      {
        source: "/results",
        destination: "/exams",
        permanent: true,
      },
      {
        source: "/results/:path*",
        destination: "/exams/:path*",
        permanent: true,
      },
      {
        source: "/exams-and-results",
        destination: "/exams",
        permanent: true,
      },
      {
        source: "/exams-and-results/:path*",
        destination: "/exams/:path*",
        permanent: true,
      },
      // Question creation follows the same /<module>/add pattern as every
      // other content module; preserve bookmarks and old links.
      {
        source: "/learn/questions/add",
        destination: "/learn/add",
        permanent: true,
      },
      // Journal pages are now grouped under Journal Finder; preserve old
      // bookmarks, search results, and API clients.
      {
        source: "/journals",
        destination: "/journal-finder",
        permanent: true,
      },
      {
        source: "/journals/:path*",
        destination: "/journal-finder/:path*",
        permanent: true,
      },
      {
        source: "/api/journals/:path*",
        destination: "/api/journal-finder/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

// Source-map uploads require a build-time auth token. Release builds have a
// SOURCE_COMMIT (Docker) or run in CI; ordinary local builds do not upload
// sourcemaps, so developers do not need to set SENTRY_SKIP_BUILD_UPLOAD=1 on
// every invocation. Set SENTRY_BUILD_UPLOAD=1 to opt in to a local upload.
const hasSentryBuildCredentials = Boolean(
  process.env.SENTRY_AUTH_TOKEN &&
    process.env.SENTRY_ORG &&
    process.env.SENTRY_PROJECT,
);
const shouldUploadSentrySourceMaps =
  process.env.SENTRY_SKIP_BUILD_UPLOAD !== "1" &&
  (process.env.SENTRY_BUILD_UPLOAD === "1" ||
    Boolean(process.env.SOURCE_COMMIT) ||
    process.env.CI === "true" ||
    process.env.CI === "1");

export default hasSentryBuildCredentials && shouldUploadSentrySourceMaps
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: true,
      sourcemaps: {
        deleteSourcemapsAfterUpload: true,
      },
      release: {
        name: process.env.SOURCE_COMMIT,
      },
    })
  : nextConfig;
