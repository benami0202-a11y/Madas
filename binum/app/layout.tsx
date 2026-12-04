import type { Metadata, Viewport } from "next";
import "./globals.css";
import { getLocale } from "@/lib/i18n/server";
import { LOCALES } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/client";

export const metadata: Metadata = {
  title: "בינום | מלאי ותקינות ציוד",
  description: "Binum — equipment inventory & safety checks",
  applicationName: "בינום",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "בינום", statusBarStyle: "default" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#133a82" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={LOCALES[locale].dir} className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <I18nProvider locale={locale}>
          <div className="flex-1 flex flex-col">{children}</div>
        </I18nProvider>
        <footer className="border-t border-slate-200/80 bg-white/80 backdrop-blur py-3 text-center text-xs text-slate-500" dir="rtl" lang="he">
          כל הזכויות שמורות לאריאל בן עמי
        </footer>
      </body>
    </html>
  );
}
