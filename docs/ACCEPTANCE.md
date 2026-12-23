# Timekeeping Studio V4 acceptance

On 2026-12-23 all 12 V4 cases passed in Node 24 as part of 160 passing tests. The static build also passed. Fixtures are synthetic. Run `node --test test/v4-acceptance.test.mjs` for the numbered checks, `npm run check` for all unit checks and the build, then `npm run test:browser` for the Chromium workflow with a PDF text extractor.

| Case | Scenario | Verified result |
| --- | --- | --- |
| T01 | 22:00–06:30 with 15 minutes of paid rest | 8:30 worked, 8.50 decimal hours |
| T02 | Sunday 22:00–06:00 with a meal from 23:45 to 00:15 | 1:45 before Monday and 5:45 after |
| T03 | 45 and 35 hours at $20 | Weekly gross $950 and $700, total $1,650 |
| T04 | 30 hours at $20 and 15 at $26 | $990 base, $22 weighted rate, $55 premium, $1,045 gross |
| T05 | 38 hours worked and 8 paid leave | 0 overtime hours, 8 leave hours |
| T06 | New York, 2026-03-08, 01:30–03:30 | 120 wall minutes and 60 elapsed |
| T07 | 40-hour snapshot after 16 used, then 8 credited | 48 hours remaining |
| T08 | 78 hours, 8 scheduled, 80 max, 40 carryover | 6 skipped, 80 closing, then 40 expired and 40 retained |
| T09 | 08:00 start, 8 paid hours and 30-minute meal | 16:30 end |
| T10 | 09:00–12:00 and 11:55–14:00 | 5-minute overlap, totals unavailable |
| T11 | Three 20-minute shifts at $10 | $10.00 gross |
| T12 | Hide pay on a signed card | CSV, print HTML and XLSX retain hours and sign-off. Private notes and calculated pay are absent. Summary omits pay and notes. |

## Verification scope

The numbered suite checks the calculation engine and generated output. T04 additionally checks the weekly and biweekly breakdown. The displayed weighted rate is rounded for reading. The premium uses the unrounded rate. The screen-only explanation is omitted when pay is hidden or overtime is disabled.

For T12, the suite opens all XLSX package parts and checks for unexpected worksheets, formulas and sensitive fixture values. Browser verification also exercises real downloads and PDF printing. Editable JSON backups still contain private card data. Check free-text names, projects and signatures separately before sharing.

The preview retains noindex. Native desktop Excel rendering, physical printers, OS mail delivery and search indexing are outside these checks. The cross-engine workflow runs a separate browser smoke suite in Firefox and WebKit.
