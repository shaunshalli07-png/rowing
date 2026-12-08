import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@lectern/shared";

export const metadata: Metadata = { title: "Privacy" };

// A short, plain account of what is kept. It describes what the code does:
// if the behaviour changes, change this page in the same commit.
export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Privacy</h1>
      <p>
        {APP_NAME} is built to collect as little as it can. This page says what it keeps, why, and
        for how long.
      </p>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">If you join a session</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>You do not need an account, an email address or an app.</li>
          <li>
            We keep the answers you send, and whether you tapped &quot;I&apos;m lost&quot; on a
            slide. The presenter sees these as totals.
          </li>
          <li>
            In an anonymous session we do not ask for your name and do not store one. In a named
            session the presenter asks for a name, tells you so on the join page, and can see it
            next to your answers.
          </li>
          <li>
            We do not store your IP address. To stop people guessing session codes we keep a
            scrambled form of it for about a day, which cannot be turned back into the address.
          </li>
          <li>
            One cookie keeps your place in the session for 24 hours. It is not used for anything
            else. There is no advertising and no third party tracking on these pages.
          </li>
          <li>
            After the session you can open a review pack with your own answers. Nobody else can open
            it unless you share its link.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">If you present</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>We keep your email address so that you can sign in, and the decks you make.</li>
          <li>Slide files you upload are stored privately and shown only through your sessions.</li>
          <li>
            You can delete any session, which removes its participants and their answers. You can
            delete your account and everything in it from Settings.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">How long we keep it</h2>
        <p>
          Participant data is deleted automatically a set time after a session ends. The presenter
          chooses the time, and it is 12 months unless they change it. Deleting a session removes
          its data at once.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Where it is kept</h2>
        <p>The database and files are hosted in the United Kingdom or the European Union.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Questions or requests</h2>
        <p>
          If you took part in a session and want your answers removed, ask the person who ran it:
          they can delete the session. The presenter is responsible for the questions they ask and
          for what they do with the results.
        </p>
      </section>

      <p>
        <Link href="/" className="font-medium text-primary underline underline-offset-4">
          Back to the start
        </Link>
      </p>
    </main>
  );
}
