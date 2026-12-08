import type { Metadata, Viewport } from "next";
import { APP_NAME } from "@lectern/shared";
import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Live lecture slides and audience questions in one deck, on every device.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
