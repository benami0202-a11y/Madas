import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "בינום | מלאי ותקינות ציוד",
  description: "מלאי, ספירות, בדיקות תקינות ותקלות לאתרי בינום",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1d5fbf" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <div className="flex-1 flex flex-col">{children}</div>
        <footer className="border-t border-slate-200 bg-white py-3 text-center text-xs text-slate-500">
          כל הזכויות שמורות לאריאל בן עמי
        </footer>
      </body>
    </html>
  );
}
