"""Optional native Calc engine regression; never touches published templates.
Run npm run build, then python3 scripts/xlsx-recalc-witness.py with soffice installed.
"""
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import math
import os
import re
import subprocess
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
PART = "xl/worksheets/sheet1.xml"
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def fixture(source, target, inputs):
    # Supply numeric test values in existing blank input cells without changing a formula.
    with ZipFile(source) as original, ZipFile(target, "w") as dest:
        for name in original.namelist():
            data = original.read(name)
            if name == PART:
                xml = data.decode()
                for cell, value in inputs.items():
                    xml, count = re.subn(
                        rf'(<c r="{cell}" s="\d+")/>',
                        rf'\g<1> t="n"><v>{value}</v></c>', xml
                    )
                    assert count == 1, f"Expected one blank input {cell}"
                data = xml.encode()
            dest.writestr(name, data)


def check(path, expected):
    with ZipFile(path) as book:
        root = ET.fromstring(book.read(PART))
        cells = {c.attrib["r"]: c for c in root.iter(NS + "c")}
        strings = []
        if "xl/sharedStrings.xml" in book.namelist():
            for item in ET.fromstring(book.read("xl/sharedStrings.xml")):
                strings.append("".join(t.text or "" for t in item.iter(NS + "t")))
        for ref, want in expected.items():
            c = cells[ref]
            assert c.find(NS + "f") is not None, f"{path.name}: {ref} no longer a formula"
            v = c.findtext(NS + "v") or ""
            if c.attrib.get("t") == "s":
                v = strings[int(v)]
            if isinstance(want, (float, int)):
                assert math.isclose(float(v), want, abs_tol=1e-9), (path.name, ref, v, want)
            else:
                assert v == want, (path.name, ref, v, want)


with TemporaryDirectory(prefix="timekeeping-calc-") as temp:
    base = Path(temp)
    incoming, outgoing = base / "input", base / "output"
    incoming.mkdir()
    outgoing.mkdir()
    serial = (date(2026, 12, 21) - date(1899, 12, 30)).days
    entries = {"C7": serial, "C11": 9/24, "D11": 17/24, "E11": 30, "F11": 0,
               "C12": 22/24, "D12": 6.5/24, "E12": 30, "F12": 0}
    cases = {}
    for template, days in [("weekly-timesheet", 7), ("biweekly-timesheet", 14)]:
        source = ROOT / "dist" / "downloads" / (template + ".xlsx")
        total_row = 18 if days == 7 else 27
        base_values = dict(entries)
        if days == 14:
            base_values.update({"C18": 8/24, "D18": 8/24, "E18": 60, "F18": 1})
        for label, meal, invalid in [("initial",30,False), ("edited",45,False), ("invalid",45,True)]:
            values = dict(base_values, E11=meal, E12=600 if invalid else 30)
            name = f"{template}-{label}.xlsx"
            fixture(source, incoming / name, values)
            total = 930-(meal-30)+(1380 if days == 14 else 0)
            expected = {"H11":480-meal,"H12":"CHECK" if invalid else 480,
                        f"H{total_row}":"CHECK" if invalid else total,
                        f"J{total_row}":"" if invalid else total/60}
            if days == 14:
                expected.update(H25="CHECK" if invalid else 930-(meal-30),H26=1380)
            cases[name] = expected
    result = subprocess.run(
        [os.environ.get("SOFFICE", "soffice"), f"-env:UserInstallation={(base/'profile').as_uri()}",
         "--headless", "--convert-to", "xlsx", "--outdir", str(outgoing),
         *[str(incoming/n) for n in cases]],
        check=True, capture_output=True, text=True, timeout=240)
    for name, expected in cases.items():
        check(outgoing/name, expected)
        print(name, "passed", expected)
