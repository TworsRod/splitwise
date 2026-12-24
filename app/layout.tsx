import type { Metadata, Viewport } from "next";
import { Outfit, DM_Sans } from "next/font/google";
import "./globals.css";
import RegisterSW from "./RegisterSW";
import Haptics from "./Haptics";
import ErrorReporter from "./ErrorReporter";
import { THEME_BOOT } from "@/lib/theme";

// Outfit for headings and big figures, DM Sans for everything else (both easy to read at a glance)
const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"] });
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Splitwise",
  appleWebApp: { title: "Splitwise", capable: true },
  description: "Split holiday costs with friends",
};

export const viewport: Viewport = { themeColor: [{ color: "#f1f4f6", media: "(prefers-color-scheme: light)" }, { color: "#060a08", media: "(prefers-color-scheme: dark)" }], width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${outfit.variable} ${dmSans.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        {/* start connecting to the database while the page's own code is still loading */}
        <link rel="preconnect" href={process.env.NEXT_PUBLIC_SUPABASE_URL} crossOrigin="anonymous" />
      </head>
      <body className="min-h-full flex flex-col">{children}<RegisterSW /><Haptics /><ErrorReporter /></body>
    </html>
  );
}
