import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import "./globals.css";
import RegisterSW from "./RegisterSW";
import Haptics from "./Haptics";
import ErrorReporter from "./ErrorReporter";
import { THEME_BOOT } from "@/lib/theme";

// Figtree: round and friendly, with numerals that read clearly at a glance
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Splitwise",
  appleWebApp: { title: "Splitwise", capable: true },
  description: "Split holiday costs with friends",
};

export const viewport: Viewport = { themeColor: [{ color: "#f1f4f6", media: "(prefers-color-scheme: light)" }, { color: "#0a1016", media: "(prefers-color-scheme: dark)" }], width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${figtree.variable} h-full antialiased`}
    >
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head>
      <body className="min-h-full flex flex-col">{children}<RegisterSW /><Haptics /><ErrorReporter /></body>
    </html>
  );
}
