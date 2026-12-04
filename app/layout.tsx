import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mini Drive — fgakit",
  description: "Google Docs-style sharing for React apps on OpenFGA or SpiceDB: share dialog, access list and access explanations.",
};

// Apply the saved or system theme before the first paint.
const theme = `try{var t=localStorage.getItem("theme");document.documentElement.classList.toggle("dark",t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches)}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
    <body className="min-h-dvh bg-background font-sans text-foreground antialiased">{children}</body>
  </html>;
}
