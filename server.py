"""
FleetPulse Local Server & Daily CSV Archive Manager
Serves static dashboard files from the application directory and persists uploaded daily
rider-scorecard CSVs in daily_csvs/ (plus range CSVs and rider_statuses.json).
Zero external dependencies (Python standard library only).
"""

import json
import os
import re
import socket
import sys
import threading
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

BASE_DIR = Path(__file__).resolve().parent
DAILY_DIR = BASE_DIR / "daily_csvs"
RANGE_DIR = BASE_DIR / "range_csvs"
STATUS_FILE = BASE_DIR / "rider_statuses.json"
PHONES_FILE = BASE_DIR / "rider_phones.json"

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
            })

        if parsed.path == "/api/daily-csvs":
            return self._send_json({
                "dailyDir": str(DAILY_DIR),
                "dailyFiles": list_csv_folder(DAILY_DIR),
                "rangeFiles": list_csv_folder(RANGE_DIR),
            })

        if parsed.path == "/api/statuses":
            if STATUS_FILE.exists():
                try:
                    data = json.loads(STATUS_FILE.read_text(encoding="utf-8"))
                except Exception:
                    data = {}
            else:
                data = {}
            return self._send_json({"statuses": data})

        if parsed.path == "/api/phones":
            if PHONES_FILE.exists():
                try:
                    data = json.loads(PHONES_FILE.read_text(encoding="utf-8"))
                except Exception:
                    data = {}
            else:
                data = {}
            return self._send_json({"phones": data})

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
                        target_name = f"{s_date}.csv"
                        target_path = DAILY_DIR / target_name
                        target_path.write_text(csv_text, encoding="utf-8")
                        saved_daily.append({"date": s_date, "fileName": target_name, "originalName": orig_name})
                    elif s_date and e_date:
                        target_name = f"{s_date}_to_{e_date}_{w_days or ''}d.csv"
                        target_path = RANGE_DIR / target_name
                        target_path.write_text(csv_text, encoding="utf-8")
                        saved_range.append({"startDate": s_date, "endDate": e_date, "fileName": target_name, "originalName": orig_name})
                    else:
                        safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", orig_name)
                        if not safe_name.lower().endswith(".csv"):
                            safe_name += ".csv"
                        (RANGE_DIR / safe_name).write_text(csv_text, encoding="utf-8")
                        saved_range.append({"startDate": "", "endDate": "", "fileName": safe_name, "originalName": orig_name})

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
            try:
                body = self._read_json_body()
                statuses = body.get("statuses", {})
                if not isinstance(statuses, dict):
                    raise ValueError("statuses must be an object")
                STATUS_FILE.write_text(json.dumps(statuses, indent=2), encoding="utf-8")
                return self._send_json({"ok": True})
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)

        if parsed.path == "/api/phones":
            try:
                body = self._read_json_body()
                phones = body.get("phones", {})
                if not isinstance(phones, dict):
                    raise ValueError("phones must be an object")
                PHONES_FILE.write_text(json.dumps(phones, indent=2), encoding="utf-8")
                return self._send_json({"ok": True})
            except Exception as exc:
                return self._send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)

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
