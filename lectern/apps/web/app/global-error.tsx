"use client";

// Last resort, when even the root layout fails. It replaces the whole page,
// so it carries its own html and body and uses no shared styles.
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en-GB">
      <body
        style={{ fontFamily: "system-ui, sans-serif", padding: "3rem 1rem", textAlign: "center" }}
      >
        <h1>Something went wrong</h1>
        <p>The page could not be shown. Try again.</p>
        <button
          type="button"
          onClick={reset}
          style={{ padding: "0.75rem 1.25rem", fontSize: "1rem" }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
