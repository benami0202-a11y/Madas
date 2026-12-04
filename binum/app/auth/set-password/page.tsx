import { setPassword } from "@/app/actions/auth";
import { Flash } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  return (
    <main className="flex-1 flex items-center justify-center p-4">
      <form action={setPassword} className="card p-5 space-y-4 w-full max-w-sm">
        <h1 className="text-xl font-bold">{t("הגדרת סיסמה")}</h1>
        <Flash sp={sp} />
        <div><label className="label">{t("סיסמה חדשה")}</label><input className="input" name="password" type="password" minLength={10} required dir="ltr" autoComplete="new-password" /></div>
        <div><label className="label">{t("אימות סיסמה")}</label><input className="input" name="password2" type="password" minLength={10} required dir="ltr" autoComplete="new-password" /></div>
        <button className="btn-primary w-full">{t("שמירה")}</button>
      </form>
    </main>
  );
}
