"use client";

import { useState } from "react";
import { clsx } from "clsx";
import {
  Download,
  Loader2,
  Search,
  Sparkles,
  Play,
  Camera,
  Settings2,
} from "lucide-react";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { ByokKeyField } from "@/components/ui/ByokKeyField";
import { TextField } from "@/components/ui/TextField";
import { ShareButton } from "@/components/interactions/ShareButton";
import { useAuthModal } from "@/components/interactions/AuthModal";
import { useUser } from "@/hooks/useUser";
import { useFormDraft } from "@/hooks/useFormDraft";
import { MAX_NETNOKIT_API_KEY, MAX_NETNOKIT_URL } from "@/lib/constants";
import type { NetnoKitComment, NetnoKitMetadata } from "@/lib/netnokit/types";

const NETNOKIT_BYOK_STORAGE_KEY = "netnokit_byok_api_key";

type Platform = "youtube" | "instagram";
type Tab = Platform;
type NetnoKitDraft = {
  url: string;
  provider: "youtube-shared" | "youtube-byok" | "scrapecreators";
  maxComments: string;
  includeReplies: boolean;
  anonymize: boolean;
  order: "relevance" | "time";
};

export default function NetnoKitStudio() {
  const { user, loading: authLoading } = useUser();
  const { openAuthModal } = useAuthModal();
  const [tab, setTab] = useState<Tab>("youtube");
  const [draftFields, updateDraftField] = useFormDraft<NetnoKitDraft>(
    "draft_netnokit_studio_v1",
    {
      url: "",
      provider: "youtube-shared",
      maxComments: "1000",
      includeReplies: false,
      anonymize: true,
      order: "relevance",
    },
  );
  // Keep user-supplied API keys out of `useFormDraft`. Only persist locally in
  // this browser when the user explicitly opts in via "Remember on this device".
  const [apiKey, setApiKey] = useState("");
  const [rememberKey, setRememberKey] = useState(false);
  const url = draftFields.url;
  const provider = draftFields.provider;
  const maxComments = draftFields.maxComments;
  const includeReplies = draftFields.includeReplies;
  const anonymize = draftFields.anonymize;
  const order = draftFields.order ?? "relevance";
  const setUrl = (value: string) => updateDraftField("url", value);
  const setProvider = (value: NetnoKitDraft["provider"]) => updateDraftField("provider", value);
  const setMaxComments = (value: string) => updateDraftField("maxComments", value);
  const setIncludeReplies = (value: boolean) => updateDraftField("includeReplies", value);
  const setAnonymize = (value: boolean) => updateDraftField("anonymize", value);
  const setOrder = (value: NetnoKitDraft["order"]) => updateDraftField("order", value);
  const [studySalt] = useState(() => crypto.randomUUID());
  const [collecting, setCollecting] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);
  const [comments, setComments] = useState<NetnoKitComment[]>([]);
  const [metadata, setMetadata] = useState<NetnoKitMetadata | null>(null);
  const [error, setError] = useState<string | null>(null);

  const platform: Platform = tab;
  const parsedMaxComments = maxComments === "" ? null : Number(maxComments);
  const maxCommentsError =
    parsedMaxComments === null
      ? "Enter the maximum number of comments."
      : !Number.isInteger(parsedMaxComments) || parsedMaxComments < 1
        ? "Enter at least 1 comment."
        : parsedMaxComments > 10000
          ? "The maximum is 10,000 comments."
          : null;

  const handleCollect = async () => {
    if (!url.trim() || collecting) return;
    if (authLoading || !user) {
      openAuthModal();
      return;
    }
    if (maxCommentsError || parsedMaxComments === null) {
      setError(maxCommentsError ?? "Enter a valid maximum comment count.");
      return;
    }
    setCollecting(true);
    setError(null);
    setComments([]);
    setMetadata(null);
    try {
      const res = await fetch("/api/netnokit/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          provider,
          apiKey: apiKey.trim() || undefined,
          maxComments: parsedMaxComments,
          includeReplies,
          anonymize,
          order,
          studySalt,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        openAuthModal();
        return;
      }
      if (!res.ok) throw new Error(data.error ?? "Collection failed");
      setComments(data.comments as NetnoKitComment[]);
      setMetadata(data.metadata as NetnoKitMetadata);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Collection failed");
    } finally {
      setCollecting(false);
    }
  };

  const handleExport = async (format: "csv" | "xlsx") => {
    if (comments.length === 0 || exporting) return;
    if (authLoading || !user) {
      openAuthModal();
      return;
    }
    setExporting(format);
    try {
      const res = await fetch("/api/netnokit/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, comments, metadata, anonymize }),
      });
      if (res.status === 401) {
        openAuthModal();
        return;
      }
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = `netnokit_export.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(downloadUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(null);
    }
  };

  const showByKey = platform === "youtube" && provider === "youtube-byok";
  const showScrapeKey = platform === "instagram";

  return (
    <div className="space-y-8">
      <div className="sb-surface p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 max-w-3xl flex-1">
            <p className="mb-2 text-sm font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
              ScholarBase research tool
            </p>
            <h1 className="sb-heading text-3xl md:text-4xl">NetnoKit</h1>
            <p className="sb-subtitle mt-3 max-w-2xl">
              Collect public YouTube and Instagram comments, protect author identities,
              and export a reproducible dataset for netnographic research.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 self-start">
            <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
              CSV + Excel export
            </span>
            <ShareButton label="Share NetnoKit" />
          </div>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Choose a source platform"
        className="flex w-full flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white/80 p-1.5 shadow-sm sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-950/80"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "youtube"}
          onClick={() => { setTab("youtube"); setProvider("youtube-shared"); setUrl(""); setError(null); }}
          className={clsx(
            "flex min-h-11 items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-all sm:text-base",
            tab === "youtube"
              ? "bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
              : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
          )}
        >
          <Play className="h-4 w-4" /> YouTube
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "instagram"}
          onClick={() => { setTab("instagram"); setProvider("scrapecreators"); setUrl(""); setError(null); }}
          className={clsx(
            "flex min-h-11 items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-all sm:text-base",
            tab === "instagram"
              ? "bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
              : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
          )}
        >
          <Camera className="h-4 w-4" /> Instagram
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="sb-card flex flex-col lg:col-span-7">
          <div className="mb-5 flex items-start gap-3 border-b border-slate-200/70 pb-4 dark:border-slate-800">
            <span className="rounded-xl bg-blue-50 p-2 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
              <Settings2 className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-50">Choose a source</h2>
              <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
                Paste a public post or video URL and choose your collection settings.
              </p>
            </div>
          </div>

          <TextField
            id="netnokit-source-url"
            name="sourceUrl"
            label="Video / post URL"
            tip="Paste a public YouTube or Instagram URL. Private or deleted content cannot be collected."
            maxLength={MAX_NETNOKIT_URL}
            type="url"
            value={url}
            onValueChange={setUrl}
            placeholder={platform === "youtube" ? "https://www.youtube.com/watch?v=..." : "https://www.instagram.com/p/..."}
            className="sb-input text-base"
          />
          <div className="mb-4" />

          {platform === "youtube" && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-pressed={provider === "youtube-shared"}
                  onClick={() => setProvider("youtube-shared")}
                  className={clsx(
                    "min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
                    provider === "youtube-shared"
                      ? "bg-slate-950 text-white dark:bg-slate-100 dark:text-slate-950"
                      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
                  )}
                >
                  ScholarBase key
                </button>
                <button
                  type="button"
                  aria-pressed={provider === "youtube-byok"}
                  onClick={() => setProvider("youtube-byok")}
                  className={clsx(
                    "min-h-10 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
                    provider === "youtube-byok"
                      ? "bg-slate-950 text-white dark:bg-slate-100 dark:text-slate-950"
                      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
                  )}
                >
                  My own key
                </button>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                Sort
                <select
                  aria-label="YouTube comment sort order"
                  value={order}
                  onChange={(e) => setOrder(e.target.value as NetnoKitDraft["order"])}
                  className="sb-select min-h-10 rounded-xl px-3 py-1.5 text-sm"
                >
                  <option value="relevance">Top comments</option>
                  <option value="time">Newest first</option>
                </select>
              </label>
            </div>
          )}

          {(showByKey || showScrapeKey) && (
            <div className="mb-3">
              <ByokKeyField
                id="netnokit-api-key"
                name="apiKey"
                label="API key"
                tip="Your key is sent only when you run a collection request and is never stored on ScholarBase servers. Check 'Remember on this device' to save it locally in this browser."
                maxLength={MAX_NETNOKIT_API_KEY}
                value={apiKey}
                onValueChange={setApiKey}
                placeholder={showByKey ? "YouTube Data API v3 key" : "ScrapeCreators API key"}
                storageKey={NETNOKIT_BYOK_STORAGE_KEY}
                remember={rememberKey}
                onRememberChange={setRememberKey}
              />
            </div>
          )}

          {(showByKey || showScrapeKey) && (
            <details className="mb-4 text-sm leading-6 text-slate-600 dark:text-slate-300">
              <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                How to get a free key
              </summary>
              <p className="mt-2 max-w-2xl">
                {showByKey ? (
                  <>
                    Google Cloud Console → create a project → enable{" "}
                    <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener noreferrer" className="underline">
                      YouTube Data API v3
                    </a>{" "}
                    → create an API key → restrict it to that API.{" "}
                    <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer" className="underline">
                      Open console
                    </a>
                  </>
                ) : (
                  <>
                    Sign up at{" "}
                    <a href="https://scrapecreators.com/" target="_blank" rel="noopener noreferrer" className="underline">
                      scrapecreators.com
                    </a>{" "}
                    → dashboard → API Keys (100 free credits, no card).
                  </>
                )}
              </p>
            </details>
          )}

          <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            <label className="flex items-center text-sm font-medium text-slate-700 dark:text-slate-300">
              Max comments
              <InfoTooltip message="Collection stops at this many comments. Set a sampling boundary for reproducibility." />
              <input
                type="number"
                min={1}
                max={10000}
                maxLength={5}
                value={maxComments}
                onChange={(e) => setMaxComments(e.target.value.slice(0, 5))}
                aria-invalid={Boolean(maxCommentsError)}
                className="sb-input ml-3 w-24 px-3 py-2 text-base"
              />
            </label>
            <div className="flex w-full items-center gap-5 sm:ml-auto sm:w-auto">
              <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-medium text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={includeReplies} onChange={(e) => setIncludeReplies(e.target.checked)} />
                Include replies
              </label>
              <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-medium text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={anonymize} onChange={(e) => setAnonymize(e.target.checked)} />
                Anonymize authors
              </label>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCollect}
            disabled={collecting || authLoading || !url.trim()}
            className="sb-button-primary min-h-11 w-full gap-2 sm:w-auto"
          >
            {collecting ? <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" /> : <Search aria-hidden="true" className="h-4 w-4 shrink-0" />}
            <span>Collect</span>
          </button>

          {collecting && <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Collecting comments… This may take a moment for larger datasets.</p>}
          {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
        </div>

        <div className="sb-card flex flex-col lg:col-span-5">
          <div className="mb-5 flex items-start gap-3 border-b border-slate-200/70 pb-4 dark:border-slate-800">
            <span className="rounded-xl bg-amber-50 p-2 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-50">Collection results</h2>
              <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
                Review a sample, then export the complete dataset.
              </p>
            </div>
          </div>
          {metadata ? (
            <div className="space-y-3">
              <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Collected {metadata.totalComments} comments
                {metadata.truncated ? " (limit reached)" : ""}
              </p>
              <p className="text-sm leading-6 text-slate-500 dark:text-slate-400">
                Provider: {metadata.provider} · {metadata.collectedAt}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleExport("csv")}
                  disabled={!!exporting}
                  className="sb-button-soft min-h-11 flex-1 gap-2"
                >
                  {exporting === "csv" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExport("xlsx")}
                  disabled={!!exporting}
                  className="sb-button-soft min-h-11 flex-1 gap-2"
                >
                  {exporting === "xlsx" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  Excel
                </button>
              </div>
            </div>
          ) : (
            <p className="text-base leading-7 text-slate-500 dark:text-slate-400">
              No collection yet. Paste a URL and click Collect.
            </p>
          )}

          {comments.length > 0 && (
            <div className="mt-6 border-t border-slate-200/70 pt-5 dark:border-slate-800">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Preview</h3>
                <span className="text-xs text-slate-500">Showing {Math.min(comments.length, 8)} of {comments.length}</span>
              </div>
              <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
                {comments.slice(0, 8).map((comment) => (
                  <article key={comment.commentId} className="rounded-xl border border-slate-200/80 bg-white/55 p-3 dark:border-slate-800 dark:bg-slate-900/50">
                    <p className="text-sm leading-6 text-slate-700 dark:text-slate-300">{comment.cleanedText || comment.text}</p>
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      {comment.parentId ? "Reply · " : ""}
                      {comment.authorDisplayName || comment.authorUsername || comment.authorId || "Anonymous author"} · {comment.likeCount} likes
                      {comment.replyCount > 0 ? ` · ${comment.replyCount} replies` : ""}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-sm leading-6 text-slate-600 dark:text-slate-400">
        Use only for research consistent with platform terms of service and your ethics board. Anonymization is assistive, not IRB compliance. Data is never stored on ScholarBase servers.
      </p>
    </div>
  );
}
