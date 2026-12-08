import Link from "next/link";
import { ITEM_TYPE_LABELS } from "@lectern/shared";
import { ItemResultsView } from "@/components/live/results";
import { DeleteSessionButton } from "@/components/report/delete-session-button";
import { buttonVariants } from "@/components/ui/button";
import { readPrompt } from "@/lib/editor/drafts";
import type { LoadedReport } from "@/lib/session/load-report";
import { percent } from "@/lib/session/report";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const share = (part: number, whole: number) => {
  const value = percent(part, whole);
  return value === null ? "" : ` (${value}%)`;
};

// The report for one session: summary, confusion by slide, each question's
// results, and, in a named session, a table of participants.
export function ReportView({ report, features }: LoadedReport) {
  const { session, items, participants } = report;
  const total = report.participant_count;
  const questions = items.filter((item) => item.type !== "slide");
  const slides = items.filter((item) => item.type === "slide");
  const mostLost = Math.max(0, ...slides.map((slide) => slide.lost_count));
  const when = session.started_at ?? session.created_at;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words">
            {session.title ?? "Session"}: report
          </h1>
          <p className="text-sm text-muted-foreground">
            {dateFormat.format(new Date(when))} UTC.{" "}
            {session.status === "ended"
              ? "Ended."
              : "This session has not ended, so these numbers may still change."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {features.csv_export ? (
            <a
              href={`/api/sessions/${session.id}/export.csv`}
              className={buttonVariants({ variant: "outline" })}
              download
            >
              Download CSV
            </a>
          ) : null}
          <DeleteSessionButton sessionId={session.id} title={session.title ?? "this session"} />
        </div>
      </div>

      <section aria-label="Summary">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Stat label="Participants" value={String(total)} testId="stat-participants" />
          <Stat
            label="Answered at least one question"
            value={`${report.active_count}${share(report.active_count, total)}`}
            testId="stat-active"
          />
          <Stat label="Questions" value={String(questions.length)} testId="stat-questions" />
        </dl>
      </section>

      {features.confusion_heatmap && slides.length > 0 ? (
        <section aria-labelledby="lost-heading" className="space-y-3">
          <h2 id="lost-heading" className="text-lg font-medium">
            Where people were lost
          </h2>
          {mostLost === 0 ? (
            <p className="text-muted-foreground">Nobody flagged a slide.</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Each box is a slide, in order. A darker box means more people tapped &quot;I&apos;m
              lost&quot; on it.
            </p>
          )}
          <ol className="flex flex-wrap gap-2" data-testid="heatmap">
            {slides.map((slide) => {
              const strength = mostLost > 0 ? slide.lost_count / mostLost : 0;
              return (
                <li
                  key={slide.id}
                  data-position={slide.position}
                  data-lost={slide.lost_count}
                  title={slide.label ?? undefined}
                  className="relative flex size-16 flex-col items-center justify-center overflow-hidden rounded-md border border-border text-center"
                >
                  <span
                    aria-hidden
                    className="absolute inset-0 bg-primary"
                    style={{ opacity: strength * 0.3 }}
                  />
                  <span className="relative text-xs">Slide {slide.position + 1}</span>
                  <span className="relative text-lg font-semibold tabular-nums">
                    {slide.lost_count}
                    <span className="sr-only"> lost</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      <section aria-labelledby="questions-heading" className="space-y-4">
        <h2 id="questions-heading" className="text-lg font-medium">
          Questions
        </h2>
        {questions.length === 0 ? (
          <p className="text-muted-foreground">This session had no questions.</p>
        ) : null}
        {questions.map((item) => {
          const marked = item.results !== null && item.answer_key !== null;
          return (
            <article
              key={item.id}
              data-position={item.position}
              className="space-y-3 rounded-md border border-border p-4"
            >
              <p className="text-sm text-muted-foreground">
                Item {item.position + 1}. {ITEM_TYPE_LABELS[item.type]}
              </p>
              <h3 className="text-lg font-medium break-words">{readPrompt(item.content)}</h3>
              <p className="text-sm" data-testid="item-summary">
                {people(item.response_count)} answered{share(item.response_count, total)}
                {marked && item.response_count > 0
                  ? `. ${item.correct_count} correct${share(item.correct_count, item.response_count)}.`
                  : "."}
              </p>
              <ItemResultsView
                type={item.type}
                content={item.content}
                results={item.results}
                answerKey={item.answer_key}
              />
            </article>
          );
        })}
      </section>

      {participants ? (
        <section aria-labelledby="people-heading" className="space-y-3">
          <h2 id="people-heading" className="text-lg font-medium">
            Participants
          </h2>
          {participants.length === 0 ? (
            <p className="text-muted-foreground">Nobody joined this session.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full border-collapse text-sm" data-testid="participants-table">
                <thead>
                  <tr className="bg-muted text-left">
                    <th scope="col" className="px-3 py-2 font-medium">
                      Name
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Answered
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Correct
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {participants.map((participant) => (
                    <tr key={participant.id} className="border-t border-border">
                      <th scope="row" className="px-3 py-2 text-left font-medium break-words">
                        {participant.name}
                      </th>
                      <td className="px-3 py-2 tabular-nums">
                        {participant.answered} of {questions.length}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {participant.marked > 0
                          ? `${participant.correct} of ${participant.marked}`
                          : "No marked questions"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <p>
        <Link href="/app" className="font-medium text-primary underline underline-offset-4">
          Back to your decks
        </Link>
      </p>
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-md border border-border p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}
