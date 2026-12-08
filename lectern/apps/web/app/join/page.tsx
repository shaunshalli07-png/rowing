import type { Metadata } from "next";
import { Suspense } from "react";
import { JoinForm } from "@/components/live/join-form";

export const metadata: Metadata = { title: "Join a session" };

async function Form({ searchParams }: Pick<PageProps<"/join">, "searchParams">) {
  const { code } = await searchParams;
  return <JoinForm initialCode={typeof code === "string" ? code.slice(0, 12) : ""} />;
}

export default function JoinPage({ searchParams }: PageProps<"/join">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Join a session</h1>
      <Suspense>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
