# Okumkom Data Dashboard

Data entry, import and reporting for **Okumkom BSF Farm** and **Food For All Africa (FFAA)**.

**Start here: [SETUP.md](SETUP.md)**, a step-by-step guide from an empty computer to a running app.

## Stack

| Part | Tool |
|---|---|
| Front end | React 18 + Vite 5 |
| Styling | Tailwind CSS 3 (Okumkom colours in `tailwind.config.js`) |
| Animation | Framer Motion |
| Smooth scrolling | Lenis |
| Charts | Recharts (animated) |
| Icons | lucide-react |
| Database, login, security | Supabase (Postgres, Google login, Row Level Security) |

## Brand

| Token | Colour | Used for |
|---|---|---|
| `brand-orange` | `#FFA901` | Active nav pill, highlights |
| `brand-green` | `#0A7858` | Sidebar, login panel, save buttons |
| `brand-ink` | `#111111` | Primary buttons, text |
| `brand-cream` | `#F0EDE4` | Page background |

## How access works

1. Anyone can sign in with Google, and gets a **pending** profile.
2. Pending, rejected and disabled users see only the waiting screen. The database blocks them from all data (Row Level Security), not just the screens.
3. An admin approves them on **Admin → Users** and picks a **role**.
4. A role is a set of permissions (`bsf.view`, `ffaa.import`, …), managed on **Admin → Roles**.
5. Safety rules in the database: nobody can change their own role or status, there is always at least one admin, and the Admin role can't lose admin rights.

## Folder map

```
supabase/
  migrations/001_auth_roles.sql   users, roles and approval rules (run once)
  migrations/002_records.sql      BSF and FFAA record tables and starting lists (run once)
  migrations/003_imports.sql      import history (run once)
  migrations/004_agency_types.sql agency type on partners (run once)
  migrations/005_row_fingerprints.sql  row fingerprints so re-uploading the same workbook never doubles numbers
  migrations/006_data_quality.sql discrepancy register, data sources, KPI tracker (+ the review's findings)
  migrations/007_analyst_tools.sql  other spellings + merge, edit history, monthly targets, report comments
  migrations/008_clear_month.sql  clear_month(): preview, then remove one month's records before re-importing it
  migrations/009_atomic_import.sql run_import(): the whole import in one transaction, all or nothing
  bootstrap_admin.sql             makes the first admin (run once)
  undo_import.sql                 undo_import(): preview, then remove what one file imported (optionally a date range)
src/
  App.jsx                         routes
  context/AuthContext.jsx         Google sign-in, session and profile
  components/Sidebar.jsx          expandable pill sidebar + BSF/FFAA switch
  components/AppLayout.jsx        page frame
  components/Guards.jsx           who can open which page
  pages/Login.jsx, Pending.jsx    sign-in and waiting-for-approval screens
  pages/Overview.jsx              workspace overview from real records
  pages/DataEntry.jsx             data-entry page (tabs per record type)
  components/records/             form, table and field engine used by every record type
  pages/Import.jsx                upload, preview, fix and import
  lib/importers/                  one parser per spreadsheet layout + clean.js (dates, numbers) + resolve.js (names, saving)
  pages/admin/Users.jsx, Roles.jsx
  lib/recordTypes.js              every record type and its fields; add a field here + in SQL
  lib/permissions.js              permission list (keep in sync with the SQL)
  lib/metrics.js                  every total and ratio on the overview and reports (formulas at the top)
  lib/periods.js                  weeks, months, years
  lib/useRecords.js               loads a workspace's records for a date range
  pages/Reports.jsx               weekly / monthly / yearly reports, print and CSV
  pages/Quality.jsx               discrepancy register, data sources, KPI tracker, completeness
  lib/quality.js                  the 20 KPIs, targets, working-day due dates
  components/charts.jsx           chart colours (colour-blind checked), KPI cards, charts, scatter, target bars
  pages/Batches.jsx, BatchDetail.jsx   BSF batches: status, alerts, temperature analysis, timeline
  lib/batches.js                  batch figures, overdue rule, averages, correlation (formulas at the top)
  pages/Donors.jsx, DonorStatement.jsx FFAA donors, expiry scores, printable statements
  lib/ffaa.js                     donor summaries, expiry classes, give-out-first (stock by expiry)
  components/records/FefoHint.jsx "Give out first" box in the Food going out form
  components/Targets.jsx, lib/targets.js  monthly targets on the Overview
  lib/importers/workbookCheck.js  workbook totals vs their rows; discrepancies logged on import
  components/ClearMonth.jsx       Import → Clear a month (admins)
  components/TemplateDownload.jsx Import → Monthly workbook templates (BSF; FFAA inventory and beneficiaries)
  components/GapList.jsx          gap alerts (import preview, Data quality → Gaps)
  lib/gaps.js                     gap rules: weeks with no feeding, harvests missing frass …
  lib/stockCheck.js               FFAA import: rows that give out more than is in stock
  lib/template/common.js          shared look and safeguards for the templates
  lib/template/bsfTemplate.js     builds the BSF monthly workbook (ExcelJS, loaded only on download)
  lib/template/ffaaTemplates.js   builds the FFAA inventory and beneficiary workbooks
  pages/ManagementReport.jsx      one-click monthly management report
  pages/History.jsx               edit history (from the audit_log table)
  pages/admin/Names.jsx, lib/similar.js   duplicate suggestions, merge, other spellings
```

## Scripts

```bash
npm run dev      # start at http://localhost:5173
npm run build    # production build in dist/
npm run preview  # preview the production build
```

## Build steps

- [x] **Step 1:** Google login, admin approval, roles, sidebar, workspace switch, overview preview
- [x] **Step 2:** BSF and FFAA tables and data-entry forms
- [x] **Step 3:** spreadsheet import with row-by-row checks
- [x] **Step 4:** weekly, monthly and yearly reports from real records, PDF export
- [x] **Step 5:** data-quality page, discrepancy register, KPI tracker
- [x] **Step 9:** FFAA food going out (ISSUED tab in the template, imported as stock issues), stock check in the import preview, .gitignore and .env.example
- [x] **Step 8:** all-or-nothing imports, monthly workbook templates with safeguards (BSF, FFAA inventory, FFAA beneficiaries), gap alerts
- [x] **Step 7:** clear a month before re-importing, Replace updates saved batches, workbook check explains its differences
- [x] **Step 6:** merge duplicates and other spellings, edit history, batch pages, donor statements, give-out-first, targets, workbook check on import, monthly management report
