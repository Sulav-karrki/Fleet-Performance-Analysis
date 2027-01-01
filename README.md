# FleetPulse — Rider Scorecard & Performance Analysis Dashboard

An interactive fleet and individual rider performance scorecard web application built with **HTML, CSS, JavaScript**, and a zero-dependency Python standard-library backend (`server.py`) for local daily CSV archiving.

## Features

- **Executive Overview:** Fleet KPIs, earning-tier distribution cards (**Best ≥2,600**, **Good 2,100–2,599**, **Push Needed 1,800–2,099**, **Critical <1,800** excluding `NPR 0` zero-cash averages), automatic exclusion of riders marked **Resigned**, active vs. roster toggle, insights feed, and interactive SVG charts.
- **Individual Rider Scorecard:** 1-on-1 rider breakdown, **Take Average Of [N]** rolling latest-day / weekly-divisor selector (`1d`, `2d`, `3d`, `4d`, or custom days), tier filters, `Exclude Avg NPR 0` and `Include Resigned` toggles, radar benchmark vs. fleet average, daily target trackers, period comparison deltas, and an interactive **10-day default cash collection trend line chart** (switchable to `Selected` or `All History`) pinned with dated notes and status changes.
- **Manual Workforce Status & Dated Log:** Mark riders as **Working**, **On Leave**, or **Resigned** with automatic date stamping and status notes displayed in **All Tiers Queue** and on the **Performance Trend** chart.
- **WhatsApp Click-to-Chat Outreach Queue:** 4-tier outreach (`Below 1,800`, `1,800–2,099`, `2,100–2,599`, `> 2,600`) sorted lowest positive earner first (`NPR 0` at bottom), dynamic N-day cash collection coaching drafts for both `<1,800` and `1,800–2,099` (excluding zero-cash days from the average), custom WhatsApp number overrides (hide/unhide editor), persistent multi-day `Message Sent` date badges plotted on the **Performance Trend** chart, and `wa.me` direct chat links.
- **Daily CSV Folder Archive & Custom Date Range:** Upload single CSVs or entire folders; 1-day scorecards deduplicate and persist under `daily_csvs/` so **Custom Date** (Single Date or From–To Range) aggregates directly from archived daily files.
- **Cost & Revenue Analysis (Petrol Logs):** Upload `.xlsx` workbooks or `.csv` exports of your Fuel Log, convert Nepali **BS dates** to **AD dates**, reconcile rider names (`First [Middle] Last` ↔ `Last First [Middle]`, middle names, spelling variants, and persistent manual overrides), select revenue basis (`Include Cash` / `Include Bonus`), and analyze fleet, per-rider, and per-bike net revenue, daily active-day averages (`Rev/Day`, `Cost/Day`, `Net/Day`), and per-km efficiency (`Rev/km`, `Cost/km`).
- **Gate & Time Analysis:** Parses `Vehicle type`, `Exit time`, `Entry time`, and `Hrs outside` with its own tab-level **Date Range Picker** (`Report Period`, `Latest 1d / 3d / 7d / 10d`, or custom `From`–`To`), ignores zero-working-hour entries in this tab only, flags riders exceeding `+2.0 hrs` gap vs. working hours, and analyzes how exit timing and hours outside correlate with daily cash collection and averages.
- **Papers, Telemetry & Full Data Explorer:** Missing document action lists, pending findings, shared-bike telemetry overlap detection, sortable all-column table, and CSV export.

## How to Run Locally

### Option 1: One-Click Windows Launcher (Recommended)
Double-click **`start_dashboard.bat`** or run:
```bat
start_dashboard.bat
```
This starts `server.py` and opens `http://localhost:8765/index.html`.

### Option 2: Python Server (Command Prompt / VS Code Terminal)
```bash
python server.py
```
Then open `http://localhost:8765/index.html`.

> **Note:** Running via `server.py` enables automatic saving to `daily_csvs/`, `range_csvs/`, `rider_statuses.json`, `rider_phones.json`, `wa_sent_log.json`, `fuel_logs.json`, and `fuel_mappings.json`. Opening `index.html` directly via `file://` or static hosting (such as GitHub Pages) still works offline using `default-data.js` + browser `IndexedDB`/`localStorage`.

## Project Structure

- `index.html` — Main dashboard HTML layout and views
- `styles.css` — Responsive UI styling and print layout
- `dashboard.js` — CSV parser, analytics engine, SVG charts, workforce registry, custom date aggregation, and WhatsApp outreach UI
- `default-data.js` — Empty baseline hook (no rider data committed to GitHub; upload your CSVs or daily folder in the UI)
- `server.py` — Zero-dependency HTTP + JSON persistence backend (`daily_csvs/`, `range_csvs/`, statuses, custom phones, WhatsApp sent log, native `.xlsx` fuel log parser & persistence)
- `start_dashboard.bat` — Windows quick-start launcher
- `daily_csvs/` & `range_csvs/` — Local folder archives for uploaded daily and multi-day CSV exports
