import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HOME-BMC — Administration Console",
  description: "Enterprise Administration Console for HOME-BMC On-Premise Cloud Drive & Collaborative Office Suite",
};

const PRE_PAINT = `
(function(){
  try {
    var t = localStorage.getItem('home_bmc_admin_theme');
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
