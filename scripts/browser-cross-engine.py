"""Cross-engine smoke on isolated loopback data; no production network or user records."""
import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = "FICTIONAL-WAGE-NOTE-CROSS-ENGINE"
EMPLOYEE = "=4+4 中文"


def check_card_controls(page, base, mobile):
    page.goto(base + "/biweekly-time-card-calculator/?template=biweekly")
    expect(page.locator("#shift-13")).to_be_attached()
    for deck in page.locator(".fold-heading + .fold-week").all():
        assert deck.evaluate("""week => {
            const days = [...week.querySelectorAll('.fold-day')].map(el => el.getBoundingClientRect());
            return days.length === 7 && days[0].width > 0 &&
                days.every(r => Math.abs(r.top-days[0].top)<1 && Math.abs(r.width-days[0].width)<2) &&
                week.querySelector('.chosen .fold-inputs').getBoundingClientRect().top >= days[0].bottom;
        }""")
    if mobile:
        page.locator(".edit-period").click()
        expect(page.locator("#period-start")).to_be_visible()
        page.locator("#shift-6 .fold-day").click()
        expect(page.locator("#shift-6 .fold-day")).to_have_attribute("aria-expanded", "true")
    page.locator('.compact-toggle[aria-controls~="shift-presets"]').click()
    # Set a stable Monday and exercise the same input/change listeners as the picker.
    def edit(selector, value):
        page.locator(selector).evaluate("""(el, value) => {
            el.value=value;
            for(const event of ['input','change']) el.dispatchEvent(new Event(event,{bubbles:true}));
        }""", value)

    def field(i, key):
        return f'[data-row="{i}"][data-key="{key}"]'

    edit("#period-start", "2026-12-07")
    edit(field(7, "in"), "09:00")
    edit(field(7, "out"), "17:00")
    page.locator("#apply-monday").click()
    expect(page.locator(field(11, "in"))).to_have_value("09:00")
    expect(page.locator(field(1, "in"))).to_have_value("")
    edit(field(0, "in"), "08:00")
    edit(field(0, "out"), "16:00")
    page.locator("#fill-week").select_option("0")
    page.locator("#apply-monday").click()
    expect(page.locator(field(1, "in"))).to_have_value("08:00")
    expect(page.locator(field(8, "in"))).to_have_value("09:00")
    edit(field(6, "date"), "2026-12-12")
    for i in [5, 6]:
        edit(field(i, "kind"), "leave")
        edit(field(i, "leaveMinutes"), "960")
    expect(page.locator("#totals")).to_contain_text("24 hours per date")
    for target in ["#csv", "#print", "#xlsx", "#copy-summary"]:
        expect(page.locator(target)).to_be_disabled()
    for i in [5, 6]:
        edit(field(i, "leaveMinutes"), "480")
    expect(page.locator("#csv")).to_be_disabled()
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    expect(page.locator("#print-report")).to_contain_text("Check paid leave before printing")
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    page.locator("#leave-reviewed").check()
    expect(page.locator("#csv")).to_be_enabled()
    edit(field(0, "out"), "16:15")
    expect(page.locator("#csv")).to_be_disabled()
    edit(field(6, "leaveMinutes"), "300")
    expect(page.locator("#csv")).to_be_enabled()


    page = page.context.new_page()
    page.goto(base + "/?template=weekly")
    expect(page.locator("#shift-6")).to_be_attached()
    edit("#period-start", "2026-11-01")
    edit("#time-mode", "elapsed")
    edit("#zone", "America/New_York")
    page.locator("#show-project").evaluate("el=>{if(!el.checked)el.click()}")
    page.locator("#federal").evaluate("el=>{if(!el.checked)el.click()}")
    for i in range(5):
        edit(field(i,"in"), "00:00")
        edit(field(i,"out"), "09:00")
        edit(field(i,"rate"), "20")
        edit(field(i,"project"), "Alpha" if i==0 else "Beta")
    page.locator("#advanced-shifts > summary").click()
    page.locator('[data-breaks="0"]').click()
    dialog = page.locator("dialog[open]")
    expect(dialog).to_be_visible()
    for i, value in enumerate(["01:45","01:15","03:00","03:15"]):
        dialog.locator("input").nth(i).fill(value)
    expect(dialog).to_contain_text("occurs twice")
    dialog.locator("select").nth(0).select_option("a")
    dialog.locator("select").nth(1).select_option("b")
    expect(dialog).to_contain_text("45 min unpaid")
    assert dialog.evaluate("d=>d.scrollWidth<=d.clientWidth+1")
    dialog.get_by_role("button", name="Save breaks").click()
    expect(page.locator("#project-summary")).to_contain_text("$185.00 base")
    expect(page.locator("#project-summary")).to_contain_text("$10.73 overtime")
    page.locator("#hide-rate").evaluate("el=>el.click()")
    expect(page.locator("#project-summary")).not_to_contain_text("$")
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    print("Repeated-hour breaks and project premium checks passed", flush=True)


def check_weekly_timeline(browser, base):
    # Keep the sample and locally saved rate independent of the archive fixtures.
    with browser.new_context(locale="en-US", reduced_motion="reduce") as isolated:
        isolated.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
        page = isolated.new_page()
        page.goto(base + "/")
        view = page.locator("#morning")
        def shift(i, start, end):
            view.locator(".block-day").nth(i).click()
            row = view.locator(".day-row").nth(i)
            row.locator(".in").fill(start)
            row.locator(".out").fill(end)
            return row

        expect(view.locator("#sumTotal")).to_have_text("0.00h")
        view.locator("#previewWeek").click()
        expect(view.locator(".time-block")).to_have_count(6)
        shift(5, "22:00", "06:00")
        expect(view.locator(".ot-part")).to_have_count(2)
        shift(6, "22:00", "06:00")
        expect(view.locator("#sumOt")).to_have_text("10.00h")
        expect(view.locator(".ot-part")).to_have_count(3)
        expect(view.locator("#rate")).to_have_value("20")
        view.locator("#startBlank").click()
        view.locator("#rate").fill("20")
        view.locator("#rate").press("Tab")
        shift(0, "09:00", "17:00")
        expect(view.locator("#sumGross")).to_contain_text("160.00")
        page.wait_for_url('**/?id=*')
        expect(view.locator('.status-badge')).to_contain_text('Saved')
        page.reload()
        expect(page.locator('#editor-switch')).to_be_visible()
        if not view.locator('.block-day').first.is_visible():
            page.locator("#editor-switch").click()
        row = shift(1, "09:00", "17:00")
        expect(view.locator("#sumGross")).to_contain_text("320.00")
        row.locator(".in").fill("")
        row.locator(".out").fill("")
        expect(view.locator("#sumGross")).to_contain_text("160.00")
        expect(view.locator("[data-export]").first).to_have_attribute("aria-disabled", "false")
        # A fractional break cannot be saved or bypassed through another editor.
        row = shift(0, "09:00", "17:00")
        row.locator(".brk").fill("1.5")
        row.locator(".out").fill("18:00")
        expect(view.locator(".status-badge")).to_have_text("Not saved")
        view.locator("[data-export=csv]").press("Enter")
        expect(row.locator(".brk")).to_be_focused()
        page.locator("#editor-switch").click()
        expect(row).to_be_visible()
        expect(page.locator("#csv")).to_be_disabled()
        row.locator(".brk").fill("30")
        expect(view.locator("#sumTotal")).to_have_text("8.50h")
        expect(page.locator("#csv")).to_be_enabled()
        row.locator(".brk").fill("")
        view.locator(".block-day").first.click()
        row = shift(0, "09:00", "08:50")
        view.locator(".time-block").first.press("Shift+ArrowRight")
        expect(row.locator(".out")).to_have_value("08:50")
        expect(row.locator(".row-warn")).to_be_visible()


def run(engine, base, mode):
    mobile = mode == "narrow"
    settings = {"viewport": {"width": 390 if mobile else 1280, "height": 844},
                "locale": "en-US", "timezone_id": "America/New_York",
                "accept_downloads": True}
    if mobile and engine.name == "webkit":
        settings.update(is_mobile=True, has_touch=True, device_scale_factor=2)

    with engine.launch() as browser, browser.new_context(**settings) as context, TemporaryDirectory() as temp:
        if not mobile:
            check_weekly_timeline(browser, base)
        errors, external, failed = [], [], []
        page = context.new_page()
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        context.on("requestfailed", lambda req: failed.append((req.url, req.failure)))

        def observe(req):
            if not req.url.startswith((base + "/", "blob:" + base + "/", "data:", "about:blank")):
                external.append(req.url)

        context.on("request", observe)
        # Block an unexpected network request even if a future regression tries it.
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())

        def go(path, ready):
            response = page.goto(base + path, wait_until="load")
            assert response and response.ok, path
            if ready == "#examples > summary":
                if path == "/":
                    expect(page.locator("#morning .block-day").first).to_be_visible()
                    expect(page.locator("#morning .time-block")).to_have_count(0)
                    page.locator("#morning .block-day").nth(5).click()
                    expect(page.locator("#morning #entry-5")).to_be_visible()
                    expect(page.locator("#morning #entry-0")).to_be_hidden()
                    page.locator("#editor-switch").click()
                expect(page.locator(".chosen input").first).to_be_visible()
                page.locator('.compact-toggle[aria-controls~="shift-presets"]').click()
            expect(page.locator(ready).first).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "page overflow " + path

        def example(button):
            page.locator("#examples > summary").click()
            page.locator(button).click()

        def download(selector, name):
            with page.expect_download() as event:
                page.locator(selector).click()
            item = event.value
            assert re.fullmatch(name, item.suggested_filename), item.suggested_filename
            target = Path(temp) / item.suggested_filename
            item.save_as(target)
            assert item.failure() is None and target.stat().st_size > 0
            return target

        go("/#clock-out", "#clockform")
        expect(page.locator("#clock-out > summary")).to_be_focused()
        page.locator("#clockform [name=completed]").fill("2:15")
        expect(page.locator('.compact-toggle[aria-controls="tool-shortcuts"]')).to_be_visible()
        page.locator('.compact-toggle[aria-controls="tool-shortcuts"]').click()
        page.locator('#tool-shortcuts a[href="#duration-converter"]').click()
        expect(page.locator("#duration-value")).to_be_visible()
        page.locator("#duration-converter > summary").click()
        expect(page.locator("#duration-value")).to_be_hidden()
        page.locator('#tool-shortcuts a[href="#duration-converter"]').click()
        expect(page.locator("#duration-value")).to_be_visible()
        page.go_back()
        expect(page.locator("#clock-out > summary")).to_be_focused()
        expect(page.locator("#clockform [name=completed]")).to_have_value("2:15")
        page.go_forward()
        expect(page.locator("#duration-converter > summary")).to_be_focused()
        page.reload()
        expect(page.locator("#duration-value")).to_be_visible()
        go("/timesheet-templates/", ".template-grid")

        # Standard weekly example: no implicit persistence until edit/Save.
        go("/", "#examples > summary")
        example("#example-standard")
        expect(page.locator("#totals")).to_contain_text(re.compile(r"37:30[\s\S]*37\.50"))
        expect(page.locator("#save-state")).to_contain_text("not saved")
        assert page.evaluate("localStorage.getItem('timekeeping-studio:v1') === null")

        page.locator("#duration-converter > summary").click()
        duration = page.locator("#duration-value")
        duration.fill("37:32")
        rows = page.locator("#duration-answer > div")
        expect(rows.first).to_contain_text("37:32 / 37.53 h")
        expect(rows.last).to_contain_text("-2 min")
        duration.fill("2252")
        expect(rows.first).to_contain_text("37:32 / 37.53 h")
        expect(page.locator("#minute-chart tbody tr")).to_have_count(60)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        expect(page.locator("#totals")).to_contain_text("37:30")
        expect(page.locator("#save-state")).to_contain_text("not saved")
        page.locator("#duration-converter > summary").click()

        # Keyboard sequence on a desktop context. Do not assume a mobile
        # soft keyboard behaves like a physical keyboard.
        if not mobile:
            page.locator("#shift-0 .fold-day").click()
            first = page.locator("#shift-0 [data-key=in]")
            first.focus()
            page.keyboard.press("Tab")
            assert page.evaluate("document.activeElement.dataset.key") == "out"
            page.keyboard.press("Tab")
            assert page.evaluate("document.activeElement.dataset.key") == "meal"

        page.locator("#clock-out > summary").click()
        page.locator("#clockform [name=start]").fill("08:00")
        page.locator("#clockform button[type=submit]").click()
        expect(page.locator("#clock-result")).to_contain_text("16:30")

        expect(page.locator("#clock-result")).to_contain_text("4:30 PM")
        paid = page.locator("#clockform [name=completed]")
        paid.fill("4")
        expect(page.locator("#clock-paid-hint")).to_have_text("0 hr 4 min already worked")
        paid.fill("4.25h")
        expect(page.locator("#clock-paid-hint")).to_have_text("4 hr 15 min already worked")
        expect(page.locator("#clock-result")).to_be_empty()
        page.locator("#clockform button[type=submit]").click()
        expect(page.locator("#clock-result")).to_contain_text("12:15 (12:15 PM)")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

        # Verify both hands-off persistence and a real download without
        # introducing an unsafe fallback on a browser missing Web Locks.
        page.locator(".sub:has(.names) > summary").click()
        page.locator("#employee").fill(EMPLOYEE)
        page.locator("#notes").fill(PRIVATE)
        page.locator(".options > summary").click()
        page.locator("#hide-rate").check()
        page.locator("#save").click()
        has_locks = page.evaluate("typeof navigator.locks?.request === 'function'")
        if has_locks:
            expect(page.locator("#save-state")).to_contain_text("Saved in this browser", timeout=10000)
            page.wait_for_function("""() => {
                const data = JSON.parse(localStorage.getItem('timekeeping-studio:v1') || 'null');
                return data?.records?.some(c => c.employee === '=4+4 中文' && c.hideRate === true);
            }""")
        else:
            expect(page.locator("#save-state")).to_contain_text("Safe multi-tab saving is unavailable")
            assert page.evaluate("localStorage.getItem('timekeeping-studio:v1') === null")
            expect(page.locator("#rescue-card")).to_be_visible()
            rescue = download("#rescue-download", r"timekeeping-editable-copy\.json")
            assert json.loads(rescue.read_text())["records"][0]["employee"] == EMPLOYEE

        page.locator("#deliver > summary").click()
        csv = download("#csv", r"timesheet-.*\.csv").read_bytes()
        assert csv.startswith(b"\xef\xbb\xbf")
        assert ("'"+EMPLOYEE).encode() in csv and PRIVATE.encode() not in csv
        assert b"Hourly rate USD" not in csv
        page.locator("#deliver > summary").click()
        workbook = download("#xlsx", r"timesheet-.*-filled-time-only\.xlsx")
        with ZipFile(workbook) as book:
            assert book.testzip() is None
            assert set(book.namelist()) == {"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml",
                                            "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"}
            xml = b"".join(book.read(name) for name in book.namelist())
            assert PRIVATE.encode() not in xml and b"Hourly rate USD" not in xml
            assert b"Signature" in xml

        if has_locks:
            go("/my-timesheets/", "#record-list article")
            assert page.locator("#record-list article").count() == 1
            backup = download("#backup", r"timekeeping-backup\.json")
            original = json.loads(backup.read_text(encoding="utf-8"))
            assert original["records"][0]["employee"] == EMPLOYEE
            assert original["records"][0]["notes"] == PRIVATE
            # Idempotent import must not add or replace the saved card.
            page.locator("#restore-file").set_input_files(backup)
            page.locator("#restore-button").click()
            expect(page.locator("#confirm-dialog")).to_be_visible()
            expect(page.locator("#confirm-text")).to_contain_text("Already present: 1")
            page.locator("#confirm-dialog button[value=confirm]").click()
            expect(page.locator("#library-message")).to_contain_text("1 already present")
            assert page.locator("#record-list article").count() == 1
            page.locator("#record-list article a").click()
            expect(page.locator("#save-state")).to_contain_text("Opened a saved card")
            expect(page.locator("#employee")).to_have_value(EMPLOYEE)
            expect(page.locator("#totals")).to_contain_text("37:30")
        else:
            # No attempt to leave a dirty unsaved editor: open other routes
            # in a clean separate tab, retaining its recovery data.
            page = context.new_page()
            page.on("pageerror", lambda exc: errors.append(str(exc)))

        go("/biweekly-time-card-calculator/", "#examples > summary")
        example("#example-biweekly")
        expect(page.locator("#totals")).to_contain_text(re.compile(r"45:00[\s\S]*OT 5:00[\s\S]*35:00[\s\S]*OT 0:00"))
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")

        expect(page.locator("#week-change")).to_contain_text("−10:00")
        expect(page.locator(".ot-state button")).to_have_attribute("aria-pressed", "true")
        page.locator(".stub-check summary").click()
        page.locator("#stub-3").fill("1590.00")
        expect(page.locator(".stub-check")).to_contain_text("−$60.00")
        page.locator("#appearance").click()
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        go("/overtime-calculator/", "#ot-example")
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        page.locator("#appearance").click()
        expect(page.locator("html")).to_have_attribute("data-theme", "light")
        page.locator("#ot-example").click()
        page.locator("#ot-hide-pay").check()
        page.locator("#ot-xlsx").click()
        expect(page.locator(".review-body")).to_contain_text("Total worked")
        expect(page.locator(".review-body")).not_to_contain_text("$160")
        page.locator(".export-review .secondary").click()
        page.reload()
        expect(page.locator("#ot-hide-pay")).to_be_checked()
        expect(page.get_by_text("Draft restored", exact=False)).to_be_visible()
        expect(page.locator("#ot-result .summary-main .summary-value")).to_have_text("$160.00")
        expect(page.locator("#ot-result .summary-stat .summary-value")).to_have_text("6:00")
        assert page.evaluate("""() => {
            const ctx = document.createElement("canvas").getContext("2d");
            return [...document.querySelectorAll(".overtime-row select")].every(e => {
                const s=getComputedStyle(e); ctx.font=s.font;
                return e.clientWidth >= Math.ceil(Math.max(...Array.from(e.options, o=>ctx.measureText(o.textContent).width)) + parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) + 18);
            });
        }"""), "pay multiplier clipped"

        go("/pto-accrual-calculator/", "#pto-example")
        page.locator("#pto-example").click()
        expect(page.locator("#pto-result .summary-main .summary-value")).to_have_text("14.00 h")
        expect(page.locator("#ledger tbody tr")).to_have_count(2)
        expect(page.locator("#pto-trend")).to_contain_text("17.00 h expires")

        # The date remains visible when the narrow ledger is panned sideways.
        ledger = page.locator("#ledger")
        hint = page.locator("#pto-ledger-scroll")
        if mobile:
            daily = page.locator("#pto-list details")
            expect(daily).to_have_count(2)
            expect(daily.last.locator("strong")).to_have_text("Balance 14.00 h")
            expect(ledger).to_be_hidden()
            expect(hint).to_be_hidden()
            daily.last.locator("summary").click()
            expect(daily.last.locator("dd")).to_have_text(["8.00 h", "0.00 h", "10.00 h", "0.00 h", "4.00 h", "14.00 h"])
            page.locator("#pto-view").click()
            expect(page.locator("#pto-list")).to_be_hidden()
            expect(hint).to_be_visible()
            expect(ledger).to_have_attribute("aria-describedby", "pto-ledger-scroll")
            assert ledger.evaluate("""e => {
                const date=e.querySelector('tbody th');
                const start=date.getBoundingClientRect().left;
                e.scrollLeft=e.scrollWidth;
                return e.scrollLeft>0 && Math.abs(date.getBoundingClientRect().left-start)<2;
            }"""), "PTO date column lost during horizontal scroll"
            ledger.focus()
            expect(ledger).to_be_focused()
            # Recalculate from the existing inputs, with no changes to arithmetic.
            page.locator("#ptoform button[type=submit]").click()
            expect(page.locator("#pto-result .summary-main .summary-value")).to_have_text("14.00 h")
            offsets = ledger.evaluate("e => [e.scrollLeft,e.scrollTop]")
            assert offsets == [0, 0], f"PTO ledger did not return to start: {offsets}"
        else:
            expect(hint).to_be_hidden()
            assert ledger.get_attribute("aria-describedby") is None
        # Editing inputs invalidates both the result and scroll instructions.
        page.locator("#ptoform [name=balance]").fill("26")
        expect(ledger).to_be_hidden()
        expect(hint).to_be_hidden()
        expect(page.locator("#pto-list")).to_be_empty()
        expect(page.locator("#pto-view")).to_be_hidden()
        expect(page.locator("#pto-result")).to_be_empty()

        page.reload()
        expect(page.locator("#ptoform [name=balance]")).to_have_value("26")
        page.once("dialog", lambda dialog: dialog.accept())
        page.get_by_role("button", name="Clear draft").click()
        expect(page.locator("#ptoform [name=balance]")).to_have_value("")
        page.reload()
        expect(page.locator("#ptoform [name=balance]")).to_have_value("")
        # After clearing, an example must load without an overwrite prompt.
        page.locator("#pto-example").click()
        expect(page.locator("#pto-result")).to_contain_text("14.00 h")
        page.locator("#pto-goal").fill("31")
        page.locator("#ptoform button[type=submit]").click()
        expect(page.locator("#pto-result")).to_contain_text("not reached by 2027-01-31")
        page.locator(".draft-tools summary").click()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator("#draft-keep").click()
        expect(page.locator("#draft-keep")).to_be_checked()
        other = context.new_page()
        other.goto(base + "/pto-accrual-calculator/")
        expect(other.locator("[name=balance]")).to_have_value("25")
        other.close()
        page.once("dialog", lambda dialog: dialog.accept())
        private = download("#draft-json", r"pto-private-draft[.]json")
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator("#draft-clear").click()
        expect(page.locator("#draft-keep")).not_to_be_checked()
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator(".draft-tools input[type=file]").set_input_files(private)
        expect(page.locator("[name=balance]")).to_have_value("25")
        expect(page.locator("#pto-result")).to_be_empty()
        go("/timesheet-templates/", ".template-grid")
        assert page.locator("a[download]").count() == 8
        for period in ["weekly", "biweekly"]:
            page.locator(f"#{period}-example summary").click()
            expect(page.locator(f"#{period}-example table")).to_be_visible()
        for name in ["weekly-timesheet.xlsx", "biweekly-timesheet.xlsx", "weekly-timesheet-example.xlsx", "biweekly-timesheet-example.xlsx"]:
            blank = download(f'a[href="/downloads/{name}"]', re.escape(name))
            assert blank.read_bytes() == (ROOT / "dist" / "downloads" / name).read_bytes()
        go("/my-timesheets/", "#backup")
        assert page.locator('meta[name=robots]').get_attribute("content") == "noindex, follow"
        check_card_controls(page, base, mobile)
        page = context.new_page()
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        go("/?template=weekly", "#compact-grid")
        page.locator("#compact-grid").click()
        grid = page.locator("#shift-grid")
        expect(grid).to_be_visible()
        assert grid.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        grid.locator("#grid-weekdays").click()
        grid.locator("#grid-hide").check()
        grid.locator("[data-col=in]").first.fill("830")
        grid.locator("[data-col=out]").first.fill("5pm")
        grid.locator("#grid-fill").click()
        grid.locator("summary").click()
        grid.locator("#grid-rule").click()
        expect(grid.locator("#grid-message")).to_contain_text("40:00 worked")
        grid.locator("#grid-apply").click()
        expect(page.locator("#shift-live")).to_contain_text("40:00")
        page.locator("#shift-undo").click()
        expect(page.locator("#shift-live")).to_contain_text("0.00 h")
        page.locator("#shift-redo").click()
        expect(page.locator("#shift-live")).to_contain_text("40:00")
        assert not errors, errors
        assert not external, external
        # Resource cancellation during normal navigation is legitimate.
        # Non-navigation app resource errors are not.
        hard_failures = [(url, reason) for url, reason in failed if reason and not any(
            soft in reason.lower() for soft in ("abort", "cancel", "ns_binding_aborted"))]
        assert not hard_failures, hard_failures
        print(f"{engine.name} {browser.version} {mode}: six routes, samples, exports, privacy, "
              f"local archive {'save/reopen/restore' if has_locks else 'safe refusal/recovery'} passed",
              flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", required=True, choices=["firefox", "webkit"])
    args = parser.parse_args()
    with subprocess.Popen(["node", "scripts/serve.mjs"], cwd=ROOT,
                          env={**os.environ, "PORT": "0"},
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as server:
        try:
            line = server.stdout.readline()
            match = re.search(r"http://127\.0\.0\.1:\d+", line)
            assert match, line
            with sync_playwright() as p:
                engine = getattr(p, args.engine)
                for mode in ["desktop", "narrow"]:
                    run(engine, match.group(0), mode)
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
