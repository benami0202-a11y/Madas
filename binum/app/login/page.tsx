import { signIn, sendReset } from "@/app/actions/auth";
import { Flash } from "@/components/ui";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="text-3xl font-extrabold text-brand-700">בינום</div>
          <div className="text-slate-600">מלאי ותקינות ציוד</div>
        </div>
        <Flash sp={sp} />
        <form action={signIn} className="card p-5 space-y-4">
          <div>
            <label className="label" htmlFor="email">דוא״ל</label>
            <input className="input" id="email" name="email" type="email" autoComplete="email" required dir="ltr" />
          </div>
          <div>
            <label className="label" htmlFor="password">סיסמה</label>
            <input className="input" id="password" name="password" type="password" autoComplete="current-password" required dir="ltr" />
          </div>
          <button className="btn-primary w-full">כניסה</button>
          <p className="text-xs text-slate-500">אין הרשמה עצמית. משתמשים מצטרפים בהזמנה של מנהל המערכת.</p>
        </form>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-brand-600">שכחתי סיסמה</summary>
          <form action={sendReset} className="mt-2 flex gap-2">
            <input className="input" name="email" type="email" placeholder="דוא״ל" required dir="ltr" />
            <button className="btn-secondary">שליחה</button>
          </form>
        </details>
      </div>
    </main>
  );
}
