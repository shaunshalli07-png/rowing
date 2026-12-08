import type { Metadata } from "next";
import { JoinForm } from "@/components/live/join-form";

export const metadata: Metadata = { title: "Join a session" };

// The deep link behind the QR code: joins without typing the code.
export default async function JoinByLinkPage({ params }: PageProps<"/j/[code]">) {
  const { code } = await params;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Join a session</h1>
      <JoinForm initialCode={code.slice(0, 12)} autoJoin />
    </main>
  );
}
