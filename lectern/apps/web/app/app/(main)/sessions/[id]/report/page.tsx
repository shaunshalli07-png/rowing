import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/report/report-view";
import { isUuid } from "@/lib/api/http";
import { requireUser } from "@/lib/auth";
import { loadReport } from "@/lib/session/load-report";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Session report" };

export default async function ReportPage({ params }: PageProps<"/app/sessions/[id]/report">) {
  await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const loaded = await loadReport(await createClient(), id);
  if (!loaded) notFound();
  return <ReportView {...loaded} />;
}
