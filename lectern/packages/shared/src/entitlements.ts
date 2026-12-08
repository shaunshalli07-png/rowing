// Entitlements and limits (build plan section 13). Hooks only: there is one
// plan and no billing. Every gate in the product goes through `can` or
// `limit`, so paid plans later only need new entries in PLANS.

export type Feature =
  | "slide_import"
  | "named_reports"
  | "csv_export"
  | "review_pack"
  | "confusion_heatmap"
  | "student_paced_mode";

export type LimitKey = "max_participants_per_session" | "max_decks" | "max_upload_mb";

export type Plan = {
  limits: Record<LimitKey, number>;
  features: Record<Feature, boolean>;
};

export const PLANS = {
  free: {
    limits: { max_participants_per_session: 500, max_decks: 100, max_upload_mb: 60 },
    features: {
      slide_import: true,
      named_reports: true,
      csv_export: true,
      review_pack: true,
      confusion_heatmap: true,
      student_paced_mode: true,
    },
  },
} as const satisfies Record<string, Plan>;

export type PlanName = keyof typeof PLANS;

export type WorkspacePlan = { plan: string };

// An unknown plan name falls back to the free plan rather than failing open.
function planFor(workspace: WorkspacePlan): Plan {
  return Object.hasOwn(PLANS, workspace.plan) ? PLANS[workspace.plan as PlanName] : PLANS.free;
}

export function can(workspace: WorkspacePlan, feature: Feature): boolean {
  return planFor(workspace).features[feature];
}

export function limit(workspace: WorkspacePlan, key: LimitKey): number {
  return planFor(workspace).limits[key];
}
