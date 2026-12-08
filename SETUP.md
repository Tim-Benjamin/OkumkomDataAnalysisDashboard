# Setup guide

Follow these steps in order. Each one ends with a check so you know it worked.
Time needed: about 45 minutes the first time.

---

## Step 0. What you need

| Tool | Why | Check it's installed |
|---|---|---|
| Node.js 20 or newer | Runs the app on your computer | `node -v` |
| Git | Saves versions of the code | `git --version` |
| VS Code (or any editor) | Edit the code | — |
| A **company** Google account | Owns Supabase and Google Cloud, so the system stays with Okumkom after your service | — |

> Use the company account, not your personal Gmail, for Supabase and Google Cloud.
> Get your supervisor's OK before putting real company data in Supabase.

---

## Step 1. Install the project

1. Unzip `okumkom-dashboard.zip` somewhere easy, e.g. `Documents/okumkom-dashboard`.
2. Open a terminal in that folder and run:

   ```bash
   npm install
   ```

**Check:** a `node_modules` folder appears and there are no red `ERR!` lines.

---

## Step 2. Create the Supabase project

1. Go to <https://supabase.com> and sign in with the company Google account.
2. Click **New project**.
   - Name: `okumkom-dashboard`
   - Database password: create a strong one and **save it somewhere safe** (a password manager).
   - Region: pick the one your supervisor approves (the closest available region gives the fastest app).
3. Wait about 2 minutes for it to finish setting up.

**Check:** the project dashboard opens without a "setting up" banner.

---

## Step 3. Create the tables (run the SQL)

1. In Supabase, open **SQL Editor → New query**.
2. Open `supabase/migrations/001_auth_roles.sql` from the project in VS Code, copy **everything**, paste it in, and click **Run**.

**Check:** it says *Success. No rows returned*. Then open **Table Editor**: you should see `profiles` (empty) and `roles` (3 rows: Admin, Stock Data Officer, Viewer).

> The script is safe to run again if you ever need to; it won't duplicate anything.

---

## Step 4. Connect the app to Supabase (.env)

1. In Supabase, go to **Project Settings → API** (on newer dashboards: **Project Settings → API Keys** and **Data API**).
2. Copy:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - **anon / publishable key** (the public one)
3. In the project folder, copy `.env.example` to a new file called `.env` and paste the values in:

   ```
   VITE_SUPABASE_URL=https://abcd1234.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
   ```

> **Never** put the `service_role` / secret key in `.env` or anywhere in the front end. It bypasses all the security rules.
> `.env` is already in `.gitignore`, so it won't be pushed to GitHub.

**Check:** run `npm run dev`, open <http://localhost:5173>. The sign-in page shows **without** the orange "Supabase isn't connected" box. (The Google button won't work until step 5.)

---

## Step 5. Turn on Google login

This has two halves: Google Cloud (creates the login keys) and Supabase (uses them).

### 5a. Google Cloud

1. Go to <https://console.cloud.google.com> with the company Google account.
2. Create a project: **Select a project → New project →** name it `Okumkom Dashboard`.
3. Open **APIs & Services → OAuth consent screen** (on newer consoles it's called **Google Auth Platform**).
   - App name: `Okumkom Data Dashboard`
   - User support email and developer contact: the company email
   - Audience / user type: **External**
   - Save. The default scopes (email, profile, openid) are all we need.
4. While the app is in **Testing**, only emails listed under **Test users** can sign in. Add your email and the stock officer's email there. (Later, click **Publish app** so any Google account can reach the "waiting for approval" screen. Approval is still controlled in our app.)
5. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**.
   - Application type: **Web application**
   - Name: `Okumkom Dashboard web`
   - **Authorized JavaScript origins:** `http://localhost:5173`
   - **Authorized redirect URIs:** `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`
     (copy the exact URL from Supabase in step 5b-2; it is shown on the Google provider page)
6. Click **Create** and copy the **Client ID** and **Client secret**.

### 5b. Supabase

1. In Supabase, go to **Authentication → Sign In / Providers** (older dashboards: **Authentication → Providers**).
2. Open **Google**, switch it **on**, paste the **Client ID** and **Client secret**, and **Save**. The **Callback URL** shown here is the one to paste into Google in step 5a-5.
3. Go to **Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:5173`
   - **Redirect URLs:** add `http://localhost:5173/**`

**Check:** on <http://localhost:5173>, click **Continue with Google**, choose your account, and you land on **"Waiting for approval"**. That is correct: nobody is approved yet.

---

## Step 6. Make yourself the first admin

1. In Supabase **SQL Editor → New query**, open `supabase/bootstrap_admin.sql`.
2. Change `YOUR_GOOGLE_EMAIL@gmail.com` to the email you just signed in with, then **Run**.

**Check:** the result shows your email with status `approved` and role `Admin`. Back in the app, click **Check again** on the waiting screen. You should land on the BSF overview with the dark pill sidebar, and see **Users** and **Roles** under Admin.

> You only do this once. From now on you approve people inside the app.

---

## Step 7. Approve the stock data officer

1. Ask the stock officer to open the app and sign in with Google. (While the Google app is in Testing, their email must be in the Test users list from step 5a-4.)
2. They will see "Waiting for approval".
3. You open **Admin → Users → Waiting**, choose **Stock Data Officer** in the dropdown, and click **Approve**.
4. They click **Check again** and they're in.

**Check:** they see both BSF and FFAA, but no **Admin** section.

Things to try:
- **Roles:** create a role such as "Farm Supervisor" with only BSF permissions, and assign it to someone. They will only see the BSF workspace.
- **Disable:** under **Active**, click **Disable**. That person is sent back to the waiting screen and can't read any data.

---

## Step 8. Save your work with Git

```bash
git init
git add .
git commit -m "Step 1: login, approval, roles and app shell"
```

Then create a **private** repository on GitHub (under the company account if there is one) and push to it, following GitHub's instructions. Never make it public.

---

## Step 9. Add the record tables (build step 2)

1. In Supabase **SQL Editor → New query**, paste everything from `supabase/migrations/002_records.sql` and click **Run**.
   It needs step 3 (`001_auth_roles.sql`) to have run first.

**Check:** *Success*. In **Table Editor** you now see the `bsf_…` and `ffaa_…` tables, plus `ffaa_categories` (20 rows), `ffaa_sectors` (8 rows) and `ffaa_programmes` (13 rows).

2. In the app, open **Data entry** in either workspace and save one test record.

**Check:** it appears under **Saved records** for this month, with your name in the Source column. Delete it afterwards (admins only) if it was just a test.

**How the forms work**

| Thing | What it does |
|---|---|
| One tab per record type | Each matches a tab of the stock officer's spreadsheet, with the same fields |
| Dropdowns with **+** | Suppliers, donors, customers, agencies and products are picked from a list. **+** adds a new one, so names are spelled the same every time |
| "Type or pick" fields | Free text, but earlier answers are suggested, e.g. waste type, feed type, cage ID |
| Calculated fields | Total weight, total value, sales total and meals are calculated, never typed |
| Batch ID on harvests | Required. Create the batch first under **Incubation batches** |
| Product on food received | Picking a product fills in its usual category, unit and kg per unit |
| Checks | No future dates, no negative quantities, percentages 0 to 100, hatch date after start date |
| Editing | Pencil icon in the table. Officers can edit; only admins can delete, so originals are kept |

## Step 10. Turn on importing (build step 3)

1. In Supabase **SQL Editor**, run `supabase/migrations/003_imports.sql`.
2. Run `npm install` again: this version adds one package (`read-excel-file`, which reads .xlsx files in the browser).

**Check:** open **Import** in the sidebar. You see the import types and an upload box.

**How an import works**

1. Pick the type of file and the **month it covers**.
2. Drop in the `.xlsx` file. From Google Sheets: **File → Download → Microsoft Excel (.xlsx)**.
3. For FFAA files, tick the tabs to read. Tabs for the chosen month are ticked for you.
4. Every row is checked and shown with a status:

| Status | Meaning | What happens |
|---|---|---|
| Ready | Clean row | Saved |
| Ready, with notes | Saved, but something was cleaned up: a blank date copied from the row above, "14-20/11/26" read as the 14th, "1kg" converted to grams, a spelling matched to the standard category | Saved; the note explains what changed |
| Needs fixing | Can't be saved as it is: a missing required field, a future date, a harvest without a batch | Skipped. A missing batch can be picked right in the table |
| Already imported | The same file, tab and row was imported before | Skipped, so re-uploading never doubles numbers |

5. Check the **New names** box. Suppliers, donors, products and batches not yet in the lists are created. If one is just a different spelling of an existing name, fix it in the file and upload again.
6. Click **Import**. Every record keeps the file name, tab and row number it came from, and the import appears under **Recent imports**.

**What is skipped on purpose:** the Daily Summary, Monthly Summary, dashboard and year-end report tabs. The app calculates those totals itself, so they can never disagree with the records.

**About "Agency #":** agencies are beneficiary organisations other than schools (prisons, orphanages and so on). Numbers in the *Agency #* column are imported as people served through agencies (channel: Agency).

## Step 11. Real reports (build step 4)

1. In Supabase **SQL Editor**, run `supabase/migrations/004_agency_types.sql` (adds an agency type: Prison, Orphanage, and so on).
2. Nothing else to install.

**Check:** after importing October, open **Overview**. The cards and charts show October's real numbers. On the 1st of a month, before anything is recorded, the cards show the latest month that has records and say so.

**What the pages show**

| Page | What it does |
|---|---|
| Overview | Weekly / Monthly / Yearly tabs. Four headline numbers with the change from the period before, and animated charts over the last 12 weeks, 12 months or 4 years |
| Reports | Pick a week, month or year. A full report with a summary table (this period vs the one before), production efficiency, batch conversion, waste by supplier and type (BSF), or category, sector, donors, people served and stock on hand (FFAA), plus data completeness |
| Print / PDF | Prints the report on white A4 pages, without the sidebar. Choose **Save as PDF** in the print window |
| CSV | Downloads one record type for the chosen period, with the source file and row of every record |

**How each number is calculated** is written next to it in the report. Every value is labelled **Measured** (recorded on the farm), **Calculated** (worked out from measured records) or **Estimate** (value in GHS, meals, unmeasured hatch rates), as the job description asks.

## Step 12. Monthly re-imports of the same workbook

Run `supabase/migrations/005_row_fingerprints.sql` in the SQL Editor.

The stock officer keeps **one workbook that grows every month**: all months are tabs, and November is filled in later in the same file. Here is how to import it.

**Every month, when the month is complete:**

1. Upload the latest copy of the workbook. The file name doesn't matter.
2. Pick the month that just ended. Only its tabs are ticked; leave the earlier months unticked.
3. Import.

**If you tick an earlier month again by mistake,** nothing is doubled. Each imported row stores a fingerprint of its tab and values, so rows already in the app show as *Already imported* and are skipped.

**If someone edited rows of a month already imported** (for example, added prices to October later):

- The preview shows a **Months that were imported before** box, e.g. *Food received · Oct 2026 — 17 already imported · this file has 17: 3 match, 14 new or changed*.
- An admin ticks **Replace Oct 2026**. This removes October's *imported* records and imports the tab again, so the edits come in and nothing is counted twice. Records typed into the app are never removed.
- Without Replace, the black bar warns that the changed rows would be counted twice.

> Rule of thumb: **new month → import it. Old month corrected → Replace it.**

## Step 13. Data quality (build step 5)

Run `supabase/migrations/006_data_quality.sql` in the SQL Editor.

**Check:** a **Data quality** link (clipboard icon) appears in the sidebar. The register already holds 10 discrepancies from the 30 November review, and the data-source register holds the 6 known sources.

| Tab | What it is | Who can change it |
|---|---|---|
| Discrepancy register | Every material discrepancy: date, dataset, description, cause, who follows up, corrective action, status. The follow-up is due 2 working days after the date identified, and the due date fills itself in. Overdue follow-ups are flagged | Anyone who can edit BSF or FFAA records |
| Data sources | Your Month 1 data-source register: where each dataset comes from, how often, who submits it, and access | Roles with **Manage data sources and the KPI tracker** (admins always) |
| KPI tracker | The 20 monthly KPIs from the job offer with their targets. Type the actual; the status (Met / Below target) is worked out for you. KPI 2 (completeness) and KPI 12 (discrepancy follow-up) can be filled from the app's own numbers. KPIs 16 and 17 are quarterly: enter them in Mar, Jun, Sep and Dec | Same as data sources. Your performance record, so the stock officer doesn't see it unless you give them that permission |
| Completeness | For any month, how complete each record type is, and which fields are most often missing | Read-only |

**First things to do:**

1. Assign each of the 10 starting discrepancies to someone, and set their status.
2. Fill in **Last received** for each data source.
3. Enter your November KPIs.

## Step 14. Analyst tools (build step 6)

Run `supabase/migrations/007_analyst_tools.sql` in the SQL Editor. (Already run on OkumkomDataApp on 5 December 2026; running it again is safe.)

**Check:** the sidebar shows **Batches** (BSF), **Donors** (FFAA), **Monthly report**, **Edit history** and, under Admin, **Names and duplicates**.

| Page | What it does | Who sees it |
|---|---|---|
| **Admin → Names and duplicates** | Suggests names that look like the same supplier, product or batch ("Manpalo farms" / "Manpalo Farm"). Merging moves every record to the kept name and saves the other spelling, so later imports match it. You can also add a spelling *before* importing | Admins |
| **Edit history** | Every record added, changed or deleted after this step: who, when, old → new value. Deleted records can be restored. Nobody can edit the history | Admins and roles with **Manage data sources and the KPI tracker** |
| **BSF → Batches** | Every batch from incubation to harvest: feed, larvae, frass, feed conversion, yield, days to harvest, compared with the average. Flags batches overdue for harvest (usual age + 7 days), harvested with no feeding recorded, or with only an ID. Charts temperature against hatch rate and larvae yield | Anyone who can view BSF |
| **FFAA → Donors** | What each donor and supplier gave, its value and meals, and how often their food arrives expired or with under 30 days left. Each one opens a printable statement for thank-you letters and funding reports | Anyone who can view FFAA |
| **Monthly report** | Both workspaces for one month: figures vs last month and targets, batches, donors, open discrepancies, the KPI tracker and files imported, with your summary and next-steps comments. Print → Save as PDF | Anyone who can view a workspace; comments need the data-quality permission |

Also new:

- **Targets** on each Overview (Monthly view): **Set targets** for every month, or one month only. The mark on each bar is where an even pace would put you today.
- **Workbook check** on every import: the BSF "Monthly Summary" tab and each FFAA tab's TOTAL row are compared with what the rows add up to. Differences are shown before you import and logged in the discrepancy register when you do (once; a re-import doesn't log them again).
- **Give out first** in the *Food going out* form: once a product is picked, the stock still on hand is listed by expiry date, and expired stock is flagged.
- **Batch codes** are matched without dashes, so `LC20260911-519` and `LC-20260911-519` are the same batch. A batch that an earlier import created with only its ID is filled in when its Incubation row arrives.

### Before importing BSF October

1. **Names and duplicates → BSF suppliers:** keep "Manpalo Farm" and "Aygapomah chop Bar" (or your chosen spelling), or add "Manpalo farms" and "Agyapomah" as other spellings.
2. Fix the four harvest rows with no batch ID, the harvest dated 12/12/2026 and the egg row with no cage ID, or pick the batches on the import screen.

### Updating your project to a new version

When you get a new zip:

1. Unzip it to a **new** folder.
2. Copy your `.env` file from the old folder into the new one.
3. In the new folder, run `npm install`, then `npm run dev`.
4. Run any new SQL file in `supabase/migrations/` that you haven't run yet, in number order.

Or, if you use Git: copy the new files over the old folder, then `git diff` shows exactly what changed.

## Step 15. Re-importing a month with its complete data

Run `supabase/migrations/008_clear_month.sql` in the SQL Editor. (Safe to run again.)

**Check:** as an admin, open **Import**. Under the upload box there is a **Clear a month** card.

There are two ways to bring in the full version of a month that was imported before with only part of its data.

**A. Replace while importing (usual way).** Upload the full file. The **Months that were imported before** box lists each record type and month already in the app. Tick **Replace** on each one. The month's imported records are removed and the file's rows go in. For **Incubation batches** the box says **Update saved batches**: saved batches are updated with the file's details (start date, egg weight, hatch rate …) instead of being skipped. Batches are never deleted this way, because other months' feedings and harvests may use them.

**B. Clear the month first, then import.** Use this when Replace doesn't catch everything, for example rows that an earlier import gave a wrong date.

1. **Import → Clear a month:** pick the month, keep the record types you want to clear ticked, and click **Preview**. The table shows exactly what would be removed and what is kept and why. Nothing is removed yet.
2. Click **Remove**. All or nothing: if anything fails, nothing is removed.
3. Import the file for that month as usual.

| Rule | Why |
|---|---|
| Only imported records are removed, unless you tick **Also remove records typed into the app** | Typed-in records are often the only copy |
| Records are picked by their own date (harvest date, feeding date …) | So clearing November never touches October's feedings |
| Batches are picked by start date and kept if records that are not being removed still use them | A batch started in November may be fed in December |
| Every removed record is in **Edit history** | Restore any of them from there |

**About the Workbook check.** It compares the file's **Monthly Summary** tab with what the importer read from the log tabs of the **same file**. It does not look at records already in the app, so Replace or Clear can't change it. When the two differ, the check now says why, row by row:

- **Not counted:** rows the importer skipped because they have a quantity but no date, batch or name, or because they are below the TOTAL row. Fix those rows in the file and upload again.
- **Counted, but not imported until fixed:** rows marked *Needs fixing*, for example a future date.
- **Counted, but dated outside the month:** the summary tab may only cover this month.
- If none of these explain it, the summary tab's own formula or a hand-typed figure is the likely cause.

## Step 16. Imports that save completely or not at all

Run `supabase/migrations/009_atomic_import.sql` in the SQL Editor. (Safe to run again.) **Do this before the next import:** the Import page needs it.

From now on an import saves in one go: Replace deletions, new names, batches, records and the import log. If any row can't be saved, **nothing** is saved. The database stays exactly as it was, and the import screen lists the rows that failed and why. Then you either:

- fix those rows in the file and upload it again, or
- click **Import the rest without these rows**.

**Check:** import any file. The done screen looks the same as before, and Import → Recent imports shows it.

## Step 17. Monthly workbook templates (BSF and FFAA)

**Import** (BSF workspace) → **Monthly workbook template** → **Download**. You get `BSF_<Month>_<Year>.xlsx` for the month picked above. It has the same tabs and headers as the farm's workbook, so it imports unchanged, plus these safeguards:

| Safeguard | Stops |
|---|---|
| Date columns accept only dates in that month, shown DD/MM/YYYY | Day and month swapped (3 Nov saved as 11 March) and dates from the wrong month |
| Daily Summary adds up the log tabs by formula, one row per day; Monthly Summary adds up the Daily Summary; both locked | Summaries typed by hand that drift from the logs (the November frass and feed differences) |
| Dropdowns for batch IDs (saved batches + this file's Incubation tab), feed types, suppliers, waste types, areas, quality; Y/N for Accepted | Misspelled names that become duplicates |
| Quantities must be numbers ≥ 0; percentages 0–100 | "180kg", "64%" and negative numbers |

**FFAA** (Import, in the FFAA workspace → **Monthly workbook templates**) has two buttons, both for the month picked above:

- **Food received and given out (inventory):** `FFAA_Inventory_<Month>_<Year>.xlsx`. It has `NOV DONATED` and `NOV PURCHASED` tabs (food in), a `NOV ISSUED` tab (food out) and a locked `NOV DASHBOARD` (totals, kg per category, received minus given out). The prefix follows the month. Total Weight = Quantity × Weight per Unit, and on purchases Total Price = Quantity × Unit Price, both by formula. Sector and Category must come from the app's lists. Donors, suppliers, products and units have dropdowns, and new names can still be typed. Expiry before the date received gets a warning. The TOTAL rows are formulas, so the Workbook check matches.
- **Beneficiary weekly record:** `FFAA_Beneficiaries_<Month>_<Year>.xlsx`. One month tab has a row per active programme and a block per week (TOTAL | Agency | Agency # | School | Direct), plus a Month total block. Weeks run Monday to Sunday. Days before the first Monday join week 1 (unless there are 4 or more of them), and a short last week joins the week before, so every count lands on the right week. TOTAL columns, the Month total and the TOTAL row are formulas and locked. Counts must be whole numbers.

**The ISSUED tab (food going out):** one row per product given out, spoiled or transferred: Date Issued, Product, Quantity, Unit, Weight per Unit (kg), Total Weight (kg) (a formula), Reason (Distributed / Spoiled / expired / Transferred / Other), Programme, Given To (Agency / School) and Recipient Type (Agency or School). It is imported with the rest of the inventory workbook as **Food going out** records. A new recipient is added as an agency or a school, following Recipient Type. Older files without an ISSUED tab import as before.

**Stock check (import preview):** for each product, it adds up stock before the month (records in the app) plus this file's rows in date order, with deliveries counted before food going out on the same day. Any row that gives out more than is in stock on that day is listed with its tab and row. Food received before records started in the app isn't known, so the first months may show shortfalls that aren't real. Typing an opening stock on the Data entry page (as a receipt dated before the month) fixes that.

Give the stock officers the new templates at the start of each month. A **Read me** tab inside explains how to fill it in. If Excel refuses a correct date, the computer reads dates as month/day: type the date as `2026-11-03` (year-month-day) instead.

## Step 18. Gap alerts

These need no setup. Gap alerts show where something is probably missing:

- **Import preview → Possible gaps:** checks the file before you import it.
- **Data quality → Gaps:** checks the records already saved, for any month.

| Alert | Meaning |
|---|---|
| No feeding logged *week* | A full week with no Larvae Rearing row while batches were in the rearing trays (first feeding to harvest, at least 3 days that week). This is how November's missing 180 kg would have shown up. |
| Harvest has larvae but no frass (or the reverse) | Every harvest gives both. |
| No waste received / no environment readings *week* | Worth a look. Only shown when the month has some of these at all. |
| FFAA: food given out but no people-served count (or the reverse) | A missing week in one of the two files. |

Only finished Monday-to-Sunday weeks with at least 5 days in the month are checked. A gap is a hint, not an error: the rows still import.

## Step 19. Keep the code private

1. On GitHub, open the repository → **Settings** → **General** → scroll to **Danger Zone** → **Change repository visibility** → **Make private**.
2. The project now includes a `.gitignore`, which keeps `.env`, `node_modules`, `dist` and spreadsheets (`.xlsx`, `.csv`) out of GitHub. It also includes a `.env.example` to copy into `.env` (step 4).
3. If a spreadsheet with real figures was ever pushed, making the repository private hides it. To remove it from the history as well, ask a developer.

**Check:** open the repository's address in a private/incognito browser window. GitHub should show "404 – page not found".

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Orange "Supabase isn't connected" box, or **Continue with Google does nothing** | The box now says exactly what is wrong. Most common: the file is named `.env.txt` or `.env.example` instead of `.env`; it's not in the same folder as `package.json`; or `npm run dev` wasn't restarted after saving it. Vite only reads `.env` when it starts. |
| Windows hides the real file name | In File Explorer turn on **View → File name extensions**. If you see `.env.txt`, rename it to `.env`. |
| "Should look like https://abcd1234.supabase.co" | Paste only the Project URL, without `/rest/v1` or anything after `.co`. |
| Google says **redirect_uri_mismatch** | The redirect URI in Google Cloud must be exactly the Supabase callback URL, including `https://` and `/auth/v1/callback`. |
| Google says **access blocked / app not verified** | The app is in Testing and that email isn't a Test user. Add it (step 5a-4). |
| After Google, you land back on the login page | Check **Site URL** and **Redirect URLs** in Supabase (step 5b-3). |
| Stuck on "Setting up your account…" | The SQL from step 3 didn't run, so no profile was created. Run it, then sign out and in again. |
| Approve button says "Choose a role before approving" | Pick a role in the dropdown first. |
| "You cannot change your own status or role" | That's on purpose. Another admin must change it, or use the SQL editor. |
| "There must always be at least one approved admin" | That's on purpose. Make someone else an admin first. |
| Data entry says "relation … does not exist" | Step 9 wasn't run. Run `002_records.sql`. |
| "You don't have permission to save this" | Your role is missing the **Add and edit records** permission for that workspace (Admin → Roles). |
| Harvest won't save without a batch | That's on purpose. Add the batch under **Incubation batches** first. |
| Import says "No records found" | Wrong import type or month, or the tabs weren't ticked. The message lists which tabs were read and why others were skipped. |
| Import says "Could not open the file" | The file isn't a real .xlsx (e.g. a renamed .csv or .xls). Download it again as Microsoft Excel (.xlsx). |
| "relation import_runs does not exist" | Step 10 wasn't run. Run `003_imports.sql`. |
| Import shows dates like **11 Feb** for a November file | The spreadsheet saved "2/11/26" as month/day. Since 2 December 2026 the importer swaps these back automatically and adds a note ("day and month swapped"). If you imported with an older version, take that import back (next row), then import the file again. |
| Re-imported a month but the old, partial records are still there | Tick **Replace** for each month in the preview, or use **Import → Clear a month** first (step 15). Only admins see either. |
| "Clear a month" says the database needs updating | Run `008_clear_month.sql` (step 15). |
| Rows land in odd months (Feb, Mar, Sep …) after an import | The wrong month was picked. Day/month-swapped dates are only put right for the month you pick. The import screen now starts on last month and warns when most rows are from another month. To clean up, take back that file with `undo_import` (next rows), then import again with the right month. |
| Import says the database needs updating (`run_import`) | Run `009_atomic_import.sql` (step 16). |
| "Nothing was saved: N rows could not be saved" | Expected when a row breaks a database rule: nothing is half-saved. Fix the listed rows, or click **Import the rest without these rows**. |
| Stock check lists a shortfall that isn't real | The product's earlier deliveries aren't in the app (records started later), or the product is spelled differently on the ISSUED tab. Pick the product from the dropdown; type an opening stock on Data entry if needed. |
| Template refuses a correct date | The computer reads dates month-first. Type it as `2026-11-03` (step 17). |
| Workbook check shows a difference after Replace | Expected: it compares the file with itself, not with the app. Read the reasons under the difference (step 15). |
| You need to take back a whole import | Run `supabase/undo_import.sql` once in the SQL Editor, then `select * from public.undo_import('FILE NAME.xlsx');` to preview and `select * from public.undo_import('FILE NAME.xlsx', p_dry_run => false);` to remove. Use the file name from **Import → Recent imports**. Add `p_from` / `p_to` dates to remove only part of a file. Typed-in records are never touched. |

---

## What comes next

| Step | What we build |
|---|---|
| 2 | ✅ BSF and FFAA tables in the database, plus the data-entry forms (Step 9 above) |
| 3 | ✅ Import: upload a month's spreadsheet, check every row, then save (Step 10 above) |
| 4 | ✅ Reports: weekly, monthly and yearly charts from real records, with PDF export (Step 11 above) |
| 5 | ✅ Data-quality page: completeness, discrepancy register and your KPI tracker (Step 13 above) |
| 6 | ✅ Analyst tools: merge duplicates, edit history, batch pages, donor statements, give-out-first, targets, workbook check, monthly report (Step 14 above) |
