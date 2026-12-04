/**
 * Bulk import of sites and users (so ~40 sites need not be created one by one).
 *
 *   npx tsx --env-file=.env.local scripts/import.ts --sites import-templates/sites.csv
 *   npx tsx --env-file=.env.local scripts/import.ts --users import-templates/users.csv            # sends invitations
 *   npx tsx --env-file=.env.local scripts/import.ts --users users.csv --password 'Temp-Pass-1'    # dev only: no e-mail
 *
 * Idempotent: existing sites (by code) are updated; existing users (by e-mail) get their roles/sites updated.
 * Re-running never removes access; remove access in the admin screen.
 */
import { adminClient, env, readCsv } from "./lib";

const args = process.argv.slice(2);
const arg = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const admin = adminClient();
const yes = (v?: string) => /^(1|true|yes|כן|y)$/i.test((v ?? "").trim());

async function importSites(file: string) {
  const rows = readCsv(file);
  for (const r of rows) {
    if (!r.code || !r.name) { console.warn("שורה ללא code/name — דילוג", r); continue; }
    const { error } = await admin.from("sites").upsert(
      { code: r.code, name: r.name, address: r.address ?? "", active: r.active ? yes(r.active) : true },
      { onConflict: "code" },
    );
    if (error) throw new Error(`${r.code}: ${error.message}`);
    console.log(`✓ אתר ${r.code} — ${r.name}`);
  }
}

async function findUserByEmail(email: string) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const u = data.users.find((x) => x.email?.toLowerCase() === email.toLowerCase());
    if (u) return u;
    if (data.users.length < 1000) return null;
  }
  return null;
}

async function importUsers(file: string, password?: string) {
  const rows = readCsv(file);
  const { data: sites } = await admin.from("sites").select("id, code");
  const byCode = new Map((sites ?? []).map((s) => [s.code, s.id]));
  for (const r of rows) {
    const email = r.email?.toLowerCase();
    if (!email) continue;
    let user = await findUserByEmail(email);
    if (!user) {
      if (password) {
        const { data, error } = await admin.auth.admin.createUser({
          email, password, email_confirm: true, user_metadata: { full_name: r.full_name },
        });
        if (error) throw new Error(`${email}: ${error.message}`);
        user = data.user;
      } else {
        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
          data: { full_name: r.full_name },
          redirectTo: `${env("NEXT_PUBLIC_SITE_URL")}/auth/confirm?next=/auth/set-password`,
        });
        if (error) throw new Error(`${email}: ${error.message}`);
        user = data.user;
      }
    }
    const global = (r.global_access ?? "").trim();
    const { error: pe } = await admin.from("profiles").upsert({
      id: user!.id,
      full_name: r.full_name ?? "",
      job_title: r.job_title ?? "",
      phone: r.phone ?? "",
      is_admin: global === "admin",
      is_management: global === "management" || global === "management_edit",
      management_can_edit: global === "management_edit",
      active: true,
    });
    if (pe) throw new Error(`${email}: ${pe.message}`);
    const codes = (r.site_codes ?? "").split(/[;|]/).map((s) => s.trim()).filter(Boolean);
    for (const code of codes) {
      const siteId = byCode.get(code);
      if (!siteId) { console.warn(`  ! אתר ${code} לא קיים — דילוג (${email})`); continue; }
      const role = r.site_role === "inspector" ? "inspector" : "manager";
      const { error } = await admin.from("site_members").upsert({
        site_id: siteId, user_id: user!.id, role,
        can_record_inspections: r.can_record_inspections ? yes(r.can_record_inspections) : role === "inspector",
        can_approve_return: yes(r.can_approve_return),
      });
      if (error) throw new Error(`${email}/${code}: ${error.message}`);
    }
    console.log(`✓ משתמש ${email}${codes.length ? ` → ${codes.join(", ")}` : ""}${global ? ` [${global}]` : ""}`);
  }
}

const sitesFile = arg("--sites");
const usersFile = arg("--users");
if (!sitesFile && !usersFile) {
  console.log("שימוש: --sites <file.csv> ו/או --users <file.csv> [--password <temp>]");
  process.exit(1);
}
if (sitesFile) await importSites(sitesFile);
if (usersFile) await importUsers(usersFile, arg("--password"));
