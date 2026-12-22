# Spreadsheet exports: Timekeeping Studio V4

## Choose the file for the job

- **Templates → Get blank weekly Excel / Get blank biweekly Excel**: Editable, formula-driven, hours-only documents. Enter a period start, up to one shift a day, and unpaid meal minutes. Punches are whole clock minutes. Out before In is treated as overnight. For identical punches, enter 1 in the 24 h shift column only for a real 24-hour shift. Do not use the blank workbook for payroll, split shifts, DST-adjusted time, overtime, or allocating overnight meal breaks across fixed workweeks. Totals group rows by the shift's start date.
- **Time Card / Biweekly → Download filled Excel**: A typed snapshot of the validated browser calculations, including each actual workweek that contributed. The underlying durations and money are numeric; report values are not reconstructed from rounded display text. Edit the source card and re-export to change the results.
- **Overtime → Download filled Excel / CSV or Print / Save PDF**: Manual multiplier worksheet. Displayed line amounts are rounded; the total applies the established single rounding after combining all lines. This does not calculate eligibility or formal payroll.
- **Monthly** remains static PDF only. The four previously approved PDFs are unchanged in this revision. The separate JSON backup is the only file used to restore editable local workbench data.

## Data boundaries

A time-only worksheet is generated from an explicit field projection. It does not contain pay columns, total pay, rates, salary formulas, salary formatting, system-generated pay statements, hidden sheets, external sheet references, macros, workbook properties, comments, or local identifiers. A time-only Time Card workbook does not include the Notes box. It keeps permitted project and identity fields as entered; check those and the manual worksheet's descriptions for any pay amounts entered as free text before sharing.

Cells containing user text are created as inline typed text. XML-illegal code points are replaced with the visible replacement character; valid line breaks, tabs, and Unicode are preserved. Formula cells in the blank templates are constructed by fixed local code and aren't derived from text supplied by the user. Invalid or incomplete punches show CHECK, not a misleading total. Adjacent valid shifts that overlap across midnight both show CHECK (including across the two display weeks); exact touching is allowed. The blank document cannot detect conflicts beyond the entered period. The affected week and period total also show CHECK in the net-minutes cell; the duration and decimal totals remain blank until repaired. An unaffected week continues to display its independently valid total. CHECK cells have a conditional red style.

No service dependency, data transmission, new route, workbench storage changes, analytics, or index change is part of these exports. This is not a V4 design revision.

## Verification and limits

Both existing npm run check and npm run test:browser include spreadsheet checks: fixed formula structure, ZIP CRC/part allowlist, Unicode handling, privacy, actual browser downloads, time-only PDF and CSV, and agreement with independent browser results. The standard tests require no Excel install. An actual native Microsoft Excel run is still pending; do not infer it from a successful XLSX generation, Google Sheets, or LibreOffice.

### Google Sheets native import — 2026-12-21

Imported the generated biweekly XLSX through Drive conversion, without rewriting its formulas. Used only fictional numeric time inputs. The imported Timesheet tab preserved the 10-row frozen header, numeric time/date formats, input validation and the CHECK conditional-format rule (custom formula).

| Scenario | Week 1 (min) | Week 2 (min) | Period |
|---|---:|---:|---|
| 09:00–17:00 with 30-min meal; 22:00–06:30 with 30-min meal; week 2 identical punches flagged 24 h with 60-min meal | 930 | 1380 | 2310 min / 38:30 / 38.50 h |
| Change first meal to 45 min | 915 | 1380 | 2295 min / 38:15 / 38.25 h |
| Change overnight meal to 600 min (exceeds shift) | CHECK | 1380 | CHECK; numeric duration and decimal total blank |
| Correct overnight meal to 30 min | 915 | 1380 | 2295 min / 38:15 / 38.25 h |

Native cell readback confirmed that invalid shift H12, week H25 and period H27 showed the red conditional-format style, while H26 remained numeric. No real user data was uploaded. This is Google Sheets recalculation evidence, not an Excel desktop certification.

### PR #89 overlap guard — Google Sheets native import, 2026-12-22

Imported the unmodified generated biweekly XLSX (overlap formulas from aafda451, on the 3352758 application baseline). Entered fictional minute-based punches directly in the native Timesheet tab, without changing any formula. The frozen 10-row header, time/date and number formats, input validation and red CHECK conditional-format rule survived import.

| Scenario (rows 17 and 18) | H17 | H18 | Week 1 | Week 2 | Period |
|---|---:|---:|---:|---:|---:|
| 08:00–08:00, explicit 24 h; next 07:59–16:00 | CHECK | CHECK | CHECK | CHECK | CHECK |
| Change next start to 08:00 | 1440 | 480 | 1440 | 480 | 1920 min / 32 h |
| 22:00–06:00; next 05:59–14:00 | CHECK | CHECK | CHECK | CHECK | CHECK |
| Change next start to 06:00 | 480 | 480 | 480 | 480 | 960 min / 16 h |
| Change next start to 06:01 | 480 | 479 | 480 | 479 | 959 min |
| Invalid 600-minute meal in overnight shift; next 05:00–14:00 | CHECK | 540 | CHECK | 540 | CHECK |

Values are minutes unless stated otherwise. Native cell readback confirmed that affected decimal/duration totals were blank while CHECK was displayed; valid totals returned after the edits, and the red conditional-format background appeared only for CHECK. The independently valid second week remained numeric when the first shift was invalid. This is evidence for native Google Sheets recalculation, not a Microsoft Excel desktop certification.

Re-run the optional native LibreOffice witness with `npm run build && python3 scripts/xlsx-recalc-witness.py`. It includes ordinary, exact-touch, one-minute-gap, one-minute-overlap, midnight-touch, invalid-neighbor and 24-hour divider cases. The expanded native witness ran to completion on 2026-12-22 in LibreOfficeDev 26.8.0.0.alpha0 (engine build 2c87e51eeaa2b413ff4ae097b2705eea1995d8e5). All 18 generated, independently populated workbook files recalculated and passed their exact cell assertions, including both 24-hour divider cases. The previous 240-second run timed out before all files were converted; the committed 600-second limit was sufficient. The expanded witness remains separate from the mandatory Node test suite. Native Microsoft Excel desktop remains pending.
