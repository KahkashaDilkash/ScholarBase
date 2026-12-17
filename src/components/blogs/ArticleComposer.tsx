"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { RichContent } from "@/components/content/RichContent";
import { SubmitBtnWithAuth } from "@/components/ui/SubmitBtnWithAuth";
import { createArticle, updateArticle } from "@/app/actions/blog";
import { uploadContentImageAction } from "@/app/actions/content-images";
import { repairLegacyInlineImages } from "@/lib/article-content";
import { ContentImageUploadField } from "@/components/upload/ContentImageUploadField";
import { FeedImage } from "@/components/feed/FeedImage";
import { isValidImageUrl } from "@/lib/image-constants";
import { useFormDraft } from "@/hooks/useFormDraft";
import { FormCancelButton } from "@/components/ui/FormCancelButton";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import { CautionNote } from "@/components/ui/CautionNote";
import {
  MAX_ARTICLE_TITLE,
  MAX_ARTICLE_EXCERPT,
  MAX_ARTICLE_CONTENT,
} from "@/lib/constants";
import { getRichTextLength } from "@/lib/html";
import { actionErrorMessage, friendlyActionError } from "@/lib/utils";
import type { Article } from "@prisma/client";
import { upsertToList } from "@/utils/cacheMutation";
import type { ArticleWithAuthor } from "@/types/cards";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { TextField } from "@/components/ui/TextField";
import {
  ARTICLE_TITLE_TIP,
  ARTICLE_EXCERPT_TIP,
  ARTICLE_CONTENT_TIP,
} from "@/constants/tooltips";
import { EditorLoadingSkeleton } from "@/components/ui/Skeleton";

const Editor = dynamic(
  () => import("@/components/ui/Editor").then((m) => m.Editor),
  {
    ssr: false,
    loading: () => <EditorLoadingSkeleton />,
  },
);

type ArticleComposerProps = {
  mode?: "create" | "edit";
  articleId?: string;
  slug?: string;
  initialValues?: {
    title: string;
    excerpt: string;
    content: string;
    imageUrl?: string | null;
  };
};

export function ArticleComposer({
  mode = "create",
  articleId,
  slug,
  initialValues,
}: ArticleComposerProps) {
  const draftKey = mode === "edit" ? null : "draft_article_create";
  const initial = {
    title: initialValues?.title ?? "",
    excerpt: initialValues?.excerpt ?? "",
    content: initialValues?.content ?? "",
    coverImageUrl: initialValues?.imageUrl ?? "",
  };

  const [draftFields, updateDraftField, resetDraft] = useFormDraft(
    draftKey,
    initial,
  );

  const queryClient = useQueryClient();
  const router = useRouter();
  const { toast } = useToast();

  const handleImageUpload = async (
    formData: FormData,
  ): Promise<string | null> => {
    const data = await uploadContentImageAction(formData, "article-inline");
    if ("success" in data) {
      toast(data.message, "error");
      return null;
    }
    return data.url;
  };

  const createMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      // Append cover image URL if present
      if (draftFields.coverImageUrl) {
        formData.append("coverImageUrl", draftFields.coverImageUrl);
      }
      return createArticle(formData);
    },
    onSuccess: (response) => {
      if (!response.success || !response.data) {
        toast(
          actionErrorMessage(response, "Failed to publish article."),
          "error",
        );
        return;
      }
      const newArticle = response.data as Article;
      upsertToList<ArticleWithAuthor>(
        queryClient,
        ["articles"],
        newArticle as ArticleWithAuthor,
        "create",
      );
      resetDraft();
      toast("Article published successfully!", "success");
      router.push(`/blogs/${newArticle.slug}`);
    },
    onError: (error) => {
      toast(friendlyActionError(error, "Failed to publish article."), "error");
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      formData,
      id,
    }: {
      formData: FormData;
      id: string;
    }) => {
      if (draftFields.coverImageUrl) {
        formData.append("coverImageUrl", draftFields.coverImageUrl);
      }
      return updateArticle(formData, id);
    },
    onSuccess: (response) => {
      if (!response.success || !response.data) {
        toast(
          actionErrorMessage(response, "Failed to update article."),
          "error",
        );
        return;
      }
      const updatedArticle = response.data as Article;
      upsertToList<ArticleWithAuthor>(
        queryClient,
        ["articles"],
        updatedArticle as ArticleWithAuthor,
        "edit",
      );
      if (slug && updatedArticle.slug !== slug) {
        queryClient.removeQueries({ queryKey: ["article", slug] });
      }
      queryClient.setQueryData(
        ["article", updatedArticle.slug],
        updatedArticle,
      );
      toast("Blog updated successfully!", "success");
      router.push(`/blogs/${updatedArticle.slug}`);
    },
    onError: (error) => {
      toast(friendlyActionError(error, "Failed to update article."), "error");
    },
  });

  // Legacy rows (and local drafts saved before the editor had an image node)
  // store inline images as escaped text. Repair at a single point so the
  // preview, the editor and the submitted body all agree.
  const content = useMemo(
    () => repairLegacyInlineImages(draftFields.content),
    [draftFields.content],
  );

  const previewContent = useMemo(
    () => content || "<p>Start writing to see the live article preview.</p>",
    [content],
  );
  const [activeTab, setActiveTab] = useState<"build" | "preview">("build");

  const isContentOverLimit = getRichTextLength(content) > MAX_ARTICLE_CONTENT;
  const isFormOverLimit = isContentOverLimit;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isFormOverLimit) return;

    const formData = new FormData(e.currentTarget);

    if (mode === "edit" && articleId) {
      updateMutation.mutate({ formData, id: articleId });
    } else {
      createMutation.mutate(formData);
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-6">
      <div
        role="tablist"
        aria-label="Blog editor"
        className="flex w-full gap-2 rounded-2xl border border-slate-200 bg-white/80 p-1.5 shadow-sm dark:border-slate-800 dark:bg-slate-950/80"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "build"}
          onClick={() => setActiveTab("build")}
          className={`flex-1 rounded-xl px-6 py-2 text-center font-semibold transition-all ${
            activeTab === "build"
              ? "bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
              : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          }`}
        >
          ✏️ Write
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "preview"}
          onClick={() => setActiveTab("preview")}
          className={`flex-1 rounded-xl px-6 py-2 text-center font-semibold transition-all ${
            activeTab === "preview"
              ? "bg-slate-950 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
              : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          }`}
        >
          👁️ Preview
        </button>
      </div>

      {activeTab === "build" ? (
        <div className="sb-surface-strong flex flex-col gap-5 p-4 sm:p-6 md:p-10">
          <CautionNote />
          <div className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
          <TextField
            id="article-title"
            name="title"
            label="Blog Title"
            tip={ARTICLE_TITLE_TIP}
            value={draftFields.title}
            onValueChange={(value) => updateDraftField("title", value)}
            placeholder="e.g., The Ultimate PhD Survival Guide"
            required
            maxLength={MAX_ARTICLE_TITLE}
          />

          <TextField
            id="article-excerpt"
            name="excerpt"
            label="Short Description"
            tip={ARTICLE_EXCERPT_TIP}
            value={draftFields.excerpt}
            onValueChange={(value) => updateDraftField("excerpt", value)}
            placeholder="A brief summary of your article..."
            required
            maxLength={MAX_ARTICLE_EXCERPT}
          />

          {/* Cover image upload */}
          <div>
            <FieldLabel
              optional
              tip="Main image shown on the article list card and detail page header."
            >
              Cover Image
            </FieldLabel>
            <ContentImageUploadField
              kind="article-cover"
              value={draftFields.coverImageUrl}
              onChange={(url) => updateDraftField("coverImageUrl", url)}
            />
          </div>
          </div>

          <div className="flex min-w-0 flex-col">
            <div className="mb-3 flex items-center justify-between gap-3">
              <FieldLabel className="mb-0" tip={ARTICLE_CONTENT_TIP}>
                Content
              </FieldLabel>
              <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                SB Editor
              </span>
            </div>

            <div className="flex min-h-140 min-w-0 flex-col overflow-hidden rounded-[24px] border border-slate-200 bg-white">
              <Editor
                maxLength={MAX_ARTICLE_CONTENT}
                value={content}
                onChange={(value: string) => updateDraftField("content", value)}
                onImageUpload={handleImageUpload}
                className="min-h-140"
                scrollable
              />
              <input type="hidden" name="content" value={content} />
            </div>
          </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <FormCancelButton />
            <SubmitBtnWithAuth
              disabled={isPending || isFormOverLimit}
              loadingText={mode === "edit" ? "Saving..." : "Publishing..."}
              className="sb-button-accent"
            >
              {isPending
                ? mode === "edit"
                  ? "Saving..."
                  : "Publishing..."
                : mode === "edit"
                  ? "Save Changes"
                  : "Publish Blog"}
            </SubmitBtnWithAuth>
          </div>
        </div>
      ) : (
        <section className="sb-surface-strong flex min-h-180 min-w-0 flex-col overflow-hidden border border-slate-200/70">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
                Live Preview
              </p>
              <h2 className="mt-1 truncate text-lg font-semibold text-slate-950 dark:text-slate-50">
                {draftFields.title || "Your article"}
              </h2>
            </div>
            <div className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300">
              {mode === "edit" ? "Editing" : "Draft"}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6 sm:p-8 lg:p-10">
            <p className="wrap-break-word text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {draftFields.excerpt ||
                "Your short description will appear here."}
            </p>

            {isValidImageUrl(draftFields.coverImageUrl) && (
              <div className="mb-2">
                <FeedImage
                  src={draftFields.coverImageUrl}
                  alt={draftFields.title || "Article cover image"}
                  priority
                />
              </div>
            )}

            <RichContent content={previewContent} />
          </div>
        </section>
      )}
    </form>
  );
}
