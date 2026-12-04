import Link from "next/link";
import { requireCtx } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const sites = ctx.memberships.filter((m) => m.site);
  const nav: { href: string; label: string }[] = [];
  if (ctx.isManagement) {
    nav.push({ href: "/management", label: "לוח הנהלה" }, { href: "/management/stock", label: "מלאי כולל" }, { href: "/management/counts", label: "סטטוס ספירות" });
  }
  nav.push({ href: "/sites", label: ctx.isManagement ? "אתרים" : sites.length === 1 ? "האתר שלי" : "האתרים שלי" });
  nav.push({ href: "/alerts", label: "בדיקות ותקלות" }, { href: "/reports", label: "דוחות" });
  if (ctx.isAdmin) nav.push({ href: "/admin", label: "ניהול" });
  return (
    <>
      <header className="bg-brand-700 text-white sticky top-0 z-20 shadow">
        <div className="mx-auto max-w-6xl px-3 py-2 flex items-center gap-3">
          <Link href="/" className="font-extrabold text-lg whitespace-nowrap">בינום <span className="font-normal text-brand-100 text-sm hidden sm:inline">| מלאי ותקינות ציוד</span></Link>
          <nav className="flex-1 overflow-x-auto">
            <ul className="flex gap-1 text-sm">
              {nav.map((n) => (
                <li key={n.href}><Link href={n.href} className="block rounded-lg px-3 py-2 hover:bg-white/10 whitespace-nowrap">{n.label}</Link></li>
              ))}
            </ul>
          </nav>
          <form action="/auth/signout" method="post">
            <button className="text-xs rounded-lg px-2 py-1 hover:bg-white/10 whitespace-nowrap" title={ctx.email}>יציאה</button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-3 sm:p-5">{children}</main>
    </>
  );
}
