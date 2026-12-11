# FleetPulse — Rider Scorecard & Performance Analysis Dashboard

An interactive fleet and individual rider performance scorecard web application built with **HTML, CSS, JavaScript**, and a zero-dependency Python standard-library backend (`server.py`) for local daily CSV archiving.

## Features

- **Executive Overview:** Fleet KPIs, earning-tier distribution cards (**Best ≥2,600**, **Good 2,100–2,599**, **Push Needed 1,800–2,099**, **Critical <1,800** excluding `NPR 0` zero-cash averages), active vs. roster toggle, insights feed, and interactive SVG charts.
- **Individual Rider Scorecard:** 1-on-1 rider breakdown, tier filters, `Exclude Avg NPR 0` and `Include Resigned` toggles, radar benchmark vs. fleet average, daily target trackers, period comparison deltas, and an interactive trend line chart pinned with dated notes and status changes.
- **Manual Workforce Status & Dated Log:** Mark riders as **Working**, **On Leave**, or **Resigned** with automatic date stamping and status notes displayed in **All Tiers Queue** and on the **Performance Trend** chart.
- **WhatsApp Click-to-Chat Outreach Queue:** Tier-grouped bottom-performer outreach sorted lowest positive earner first (`NPR 0` at bottom), auto-populated 4-day cash collection coaching drafts (excluding zero-cash days from the average), custom WhatsApp number overrides (hide/unhide editor), and `wa.me` direct chat links.
- **Daily CSV Folder Archive & Custom Date Range:** Upload single CSVs or entire folders; 1-day scorecards deduplicate and persist under `daily_csvs/` so **Custom Date** (Single Date or From–To Range) aggregates directly from archived daily files.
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

> **Note:** Running via `server.py` enables automatic saving to `daily_csvs/`, `range_csvs/`, `rider_statuses.json`, and `rider_phones.json`. Opening `index.html` directly via `file://` or static hosting (such as GitHub Pages) still works offline using `default-data.js` + browser `IndexedDB`/`localStorage`.

## Project Structure

- `index.html` — Main dashboard HTML layout and views
- `styles.css` — Responsive UI styling and print layout
- `dashboard.js` — CSV parser, analytics engine, SVG charts, workforce registry, custom date aggregation, and WhatsApp outreach UI
- `default-data.js` — Empty baseline hook (no rider data committed to GitHub; upload your CSVs or daily folder in the UI)
- `server.py` — Zero-dependency HTTP + JSON persistence backend (`daily_csvs/`, `range_csvs/`, statuses, custom phones)
- `start_dashboard.bat` — Windows quick-start launcher
- `daily_csvs/` & `range_csvs/` — Local folder archives for uploaded daily and multi-day CSV exports
