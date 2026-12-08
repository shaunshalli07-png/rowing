import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReviewPack } from "@/components/live/review-pack";
import { isUuid } from "@/lib/api/http";

export const metadata: Metadata = { title: "Your review pack", robots: { index: false } };

// The review pack. The page itself holds no data: the component asks the
// server for this visitor's own pack, by cookie or by review link token.
export default async function ReviewPage({ params }: PageProps<"/r/[sessionId]">) {
  const { sessionId } = await params;
  if (!isUuid(sessionId)) notFound();
  return <ReviewPack sessionId={sessionId} />;
}
