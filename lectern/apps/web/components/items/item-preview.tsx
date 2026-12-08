import type { ItemType } from "@lectern/shared";
import { readOptions, readPrompt, readRating, readSettings } from "@/lib/editor/drafts";
import { cn } from "@/lib/utils";

type PreviewItem = {
  type: ItemType;
  content: unknown;
  settings: unknown;
  image_url: string | null;
  extracted_text: string | null;
  width: number | null;
  height: number | null;
};

// Shows an item the way a participant will see it. Inputs are inert here.
export function ItemPreview({ item, position }: { item: PreviewItem; position: number }) {
  if (item.type === "slide") {
    return item.image_url ? (
      // Signed URLs from private storage cannot go through the image optimiser.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={item.image_url}
        alt={item.extracted_text?.trim() || `Slide ${position + 1}`}
        width={item.width ?? undefined}
        height={item.height ?? undefined}
        className="mx-auto max-h-full w-full rounded-md border border-border object-contain"
      />
    ) : (
      <p className="text-muted-foreground">This slide has no image.</p>
    );
  }

  const prompt = readPrompt(item.content);
  return (
    <div className="mx-auto w-full max-w-sm space-y-4 rounded-xl border border-border bg-background p-4 shadow-sm">
      <p
        className={cn("text-lg font-medium break-words", !prompt.trim() && "text-muted-foreground")}
      >
        {prompt.trim() || "Your question appears here"}
      </p>
      <QuestionBody item={item} />
    </div>
  );
}

function QuestionBody({ item }: { item: PreviewItem }) {
  const box = "flex min-h-11 items-center gap-3 rounded-md border border-input px-3 py-2";

  switch (item.type) {
    case "mcq":
    case "multi": {
      const options = readOptions(item.content);
      return (
        <ul className="space-y-2">
          {options.map((option) => (
            <li key={option.id} className={box}>
              <span
                aria-hidden
                className={cn(
                  "size-4 shrink-0 border border-input",
                  item.type === "mcq" ? "rounded-full" : "rounded-sm",
                )}
              />
              <span className="min-w-0 break-words">{option.text || "Empty option"}</span>
            </li>
          ))}
          {item.type === "multi" ? (
            <li className="text-sm text-muted-foreground">Choose all that apply.</li>
          ) : null}
        </ul>
      );
    }
    case "word_cloud": {
      const { max_entries } = readSettings(item.settings);
      const count = Math.max(1, Math.min(5, max_entries));
      return (
        <div className="space-y-2">
          {Array.from({ length: count }, (_, index) => (
            <div key={index} className={cn(box, "text-muted-foreground")}>
              Word or short phrase
            </div>
          ))}
        </div>
      );
    }
    case "free_text":
      return (
        <div className={cn(box, "min-h-24 items-start text-muted-foreground")}>Your answer</div>
      );
    case "rating": {
      const { max, min_label, max_label } = readRating(item.content);
      return (
        <div className="space-y-2">
          <div className={cn("grid gap-1", max === 10 ? "grid-cols-5" : "grid-cols-5")}>
            {Array.from({ length: max }, (_, index) => (
              <div key={index} className={cn(box, "justify-center px-0 font-medium")}>
                {index + 1}
              </div>
            ))}
          </div>
          {min_label || max_label ? (
            <div className="flex justify-between gap-4 text-sm text-muted-foreground">
              <span>{min_label}</span>
              <span className="text-right">{max_label}</span>
            </div>
          ) : null}
        </div>
      );
    }
    default:
      return null;
  }
}
