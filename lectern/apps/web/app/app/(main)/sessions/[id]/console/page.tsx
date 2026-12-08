import type { Metadata } from "next";
import { Console } from "@/components/live/console";
import { loadPresenterPage } from "@/lib/session/load-page";

export const metadata: Metadata = { title: "Presenter console" };

export default async function ConsolePage({ params }: PageProps<"/app/sessions/[id]/console">) {
  const props = await loadPresenterPage((await params).id);
  return <Console {...props} />;
}
