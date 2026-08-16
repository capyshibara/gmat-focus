import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Clarity GMAT — deliberate practice for the current GMAT",
  description: "A private, local-first GMAT learning system for lessons, targeted drills, spaced review, error analysis, and realistic timed simulations.",
  applicationName: "Clarity GMAT",
  icons: { icon: "/favicon.png", shortcut: "/favicon.png", apple: "/favicon.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Clarity GMAT", statusBarStyle: "black-translucent" },
  openGraph: {
    type: "website",
    title: "Clarity GMAT",
    description: "Turn mistakes into clear next moves.",
    images: [{ url: "/og.png", width: 1733, height: 908, alt: "Clarity GMAT — turn mistakes into clear next moves." }],
  },
  twitter: { card: "summary_large_image", title: "Clarity GMAT", description: "Turn mistakes into clear next moves.", images: ["/og.png"] },
  other: { "theme-color": "#171a32" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#171a32" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className={`${geistSans.variable} ${geistMono.variable}`}>{children}</body></html>;
}
