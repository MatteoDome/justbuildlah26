import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { RunDossierClient } from "@/components/RunDossierClient";
import { getRun } from "@/lib/store/runStore";

export const dynamic = "force-dynamic";

export default async function RunDossierPage({
  params,
}: {
  params: Promise<{ runId: string }>;
}) {
  const { runId } = await params;
  const run = await getRun(runId);

  if (!run) {
    notFound();
  }

  return (
    <AppShell>
      <RunDossierClient initialRun={run} />
    </AppShell>
  );
}
