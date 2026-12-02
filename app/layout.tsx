import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import RegisterSW from "./RegisterSW";
import Haptics from "./Haptics";
import ErrorReporter from "./ErrorReporter";
import { THEME_BOOT } from "@/lib/theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Trip expenses",
  description: "Split holiday costs with friends",
};

export const viewport: Viewport = { themeColor: [{ color: "#f1f4f6", media: "(prefers-color-scheme: light)" }, { color: "#0a1016", media: "(prefers-color-scheme: dark)" }], width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head>
      <body className="min-h-full flex flex-col">{children}<RegisterSW /><Haptics /><ErrorReporter /></body>
    </html>
  );
}
