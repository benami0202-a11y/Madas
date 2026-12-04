# ייבוא אתרים ומשתמשים

**sites.csv**: `code` (מזהה ייחודי), `name`, `address`, `active` (כן/לא).

**users.csv**:
- `global_access`: ריק = רק האתרים ב־`site_codes`; `management` = צפייה וייצוא בכל האתרים; `management_edit` = גם עריכה רוחבית; `admin` = מנהל מערכת.
- `site_codes`: קודי אתרים מופרדים ב־`;`.
- `site_role`: `manager` (מנהל אתר/פרויקט) או `inspector` (בודק/ממונה בטיחות).
- `can_record_inspections`, `can_approve_return`: כן/לא. הארגון קובע מי מוסמך.

הרצה (שולח הזמנות במייל):
```bash
npx tsx --env-file=.env.local scripts/import.ts --sites import-templates/sites.csv --users import-templates/users.csv
```
