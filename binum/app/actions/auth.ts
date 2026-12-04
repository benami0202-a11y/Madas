"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { back, str } from "./util";

export async function signIn(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: str(fd, "email"), password: str(fd, "password") });
  if (error) back("/login", "error", "פרטי ההתחברות שגויים או שהמשתמש אינו פעיל");
  redirect("/");
}

export async function setPassword(fd: FormData) {
  const p1 = str(fd, "password"), p2 = str(fd, "password2");
  if (p1.length < 10) back("/auth/set-password", "error", "סיסמה באורך 10 תווים לפחות");
  if (p1 !== p2) back("/auth/set-password", "error", "הסיסמאות אינן תואמות");
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: p1 });
  if (error) back("/auth/set-password", "error", error.message);
  redirect("/");
}

export async function sendReset(fd: FormData) {
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(str(fd, "email"), {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=/auth/set-password`,
  });
  back("/login", "ok", "אם הכתובת רשומה במערכת, נשלח אליה קישור לאיפוס סיסמה");
}
