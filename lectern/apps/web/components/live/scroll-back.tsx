"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/editor/client-api";
import type { HistorySlide } from "@/lib/session/types";

type Props = {
  sessionId: string;
  // The live position, to start from the slide just before it.
  livePosition: number;
  onClose: () => void;
};

// Scroll back (build plan section 10.4): browse slides already shown without
// leaving the session. The live view carries on underneath, and "Back to
// live" returns to it.
export function ScrollBack({ sessionId, livePosition, onClose }: Props) {
  const [slides, setSlides] = useState<HistorySlide[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api<{ slides: HistorySlide[] }>(`/api/s/${sessionId}/history`)
      .then((reply) => {
        if (cancelled) return;
        setSlides(reply.slides);
        // Start on the latest slide before the live one.
        const earlier = reply.slides.filter((slide) => slide.position < livePosition);
        setIndex(Math.max(0, (earlier.length || reply.slides.length) - 1));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // Loaded once when opened: the live position at that moment is the anchor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const slide = slides?.[index];
  return (
    <section aria-label="Earlier slides" className="flex flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-medium">
          Earlier slides
          {slide ? (
            <span className="font-normal text-muted-foreground"> (slide {slide.position + 1})</span>
          ) : null}
        </h2>
        <Button type="button" onClick={onClose}>
          Back to live
        </Button>
      </div>

      {failed ? <p role="alert">We could not load the earlier slides.</p> : null}
      {!failed && slides === null ? <p className="text-muted-foreground">Loading</p> : null}
      {slides && slides.length === 0 ? (
        <p className="text-muted-foreground">There are no earlier slides yet.</p>
      ) : null}

      {slide ? (
        slide.image_url ? (
          // Signed URL from private storage: not for the image optimiser.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={slide.image_url}
            alt={slide.alt_text ?? `Slide ${slide.position + 1}`}
            className="w-full rounded-md border border-border"
          />
        ) : (
          <p className="py-10 text-center text-muted-foreground">This slide has no image.</p>
        )
      ) : null}

      {slides && slides.length > 1 ? (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setIndex((at) => Math.max(0, at - 1))}
            disabled={index === 0}
          >
            Earlier
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setIndex((at) => Math.min(slides.length - 1, at + 1))}
            disabled={index >= slides.length - 1}
          >
            Later
          </Button>
        </div>
      ) : null}
    </section>
  );
}
