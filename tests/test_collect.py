import contextlib
from datetime import datetime, timezone
import io
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from collector import collect

FIXTURES = ROOT / "tests" / "fixtures"
FIRST = datetime(2026, 11, 30, tzinfo=timezone.utc)
SECOND = datetime(2026, 12, 1, tzinfo=timezone.utc)


class CollectorTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.out = self.folder / "list.json"

    def source(self, data, source):
        meta = next(item for item in data["sources"] if item["id"] == source)
        return meta, [row for row in data["rows"] if row["s"] == source]

    def run_collect(self, fixtures, now=FIRST):
        with contextlib.redirect_stderr(io.StringIO()):
            return collect.collect(self.out, fixtures, now=now)

    def snapshot(self):
        data = json.loads(self.out.read_text(encoding="utf-8"))
        return {**data, "rows": collect.unpack_rows(data)}

    def copy_fixtures(self):
        saved = self.folder / "fixtures"
        shutil.copytree(FIXTURES, saved)
        return saved

    def test_fixtures(self):
        self.assertEqual(self.run_collect(FIXTURES), 0)
        packed = json.loads(self.out.read_bytes())
        self.assertEqual(packed["cols"], list(collect.COLUMNS))
        self.assertLess(self.out.stat().st_size, 1_200_000)
        for col, table in {**packed["strings"], **{
            col: collect.unpack_prefixes(packed[name]) for col, name in collect.PREFIX_TABLES.items()
        }}.items():
            self.assertEqual(len(table), len(set(table)))
            self.assertTrue(all(type(row[packed["cols"].index(col)]) is int for row in packed["rows"]))
        data = self.snapshot()
        national, rows = self.source(data, "cdsco")
        self.assertEqual(national["newest"], "2026-11")
        self.assertGreater(national["noBatch"], 0)
        self.assertTrue(any(row["l"] == "2024-01" for row in rows))
        fake, rows = self.source(data, "spurious")
        self.assertEqual(fake["rows"], 2)
        self.assertTrue(all(row["k"] == "fake" for row in rows))
        state, rows = self.source(data, "maharashtra")
        self.assertGreater(state["rows"], 0)
        self.assertGreater(state["noBatch"], 0)
        self.assertTrue(all(not row["l"] and row["by"] == "Maharashtra FDA" for row in rows))
        self.assertTrue(all("<" not in value for row in rows for value in row.values()))
        self.assertEqual([r["l"] for r in data["rows"]], sorted([r["l"] for r in data["rows"]], reverse=True))
        self.assertEqual(len(data["rows"]), len({tuple(row.items()) for row in data["rows"]}))

    def test_cp1252(self):
        raw = (FIXTURES / "nsq-2026-Oct.json").read_bytes()
        with self.assertRaises(UnicodeDecodeError):
            raw.decode("utf-8")
        rows = list(collect.parse_cdsco(raw, "cdsco"))
        self.assertEqual(len(rows), 324)
        self.assertTrue(all(row["l"] == "2026-10" for row in rows))

    def test_source_failure_preserves_previous(self):
        self.assertEqual(self.run_collect(FIXTURES), 0)
        previous = self.snapshot()
        saved = self.copy_fixtures()
        (saved / "spurious.json").write_text("invalid")
        self.assertEqual(self.run_collect(saved, SECOND), 0)
        current = self.snapshot()
        old_meta, old_rows = self.source(previous, "spurious")
        meta, rows = self.source(current, "spurious")
        self.assertEqual(rows, old_rows)
        self.assertEqual(meta["read"], old_meta["read"])
        self.assertIn("error", meta)
        self.assertNotEqual(current["made"], previous["made"])

    def test_migrates_previous_unpacked_list(self):
        self.assertEqual(self.run_collect(FIXTURES), 0)
        previous = self.snapshot()
        previous = {key: previous[key] for key in ("made", "sources", "rows")}
        self.out.write_text(json.dumps(previous), encoding="utf-8")
        saved = self.copy_fixtures()
        (saved / "maharashtra.html").write_text("invalid")
        self.assertEqual(self.run_collect(saved, SECOND), 0)
        old_meta, old_rows = self.source(previous, "maharashtra")
        meta, rows = self.source(self.snapshot(), "maharashtra")
        self.assertEqual(rows, old_rows)
        self.assertEqual(meta["read"], old_meta["read"])

    def test_shrunken_month_preserves_source(self):
        self.assertEqual(self.run_collect(FIXTURES), 0)
        old_meta, old_rows = self.source(self.snapshot(), "cdsco")
        saved = self.copy_fixtures()
        file = saved / "national-2024-2026.json"
        payload = json.loads(file.read_text(encoding="utf-8"))
        payload["aaData"] = [r for r in payload["aaData"] if r["dt_reporting_month_year"] != "NOV-2026"]
        file.write_text(json.dumps(payload), encoding="utf-8")
        self.assertEqual(self.run_collect(saved, SECOND), 0)
        meta, rows = self.source(self.snapshot(), "cdsco")
        self.assertEqual(rows, old_rows)
        self.assertEqual(meta["read"], old_meta["read"])
        self.assertIn("2026-11", meta["error"])

    def test_all_fail_without_writing(self):
        self.assertEqual(self.run_collect(FIXTURES), 0)
        previous = self.out.read_bytes()
        self.assertEqual(self.run_collect(self.folder / "missing", SECOND), 1)
        self.assertEqual(self.out.read_bytes(), previous)

    def test_live_keeps_older_months(self):
        self.assertEqual(self.run_collect(FIXTURES), 0)
        old_meta, old_rows = self.source(self.snapshot(), "cdsco")
        recent = collect.recent_months(SECOND)
        fixture_rows = json.loads((FIXTURES / "national-2024-2026.json").read_bytes())["aaData"]
        seen = []

        class FakeReader:
            def get(self, url, headers=None):
                if url == collect.NATIONAL:
                    seen.append("cookie page")
                    return b""
                if url.startswith(collect.CDSCO + "filteredNsqDrugTable?"):
                    from urllib.parse import parse_qs, urlparse
                    report = parse_qs(urlparse(url).query)["month"][0]
                    self_headers = {"X-Requested-With": "XMLHttpRequest", "Referer": collect.NATIONAL}
                    if headers != self_headers or not seen:
                        raise AssertionError("Missing CDSCO request headers or cookie page")
                    seen.append(collect.month(report))
                    return json.dumps({"aaData": [r for r in fixture_rows if r["dt_reporting_month_year"].lower() == report.lower()]}).encode()
                fixture = "spurious.json" if url == collect.FAKE else "maharashtra.html"
                return (FIXTURES / fixture).read_bytes()

        self.assertEqual(collect.collect(self.out, reader=FakeReader(), now=SECOND), 0)
        meta, rows = self.source(self.snapshot(), "cdsco")
        self.assertEqual(seen, ["cookie page", *recent])
        self.assertEqual(rows, old_rows)
        self.assertNotEqual(meta["read"], old_meta["read"])


if __name__ == "__main__":
    unittest.main()
