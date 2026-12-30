import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Fonts are served by this app itself, so it also works without internet.
// The system fallbacks are listed last in tailwind.config.ts and globals.css, after the Khmer font.
const geistSans = localFont({
  src: [{ path: "./fonts/geist-latin.woff2", weight: "100 900" }, { path: "./fonts/geist-latin-ext.woff2", weight: "100 900" }],
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = localFont({
  src: [{ path: "./fonts/geist-mono-latin.woff2", weight: "100 900" }],
  variable: "--font-geist-mono",
  display: "swap",
});

const khmer = localFont({
  src: [{ path: "./fonts/kantumruy-pro-khmer.woff2", weight: "100 700" }],
  variable: "--font-khmer",
  display: "swap",
  declarations: [{ prop: "unicode-range", value: "U+1780-17FF, U+19E0-19FF, U+200B-200D, U+25CC" }],
});

export const metadata: Metadata = {
  title: "HOME-BMC — Administration Console",
  description: "Enterprise Administration Console for HOME-BMC On-Premise Cloud Drive & Collaborative Office Suite",
};

const PRE_PAINT = `
(function(){
  try {
    var t = localStorage.getItem('home_bmc_admin_theme');
    var el = document.documentElement;
    if (t === 'dark') el.classList.add('dark');
    var a = localStorage.getItem('home_bmc_accent');
    if (a) el.dataset.accent = a;
    var x = localStorage.getItem('home_bmc_text');
    if (x) el.dataset.text = x;
    if (localStorage.getItem('home_bmc_admin_locale') === 'km') el.lang = 'km';
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${khmer.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT }} />
      </head>
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
