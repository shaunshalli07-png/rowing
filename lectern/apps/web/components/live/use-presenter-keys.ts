"use client";

import { useEffect, useRef } from "react";
import type { PresenterAction } from "@/lib/session/types";

type Handlers = {
  act: (action: PresenterAction) => void;
  toggleJoinBadge?: () => void;
  enabled: boolean;
};

// Keyboard and clicker support for the console and projector (build plan
// section 10.3). Presentation clickers send Page Down and Page Up.
export function usePresenterKeys(handlers: Handlers): void {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { act, toggleJoinBadge, enabled } = ref.current;
      if (!enabled || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      // Space and arrows on a focused button would also press the button.
      const onControl = Boolean(target?.closest("button, a, summary"));

      switch (event.key) {
        case "ArrowRight":
        case "PageDown":
          act("next");
          break;
        case " ":
          if (onControl) return;
          act("next");
          break;
        case "ArrowLeft":
        case "PageUp":
          act("prev");
          break;
        case "c":
        case "C":
          act("close");
          break;
        case "r":
        case "R":
          act("reveal");
          break;
        case "h":
        case "H":
          act("toggle_results_on_screen");
          break;
        case "j":
        case "J":
          toggleJoinBadge?.();
          break;
        case "f":
        case "F":
          if (document.fullscreenElement) void document.exitFullscreen();
          else void document.documentElement.requestFullscreen?.().catch(() => undefined);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
