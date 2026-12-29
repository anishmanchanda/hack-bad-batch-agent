"""Read the official batch lists and replace the local snapshot atomically."""

import argparse
import calendar
from collections import Counter
from datetime import datetime, timezone
import html
from html.parser import HTMLParser
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener

CDSCO = "https://cdscoonline.gov.in/CDSCO/"
NATIONAL = CDSCO + "viewPublicNSQDrug"
FAKE = CDSCO + "viewPublicSpuriousDrugData"
MAHARASHTRA = "https://fda.maharashtra.gov.in/nsq-alerts/"
SOURCES = {
    "cdsco": ("CDSCO quality test list", NATIONAL, "national-2024-2026.json"),
    "spurious": ("CDSCO spurious drug list", FAKE, "spurious.json"),
    "maharashtra": ("Maharashtra FDA quality test list", MAHARASHTRA, "maharashtra.html"),
}
MONTHS = {name.lower(): number for number, name in enumerate(calendar.month_abbr) if name}
MISSING = {
    "", "na", "nil", "none", "null", "notmentioned", "notmention", "notstated",
    "notavailable", "notapplicable", "notgiven", "notspecified", "notknown",
    "notprinted", "notdeclared", "nobatch", "nobatchnumber", "unknown",
}
TAG = re.compile(r"<!--.*?-->|</?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*?|\s*/?)>", re.S)
COLUMNS = ("p", "g", "b", "m", "mf", "ex", "w", "by", "l", "s", "k")
PREFIX_TABLES = {"m": "makers", "w": "reasons"}
STRING_COLUMNS = ("by", "mf", "ex", "l", "s", "k")


def decode(raw):
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1252", errors="replace")


def plain(value):
    value = "" if value is None else str(value)
    previous = None
    while value != previous:
        previous = value
        value = TAG.sub(" ", html.unescape(value))
    return " ".join(value.split())


def missing(value):
    normalized = re.sub(r"[^a-z0-9]", "", value.lower())
    return normalized in MISSING or normalized.startswith((
        "notmentionedon", "notstatedon", "notprintedon", "notgivenon",
    ))


def month(value):
    value = plain(value)
    if re.fullmatch(r"\d{4}-\d{2}(?:-\d{2}(?:[T ].*)?)?", value):
        year, number = value.split("-")[:2]
    elif match := re.fullmatch(r"(?:\d{1,2}[/.-])?(\d{1,2})[/.-](\d{4}|\d{2})", value):
        number, year = match.groups()
    elif match := re.fullmatch(r"([a-zA-Z]{3,9})[ .\-/]+(\d{4}|\d{2})", value):
        name, year = match.groups()
        number = MONTHS.get(name[:3].lower(), 0)
        if name.lower() not in (calendar.month_name[number].lower(), calendar.month_abbr[number].lower(), "sept"):
            return ""
    else:
        return ""
    number = int(number)
    year = int(year) + (2000 if len(year) == 2 else 0)
    return f"{year:04d}-{number:02d}" if year and 1 <= number <= 12 else ""


def json_rows(raw):
    payload = json.loads(decode(raw))
    if not isinstance(payload, dict) or not isinstance(payload.get("aaData"), list):
        raise ValueError("Expected aaData")
    return payload["aaData"]


def parse_cdsco(raw, source):
    fake = source == "spurious"
    for item in json_rows(raw):
        product_key = "product_name_from_dtl" if fake else "str_product_name"
        if not isinstance(item, dict) or "str_batch_no" not in item or product_key not in item:
            raise ValueError("Unexpected CDSCO row")
        brand = plain(item.get("str_brand_name"))
        maker = plain(item.get("str_manufactured_by") or item.get("str_manufacturer_name"))
        yield {
            "p": plain(item[product_key] or item.get("product_name_from_mst")),
            "g": "" if missing(brand) else brand,
            "b": plain(item["str_batch_no"]), "m": maker,
            "mf": month(item.get("dt_manufacturing_date")),
            "ex": month(item.get("dt_expiry_date")),
            "w": plain(item.get("str_nsq_result")),
            "by": plain(item.get("str_reported_by_lab_or_state") or item.get("str_reporting_source")),
            "l": month(item.get("dt_reporting_month_year")),
            "s": source, "k": "fake" if fake else "nsq",
        }


class Tables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self.stack = []

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.stack.append({"rows": [], "row": None, "cell": None})
        if not self.stack:
            return
        table = self.stack[-1]
        if tag == "tr":
            table["row"] = []
        if tag in ("td", "th") and table["row"] is not None:
            table["cell"] = []
        if tag in ("br", "p", "div", "li") and table["cell"] is not None:
            table["cell"].append(" ")

    def handle_endtag(self, tag):
        if not self.stack:
            return
        table = self.stack[-1]
        if tag in ("td", "th") and table["cell"] is not None:
            table["row"].append(plain("".join(table["cell"])).replace("<", ""))
            table["cell"] = None
        if tag == "tr" and table["row"] is not None:
            table["rows"].append(table["row"])
            table["row"] = None
        if tag == "table":
            self.tables.append(self.stack.pop()["rows"])

    def handle_data(self, data):
        if self.stack and self.stack[-1]["cell"] is not None:
            self.stack[-1]["cell"].append(data)


def parse_maharashtra(raw):
    parser = Tables()
    parser.feed(decode(raw))
    parser.close()
    for table in parser.tables:
        if not table:
            continue
        headings = [cell.lower() for cell in table[0]]
        try:
            product, batch, made, expiry, maker, reason = [
                next(i for i, cell in enumerate(headings) if re.search(pattern, cell))
                for pattern in (r"product|drug", r"batch", r"mfg|manufactur.*date",
                                r"exp", r"manufactur.*(by|name)", r"reason|nsq")
            ]
        except StopIteration:
            continue
        for cells in table[1:]:
            if len(cells) <= max(product, batch, made, expiry, maker, reason):
                continue
            yield {
                "p": plain(cells[product]), "g": "", "b": plain(cells[batch]),
                "m": plain(cells[maker]), "mf": month(cells[made]), "ex": month(cells[expiry]),
                "w": plain(cells[reason]), "by": "Maharashtra FDA", "l": "",
                "s": "maharashtra", "k": "nsq",
            }
        return
    raise ValueError("Quality test table not found")


def recent_months(now):
    current = now.year * 12 + now.month - 1
    return [f"{number // 12:04d}-{number % 12 + 1:02d}"
            for number in range(current - 5, current + 1)]


class Reader:
    def __init__(self):
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))
        self.last_request = None

    def get(self, url, headers=None):
        request = Request(url, headers={"User-Agent": "BadBatch list reader", **(headers or {})})
        for attempt in range(2):
            if self.last_request is not None:
                time.sleep(max(0, 1 - (time.monotonic() - self.last_request)))
            try:
                with self.opener.open(request, timeout=40) as response:
                    return response.read()
            except (URLError, OSError) as error:
                if attempt or isinstance(error, HTTPError) and error.code < 500 and error.code != 429:
                    raise
            finally:
                self.last_request = time.monotonic()
        raise AssertionError("Unreachable")


def fetch_source(source, reader, months, fixtures):
    _, url, filename = SOURCES[source]
    if fixtures:
        raw = (fixtures / filename).read_bytes()
        return list(parse_maharashtra(raw) if source == "maharashtra" else parse_cdsco(raw, source))
    if source == "maharashtra":
        return list(parse_maharashtra(reader.get(url)))
    if source == "spurious":
        return list(parse_cdsco(reader.get(url), source))

    reader.get(NATIONAL)
    rows = []
    for period in months:
        year, number = period.split("-")
        query = urlencode({"month": f"{calendar.month_abbr[int(number)]}-{year}",
                           "source": "All", "tab": "nsq"})
        raw = reader.get(CDSCO + "filteredNsqDrugTable?" + query, {
            "X-Requested-With": "XMLHttpRequest", "Referer": NATIONAL,
        })
        month_rows = list(parse_cdsco(raw, source))
        if any(row["l"] and row["l"] != period for row in month_rows):
            raise ValueError(f"Unexpected listing month for {period}")
        rows.extend(month_rows)
    return rows


def remove_duplicates(rows):
    return list({tuple(sorted(row.items())): row for row in rows}.values())


def checked_source(source, raw_rows, previous, months, fixtures):
    rows = remove_duplicates(row for row in raw_rows if not missing(row["b"]))
    no_batch = sum(missing(row["b"]) for row in raw_rows)
    if source == "cdsco":
        periods = set(months) if not fixtures else {row["l"] for row in previous + rows}
        old_counts = Counter(row["l"] for row in previous if row["l"] in periods)
        new_counts = Counter(row["l"] for row in rows)
        for period, count in old_counts.items():
            if new_counts[period] * 5 < count * 3:
                raise ValueError(f"Fewer than 60% of past rows for {period or 'undated rows'}")
        if not fixtures:
            # Undated rows cannot be assigned to a refreshed month. Keep them and deduplicate.
            rows = remove_duplicates([row for row in previous if row["l"] not in periods] + rows)
    elif len(rows) * 5 < len(previous) * 3:
        raise ValueError("Fewer than 60% of past rows")
    return rows, no_batch


def write_atomic(out, snapshot):
    out.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=out.parent, delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(snapshot, handle, ensure_ascii=False, separators=(",", ":"))
            handle.write("\n")
        temporary.chmod(0o644)
        os.replace(temporary, out)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def pack_prefixes(strings):
    entries, previous = [], ""
    for value in strings:
        prefix = len(os.path.commonprefix((previous, value)))
        entries.append(f"{prefix}:{value[prefix:]}")
        previous = value
    return entries


def unpack_prefixes(entries):
    strings, previous = [], ""
    for entry in entries:
        prefix, suffix = entry.split(":", 1)
        previous = previous[:int(prefix)] + suffix
        strings.append(previous)
    return strings


def pack(snapshot):
    entries = snapshot["rows"]
    tables = {col: sorted({row[col] for row in entries}) for col in (*PREFIX_TABLES, *STRING_COLUMNS)}
    indexes = {col: {value: i for i, value in enumerate(values)} for col, values in tables.items()}
    rows = [[indexes[col][row[col]] if col in indexes else row[col] for col in COLUMNS] for row in entries]
    return {
        **snapshot, "cols": COLUMNS,
        **{name: pack_prefixes(tables[col]) for col, name in PREFIX_TABLES.items()},
        "strings": {col: tables[col] for col in STRING_COLUMNS},
        "rows": rows,
    }


def unpack_rows(snapshot):
    rows = snapshot.get("rows", [])
    if "cols" not in snapshot:
        return rows
    tables = dict(snapshot.get("strings", {}))
    for col, name in PREFIX_TABLES.items():
        tables[col] = unpack_prefixes(snapshot[name]) if "strings" in snapshot else snapshot[name]
    return [
        {col: tables[col][value] if col in tables else value
         for col, value in zip(snapshot["cols"], row, strict=True)}
        for row in rows
    ]


def collect(out, fixtures=None, reader=None, now=None):
    now = now or datetime.now(timezone.utc)
    stamp = now.isoformat(timespec="seconds").replace("+00:00", "Z")
    previous = json.loads(out.read_text(encoding="utf-8")) if out.exists() else {}
    previous_rows = unpack_rows(previous)
    old_sources = {source["id"]: source for source in previous.get("sources", [])}
    sources, all_rows = [], []
    failures = 0
    months = recent_months(now)
    reader = reader or Reader()
    for source, (name, url, _) in SOURCES.items():
        old = [row for row in previous_rows if row["s"] == source]
        meta = {"id": source, "name": name, "url": url, "read": stamp}
        try:
            raw = fetch_source(source, reader, months, fixtures)
            rows, meta["noBatch"] = checked_source(source, raw, old, months, fixtures)
        except (ValueError, OSError) as error:
            print(f"{source}: {error}", file=sys.stderr)
            failures += 1
            rows = old
            meta["read"] = old_sources.get(source, {}).get("read", "")
            meta["noBatch"] = old_sources.get(source, {}).get("noBatch", 0)
            meta["error"] = str(error)
        meta["newest"] = max((row["l"] for row in rows), default="")
        meta["rows"] = len(rows)
        sources.append(meta)
        all_rows.extend(rows)
    if failures == len(SOURCES):
        return 1
    all_rows.sort(key=lambda row: row["l"], reverse=True)
    write_atomic(out, pack({"made": stamp, "sources": sources, "rows": all_rows}))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--from", dest="fixtures", type=Path)
    args = parser.parse_args()
    return collect(args.out, args.fixtures)


if __name__ == "__main__":
    sys.exit(main())
