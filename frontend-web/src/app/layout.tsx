import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HOME-BMC — On-Premise Cloud Drive & Collaborative Office",
  description: "Self-hosted Cloud Drive & Collaborative Office Suite powered by ONLYOFFICE CE",
};

const PRE_PAINT = `
(function(){
  try {
    var t = localStorage.getItem('home_bmc_web_theme');
    if (t === 'dark') document.documentElement.classList.add('dark');
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
