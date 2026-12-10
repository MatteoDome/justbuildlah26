import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { RunDossierClient } from "@/components/RunDossierClient";
import { getRunByShareToken } from "@/lib/store/runStore";

export const dynamic = "force-dynamic";

export default async function PublicSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const run = await getRunByShareToken(token);

  if (!run) {
    notFound();
  }

  return (
    <AppShell>
      <RunDossierClient initialRun={run} readOnly shareToken={token} />
    </AppShell>
  );
}
