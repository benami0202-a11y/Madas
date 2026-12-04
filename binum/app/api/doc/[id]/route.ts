import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Document link. Access is checked twice as the signed-in user: the documents row (RLS) and the
 * storage object (storage RLS). The resulting signed URL lives 60 seconds.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const supabase = await createClient();
  const { data: doc } = await supabase.from("documents").select("storage_path, file_name").eq("id", id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const { data, error } = await supabase.storage.from("docs").createSignedUrl(doc.storage_path, 60, { download: false });
  if (error || !data) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
