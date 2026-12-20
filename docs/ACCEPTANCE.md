# Timekeeping Studio V3 local acceptance

Basis: owner’s final V3 blueprint (192 lines, timekeeping_suite_mvp_blueprint(4).md). All cases below use invented time cards, not payroll records.

| Module | Built entry point | Closed local checks |
| --- | --- | --- |
| Daily / Weekly Time Card | / | 320 px no horizontal overflow; actual In → Out → Unpaid meal → next shift keyboard order; 37h30m standard, 8h30m overnight, 06:30 next-day Clock Out; overlapping rows flagged and both PDF/CSV blocked; optional rounding is comparison only. |
| Biweekly | /biweekly-time-card-calculator/ | 390 px, independent 45h and 35h yield 5h + 0h overtime; hours and notes generate native 3-page Letter and A4 print files with repeating tables and intact signatures. |
| Manual overtime | /overtime-calculator/ | Real UI: $20 rate across 3 regular + 2 time-and-a-half + 1 double-time hours gives $160 before deductions. |
| PTO planner | /pto-accrual-calculator/ | Real UI: December 31 25.00 h, 8.00 h carryover, 10.00 h credit, 4.00 h future use gives 14.00 h; independent 30.00 h ceiling tested in units separately. |
| Templates | /timesheet-templates/ | Actual weekly editor 7 rows, actual biweekly editor 14 rows, monthly print-only, all four browser-downloaded PDFs match shipped bytes. |
| My Timesheets | /my-timesheets/ | Local save and reload, JSON file download, identical restore keeps data, corrupt restore refused with unchanged data, actual two browser tabs protect revision, copy next period, cancel/reopen/confirm local deletion. |

15 Node unit tests passed. Chrome / Chromium 143.0.7499.0 ran the end-to-end QA through the real built site in disposable browser profiles. CSV is actual downloaded bytes: UTF-8 BOM, quotes/formula safety, Chinese retained, hidden rates not present. Browser QA sees no off-origin requests, and both the local and Cloudflare serving templates prohibit scripted network transfers. Actual print produced 3 Letter pages (612 × 792 pt) and 3 A4 pages (~595.92 × 841.92 pt), with multiple real printed rows, repeated table headings, two workweek totals together on white paper, complete long notes and supervisor signature; no promotional content. Evidence in the review ZIP is all synthetic. Node storage failure tests include quota refusal and an unmodified prior save. DST/wage verification performed in the calculation tests, not native payroll software.

Preview privacy is deliberate: all nine HTML pages have noindex, follow; robots allows access to read the directives. No search engine submission, canonical/domain activation, analytics, ad code, user login, data collection, payment or backend. No public Contact action is enabled in the preview. No unsupported server or compliance promise. Monthly GitHub workflow is source only until repository accepts it.

Remaining release verification: GitHub initial single complete push, one authenticated GitHub check and Cloudflare noindex preview if separately cleared, and ordinary physical-device/alternate browser checks as needed. Native Firefox, WebKit, Windows Excel, OS clipboard/email and physical printer have not been claimed. Quota refusal was unit-tested, not by bloating a live storage profile. Formal payroll, financial or legal compliance is out of scope.
