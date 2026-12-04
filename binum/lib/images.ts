import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Short-lived signed URLs, created as the user (storage RLS applies). Missing/forbidden → absent from map. */
export async function signPaths(supabase: SupabaseClient, bucket: "catalog" | "docs", paths: (string | null | undefined)[], ttl = 3600) {
  const uniq = [...new Set(paths.filter((p): p is string => !!p))];
  const map = new Map<string, string>();
  if (!uniq.length) return map;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(uniq, ttl);
  for (const r of data ?? []) if (r.signedUrl && r.path && !r.error) map.set(r.path, r.signedUrl);
  return map;
}
