import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const t = await getT();
  const sites = ctx.memberships.filter((m) => m.site);
  const nav: { href: string; label: string; icon: string }[] = [];
  if (ctx.isManagement) {
    nav.push({ href: "/management", label: t("לוח הנהלה"), icon: "📊" }, { href: "/management/stock", label: t("מלאי כולל"), icon: "📦" }, { href: "/management/counts", label: t("סטטוס ספירות"), icon: "📋" });
  }
  nav.push({ href: "/sites", label: ctx.isManagement ? t("אתרים") : sites.length === 1 ? t("האתר שלי") : t("האתרים שלי"), icon: "🏗️" });
  nav.push({ href: "/alerts", label: t("בדיקות ותקלות"), icon: "✅" }, { href: "/reports", label: t("דוחות"), icon: "📄" });
  if (ctx.isAdmin) nav.push({ href: "/admin", label: t("ניהול"), icon: "⚙️" });
  return (
    <>
      <header className="sticky top-0 z-20 bg-gradient-to-l from-brand-900 via-brand-800 to-brand-700 text-white shadow-lg shadow-brand-900/20">
        <div className="mx-auto max-w-6xl px-3 py-2 flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1">
          <Link href="/" className="flex items-center gap-2 whitespace-nowrap me-auto sm:me-0">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-400 text-brand-900 font-black text-lg shadow">ב</span>
            <span className="leading-tight">
              <span className="block font-extrabold text-lg">{t("בינום")}</span>
              <span className="hidden sm:block text-[11px] text-brand-100">{t("מלאי ותקינות ציוד")}</span>
            </span>
          </Link>
          <nav className="order-last w-full sm:order-none sm:w-auto sm:flex-1 overflow-x-auto -mx-1 sm:mx-0 border-t border-white/10 sm:border-0 pt-1 sm:pt-0">
            <ul className="flex flex-wrap sm:flex-nowrap gap-x-0.5 gap-y-0 sm:gap-1 text-[13px] sm:text-sm">
              {nav.map((n) => (
                <li key={n.href}><Link href={n.href} className="flex items-center gap-1 sm:gap-1.5 rounded-lg px-2 py-1.5 sm:px-3 sm:py-2 hover:bg-white/10 whitespace-nowrap"><span aria-hidden>{n.icon}</span>{n.label}</Link></li>
              ))}
            </ul>
          </nav>
          <LanguageSwitcher />
          <Link href="/auth/set-password" className="text-xs rounded-lg px-2 py-1.5 hover:bg-white/10 whitespace-nowrap" title={t("שינוי סיסמה")}><span aria-hidden>🔑</span><span className="hidden sm:inline"> {t("שינוי סיסמה")}</span></Link>
          <form action="/auth/signout" method="post">
            <button className="text-xs rounded-lg px-2 py-1.5 hover:bg-white/10 whitespace-nowrap" title={ctx.email}>{t("התנתקות")}</button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-3 sm:p-5">{children}</main>
    </>
  );
}
