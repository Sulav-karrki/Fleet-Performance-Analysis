"""
FleetPulse Local Server & Daily CSV Archive Manager
Serves static dashboard files from the application directory and persists uploaded daily
rider-scorecard CSVs in daily_csvs/ (plus range CSVs, rider_statuses.json, rider_phones.json, and wa_sent_log.json).
Zero external dependencies (Python standard library only).
"""

import base64
import csv
import datetime
import io
import json
import os
import re
import socket
import sys
import threading
import xml.etree.ElementTree as ET
import zipfile
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

BASE_DIR = Path(__file__).resolve().parent
DAILY_DIR = BASE_DIR / "daily_csvs"
RANGE_DIR = BASE_DIR / "range_csvs"
STATUS_FILE = BASE_DIR / "rider_statuses.json"
PHONES_FILE = BASE_DIR / "rider_phones.json"
WA_SENT_FILE = BASE_DIR / "wa_sent_log.json"
FUEL_LOGS_FILE = BASE_DIR / "fuel_logs.json"
FUEL_MAPPINGS_FILE = BASE_DIR / "fuel_mappings.json"
GATE_NOTES_FILE = BASE_DIR / "gate_notes.json"

PERIOD_RE = re.compile(r"(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})")
DAYS_RE = re.compile(r"\((\d+)\s+days?\)", re.IGNORECASE)


def ensure_dirs():
    DAILY_DIR.mkdir(parents=True, exist_ok=True)
    RANGE_DIR.mkdir(parents=True, exist_ok=True)


def parse_csv_metadata(csv_text: str):
    clean = csv_text.lstrip("\ufeff")
    lines = clean.splitlines()
    if not lines:
        raise ValueError("Empty CSV file")
    first = lines[0].strip()
    if not first.startswith("#"):
        return {"startDate": "", "endDate": "", "windowDays": None, "comment": ""}
    pm = PERIOD_RE.search(first)
    dm = DAYS_RE.search(first)
    start_date = pm.group(1) if pm else ""
    end_date = pm.group(2) if pm else ""
    window_days = int(dm.group(1)) if dm else None
    return {
        "startDate": start_date,
        "endDate": end_date,
        "windowDays": window_days,
        "comment": first.lstrip("# ").strip(),
    }


def is_valid_scorecard_csv(csv_text: str) -> bool:
    clean = csv_text.lstrip("\ufeff")
    lines = [ln for ln in clean.splitlines() if ln.strip()]
    if len(lines) < 2:
        return False
    header_idx = 1 if lines[0].lstrip().startswith("#") else 0
    if header_idx >= len(lines):
        return False
    header = lines[header_idx]
    return "Rider" in header and ("Cash collection" in header or "Fares" in header)


def list_csv_folder(folder: Path):
    ensure_dirs()
    items = []
    for p in sorted(folder.glob("*.csv")):
        try:
            text = p.read_text(encoding="utf-8-sig")
            meta = parse_csv_metadata(text)
            items.append({
                "fileName": p.name,
                "folder": folder.name,
                "startDate": meta["startDate"],
                "endDate": meta["endDate"],
                "windowDays": meta["windowDays"],
                "comment": meta["comment"],
                "size": p.stat().st_size,
                "csv": text,
            })
        except Exception:
            continue
    items.sort(key=lambda x: (x["endDate"] or x["fileName"], x["windowDays"] or 0))
    return items


def save_scorecard_csv(folder: Path, target_name: str, csv_text: str, start_date: str, end_date: str, is_daily: bool):
    """Write a CSV file into folder, removing any differently-named CSVs covering the same date/range."""
    ensure_dirs()
    safe_target = Path(target_name).name
    folder_resolved = folder.resolve()
    target_path = (folder / safe_target).resolve()
    if target_path.parent != folder_resolved:
        raise ValueError(f"Invalid target CSV filename: {target_name}")

    replaced = target_path.exists()
    removed_files = []

    if start_date and end_date:
        for existing in list(folder.glob("*.csv")):
            if existing.resolve() == target_path:
                continue
            try:
                ex_meta = parse_csv_metadata(existing.read_text(encoding="utf-8-sig"))
                ex_s = ex_meta["startDate"]
                ex_e = ex_meta["endDate"]
                ex_w = ex_meta["windowDays"]
                matches_daily = is_daily and (
                    (ex_s == start_date and ex_e == end_date)
                    or (ex_s == start_date and ex_w == 1)
                )
                matches_range = (not is_daily) and (ex_s == start_date and ex_e == end_date)
                if matches_daily or matches_range:
                    existing.unlink()
                    removed_files.append(existing.name)
                    replaced = True
            except Exception:
                continue

    target_path.write_text(csv_text, encoding="utf-8")
    return safe_target, replaced, removed_files


def _xlsx_col_to_idx(cell_ref: str) -> int:
    letters = "".join(ch for ch in cell_ref if ch.isalpha()).upper()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _xlsx_serial_to_iso(val_str: str) -> str:
    try:
        num = float(val_str)
    except Exception:
        return val_str
    if 20000 <= num <= 100000:
        dt = datetime.datetime(1899, 12, 30) + datetime.timedelta(days=int(round(num)))
        return dt.strftime("%Y-%m-%d")
    return val_str


def _read_xlsx_sheet_rows(zf: zipfile.ZipFile, sheet_path: str, shared_strings: list) -> list:
    root = ET.fromstring(zf.read(sheet_path))
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    rows_out = []
    date_col_idx = None

    for row_el in root.findall(".//s:sheetData/s:row", ns):
        cells = {}
        max_col = -1
        for c_el in row_el.findall("s:c", ns):
            ref = c_el.attrib.get("r", "")
            c_idx = _xlsx_col_to_idx(ref) if ref else (max_col + 1)
            max_col = max(max_col, c_idx)
            c_type = c_el.attrib.get("t", "")
            val = ""
            if c_type == "s":
                v_el = c_el.find("s:v", ns)
                if v_el is not None and v_el.text is not None:
                    s_idx = int(v_el.text)
                    val = shared_strings[s_idx] if 0 <= s_idx < len(shared_strings) else ""
            elif c_type == "inlineStr":
                is_el = c_el.find("s:is", ns)
                if is_el is not None:
                    val = "".join(t.text or "" for t in is_el.findall(".//s:t", ns))
            elif c_type == "e":
                val = ""
            else:
                v_el = c_el.find("s:v", ns)
                if v_el is not None and v_el.text is not None:
                    val = v_el.text
                    if date_col_idx is not None and c_idx == date_col_idx and c_type in ("", "n"):
                        val = _xlsx_serial_to_iso(val)
            cells[c_idx] = val.strip()

        if max_col < 0:
            continue
        dense = [cells.get(i, "") for i in range(max_col + 1)]
        if any(cell != "" for cell in dense):
            if date_col_idx is None and sum(1 for c in dense if c) >= 3:
                for i, h in enumerate(dense):
                    hl = h.lower()
                    if hl == "date" or hl.startswith("date ") or hl.startswith("date("):
                        date_col_idx = i
                        break
            rows_out.append(dense)
    return rows_out


def parse_xlsx_fuel_workbook(xlsx_bytes: bytes):
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes)) as zf:
        names = set(zf.namelist())
        shared_strings = []
        if "xl/sharedStrings.xml" in names:
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            ns_ss = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
            for si in ss_root.findall("s:si", ns_ss):
                shared_strings.append("".join(t.text or "" for t in si.findall(".//s:t", ns_ss)))

        rels = {}
        if "xl/_rels/workbook.xml.rels" in names:
            rel_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            for rel in rel_root:
                rid = rel.attrib.get("Id", "")
                target = rel.attrib.get("Target", "").lstrip("/")
                if not target.startswith("xl/"):
                    target = f"xl/{target}"
                rels[rid] = target

        sheets = []
        if "xl/workbook.xml" in names:
            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            ns_wb = {
                "s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
                "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
            }
            for sh in wb_root.findall(".//s:sheets/s:sheet", ns_wb):
                name = sh.attrib.get("name", "")
                rid = sh.attrib.get(f"{{{ns_wb['r']}}}id", "")
                target = rels.get(rid, "")
                if target in names:
                    sheets.append((name, target))

        if not sheets:
            sheets = [(p, p) for p in sorted(names) if p.startswith("xl/worksheets/sheet") and p.endswith(".xml")]

        # Prefer explicit "Fuel Log" sheet; else pick first sheet with fuel headers
        ordered = sorted(
            sheets,
            key=lambda item: (
                0 if item[0].strip().lower() == "fuel log" else 1 if "fuel" in item[0].lower() else 2
            ),
        )
        for sheet_name, sheet_path in ordered:
            rows = _read_xlsx_sheet_rows(zf, sheet_path, shared_strings)
            for row in rows[:10]:
                joined = " ".join(row).lower()
                if ("driver" in joined or "rider" in joined) and ("petrol" in joined or "amount" in joined or "ticket" in joined):
                    return {"sheetName": sheet_name, "rows": rows}
        if ordered:
            sheet_name, sheet_path = ordered[0]
            return {"sheetName": sheet_name, "rows": _read_xlsx_sheet_rows(zf, sheet_path, shared_strings)}
        raise ValueError("No worksheet found inside .xlsx workbook")


class FleetPulseHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def log_message(self, format, *args):
        msg = format % args
        if "/api/" in msg:
            print(f"[FleetPulse] {self.address_string()} - {msg}", flush=True)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _read_json_dict(self, path: Path):
        if path.exists():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                return data if isinstance(data, dict) else {}
            except Exception:
                return {}
        return {}

    def _write_json_dict(self, path: Path, key: str):
        try:
            body = self._read_json_body()
            payload = body.get(key, {})
            if not isinstance(payload, dict):
                raise ValueError(f"{key} must be an object")
            path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
            return self._send_json({"ok": True})
        except Exception as exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            ensure_dirs()
            return self._send_json({
                "ok": True,
                "dailyDir": str(DAILY_DIR),
                "dailyCount": len(list(DAILY_DIR.glob("*.csv"))),
                "rangeCount": len(list(RANGE_DIR.glob("*.csv"))),
                "hasPhonesApi": True,
                "hasWaSentApi": True,
                "hasFuelApi": True,
                "hasGateNotesApi": True,
            })

        if parsed.path == "/api/daily-csvs":
            return self._send_json({
                "dailyDir": str(DAILY_DIR),
                "dailyFiles": list_csv_folder(DAILY_DIR),
                "rangeFiles": list_csv_folder(RANGE_DIR),
            })

        if parsed.path == "/api/statuses":
            return self._send_json({"statuses": self._read_json_dict(STATUS_FILE)})

        if parsed.path == "/api/phones":
            return self._send_json({"phones": self._read_json_dict(PHONES_FILE)})

        if parsed.path == "/api/wa-sent":
            return self._send_json({"sentLog": self._read_json_dict(WA_SENT_FILE)})

        if parsed.path == "/api/fuel-log":
            return self._send_json({
                "fuelLogs": self._read_json_dict(FUEL_LOGS_FILE),
                "fuelMappings": self._read_json_dict(FUEL_MAPPINGS_FILE),
            })

        if parsed.path == "/api/gate-notes":
            return self._send_json({"gateNotes": self._read_json_dict(GATE_NOTES_FILE)})

        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/daily-csvs":
            ensure_dirs()
            try:
                body = self._read_json_body()
                files = body.get("files", [])
                saved_daily = []
                saved_range = []
                skipped = []

                for item in files:
                    orig_name = Path(item.get("fileName", "upload.csv")).name
                    csv_text = str(item.get("csv", "")).lstrip("\ufeff")
                    if not is_valid_scorecard_csv(csv_text):
                        skipped.append({"fileName": orig_name, "reason": "Not a valid rider-scorecard CSV"})
                        continue

                    meta = parse_csv_metadata(csv_text)
                    s_date = meta["startDate"]
                    e_date = meta["endDate"]
                    w_days = meta["windowDays"]

                    # Daily CSV: 1 day or start == end
                    if s_date and e_date and (s_date == e_date or w_days == 1):
                        target_name, replaced, removed_files = save_scorecard_csv(
                            DAILY_DIR, f"{s_date}.csv", csv_text, s_date, e_date, is_daily=True
                        )
                        saved_daily.append({
                            "date": s_date,
                            "fileName": target_name,
                            "originalName": orig_name,
                            "replaced": replaced,
                            "removedFiles": removed_files,
                        })
                    elif s_date and e_date:
                        target_name, replaced, removed_files = save_scorecard_csv(
                            RANGE_DIR, f"{s_date}_to_{e_date}_{w_days or ''}d.csv", csv_text, s_date, e_date, is_daily=False
                        )
                        saved_range.append({
                            "startDate": s_date,
                            "endDate": e_date,
                            "fileName": target_name,
                            "originalName": orig_name,
                            "replaced": replaced,
                            "removedFiles": removed_files,
                        })
                    else:
                        safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", orig_name) or "upload.csv"
                        if safe_name in (".", ".."):
                            safe_name = "upload.csv"
                        if not safe_name.lower().endswith(".csv"):
                            safe_name += ".csv"
                        target_name, replaced, removed_files = save_scorecard_csv(
                            RANGE_DIR, safe_name, csv_text, "", "", is_daily=False
                        )
                        saved_range.append({
                            "startDate": "",
                            "endDate": "",
                            "fileName": target_name,
                            "originalName": orig_name,
                            "replaced": replaced,
                            "removedFiles": removed_files,
                        })

                return self._send_json({
                    "ok": True,
                    "savedDaily": saved_daily,
                    "savedRange": saved_range,
                    "skipped": skipped,
                    "dailyFiles": list_csv_folder(DAILY_DIR),
                    "rangeFiles": list_csv_folder(RANGE_DIR),
                })
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)

        if parsed.path == "/api/statuses":
            return self._write_json_dict(STATUS_FILE, "statuses")

        if parsed.path == "/api/phones":
            return self._write_json_dict(PHONES_FILE, "phones")

        if parsed.path == "/api/wa-sent":
            return self._write_json_dict(WA_SENT_FILE, "sentLog")

        if parsed.path == "/api/fuel-parse-xlsx":
            try:
                body = self._read_json_body()
                b64 = str(body.get("contentBase64", ""))
                if not b64:
                    raise ValueError("Missing contentBase64")
                raw_bytes = base64.b64decode(b64)
                parsed_sheet = parse_xlsx_fuel_workbook(raw_bytes)
                return self._send_json({"ok": True, **parsed_sheet})
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)

        if parsed.path == "/api/fuel-log":
            return self._write_json_dict(FUEL_LOGS_FILE, "fuelLogs")

        if parsed.path == "/api/fuel-mappings":
            return self._write_json_dict(FUEL_MAPPINGS_FILE, "fuelMappings")

        if parsed.path == "/api/gate-notes":
            return self._write_json_dict(GATE_NOTES_FILE, "gateNotes")

        return self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)

    def do_DELETE(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/daily-csvs":
            qs = parse_qs(parsed.query)
            name = Path(qs.get("name", [""])[0]).name
            folder = qs.get("folder", ["daily_csvs"])[0]
            target_dir = RANGE_DIR if folder == "range_csvs" else DAILY_DIR
            target_path = target_dir / name
            if name and target_path.exists() and target_path.is_file():
                target_path.unlink()
            return self._send_json({
                "ok": True,
                "dailyFiles": list_csv_folder(DAILY_DIR),
                "rangeFiles": list_csv_folder(RANGE_DIR),
            })
        if parsed.path == "/api/fuel-log":
            if FUEL_LOGS_FILE.exists() and FUEL_LOGS_FILE.is_file():
                FUEL_LOGS_FILE.unlink()
            return self._send_json({"ok": True})
        return self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)


class ThreadedHTTPServerV6(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def main():
    ensure_dirs()
    port = int(os.environ.get("PORT", "8765"))
    srv_v4 = ThreadingHTTPServer(("127.0.0.1", port), FleetPulseHandler)
    srv_v6 = None
    try:
        srv_v6 = ThreadedHTTPServerV6(("::1", port), FleetPulseHandler)
        t_v6 = threading.Thread(target=srv_v6.serve_forever, daemon=True)
        t_v6.start()
    except OSError:
        srv_v6 = None
    print(f"FleetPulse server running at http://localhost:{port}/index.html (daily_csvs: {DAILY_DIR})", flush=True)
    try:
        srv_v4.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv_v4.server_close()
        if srv_v6 is not None:
            srv_v6.shutdown()
            srv_v6.server_close()


if __name__ == "__main__":
    main()
