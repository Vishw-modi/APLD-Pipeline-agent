import type { Metadata } from "next";
import "./globals.css";
import Header from "@/components/Header";

export const metadata: Metadata = {
  title: "APLD Analytics Pipeline — KMK",
  description:
    "AI-powered analytics pipeline for Anonymized Patient Level Data (APLD) analysis including market sizing, switch analysis, adherence, and more.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-surface font-sans">
        <Header />
        <main className="flex-1">{children}</main>
      </body>
    </html>
  );
}
