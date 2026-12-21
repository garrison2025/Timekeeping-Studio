# Spreadsheet exports: Timekeeping Studio V4

## Choose the file for the job

- **Templates → Get blank weekly Excel / Get blank biweekly Excel**: Editable, formula-driven, hours-only documents. Enter a period start, up to one shift a day, and unpaid meal minutes. Punches are whole clock minutes. Out before In is treated as overnight. For identical punches, enter 1 in the 24 h shift column only for a real 24-hour shift. Do not use the blank workbook for payroll, split shifts, DST-adjusted time, overtime, or allocating overnight meal breaks across fixed workweeks. Totals group rows by the shift's start date.
- **Time Card / Biweekly → Download filled Excel**: A typed snapshot of the validated browser calculations, including each actual workweek that contributed. The underlying durations and money are numeric; report values are not reconstructed from rounded display text. Edit the source card and re-export to change the results.
- **Overtime → Download filled Excel / CSV or Print / Save PDF**: Manual multiplier worksheet. Displayed line amounts are rounded; the total applies the established single rounding after combining all lines. This does not calculate eligibility or formal payroll.
- **Monthly** remains static PDF only. The four previously approved PDFs are unchanged in this revision. The separate JSON backup is the only file used to restore editable local workbench data.

## Data boundaries

A time-only worksheet is generated from an explicit field projection. It does not contain pay columns, total pay, rates, salary formulas, salary formatting, system-generated pay statements, hidden sheets, external sheet references, macros, workbook properties, comments, or local identifiers. A time-only Time Card workbook does not include the Notes box. It keeps permitted project and identity fields as entered; check those and the manual worksheet's descriptions for any pay amounts entered as free text before sharing.

Cells containing user text are created as inline typed text. XML-illegal code points are replaced with the visible replacement character; valid line breaks, tabs, and Unicode are preserved. Formula cells in the blank templates are constructed by fixed local code and aren't derived from text supplied by the user. Invalid or incomplete punches show CHECK, not a misleading total. The affected week and period total also show CHECK in the net-minutes cell; the duration and decimal totals remain blank until repaired. An unaffected week continues to display its independently valid total. CHECK cells have a conditional red style.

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
