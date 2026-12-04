import "server-only";
import { redirect } from "next/navigation";
import { errMsg } from "@/lib/format";

export function back(path: string, kind: "error" | "ok", msg: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(msg)}`);
}
export function failIf(err: unknown, path: string) {
  if (err) back(path, "error", errMsg(err));
}
export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export const int = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === "" ? null : Number.parseInt(v, 10);
};
export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
