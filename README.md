# Timekeeping Studio

A zero-runtime-dependency browser-local workbench for preparing Daily, Weekly and Biweekly time cards, a manual overtime worksheet, a PTO planner, four printable PDF files, and a personal timesheet shelf. It does not issue payroll, collect activity data, or advertise.

## Run and verify

Requires Node 24 for the local build/QA. Deploy only the generated static `dist/` through the free Pages static flow after verification. No server script runs in production.

```sh
npm run check
npm run serve
npm run test:browser
```

The optional local server binds to 127.0.0.1. Independent Chromium smoke requires Chromium/Chrome and `pdftotext`; set `CHROME_BIN` if Chrome is elsewhere. The release CI calls this test directly; absence of Chrome/parser fails rather than skipping. Set `WITNESS_DIR` to retain fictional 390px screenshot and PDF review files. The four completed Letter-format blank PDFs are shipped as assets; their optional Python generator is not run on Cloudflare.

## Rollback and editable backups

[Change #19](https://github.com/garrison2025/Timekeeping-Studio/pull/19) raised the per-card limit from 70 to 100 shift rows without changing the V1 backup version number or the browser storage key. A build from before #19 rejects a V1 backup containing any card with 71–100 rows. It will also refuse to open the local archive if such a card is already present, without removing or truncating the saved bytes. That is a compatibility error, not evidence the records were erased.

- Do not roll back to a build from before #19 if a browser may have a card with 71–100 rows. Select a last-known-good build that still supports 100 rows. For a rollback of an unrelated change, keep the 100-row reader and writer.
- If a pre-#19 build is already active, do not clear site data or delete, trim, or overwrite the backup. Return to a compatible build on the same origin and open **My Timesheets → Download JSON backup**. Keep a private original copy: the JSON can contain rates and notes. If recovering on a different origin or browser, use **Review restore** on a compatible build; the local archive does not follow automatically.
- A backup containing a card with 101 or more rows is outside the supported format. The current build rejects the whole file without adding or truncating records. Keep the original and do not assume it can be restored by this app.


### Independent workweeks and V2 rollback

- A Biweekly card uses V2 archive bytes only when at least one card has a saved independent workweek. Viewing a detached preview does not upgrade storage. Archives without a saved independent rule stay V1 and retain their existing calculation and export behavior.
- A compatible-but-read-only rollback baseline is [change #86](https://github.com/garrison2025/Timekeeping-Studio/pull/86). Keep that exact production artifact available before enabling saved V2 rules. On the original origin and browser, the baseline cannot edit or recalculate V2; **My Timesheets → Download JSON backup** exports its unchanged bytes as `timekeeping-original-v2-recovery.json`. Earlier builds cannot safely export or edit V2. Do not clear site data, trim or overwrite the backup, or select an older rollback. Return to a V2-capable build on the same origin to resume editing, or use **Review restore** to import the private V2 backup on a compatible destination. Preview hosts do not inherit production storage. Keep separate private V1 and V2 backups; the pre-upgrade backup lacks later changes.
- For an unrelated rollback, retain the V2 reader and writer. Turning off a saved rule is an explicit user action that changes its estimates; never automate it as a compatibility workaround. Only after explicitly removing the final saved rule does the archive become V1 again.

## Decision log (V3)

- Six product routes: `/`, `/biweekly-time-card-calculator/`, `/overtime-calculator/`, `/pto-accrual-calculator/`, `/timesheet-templates/`, `/my-timesheets/`. About, Privacy and Contact are supporting information only. Monthly remains a print-only PDF.
- All preview routes use HTML `noindex, follow`; robots.txt allows crawling so robots directives are readable. The browser shelf must remain noindex on any future launch. Canonical origin, production sitemap, Search Console, public Contact destination, ads and analytics are deliberately not activated or fabricated. No business data or anonymous events are transmitted. This privacy constraint overrides the V3 GA4 suggestion.
- Always count full paid rest within worked time; only enter bona fide unpaid meal time when appropriate. The screen separates paid non-worked leave and warns about ambiguous DST hours and cross-week meal attribution. See [U.S. Department of Labor, Hours Worked](https://www.dol.gov/agencies/whd/fact-sheets/22-flsa-hours-worked) and [Breaks and Meal Periods](https://www.dol.gov/general/topic/workhours/breaks).
- The optional standard federal estimate calculates independent consecutive 168-hour workweeks in elapsed mode and a clock-time estimate in wall mode; the chosen week boundary is the anchor. A daylight-saving transition can move the local displayed clock time of a later elapsed boundary. Mixed rates use total straight-time earnings divided by worked time, then half the weighted rate for excess hours. PTO is separately priced, not hours worked. Actual eligibility, exemptions, state rules, contract premiums, tips, nondiscretionary bonuses and payroll taxes are outside the tool. [U.S. Department of Labor, Overtime](https://www.dol.gov/agencies/whd/fact-sheets/23-flsa-overtime-pay).
- Rounding options compare only the displayed worked duration; PDF/CSV exports use exact integer minutes. Currency uses integer cents with whole-period, half-up monetary rounding per workweek for the workbench; manual worksheet rounds once for total. Independently rounded illustrative lines or weeks can differ by one cent from separately rounded totals.
- The PTO calculator only models the stated user-entered policy. Use credited balance as of the selected day. Pay frequency and next pay date determine the schedule; annual carryover on the selected plan-year start and the ongoing ceiling do different jobs. Choose the end-of-day snapshot or plan-year opening basis; a single undated use is deducted at the projection end. Dated use can be entered singly or in a list, never both. Each date applies carryover, then capped credit, then PTO debit; the ledger preserves each day's balance. No policy advice, eligibility determination, legal compliance statement or wage payment. [U.S. Department of Labor, Vacation Leave](https://www.dol.gov/general/topic/workhours/vacation_leave).
- Generic clock parsing/formatting and overnight arithmetic were adapted from the owner’s Portuguese Calculadora-de-Horas-Trabalhadas `src/utils/time.ts` blob `1627d8c4440dab022e6b0a61778c4cd0bdb7062e`; its regional night-shift/pay logic and app dependencies were not included.
- Reports use native print / Save as PDF. PDF/CSV hide rates and monetary estimates when requested. Plain-text summary and optional email compose link obey the same setting; Timekeeping Studio does not send mail. JSON backups preserve editable values, including rates, and should be kept private. The browser may clear storage; download a periodic backup.
- The single-key versioned backup loader validates before an exclusive write, adds missing IDs, leaves competing and identical data untouched, and detects data changed before same-record saves. A browser without Web Locks retains calculation/file export but won't save or mutate local data unsafely. No undocumented v0 migrator exists; unsupported versions fail explicitly while existing data stays unchanged.
- Maintenance is GitHub read-only, monthly on the third day at 03:23 Beijing (second day 19:23 UTC), in addition to push/PR checks. It builds, verifies unit boundaries and tests real Chromium PDF output; no external monitoring, database, billing or deployment workflow was added.

## Cross-engine verification

The dedicated cross-engine workflow runs the same generated site in Playwright's native Firefox and WebKit engines on GitHub-hosted Linux runners. It is scoped to relevant PR changes, a monthly read-only run and manual dispatch, and installs the pinned test-only browser tooling in CI; the website has no new runtime dependency. Reproduce after building with Python 3.12:

```sh
python -m pip install playwright==1.62.0
python -m playwright install --with-deps firefox webkit
python scripts/browser-cross-engine.py --engine firefox
python scripts/browser-cross-engine.py --engine webkit
```

Checks use isolated fabricated cards at a loopback origin in desktop and 390px narrow contexts (mobile emulation with touch for WebKit), and include real downloads, numeric examples, safe local storage, reopening and idempotent restore where Web Locks are available. A missing lock must produce a visible refusal and editable rescue download instead of an unsafe write. No off-origin request or page exception is allowed. WebKit on Linux is not a certification of native Safari or a physical iPhone/iPad. OS printing and physical-device testing remain separate.

### Search launch

Leave `TIMEKEEPING_PUBLIC_ORIGIN` unset on previews. Set it only in the production environment after verifying the custom domain and making the old origin's JSON backup flow available. Use the lowercase HTTPS origin without a trailing slash. This generates canonical links and a sitemap for 11 pages. My Timesheets remains crawlable and excluded from indexing. A build served on multiple hostnames has identical HTML on all of them. Keep the preview build separate during migration, then consolidate alternate hosts after confirming that existing users can recover their cards. Check the actual deployed host and Search Console separately.
