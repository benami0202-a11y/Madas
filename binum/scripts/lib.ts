import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name} (run with --env-file=.env.local)`);
  return v;
}

export function adminClient(): SupabaseClient {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function userClient(email: string, password: string): Promise<SupabaseClient> {
  const c = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}

/** Minimal RFC-4180 CSV parser (quotes, commas, newlines in quotes, BOM). */
export function parseCsv(text: string): Record<string, string>[] {
  text = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  const [head, ...body] = rows;
  const keys = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export function readCsv(file: string) {
  return parseCsv(readFileSync(file, "utf8"));
}

/** Uploads catalog-images/NN.jpg to the private "catalog" bucket as base/NN.jpg. */
export async function uploadCatalogImages(admin: SupabaseClient, dir = path.join(process.cwd(), "catalog-images")) {
  const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
  for (const f of files) {
    const { error } = await admin.storage
      .from("catalog")
      .upload(`base/${f}`, readFileSync(path.join(dir, f)), { contentType: "image/jpeg", upsert: true });
    if (error) throw new Error(`upload ${f}: ${error.message}`);
  }
  return files.length;
}
