import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PersonaPulse - Concordia Web Stress Tester",
  description: "Stress-test live webpages with DeepMind Concordia-grounded customer personas, Gemini 4 Computer Use, and Voice Design.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
