import "server-only";
import { can } from "@lectern/shared";
import type { createClient } from "@/lib/supabase/server";
import type { SessionReport } from "./report";

type Client = Awaited<ReturnType<typeof createClient>>;

export type LoadedReport = {
  report: SessionReport;
  // What the workspace's plan allows on the report page.
  features: { named_reports: boolean; csv_export: boolean; confusion_heatmap: boolean };
};

// Loads the report as the signed in presenter and applies the plan: parts the
// plan does not include are removed here, not just hidden on the page.
export async function loadReport(
  supabase: Client,
  sessionId: string,
): Promise<LoadedReport | null> {
  const [report, plan] = await Promise.all([
    supabase.rpc("session_report", { p_session_id: sessionId }),
    supabase.from("sessions").select("workspaces(plan)").eq("id", sessionId).maybeSingle(),
  ]);
  if (report.error) throw new Error(`Loading the report failed: ${report.error.message}`);
  if (!report.data || !plan.data) return null;

  const workspace = plan.data.workspaces ?? { plan: "free" };
  const features = {
    named_reports: can(workspace, "named_reports"),
    csv_export: can(workspace, "csv_export"),
    confusion_heatmap: can(workspace, "confusion_heatmap"),
  };
  const data = report.data as SessionReport;
  return {
    report: {
      ...data,
      participants: features.named_reports ? data.participants : null,
      items: features.confusion_heatmap
        ? data.items
        : data.items.map((item) => ({ ...item, lost_count: 0 })),
    },
    features,
  };
}
