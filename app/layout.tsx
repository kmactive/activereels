import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { captionFontVars } from "./fonts";
import { TopBar } from "@/components/TopBar";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });

export const metadata: Metadata = {
  title: "ActiveDesign",
  description: "AI B-roll editor by KM Active Design",
};

// Applies the saved theme before paint (dark by default).
const themeScript = `try{var t=localStorage.getItem('ad-theme')||'dark';if(t==='dark')document.documentElement.classList.add('dark')}catch(e){document.documentElement.classList.add('dark')}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${captionFontVars} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <TopBar />
        <main className="flex-1 w-full max-w-7xl mx-auto px-5 sm:px-8 pb-16">{children}</main>
      </body>
    </html>
  );
}
