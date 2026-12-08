import type { Metadata } from "next";
import { Screen } from "@/components/live/screen";
import { loadPresenterPage } from "@/lib/session/load-page";

export const metadata: Metadata = { title: "Projector view" };

export default async function ScreenPage({ params }: PageProps<"/app/sessions/[id]/screen">) {
  const props = await loadPresenterPage((await params).id);
  return <Screen {...props} />;
}
