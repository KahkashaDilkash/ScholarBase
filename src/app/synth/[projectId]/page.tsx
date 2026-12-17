import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SynthWorkspace } from "@/components/synth/SynthWorkspace";
import type { WorkspaceProjectDTO } from "@/components/synth/workspaceTypes";
import { buildNoindexMetadata } from "@/lib/seo";
import { loadProjectWorkspace } from "@/lib/synth/access";
import { createClient } from "@/utils/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildNoindexMetadata("Scholar Synth Project | ScholarBase");

export default async function SynthProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/synth/${encodeURIComponent(projectId)}`);
  }

  const workspace = await loadProjectWorkspace(projectId, user.id);
  if (!workspace) {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-3 py-5 sm:px-6 sm:py-7">
      <SynthWorkspace
        initialProject={workspace.project as unknown as WorkspaceProjectDTO}
        currentUserId={user.id}
        initialRole={workspace.role}
      />
    </div>
  );
}
