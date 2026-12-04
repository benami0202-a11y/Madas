import { signIn, sendReset } from "@/app/actions/auth";
import { Flash } from "@/components/ui";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { getT } from "@/lib/i18n/server";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; next?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  return (
    <main className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex justify-end mb-3"><LanguageSwitcher tone="light" /></div>
        <div className="text-center mb-6">
          <div aria-hidden className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-900 text-accent-400 text-3xl font-black shadow-xl shadow-brand-700/30">ב</div>
          <div className="text-3xl font-extrabold text-brand-800">{t("בינום")}</div>
          <div className="text-slate-600">{t("מלאי ותקינות ציוד")}</div>
        </div>
        <Flash sp={sp} />
        <form action={signIn} className="card p-5 space-y-4">
          {sp.next && <input type="hidden" name="next" value={sp.next} />}
          <div>
            <label className="label" htmlFor="email">{t("דוא״ל")}</label>
            <input className="input" id="email" name="email" type="email" autoComplete="email" required dir="ltr" />
          </div>
          <div>
            <label className="label" htmlFor="password">{t("סיסמה")}</label>
            <input className="input" id="password" name="password" type="password" autoComplete="current-password" required dir="ltr" />
          </div>
          <button className="btn-primary w-full" data-testid="login">{t("כניסה")}</button>
          <p className="text-xs text-slate-500">{t("אין הרשמה עצמית. משתמשים מצטרפים בהזמנה של מנהל המערכת.")}</p>
        </form>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-brand-600">{t("שכחתי סיסמה")}</summary>
          <form action={sendReset} className="mt-2 flex gap-2">
            <input className="input" name="email" type="email" placeholder={t("דוא״ל")} required dir="ltr" />
            <button className="btn-secondary">{t("שליחה")}</button>
          </form>
        </details>
      </div>
    </main>
  );
}
