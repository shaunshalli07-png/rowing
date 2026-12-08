import { QrCode } from "./qr-code";

// How to join: the address, the code in large type, and a QR code deep link.
export function JoinDetails({
  code,
  joinUrl,
  joinHost,
  tone = "light",
}: {
  code: string;
  joinUrl: string;
  joinHost: string;
  tone?: "light" | "dark";
}) {
  const muted = tone === "dark" ? "text-white/70" : "text-muted-foreground";
  return (
    <div className="flex flex-col items-center gap-4">
      <p className={`text-lg ${muted}`}>
        Go to <span className="font-semibold">{joinHost}/join</span> and enter
      </p>
      <p className="text-6xl font-bold tracking-widest tabular-nums" data-testid="join-code">
        {code.slice(0, 3)} {code.slice(3)}
      </p>
      <QrCode value={joinUrl} className="size-44 rounded-md" />
    </div>
  );
}
