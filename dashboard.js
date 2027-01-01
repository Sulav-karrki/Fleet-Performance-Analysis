(() => {
  "use strict";

  // =========================================================================
  // 1. STATE & CONSTANTS
  // =========================================================================
  const CASH_TIERS = [
    { id: "best", label: "Best (≥2,600)", short: "Best", range: "≥ NPR 2,600/d", color: "#059669", pillCls: "pill-ok", min: 2600, max: Infinity },
    { id: "good", label: "Good (2,100–2,599)", short: "Good", range: "NPR 2,100–2,599/d", color: "#2563eb", pillCls: "pill-info", min: 2100, max: 2600 },
    { id: "push", label: "Push Needed (1,800–2,099)", short: "Push Needed", range: "NPR 1,800–2,099/d", color: "#d97706", pillCls: "pill-warn", min: 1800, max: 2100 },
    { id: "critical", label: "Critical (<1,800)", short: "Critical", range: "< NPR 1,800/d", color: "#dc2626", pillCls: "pill-bad", min: -Infinity, max: 1800 }
  ];

  function getCashTier(avgDailyCash) {
    const v = Number(avgDailyCash) || 0;
    if (v >= 2600) return CASH_TIERS[0];
    if (v >= 2100) return CASH_TIERS[1];
    if (v >= 1800) return CASH_TIERS[2];
    return CASH_TIERS[3];
  }

  const STATUS_STORAGE_KEY = "fleetpulse_rider_statuses_v1";
  const WA_SENT_STORAGE_KEY = "fleetpulse_wa_sent_v1";
  const WA_PHONES_STORAGE_KEY = "fleetpulse_wa_phones_v1";
  const FUEL_LOGS_STORAGE_KEY = "fleetpulse_fuel_logs_v1";
  const FUEL_MAPPINGS_STORAGE_KEY = "fleetpulse_fuel_mappings_v1";
  const FUEL_PREFS_STORAGE_KEY = "fleetpulse_fuel_prefs_v1";
  const GATE_NOTES_STORAGE_KEY = "fleetpulse_gate_notes_v1";
  const TIME_COLS_STORAGE_KEY = "fleetpulse_time_audit_cols_v1";
  const DAILY_ARCHIVE_ID = "__DAILY_ARCHIVE_ALL__";
  const IDB_NAME = "FleetPulseArchiveDB";
  const IDB_STORE = "daily_csvs";

  const WORK_STATUS_META = {
    working: { label: "Working", pillCls: "pill-ok" },
    leave: { label: "On Leave", pillCls: "pill-warn" },
    resigned: { label: "Resigned", pillCls: "pill-bad" }
  };

  const state = {
    snapshots: [],
    primarySnapshotId: null,
    compareSnapshotId: null,
    riderStatuses: {},
    waPhones: {},
    hasPhonesApi: false,
    hasWaSentApi: false,
    hasFuelApi: false,
    hasGateNotesApi: false,
    serverConnected: false,
    fuelLogs: { files: [], entries: [], updatedAt: "" },
    fuelMappings: {},
    gateNotes: {},
    costPrefs: {
      includeCash: true,
      includeBonus: true,
      dateScope: "match", // "match" | "all"
      riderFilter: "all", // "all" | "withFuel" | "negativeNet" | "highRatio"
      bikeFilter: "all", // "all" | "withFuel" | "negativeNet" | "highRatio"
      mapFilter: "unmatched", // "unmatched" | "all"
      chartMode: "marginAsc", // "marginAsc" | "netDesc" | "fuelDesc"
      sortKey: "netProfit",
      sortDir: "desc",
      bikeSortKey: "netProfit",
      bikeSortDir: "desc"
    },
    archiveMessage: "",
    customDate: {
      open: false,
      active: false,
      mode: "single",
      from: "",
      to: "",
      matchType: "none",
      missingDates: [],
      matchedDayCount: 0,
      showFullTrend: false,
      pendingUploadForCustomDate: false,
      preCustomSnapshotId: null
    },
    rawCsv: "",
    fileName: window.DEFAULT_SCORECARD_FILENAME || "No CSV loaded",
    isCustomFile: false,
    metadata: { rawComment: "", period: "No CSV Loaded", windowDays: 0, startDate: "", endDate: "", note: "" },
    headers: [],
    allRiders: [],
    filteredRiders: [],
    activeTab: "overview",
    avgMode: "active", // "active" | "all"
    kpiCategory: "all",
    insightCategory: "all",
    leaderboardMetric: "totalCash",
    leaderboardLimit: "15",
    selectedRiderId: null,
    riderAvgDays: null,
    riderTierFilter: "all",
    riderSort: "dailyCashAsc",
    riderExcludeZeroCash: true,
    riderIncludeResigned: true,
    trendMetric: "avgDailyCash",
    trendWindow: "10d", // "10d" | "selected" | "all"
    columnPreset: "essentials",
    sortKey: "cash",
    sortDir: "desc",
    timePrefs: {
      filter: "all", // "all" | "flagged" | "clean" | "early" | "late" | "noted"
      vehicleFilter: "all", // "all" | "bike" | "scooter"
      sortKey: "outsideDiff",
      sortDir: "desc",
      dateMode: "report", // "report" | "custom"
      dateFrom: "",
      dateTo: "",
      editingNoteKey: null,
      editingNoteDate: "",
      colConfigOpen: false,
      visibleColIds: null,
      colOrderIds: null
    },
    waOutreach: {
      section: "below1800",
      excludeInactive: true,
      hideZero: false,
      collapsed: false,
      phoneEditorOpen: false,
      previewRiderId: null,
      drafts: {},
      sentLog: {}
    },
    filters: {
      workforce: "all",
      tier: "all",
      activity: "all",
      bike: "all",
      attention: "all",
      search: ""
    }
  };

  const METRIC_DEFS = [
    // Revenue & Bonus
    { key: "totalCash", label: "Total Cash Collection", unit: "NPR", cat: "revenue", sumMode: "sum", decimals: 2, csvCol: "Total cash collection (NPR)" },
    { key: "cash", label: "Cash Collection", unit: "NPR", cat: "revenue", sumMode: "sum", decimals: 0, csvCol: "Cash collection (NPR)" },
    { key: "bonus", label: "Bonus Payout", unit: "NPR", cat: "revenue", sumMode: "sum", decimals: 2, csvCol: "Bonus (NPR)" },
    { key: "avgDailyTotalCash", label: "Avg Daily Total Cash", unit: "NPR/d", cat: "revenue", sumMode: "avgOnly", decimals: 2, csvCol: "Avg daily total cash collection (NPR)" },
    { key: "avgDailyCash", label: "Avg Daily Cash", unit: "NPR/d", cat: "revenue", sumMode: "avgOnly", decimals: 2, csvCol: "Avg daily cash collection (NPR)" },
    { key: "avgDailyBonus", label: "Avg Daily Bonus", unit: "NPR/d", cat: "revenue", sumMode: "avgOnly", decimals: 2, csvCol: "Avg daily bonus (NPR)" },

    // Volume & Fares
    { key: "rides", label: "Completed Rides", unit: "rides", cat: "volume", sumMode: "sum", decimals: 0, csvCol: "Rides" },
    { key: "avgRidesPerDay", label: "Avg Rides / Active Day", unit: "rides/d", cat: "volume", sumMode: "avgOnly", decimals: 1, csvCol: "Avg rides per active day" },
    { key: "fares", label: "Gross Passenger Fares", unit: "NPR", cat: "volume", sumMode: "sum", decimals: 0, csvCol: "Fares (NPR)" },
    { key: "faresPerWindowDay", label: "Fares / Window Day", unit: "NPR/d", cat: "volume", sumMode: "avgOnly", decimals: 2, csvCol: "Fares per day (NPR)" },
    { key: "avgFare", label: "Average Fare / Ride", unit: "NPR", cat: "volume", sumMode: "avgOnly", decimals: 2, csvCol: "Average fare (NPR)" },

    // Effort & Telemetry
    { key: "activeDays", label: "Active Rider-Days", unit: "days", cat: "effort", sumMode: "sum", decimals: 0, csvCol: "Active days" },
    { key: "hrsOutside", label: "Hours Outside Gate", unit: "hrs", cat: "effort", sumMode: "sum", decimals: 1, csvCol: "Hrs outside" },
    { key: "outsideDiff", label: "Outside − Working Gap", unit: "hrs", cat: "effort", sumMode: "sum", decimals: 1, derived: true },
    { key: "onlineHours", label: "Online Hours", unit: "hrs", cat: "effort", sumMode: "sum", decimals: 1, csvCol: "Online hours" },
    { key: "avgDailyOnlineHours", label: "Avg Daily Online Hours", unit: "hrs/d", cat: "effort", sumMode: "avgOnly", decimals: 2, csvCol: "Avg daily online hours" },
    { key: "kilometers", label: "Odometer Kilometers", unit: "km", cat: "effort", sumMode: "sumWarn", decimals: 1, csvCol: "Kilometers" },
    { key: "avgDailyKm", label: "Avg Daily Kilometers", unit: "km/d", cat: "effort", sumMode: "avgOnly", decimals: 1, csvCol: "Avg daily kilometers" },
    { key: "utilization", label: "Vehicle Utilization", unit: "%", cat: "effort", sumMode: "avgOnly", decimals: 1, csvCol: "Vehicle utilization (%)" },
    { key: "cashPerHour", label: "Hourly Earning Yield", unit: "NPR/hr", cat: "effort", sumMode: "avgOnly", decimals: 1, derived: true },
    { key: "ridesPerHour", label: "Hourly Ride Pace", unit: "rides/hr", cat: "effort", sumMode: "avgOnly", decimals: 2, derived: true },
    { key: "cashPerKm", label: "Revenue / Kilometer", unit: "NPR/km", cat: "effort", sumMode: "avgOnly", decimals: 2, derived: true },

    // Targets & Rates
    { key: "target2600", label: "Target Days (2600 Cash)", unit: "days", cat: "targets", sumMode: "sum", decimals: 0, csvCol: "Target days (NPR 2600 cash)" },
    { key: "target20Rides", label: "Target Days (20 Rides)", unit: "days", cat: "targets", sumMode: "sum", decimals: 0, csvCol: "Target days (20 rides)" },
    { key: "target8h", label: "Target Days (8h Working)", unit: "days", cat: "targets", sumMode: "sum", decimals: 0, csvCol: "Target days (8h working)" },
    { key: "acceptanceRate", label: "Acceptance Rate", unit: "%", cat: "targets", sumMode: "avgOnly", decimals: 1, csvCol: "Acceptance rate (%)" },
    { key: "completedRate", label: "Completed Rate", unit: "%", cat: "targets", sumMode: "avgOnly", decimals: 1, csvCol: "Completed rate (%)" },
    { key: "onlineOrdersPct", label: "Online Orders Share", unit: "%", cat: "targets", sumMode: "avgOnly", decimals: 1, csvCol: "Online orders (%)" },

    // Compliance & Findings
    { key: "confirmedMisuse", label: "Confirmed Misuse Findings", unit: "cases", cat: "compliance", sumMode: "sum", decimals: 0, csvCol: "Confirmed misuse findings" },
    { key: "findingsWaiting", label: "Findings Waiting Decision", unit: "cases", cat: "compliance", sumMode: "sum", decimals: 0, csvCol: "Findings waiting" },
    { key: "mappingIssues", label: "Likely Mapping Issues", unit: "flags", cat: "compliance", sumMode: "sum", decimals: 0, csvCol: "Likely mapping issues (not counted)" },
    { key: "expiredDocs", label: "Expired Documents", unit: "docs", cat: "compliance", sumMode: "sum", decimals: 0, csvCol: "Expired documents" },
    { key: "missingDocs", label: "Missing Documents", unit: "docs", cat: "compliance", sumMode: "sum", decimals: 0, csvCol: "Missing documents" }
  ];

  const EXPLORER_COLUMNS = {
    essentials: ["rider", "bikeDisplay", "vehicleType", "workStatusLabel", "cashTierLabel", "activeDays", "rides", "cash", "bonus", "totalCash", "avgDailyCash", "onlineHours", "cashPerHour", "avgFare", "utilization", "needsAttention"],
    revenue: ["rider", "bikeDisplay", "cashTierLabel", "activeDays", "rides", "avgRidesPerDay", "cash", "avgDailyCash", "bonus", "avgDailyBonus", "totalCash", "avgDailyTotalCash", "avgFare", "faresPerWindowDay", "target2600", "target20Rides", "target8h"],
    telemetry: ["rider", "bikeDisplay", "vehicleType", "exitTime", "entryTime", "hrsOutside", "onlineHours", "outsideDiff", "activeDays", "avgDailyOnlineHours", "kilometers", "avgDailyKm", "utilization", "cashPerHour", "outsideCashPerHour", "ridesPerHour", "cashPerKm", "kmPerRide", "mappingIssues"],
    compliance: ["rider", "phone", "bikeDisplay", "workStatusLabel", "activeDays", "acceptanceRate", "completedRate", "onlineOrdersPct", "confirmedMisuse", "findingsWaiting", "mappingIssues", "expiredDocs", "missingDocs", "needsAttention"],
    all: [
      "rider", "phone", "bikeDisplay", "vehicleType", "workStatusLabel", "cashTierLabel", "exitTime", "entryTime", "hrsOutside", "onlineHours", "outsideDiff", "outsideCashPerHour",
      "activeDays", "windowDays", "rides", "avgRidesPerDay",
      "cash", "avgDailyCash", "bonus", "avgDailyBonus", "totalCash", "avgDailyTotalCash",
      "avgDailyOnlineHours", "kilometers", "avgDailyKm", "avgFare", "fares", "faresPerWindowDay",
      "acceptanceRate", "completedRate", "onlineOrdersPct",
      "target2600", "target20Rides", "target8h", "utilization",
      "confirmedMisuse", "findingsWaiting", "mappingIssues", "expiredDocs", "missingDocs",
      "cashPerHour", "ridesPerHour", "cashPerKm", "kmPerRide", "needsAttention"
    ]
  };

  const COLUMN_LABELS = {
    rider: { label: "Rider", num: false },
    phone: { label: "Phone", num: false },
    bikeDisplay: { label: "Bike", num: false },
    vehicleType: { label: "Type", num: false },
    exitTime: { label: "Exit Time", num: false },
    entryTime: { label: "Entry Time", num: false },
    hrsOutside: { label: "Hrs Outside", num: true },
    outsideDiff: { label: "Out−Work", num: true },
    outsideCashPerHour: { label: "NPR/Out hr", num: true },
    workStatusLabel: { label: "Workforce", num: false },
    cashTierLabel: { label: "Cash Tier", num: false },
    activeDays: { label: "Active d", num: true },
    windowDays: { label: "Win d", num: true },
    rides: { label: "Rides", num: true },
    avgRidesPerDay: { label: "Rides/d", num: true },
    cash: { label: "Cash (NPR)", num: true },
    avgDailyCash: { label: "Cash/d", num: true },
    bonus: { label: "Bonus", num: true },
    avgDailyBonus: { label: "Bonus/d", num: true },
    totalCash: { label: "Total Cash", num: true },
    avgDailyTotalCash: { label: "Tot Cash/d", num: true },
    onlineHours: { label: "Online hrs", num: true },
    avgDailyOnlineHours: { label: "Hrs/d", num: true },
    kilometers: { label: "Km", num: true },
    avgDailyKm: { label: "Km/d", num: true },
    avgFare: { label: "Avg Fare", num: true },
    fares: { label: "Fares", num: true },
    faresPerWindowDay: { label: "Fares/win d", num: true },
    acceptanceRate: { label: "Accept %", num: true },
    completedRate: { label: "Comp %", num: true },
    onlineOrdersPct: { label: "Online %", num: true },
    target2600: { label: "Tgt 2600", num: true },
    target20Rides: { label: "Tgt 20R", num: true },
    target8h: { label: "Tgt 8h", num: true },
    utilization: { label: "Util %", num: true },
    confirmedMisuse: { label: "Misuse", num: true },
    findingsWaiting: { label: "Waiting", num: true },
    mappingIssues: { label: "Map Iss", num: true },
    expiredDocs: { label: "Exp Docs", num: true },
    missingDocs: { label: "Miss Docs", num: true },
    cashPerHour: { label: "NPR/hr", num: true },
    ridesPerHour: { label: "Rides/hr", num: true },
    cashPerKm: { label: "NPR/km", num: true },
    kmPerRide: { label: "Km/ride", num: true },
    needsAttention: { label: "Needs Attention", num: false }
  };

  // =========================================================================
  // 2. UTILITIES & FORMATTERS
  // =========================================================================
  function escHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeSearch(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/\u0435/g, "e") // Cyrillic 'е' homoglyph present in CSV ("Manе")
      .replace(/\u0430/g, "a")
      .replace(/\u043e/g, "o")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function fmtNum(v, decimals = 0) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    return Number(v).toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function fmtNPR(v, decimals = 0) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    return "NPR " + fmtNum(v, decimals);
  }

  function fmtPct(v, decimals = 1) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    return fmtNum(v, decimals) + "%";
  }

  function mean(arr) {
    const valid = arr.filter(x => x !== null && x !== undefined && !Number.isNaN(x));
    if (!valid.length) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
  }

  function median(arr) {
    const valid = arr.filter(x => x !== null && x !== undefined && !Number.isNaN(x)).sort((a, b) => a - b);
    if (!valid.length) return null;
    const mid = Math.floor(valid.length / 2);
    return valid.length % 2 !== 0 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  }

  function sum(arr) {
    return arr.reduce((acc, x) => acc + (x !== null && x !== undefined && !Number.isNaN(x) ? x : 0), 0);
  }

  function parseNum(v) {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    if (s === "") return null;
    const n = Number(s.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }

  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
  }

  function parseTimeOfDayMinutes(raw) {
    if (raw === undefined || raw === null) return null;
    const s = String(raw).trim().toUpperCase();
    if (!s) return null;
    const m12 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/);
    if (m12) {
      let hh = Number(m12[1]);
      const mm = Number(m12[2]);
      if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 1 || hh > 12 || mm < 0 || mm > 59) return null;
      if (m12[3] === "AM") {
        if (hh === 12) hh = 0;
      } else if (hh !== 12) {
        hh += 12;
      }
      return hh * 60 + mm;
    }
    const m24 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (m24) {
      const hh = Number(m24[1]);
      const mm = Number(m24[2]);
      if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
      return hh * 60 + mm;
    }
    return null;
  }

  function formatMinutesToTime12h(mins) {
    if (mins === null || mins === undefined || Number.isNaN(mins)) return "";
    const wrapped = ((Math.round(mins) % 1440) + 1440) % 1440;
    const h24 = Math.floor(wrapped / 60);
    const mm = wrapped % 60;
    const ampm = h24 >= 12 ? "PM" : "AM";
    let h12 = h24 % 12;
    if (h12 === 0) h12 = 12;
    return `${String(h12).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${ampm}`;
  }

  function computeAverageEntryMinutes(exitMinsList, entryMinsList) {
    if (!entryMinsList.length) return null;
    const hasLateNightWrap = entryMinsList.some(m => m < 240) && exitMinsList.some(m => m >= 300);
    const adjusted = entryMinsList.map(m => (hasLateNightWrap && m < 240 ? m + 1440 : m));
    return Math.round(mean(adjusted)) % 1440;
  }

  function getExitTimeBand(exitMinutes) {
    if (exitMinutes === null || exitMinutes === undefined || Number.isNaN(exitMinutes)) return "none";
    if (exitMinutes < 480) return "before8";
    if (exitMinutes < 600) return "8to10";
    if (exitMinutes < 720) return "10to12";
    return "after12";
  }

  // =========================================================================
  // 3. RFC-4180 CSV PARSER & SCORECARD ENRICHMENT
  // =========================================================================
  function parseCSVRows(text) {
    const clean = String(text || "").replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(cell);
          cell = "";
        } else if (ch === "\r" && next === "\n") {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = "";
        } else {
          cell += ch;
        }
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter(r => r.some(c => c.trim() !== ""));
  }

  function parseScorecardCSV(csvText) {
    const lines = String(csvText || "").replace(/^\uFEFF/, "").split(/\r?\n/);
    let commentLine = "";
    let dataStartIdx = 0;

    if (lines[0] && lines[0].trim().startsWith("#")) {
      commentLine = lines[0].trim().replace(/^#\s*/, "");
      dataStartIdx = 1;
    }

    const bodyText = lines.slice(dataStartIdx).join("\n");
    const matrix = parseCSVRows(bodyText);
    if (matrix.length < 2) {
      throw new Error("CSV appears empty or lacks header/data rows.");
    }

    const headers = matrix[0].map(h => h.trim());
    const hasRiderCol = headers.includes("Rider");
    const hasRevenueCol = headers.some(h => h.includes("Cash collection") || h.includes("Fares"));
    if (!hasRiderCol || !hasRevenueCol) {
      throw new Error("CSV is missing required scorecard columns (Rider, Cash collection / Fares).");
    }
    const idxMap = Object.fromEntries(headers.map((h, idx) => [h, idx]));

    // Parse metadata from comment line
    const periodMatch = commentLine.match(/(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})/);
    const daysMatch = commentLine.match(/\((\d+)\s+days?\)/i);
    const startDate = periodMatch ? periodMatch[1] : "";
    const endDate = periodMatch ? periodMatch[2] : "";
    const metadata = {
      rawComment: commentLine,
      period: periodMatch ? `${startDate} to ${endDate}` : "Weekly Export",
      startDate,
      endDate,
      windowDays: daysMatch ? Number(daysMatch[1]) : (startDate && endDate ? countDaysInclusive(startDate, endDate) : 7),
      note: commentLine
    };

    const getVal = (arr, colName) => {
      const idx = idxMap[colName];
      return idx !== undefined && idx < arr.length ? arr[idx].trim() : "";
    };

    const riders = matrix.slice(1).map((arr, rowIdx) => {
      const riderName = getVal(arr, "Rider");
      if (!riderName) return null;

      const phone = getVal(arr, "Phone");
      const bike = getVal(arr, "Bike");
      const vehicleType = getVal(arr, "Vehicle type").toLowerCase();
      const exitMinutes = parseTimeOfDayMinutes(getVal(arr, "Exit time"));
      const entryMinutes = parseTimeOfDayMinutes(getVal(arr, "Entry time"));
      const exitTime = exitMinutes !== null ? formatMinutesToTime12h(exitMinutes) : "";
      const entryTime = entryMinutes !== null ? formatMinutesToTime12h(entryMinutes) : "";
      const rawHrsOutside = parseNum(getVal(arr, "Hrs outside"));
      const gateSpanHours = (exitMinutes !== null && entryMinutes !== null)
        ? Math.round((((entryMinutes >= exitMinutes ? entryMinutes - exitMinutes : (entryMinutes + 1440 - exitMinutes)) / 60)) * 100) / 100
        : null;
      const hasHrsOutsideCol = idxMap["Hrs outside"] !== undefined;
      const hasExitEntryCol = idxMap["Exit time"] !== undefined || idxMap["Entry time"] !== undefined;
      const hrsOutside = rawHrsOutside !== null ? rawHrsOutside : (hasHrsOutsideCol ? null : gateSpanHours);
      const hasTimeTelemetry = hrsOutside !== null || exitMinutes !== null || entryMinutes !== null || hasHrsOutsideCol || hasExitEntryCol;

      const activeDays = parseNum(getVal(arr, "Active days")) ?? 0;
      const windowDays = parseNum(getVal(arr, "Window days")) ?? metadata.windowDays;
      const rides = parseNum(getVal(arr, "Rides")) ?? 0;
      const avgRidesPerDay = parseNum(getVal(arr, "Avg rides per active day")) ?? 0;
      const cash = parseNum(getVal(arr, "Cash collection (NPR)")) ?? 0;
      const avgDailyCash = parseNum(getVal(arr, "Avg daily cash collection (NPR)")) ?? 0;
      const bonus = parseNum(getVal(arr, "Bonus (NPR)")) ?? 0;
      const avgDailyBonus = parseNum(getVal(arr, "Avg daily bonus (NPR)")) ?? 0;
      const totalCashRaw = parseNum(getVal(arr, "Total cash collection (NPR)"));
      const totalCash = totalCashRaw !== null ? totalCashRaw : cash + bonus;
      const avgDailyTotalCashRaw = parseNum(getVal(arr, "Avg daily total cash collection (NPR)"));
      const avgDailyTotalCash = avgDailyTotalCashRaw !== null ? avgDailyTotalCashRaw : avgDailyCash + avgDailyBonus;
      const onlineHours = parseNum(getVal(arr, "Online hours")) ?? 0;
      const avgDailyOnlineHours = parseNum(getVal(arr, "Avg daily online hours")) ?? 0;
      const kilometers = parseNum(getVal(arr, "Kilometers")) ?? 0;
      const avgDailyKm = parseNum(getVal(arr, "Avg daily kilometers")) ?? 0;
      const avgFare = parseNum(getVal(arr, "Average fare (NPR)")) ?? 0;
      const fares = parseNum(getVal(arr, "Fares (NPR)")) ?? 0;
      const faresPerWindowDay = parseNum(getVal(arr, "Fares per day (NPR)")) ?? 0;
      const acceptanceRate = parseNum(getVal(arr, "Acceptance rate (%)"));
      const completedRate = parseNum(getVal(arr, "Completed rate (%)"));
      const onlineOrdersPct = parseNum(getVal(arr, "Online orders (%)"));
      const target2600 = parseNum(getVal(arr, "Target days (NPR 2600 cash)")) ?? 0;
      const target20Rides = parseNum(getVal(arr, "Target days (20 rides)")) ?? 0;
      const target8h = parseNum(getVal(arr, "Target days (8h working)")) ?? 0;
      const utilization = parseNum(getVal(arr, "Vehicle utilization (%)")) ?? 0;
      const confirmedMisuse = parseNum(getVal(arr, "Confirmed misuse findings")) ?? 0;
      const findingsWaiting = parseNum(getVal(arr, "Findings waiting")) ?? 0;
      const mappingIssues = parseNum(getVal(arr, "Likely mapping issues (not counted)")) ?? 0;
      const expiredDocs = parseNum(getVal(arr, "Expired documents"));
      const missingDocs = parseNum(getVal(arr, "Missing documents"));
      const needsAttention = getVal(arr, "Needs attention");

      let bikeGroup = "UNLISTED";
      if (bike) {
        if (bike.toUpperCase().startsWith("BAPRA")) bikeGroup = "BAPRA";
        else if (bike.toUpperCase().startsWith("LUPRA")) bikeGroup = "LUPRA";
        else bikeGroup = "OTHER";
      }

      const cashPerHour = onlineHours > 0 ? cash / onlineHours : 0;
      const totalCashPerHour = onlineHours > 0 ? totalCash / onlineHours : 0;
      const ridesPerHour = onlineHours > 0 ? rides / onlineHours : 0;
      const cashPerKm = kilometers > 0 ? cash / kilometers : 0;
      const kmPerRide = rides > 0 ? kilometers / rides : 0;
      const totalTargetHits = target2600 + target20Rides + target8h;
      const outsideDiff = hrsOutside !== null ? Math.round((hrsOutside - onlineHours) * 100) / 100 : null;
      const isOutsideFlagged = outsideDiff !== null && outsideDiff > 2;
      const flaggedOutsideDays = isOutsideFlagged ? 1 : 0;
      const gateDays = (hrsOutside !== null && hrsOutside > 0) || exitMinutes !== null || entryMinutes !== null
        ? (windowDays > 1 ? activeDays : 1)
        : 0;
      const outsideDenom = gateDays > 0 ? gateDays : (activeDays > 0 ? activeDays : 0);
      const avgHrsOutsidePerDay = hrsOutside !== null && outsideDenom > 0 ? hrsOutside / outsideDenom : null;
      const avgOutsideDiffPerDay = outsideDiff !== null && outsideDenom > 0 ? outsideDiff / outsideDenom : null;
      const outsideCashPerHour = hrsOutside !== null && hrsOutside > 0 ? cash / hrsOutside : null;

      const missingPapersMatch = needsAttention.match(/Missing papers:\s*(.+?)(?=,\s*\d+\s+serious|,\s*Rode\s+on|$)/i);
      const missingPapersList = missingPapersMatch
        ? missingPapersMatch[1].split(",").map(s => s.trim()).filter(Boolean)
        : [];

      const id = `${rowIdx}_${riderName}`;

      const tierObj = getCashTier(avgDailyCash);
      const phoneKey = phone.replace(/\D/g, "") || normalizeSearch(riderName);

      return {
        id,
        rowIndex: rowIdx,
        phoneKey,
        nameKey: normalizeSearch(riderName),
        rider: riderName,
        searchBlob: normalizeSearch(`${riderName} ${phone} ${bike} ${needsAttention} ${tierObj.short}`),
        phone,
        bike,
        vehicleType,
        bikeDisplay: bike || "Unlisted (No Bike)",
        bikeGroup,
        exitTime,
        entryTime,
        exitMinutes,
        entryMinutes,
        hrsOutside,
        gateSpanHours,
        outsideDiff,
        isOutsideFlagged,
        flaggedOutsideDays,
        gateDays,
        avgHrsOutsidePerDay,
        avgOutsideDiffPerDay,
        outsideCashPerHour,
        hasTimeTelemetry,
        cashTier: tierObj.id,
        cashTierLabel: tierObj.short,
        cashTierObj: tierObj,
        activeDays,
        windowDays,
        rides,
        avgRidesPerDay,
        cash,
        avgDailyCash,
        bonus,
        avgDailyBonus,
        totalCash,
        avgDailyTotalCash,
        onlineHours,
        avgDailyOnlineHours,
        kilometers,
        avgDailyKm,
        avgFare,
        fares,
        faresPerWindowDay,
        acceptanceRate,
        completedRate,
        onlineOrdersPct,
        target2600,
        target20Rides,
        target8h,
        totalTargetHits,
        utilization,
        confirmedMisuse,
        findingsWaiting,
        mappingIssues,
        expiredDocs,
        missingDocs,
        needsAttention,
        missingPapersList,
        hasAttention: needsAttention.length > 0,
        isUnlisted: !bike,
        isActive: activeDays > 0,
        cashPerHour,
        totalCashPerHour,
        ridesPerHour,
        cashPerKm,
        kmPerRide
      };
    }).filter(Boolean);

    return { metadata, headers, riders: annotatePeersAndRanks(riders) };
  }

    function annotatePeersAndRanks(riders) {
      // Detect shared bike plates & shared telemetry (Km + Utilization)
      const bikePlateCount = new Map();
      const telemetryClusterMap = new Map();
      riders.forEach(r => {
        if (r.bike) bikePlateCount.set(r.bike, (bikePlateCount.get(r.bike) || 0) + 1);
        if (r.kilometers > 0) {
          const tKey = `${r.kilometers.toFixed(1)}|${r.utilization.toFixed(1)}`;
          if (!telemetryClusterMap.has(tKey)) telemetryClusterMap.set(tKey, []);
          telemetryClusterMap.get(tKey).push(r);
        }
      });

      riders.forEach(r => {
        r.sharedPlatePeers = r.bike && bikePlateCount.get(r.bike) > 1
          ? riders.filter(o => o.bike === r.bike && o.id !== r.id).map(o => o.rider)
          : [];
        const tKey = `${r.kilometers.toFixed(1)}|${r.utilization.toFixed(1)}`;
        const peers = telemetryClusterMap.get(tKey) || [];
        r.sharedTelemetryPeers = peers.length > 1 ? peers.filter(o => o.id !== r.id) : [];
      });

      // Global ranks by Total Cash & Avg Daily Cash + Tier Rank
      const byCash = [...riders].sort((a, b) => b.totalCash - a.totalCash);
      byCash.forEach((r, i) => { r.rankTotalCash = i + 1; });
      const byDailyCash = [...riders].sort((a, b) => b.avgDailyCash - a.avgDailyCash);
      byDailyCash.forEach((r, i) => { r.rankDailyCash = i + 1; });

      CASH_TIERS.forEach(t => {
        const grp = byDailyCash.filter(r => r.cashTier === t.id && (t.id !== "critical" || (r.avgDailyCash || 0) > 0));
        grp.forEach((r, idx) => {
          r.cashTierRank = idx + 1;
          r.cashTierCount = grp.length;
        });
      });
      const zeroCritCount = byDailyCash.filter(r => r.cashTier === "critical" && (r.avgDailyCash || 0) <= 0);
      const critGroupSize = byDailyCash.filter(r => r.cashTier === "critical" && (r.avgDailyCash || 0) > 0).length;
      zeroCritCount.forEach(r => {
        r.cashTierRank = 0;
        r.cashTierCount = critGroupSize;
      });

      return riders;
    }

  // =========================================================================
  // 4. ANALYTICAL ENGINE (KPIs, ARCHETYPES, INSIGHTS)
  // =========================================================================
  function computeFleetSummary(riders) {
    const active = riders.filter(r => r.activeDays > 0);
    const totalRiders = riders.length;
    const activeCount = active.length;

    const totalCash = sum(riders.map(r => r.cash));
    const totalBonus = sum(riders.map(r => r.bonus));
    const totalCashWithBonus = sum(riders.map(r => r.totalCash));
    const totalRides = sum(riders.map(r => r.rides));
    const totalHours = sum(riders.map(r => r.onlineHours));
    const totalActiveDays = sum(riders.map(r => r.activeDays));
    const totalKm = sum(riders.map(r => r.kilometers));
    const totalFares = sum(riders.map(r => r.fares));
    const totalTarget2600 = sum(riders.map(r => r.target2600));
    const totalTarget20 = sum(riders.map(r => r.target20Rides));
    const totalTarget8h = sum(riders.map(r => r.target8h));
    const totalFindingsWaiting = sum(riders.map(r => r.findingsWaiting));
    const totalConfirmedMisuse = sum(riders.map(r => r.confirmedMisuse));
    const totalMappingIssues = sum(riders.map(r => r.mappingIssues));
    const totalMissingDocs = sum(riders.map(r => r.missingDocs));
    const totalExpiredDocs = sum(riders.map(r => r.expiredDocs));

    // Weighted fleet rates
    const fleetCashPerActiveDay = totalActiveDays > 0 ? totalCash / totalActiveDays : 0;
    const fleetTotalCashPerActiveDay = totalActiveDays > 0 ? totalCashWithBonus / totalActiveDays : 0;
    const fleetCashPerHour = totalHours > 0 ? totalCash / totalHours : 0;
    const fleetRidesPerHour = totalHours > 0 ? totalRides / totalHours : 0;
    const fleetAvgFare = totalRides > 0 ? totalFares / totalRides : 0;
    const fleetRidesPerActiveDay = totalActiveDays > 0 ? totalRides / totalActiveDays : 0;
    const fleetHoursPerActiveDay = totalActiveDays > 0 ? totalHours / totalActiveDays : 0;

    // Unweighted means across Active Riders and All Roster
    const activeMeans = {};
    const rosterMeans = {};
    const activeMedians = {};
    const sums = {};
    const mins = {};
    const maxs = {};

    METRIC_DEFS.forEach(def => {
      const allVals = riders.map(r => r[def.key]).filter(v => v !== null && v !== undefined && !Number.isNaN(v));
      const actVals = active.map(r => r[def.key]).filter(v => v !== null && v !== undefined && !Number.isNaN(v));
      sums[def.key] = sum(allVals);
      rosterMeans[def.key] = mean(allVals);
      activeMeans[def.key] = mean(actVals);
      activeMedians[def.key] = median(actVals);
      mins[def.key] = allVals.length ? Math.min(...allVals) : null;
      maxs[def.key] = allVals.length ? Math.max(...allVals) : null;
    });

    // Shared telemetry clusters in current scope
    const clusterMap = new Map();
    riders.forEach(r => {
      if (r.kilometers > 0) {
        const k = `${r.kilometers.toFixed(1)}|${r.utilization.toFixed(1)}`;
        if (!clusterMap.has(k)) clusterMap.set(k, []);
        clusterMap.get(k).push(r);
      }
    });
    const telemetryClusters = Array.from(clusterMap.entries())
      .filter(([, arr]) => arr.length > 1)
      .map(([key, arr]) => ({
        key,
        kilometers: arr[0].kilometers,
        utilization: arr[0].utilization,
        riders: arr
      }));

    // De-duplicated km sum (only counting each unique km+util cluster once)
    let dedupKm = 0;
    clusterMap.forEach(arr => { dedupKm += arr[0].kilometers; });

    // Attention & Compliance counts
    const needsAttentionCount = riders.filter(r => r.hasAttention).length;
    const unlistedRiders = riders.filter(r => r.isUnlisted);
    const bonusEarners = riders.filter(r => r.bonus > 0);
    const zeroTargetRiders = riders.filter(r => r.totalTargetHits === 0);
    const fullWeekRiders = riders.filter(r => r.activeDays >= 7);
    const coreRiders = riders.filter(r => r.activeDays >= 5 && r.activeDays <= 6);
    const partTimeRiders = riders.filter(r => r.activeDays >= 1 && r.activeDays <= 4);
    const inactiveRiders = riders.filter(r => r.activeDays === 0);

    return {
      totalRiders,
      activeCount,
      inactiveCount: totalRiders - activeCount,
      totalCash,
      totalBonus,
      totalCashWithBonus,
      totalRides,
      totalHours,
      totalActiveDays,
      totalKm,
      dedupKm,
      totalFares,
      totalTarget2600,
      totalTarget20,
      totalTarget8h,
      totalFindingsWaiting,
      totalConfirmedMisuse,
      totalMappingIssues,
      totalMissingDocs,
      totalExpiredDocs,
      fleetCashPerActiveDay,
      fleetTotalCashPerActiveDay,
      fleetCashPerHour,
      fleetRidesPerHour,
      fleetAvgFare,
      fleetRidesPerActiveDay,
      fleetHoursPerActiveDay,
      sums,
      rosterMeans,
      activeMeans,
      activeMedians,
      mins,
      maxs,
      telemetryClusters,
      needsAttentionCount,
      unlistedRiders,
      bonusEarners,
      zeroTargetRiders,
      fullWeekRiders,
      coreRiders,
      partTimeRiders,
      inactiveRiders
    };
  }

  function classifyRider(r, summary) {
    if (r.activeDays === 0) {
      return { label: "Inactive", cls: "pill-bad", dotClass: "dot-low", color: "#dc2626" };
    }
    const avgDailyBench = summary.activeMeans.avgDailyCash || 1800;
    const hrYieldBench = summary.fleetCashPerHour || 300;
    if (r.activeDays >= 5 && r.avgDailyCash >= avgDailyBench && r.cashPerHour >= hrYieldBench) {
      return { label: "Star Performer", cls: "pill-ok", dotClass: "dot-star", color: "#059669" };
    }
    if (r.activeDays < 5 && r.avgDailyCash >= avgDailyBench) {
      return { label: "High-Yield Part-Timer", cls: "pill-info", dotClass: "dot-sprint", color: "#2563eb" };
    }
    if (r.activeDays >= 5 && r.cashPerHour < hrYieldBench) {
      return { label: "High-Hours / Lower Yield", cls: "pill-warn", dotClass: "dot-grind", color: "#d97706" };
    }
    if (r.activeDays >= 5) {
      return { label: "Consistent Core", cls: "pill-info", dotClass: "dot-star", color: "#0d9488" };
    }
    return { label: "Low Attendance / Ramp", cls: "pill-bad", dotClass: "dot-low", color: "#dc2626" };
  }

  function generateInsights(riders, summary) {
    if (!riders.length) return [];
    const insights = [];
    const active = riders.filter(r => r.activeDays > 0);
    const sortedByCash = [...riders].sort((a, b) => b.totalCash - a.totalCash);

    // 1. Pareto / Core Consistency
    const core67 = riders.filter(r => r.activeDays >= 6);
    const core67Cash = sum(core67.map(r => r.cash));
    const core67Pct = summary.totalCash > 0 ? (core67Cash / summary.totalCash) * 100 : 0;
    const top10Cash = sum(sortedByCash.slice(0, 10).map(r => r.totalCash));
    const top10Pct = summary.totalCashWithBonus > 0 ? (top10Cash / summary.totalCashWithBonus) * 100 : 0;
    insights.push({
      cat: "performance",
      sev: "positive",
      badge: "Pareto Concentration",
      title: `${core67.length} Consistent Riders (6–7 Days) Drive ${core67Pct.toFixed(1)}% of Fleet Cash`,
      body: `While ${riders.length} riders are in this view, the ${core67.length} riders working 6–7 days (${((core67.length / riders.length) * 100).toFixed(1)}% of roster) generated ${fmtNPR(core67Cash)} out of ${fmtNPR(summary.totalCash)}. Top 10 earners alone account for ${top10Pct.toFixed(1)}% of total cash + bonus.`,
      action: "Action: Protect retention among 6–7 day riders and convert 4–5 day riders to 6+ active days."
    });

    // 2. Top & Bottom Rider Spread
    if (sortedByCash.length >= 2 && active.length >= 2) {
      const top = sortedByCash[0];
      const byDaily = [...active].sort((a, b) => b.avgDailyCash - a.avgDailyCash);
      const bestDaily = byDaily[0];
      const worstDaily = byDaily[byDaily.length - 1];
      const ratio = worstDaily.avgDailyCash > 0 ? (bestDaily.avgDailyCash / worstDaily.avgDailyCash).toFixed(1) : "—";
      insights.push({
        cat: "performance",
        sev: "info",
        badge: "Leaderboard Spread",
        title: `${top.rider} Leads Total Earnings at ${fmtNPR(top.totalCash)}`,
        body: `Top total earner is ${top.rider} (${top.rides} rides, ${top.activeDays}d, ${fmtNPR(top.avgDailyCash)}/day). Best daily earning rate is ${bestDaily.rider} (${fmtNPR(bestDaily.avgDailyCash)}/day) vs lowest active rider ${worstDaily.rider} (${fmtNPR(worstDaily.avgDailyCash)}/day) — a ${ratio}x daily spread.`,
        action: `Action: Benchmark top-5 riding zones/hours with lower-tier riders during 1-on-1 check-ins.`
      });
    }

    // 3. Daily Target Achievement Gap
    const hit2600Riders = riders.filter(r => r.target2600 > 0).length;
    const hit20Riders = riders.filter(r => r.target20Rides > 0).length;
    const hit8hRiders = riders.filter(r => r.target8h > 0).length;
    const pctZeroTarget = (summary.zeroTargetRiders.length / riders.length) * 100;
    const target2600DayRate = summary.totalActiveDays > 0 ? (summary.totalTarget2600 / summary.totalActiveDays) * 100 : 0;
    insights.push({
      cat: "performance",
      sev: pctZeroTarget > 40 ? "warning" : "info",
      badge: "Target Attainment",
      title: `${summary.zeroTargetRiders.length} of ${riders.length} Riders (${pctZeroTarget.toFixed(0)}%) Missed All 3 Daily Targets Every Day`,
      body: `Across ${summary.totalActiveDays} active rider-days, the NPR 2,600 cash target was hit on ${summary.totalTarget2600} days (${target2600DayRate.toFixed(1)}% hit rate across ${hit2600Riders} riders), 20+ rides on ${summary.totalTarget20} days (${hit20Riders} riders), and 8h+ online on ${summary.totalTarget8h} days (${hit8hRiders} riders).`,
      action: "Action: Focus coaching on getting core 5–6 day riders above 8 online hours and 17+ rides/day."
    });

    // 4. Hourly Yield vs Grinding Efficiency
    const solidHoursRiders = active.filter(r => r.onlineHours >= 20);
    if (solidHoursRiders.length >= 2) {
      const byYield = [...solidHoursRiders].sort((a, b) => b.cashPerHour - a.cashPerHour);
      const starYield = byYield[0];
      const lowYield = byYield[byYield.length - 1];
      insights.push({
        cat: "efficiency",
        sev: "info",
        badge: "Hourly Yield Gap",
        title: `Fleet Yield Averages ${fmtNPR(summary.fleetCashPerHour, 1)}/hr — Top vs Low Gap is ${(starYield.cashPerHour - lowYield.cashPerHour).toFixed(0)} NPR/hr`,
        body: `Among riders with ≥20h online, ${starYield.rider} earns ${fmtNPR(starYield.cashPerHour, 1)}/hr (${fmtNPR(starYield.cash)} in ${starYield.onlineHours}h, avg fare ${fmtNPR(starYield.avgFare, 0)}), while ${lowYield.rider} earns only ${fmtNPR(lowYield.cashPerHour, 1)}/hr (${fmtNPR(lowYield.cash)} across ${lowYield.onlineHours}h).`,
        action: `Action: Review dispatch timing & hot-zone positioning with ${lowYield.rider} (and other <220 NPR/hr riders).`
      });
    }

    // 5. Bonus Concentration
    const bonusPct = summary.totalCash > 0 ? (summary.totalBonus / summary.totalCash) * 100 : 0;
    const avgRidesBonus = summary.bonusEarners.length ? mean(summary.bonusEarners.map(r => r.rides)) : 0;
    const nonBonusActive = active.filter(r => r.bonus === 0);
    const avgRidesNoBonus = nonBonusActive.length ? mean(nonBonusActive.map(r => r.rides)) : 0;
    insights.push({
      cat: "efficiency",
      sev: "positive",
      badge: "Bonus Economics",
      title: `${summary.bonusEarners.length} Riders Earned ${fmtNPR(summary.totalBonus, 2)} in Bonuses (+${bonusPct.toFixed(2)}% on Cash)`,
      body: `Bonus earners averaged ${fmtNum(avgRidesBonus, 1)} rides vs ${fmtNum(avgRidesNoBonus, 1)} rides for active non-bonus riders. Highest bonus earner is ${[...riders].sort((a, b) => b.bonus - a.bonus)[0]?.rider || "—"} (${fmtNPR([...riders].sort((a, b) => b.bonus - a.bonus)[0]?.bonus || 0, 2)}).`,
      action: "Action: Highlight reachable ride-bonus tiers to mid-pack riders averaging 75–95 rides/week."
    });

    // 6. Unlisted Riders on Company Bikes
    if (summary.unlistedRiders.length > 0) {
      const unlistedCash = sum(summary.unlistedRiders.map(r => r.cash));
      const unlistedRides = sum(summary.unlistedRiders.map(r => r.rides));
      const unlistedShare = summary.totalCash > 0 ? (unlistedCash / summary.totalCash) * 100 : 0;
      const topUnlisted = [...summary.unlistedRiders].sort((a, b) => b.cash - a.cash)[0];
      insights.push({
        cat: "compliance",
        sev: "critical",
        badge: "Unlisted Bike Risk",
        title: `${summary.unlistedRiders.length} Unlisted Riders Collected ${fmtNPR(unlistedCash)} (${unlistedShare.toFixed(1)}% of Cash)`,
        body: `${summary.unlistedRiders.length} riders completed ${unlistedRides} rides on company bikes without being assigned to a plate in Yango ("papers unknown"), led by ${topUnlisted.rider} (${fmtNPR(topUnlisted.cash)}, ${topUnlisted.activeDays}d).`,
        action: `Action: Immediately bind Yango bike listings and collect KYC papers for all ${summary.unlistedRiders.length} unlisted riders.`
      });
    }

    // 7. Pending Misuse Findings & Missing Papers
    const waitingRiders = riders.filter(r => r.findingsWaiting > 0).sort((a, b) => b.findingsWaiting - a.findingsWaiting);
    const heavyMissing = riders.filter(r => (r.missingDocs || 0) >= 3);
    if (summary.totalFindingsWaiting > 0 || summary.totalMissingDocs > 0) {
      insights.push({
        cat: "compliance",
        sev: summary.totalFindingsWaiting > 0 ? "critical" : "warning",
        badge: "Governance & Docs",
        title: `${summary.totalFindingsWaiting} Serious Findings Waiting + ${summary.totalMissingDocs} Missing Papers Across Roster`,
        body: `${waitingRiders.length} riders have pending misuse decisions (${waitingRiders[0] ? `led by ${waitingRiders[0].rider} with ${waitingRiders[0].findingsWaiting}` : "none"}). ${summary.needsAttentionCount}/${riders.length} riders carry a "Needs attention" flag, and ${heavyMissing.length} listed riders are missing ≥3 core documents.`,
        action: "Action: Clear the pending misuse queue and run a 48-hour photo/document upload drive."
      });
    }

    // 8. Telemetry Overlap & Mapping Integrity
    const overlapRiderCount = sum(summary.telemetryClusters.map(c => c.riders.length));
    const ghostKmRiders = riders.filter(r => r.rides === 0 && r.kilometers > 0);
    const highMapping = riders.filter(r => r.mappingIssues >= 10).sort((a, b) => b.mappingIssues - a.mappingIssues);
    insights.push({
      cat: "integrity",
      sev: "warning",
      badge: "Telemetry & Mapping Audit",
      title: `${summary.telemetryClusters.length} Shared-Bike Odometer Clusters & ${summary.totalMappingIssues} Mapping Issues`,
      body: `Raw odometer sums to ${fmtNum(summary.totalKm, 1)} km, but ${overlapRiderCount} riders share identical (Km, Utilization%) values across ${summary.telemetryClusters.length} clusters (de-duplicated distance: ${fmtNum(summary.dedupKm, 1)} km). ${highMapping.length} riders have ≥10 mapping issues (top: ${highMapping[0]?.rider || "—"} with ${highMapping[0]?.mappingIssues || 0}).${ghostKmRiders.length ? ` Also ${ghostKmRiders.map(g => `${g.rider} (${g.kilometers} km, 0 rides)`).join(", ")}.` : ""}`,
      action: "Action: Do not sum raw Kilometers across riders for fuel/maintenance costing; audit ghost-km and high-mapping bikes."
    });

    // 9. Bike Group Comparison (BAPRA vs LUPRA)
    const bapra = riders.filter(r => r.bikeGroup === "BAPRA" && r.activeDays > 0);
    const lupra = riders.filter(r => r.bikeGroup === "LUPRA" && r.activeDays > 0);
    if (bapra.length && lupra.length) {
      const bRate = sum(bapra.map(r => r.cash)) / sum(bapra.map(r => r.activeDays));
      const lRate = sum(lupra.map(r => r.cash)) / sum(lupra.map(r => r.activeDays));
      const bFare = sum(bapra.map(r => r.cash)) / Math.max(1, sum(bapra.map(r => r.rides)));
      const lFare = sum(lupra.map(r => r.cash)) / Math.max(1, sum(lupra.map(r => r.rides)));
      const leader = bRate >= lRate ? "BAPRA" : "LUPRA";
      const trailer = bRate >= lRate ? "LUPRA" : "BAPRA";
      insights.push({
        cat: "efficiency",
        sev: "info",
        badge: "Plate Region Benchmark",
        title: `${leader} Bikes Out-Earn ${trailer} by ${fmtNPR(Math.abs(bRate - lRate), 0)}/Active Day`,
        body: `BAPRA-listed riders (${bapra.length}) generate ${fmtNPR(bRate, 0)} per active day vs ${fmtNPR(lRate, 0)}/day for LUPRA-listed riders (${lupra.length}). Average passenger fare is ${fmtNPR(bFare, 1)} vs ${fmtNPR(lFare, 1)}, showing how daily ride volume & hours drive the regional gap.`,
        action: `Action: Check whether ${trailer} riders are experiencing more mapping/assignment friction or shorter shifts.`
      });
    }

    // 10. Part-time / 1-Day Churn Alert
    const oneDayRiders = riders.filter(r => r.activeDays === 1);
    if (oneDayRiders.length > 0 || summary.inactiveCount > 0) {
      insights.push({
        cat: "performance",
        sev: "warning",
        badge: "Retention & Ramp",
        title: `${oneDayRiders.length} Riders Worked Only 1 Day (+ ${summary.inactiveCount} Inactive)`,
        body: `${oneDayRiders.map(r => r.rider).join(", ") || "No 1-day riders"} logged only 1 active day this week.${summary.inactiveCount ? ` Inactive riders (0 rides): ${summary.inactiveRiders.map(r => r.rider).join(", ")}.` : ""} Early drop-off riders are mostly unlisted on Yango bikes.`,
        action: "Action: Call 1-day & 0-day riders to verify bike handover, app login, and shift availability."
      });
    }

    // 11. Quality Metrics (Acceptance / Completion / Online)
    const activeWithRates = active.filter(r => r.acceptanceRate !== null && r.completedRate !== null);
    if (activeWithRates.length) {
      const minAcc = Math.min(...activeWithRates.map(r => r.acceptanceRate));
      const minComp = Math.min(...activeWithRates.map(r => r.completedRate));
      if (minAcc === 100 && minComp === 100) {
        insights.push({
          cat: "integrity",
          sev: "positive",
          badge: "Service Quality",
          title: `100.0% Acceptance, Completion & Online Order Rate Across All ${activeWithRates.length} Active Riders`,
          body: `Every active rider maintained 100% acceptance, 100% completion, and 100% online orders on recorded company-bike trips (note: blank for ${riders.length - activeWithRates.length} zero-ride rider).`,
          action: "Action: Keep monitoring in future exports in case cancellations or offline cash orders appear."
        });
      }
    }

    // 12. 4-Tier Daily Cash Distribution Insight (excludes NPR 0 average riders from tier % denominator)
    const earningRiders = riders.filter(r => (r.avgDailyCash || 0) > 0);
    const zeroCashCnt = riders.length - earningRiders.length;
    const tierDenom = earningRiders.length || 1;
    const bestCnt = earningRiders.filter(r => r.cashTier === "best").length;
    const goodCnt = earningRiders.filter(r => r.cashTier === "good").length;
    const pushCnt = earningRiders.filter(r => r.cashTier === "push").length;
    const critCnt = earningRiders.filter(r => r.cashTier === "critical").length;
    insights.unshift({
      cat: "performance",
      sev: critCnt / tierDenom >= 0.35 ? "warning" : "positive",
      badge: "Cash Tier Mix",
      title: `${((critCnt / tierDenom) * 100).toFixed(1)}% Critical (<1,800) & ${((pushCnt / tierDenom) * 100).toFixed(1)}% Push Needed vs. ${(((bestCnt + goodCnt) / tierDenom) * 100).toFixed(1)}% Good/Best`,
      body: `Across ${earningRiders.length} riders with >0 avg daily cash${zeroCashCnt ? ` (${zeroCashCnt} NPR 0 riders excluded)` : ""}: Best (≥2,600): ${bestCnt} (${((bestCnt / tierDenom) * 100).toFixed(1)}%), Good (2,100–2,599): ${goodCnt} (${((goodCnt / tierDenom) * 100).toFixed(1)}%), Push Needed (1,800–2,099): ${pushCnt} (${((pushCnt / tierDenom) * 100).toFixed(1)}%), Critical (<1,800): ${critCnt} (${((critCnt / tierDenom) * 100).toFixed(1)}%).`,
      action: `Action: Open Individual Rider Scorecard → filter "Critical" or "Push Needed" to prioritize immediate follow-up calls.`
    });

    return insights;
  }

  // =========================================================================
  // 5. PERSISTENT WORKFORCE STATUS & GLOBAL FILTER SYNC
  // =========================================================================
  function loadSavedStatuses() {
    try {
      const raw = localStorage.getItem(STATUS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") state.riderStatuses = parsed;
      }
    } catch (err) {
      console.warn("Could not read saved rider statuses from localStorage:", err);
    }
  }

  function saveStatusesToStorage() {
    try {
      localStorage.setItem(STATUS_STORAGE_KEY, JSON.stringify(state.riderStatuses));
    } catch (err) {
      console.warn("Could not persist rider statuses:", err);
    }
    if (window.location.protocol.startsWith("http")) {
      fetch("/api/statuses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statuses: state.riderStatuses })
      }).catch(() => {});
    }
  }

  async function syncStatusesWithServer() {
    if (!window.location.protocol.startsWith("http")) return;
    try {
      const resp = await fetch("/api/statuses", { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      const srv = data?.statuses;
      if (srv && typeof srv === "object") {
        // Merge status records and per-date history cleanly
        const merged = { ...srv };
        let changedServerMissing = false;
        Object.entries(state.riderStatuses).forEach(([k, localRec]) => {
          const srvRec = merged[k];
          if (!srvRec) {
            merged[k] = localRec;
            changedServerMissing = true;
          } else {
            const srvHist = buildHistoryMap(srvRec);
            const locHist = buildHistoryMap(localRec);
            const combinedHist = { ...srvHist };
            Object.entries(locHist).forEach(([dKey, locEv]) => {
              const sEv = combinedHist[dKey];
              if (!sEv || (locEv.updatedAt || "") > (sEv.updatedAt || "")) {
                combinedHist[dKey] = locEv;
              }
            });
            const latest = pickLatestHistoryEntry(combinedHist);
            const useLocalMeta = (localRec.updatedAt || "") >= (srvRec.updatedAt || "");
            merged[k] = {
              ...(useLocalMeta ? localRec : srvRec),
              status: latest?.status || (useLocalMeta ? localRec.status : srvRec.status) || "working",
              effectiveDate: latest?.effectiveDate || "",
              note: latest?.note ?? "",
              updatedAt: (localRec.updatedAt || "") > (srvRec.updatedAt || "") ? localRec.updatedAt : srvRec.updatedAt,
              history: combinedHist
            };
          }
        });
        state.riderStatuses = merged;
        localStorage.setItem(STATUS_STORAGE_KEY, JSON.stringify(merged));
        if (changedServerMissing || Object.keys(merged).length > Object.keys(srv).length) {
          saveStatusesToStorage();
        }
      }
    } catch {
      // Offline / static server fallback
    }
  }

  function isDailyMeta(metadata) {
    return Boolean(metadata?.startDate && metadata?.endDate && (metadata.startDate === metadata.endDate || metadata.windowDays === 1));
  }

  function getDailySnapshots() {
    return state.snapshots
      .filter(s => s.isDaily && s.metadata.startDate)
      .sort((a, b) => a.metadata.startDate.localeCompare(b.metadata.startDate));
  }

  function computeAllDatesInRange(fromIso, toIso) {
    const out = [];
    if (!fromIso || !toIso || toIso < fromIso) return out;
    let cur = fromIso;
    for (let i = 0; i < 400 && cur <= toIso; i++) {
      out.push(cur);
      cur = addDaysIso(cur, 1);
    }
    return out;
  }

  function openArchiveDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "dateKey" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbLoadDaily() {
    try {
      const db = await openArchiveDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  }

  async function idbSaveDailyList(items) {
    try {
      const db = await openArchiveDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        items.forEach(item => store.put(item));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Ignore if storage restricted
    }
  }

  async function idbDeleteDaily(dateKey) {
    try {
      const db = await openArchiveDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(dateKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Ignore
    }
  }

  async function loadArchiveFromServer() {
    if (window.location.protocol.startsWith("http")) {
      try {
        const resp = await fetch("/api/daily-csvs", { cache: "no-store" });
        if (resp.ok) {
          const data = await resp.json();
          state.serverConnected = true;
          (data.dailyFiles || []).forEach(item => {
            try {
              registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "daily_csvs" });
            } catch (err) {
              console.warn(`Skipped archived daily CSV ${item.fileName}:`, err);
            }
          });
          (data.rangeFiles || []).forEach(item => {
            try {
              registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "range_csvs" });
            } catch (err) {
              console.warn(`Skipped archived range CSV ${item.fileName}:`, err);
            }
          });
          return true;
        }
      } catch {
        // Fallback to IndexedDB below
      }
    }
    state.serverConnected = false;
    const cached = await idbLoadDaily();
    cached.forEach(item => {
      registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: "browser_idb" });
    });
    return false;
  }

  function formatArchiveSaveMessage(savedDaily = [], savedRange = [], skipped = [], offline = false) {
    const summarize = (arr, kind) => {
      const byFile = new Map();
      arr.forEach(item => {
        if (!byFile.has(item.fileName)) {
          byFile.set(item.fileName, Boolean(item.replaced));
        }
      });
      const replacedNames = [];
      const addedNames = [];
      byFile.forEach((isReplaced, name) => {
        if (isReplaced) replacedNames.push(name);
        else addedNames.push(name);
      });
      const parts = [];
      if (replacedNames.length) {
        const preview = replacedNames.length <= 3 ? ` (${replacedNames.join(", ")})` : "";
        parts.push(`Replaced ${replacedNames.length} existing ${kind} CSV${replacedNames.length === 1 ? "" : "s"}${preview}`);
      }
      if (addedNames.length) {
        const preview = addedNames.length <= 3 ? ` (${addedNames.join(", ")})` : "";
        parts.push(`Saved ${addedNames.length} new ${kind} CSV${addedNames.length === 1 ? "" : "s"}${preview}`);
      }
      return parts;
    };

    const parts = [
      ...summarize(savedDaily, "daily"),
      ...summarize(savedRange, "range")
    ];
    if (skipped.length) {
      parts.push(`Skipped ${skipped.length} invalid file(s): ${skipped.map(s => `${s.fileName} (${s.reason})`).join("; ")}`);
    }
    if (!parts.length) return "";
    const destNote = offline ? " in browser archive (run start_dashboard.bat to save files in daily_csvs/)" : "";
    return `${parts.join(" · ")}${destNote}`;
  }

  async function persistFilesToArchive(fileObjs) {
    if (!fileObjs || !fileObjs.length) return { savedDaily: [], savedRange: [], skipped: [] };

    if (window.location.protocol.startsWith("http")) {
      try {
        const resp = await fetch("/api/daily-csvs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ files: fileObjs })
        });
        if (resp.ok) {
          const data = await resp.json();
          state.serverConnected = true;
          const dailyNameSet = new Set((data.dailyFiles || []).map(x => x.fileName));
          const rangeNameSet = new Set((data.rangeFiles || []).map(x => x.fileName));
          state.snapshots = state.snapshots.filter(s => {
            if (!s.onDisk) return true;
            if (s.diskFolder === "daily_csvs") return dailyNameSet.has(s.diskFileName);
            if (s.diskFolder === "range_csvs") return rangeNameSet.has(s.diskFileName);
            return true;
          });
          (data.dailyFiles || []).forEach(item => {
            try {
              registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "daily_csvs" });
            } catch (err) {
              console.warn(`Skipped archived daily CSV ${item.fileName}:`, err);
            }
          });
          (data.rangeFiles || []).forEach(item => {
            try {
              registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "range_csvs" });
            } catch (err) {
              console.warn(`Skipped archived range CSV ${item.fileName}:`, err);
            }
          });
          if (state.compareSnapshotId && state.compareSnapshotId !== DAILY_ARCHIVE_ID && !state.snapshots.some(s => s.id === state.compareSnapshotId)) {
            state.compareSnapshotId = null;
          }
          const msg = formatArchiveSaveMessage(data.savedDaily || [], data.savedRange || [], data.skipped || [], false);
          if (msg) state.archiveMessage = msg;
          return data;
        } else {
          state.archiveMessage = `Server save failed (HTTP ${resp.status}). Start server via start_dashboard.bat.`;
        }
      } catch {
        // Fall through to IndexedDB fallback
      }
    }

    // Fallback: store parsed daily CSVs in IndexedDB so reload works under file://
    const existingIdb = await idbLoadDaily();
    const existingDateKeys = new Set(existingIdb.map(x => x.dateKey));
    const idbItems = [];
    const savedDaily = [];
    fileObjs.forEach(f => {
      try {
        const meta = parseScorecardCSV(f.csv).metadata;
        if (isDailyMeta(meta)) {
          const dateKey = meta.startDate;
          idbItems.push({ dateKey, fileName: `${dateKey}.csv`, csv: f.csv, updatedAt: new Date().toISOString() });
          savedDaily.push({ date: dateKey, fileName: `${dateKey}.csv`, originalName: f.fileName, replaced: existingDateKeys.has(dateKey) });
          existingDateKeys.add(dateKey);
        }
      } catch {
        // Ignore invalid CSV
      }
    });
    if (idbItems.length) {
      await idbSaveDailyList(idbItems);
      state.archiveMessage = formatArchiveSaveMessage(savedDaily, [], [], true);
    }
    return { savedDaily, savedRange: [], skipped: [] };
  }

  async function deleteArchiveFile(snap) {
    if (!snap) return;
    const diskName = snap.diskFileName || (snap.isDaily && snap.metadata.startDate ? `${snap.metadata.startDate}.csv` : snap.fileName);
    const folder = snap.diskFolder || "daily_csvs";

    if (state.serverConnected && diskName) {
      try {
        await fetch(`/api/daily-csvs?name=${encodeURIComponent(diskName)}&folder=${encodeURIComponent(folder)}`, {
          method: "DELETE"
        });
      } catch {
        // Ignore network errors
      }
    }
    if (snap.isDaily && snap.metadata.startDate) {
      await idbDeleteDaily(snap.metadata.startDate);
    }

    state.snapshots = state.snapshots.filter(s => s.id !== snap.id);
    if (state.compareSnapshotId === snap.id) state.compareSnapshotId = null;
    state.archiveMessage = `Removed ${diskName} from archive.`;

    if (state.customDate.active && state.customDate.from) {
      applyCustomDateScope(state.customDate.from, state.customDate.to, state.customDate.mode);
    } else if (state.primarySnapshotId === DAILY_ARCHIVE_ID) {
      const dailySnaps = getDailySnapshots();
      if (dailySnaps.length) selectPrimarySnapshot(DAILY_ARCHIVE_ID, false);
      else {
        const fallback = state.snapshots[state.snapshots.length - 1];
        if (fallback) selectPrimarySnapshot(fallback.id, false);
      }
    } else if (state.primarySnapshotId === snap.id) {
      const dailySnaps = getDailySnapshots();
      const fallback = dailySnaps.length >= 2 ? DAILY_ARCHIVE_ID : state.snapshots[state.snapshots.length - 1]?.id;
      if (fallback) selectPrimarySnapshot(fallback, false);
    } else {
      renderAll();
    }
  }

  function phoneKeysMatch(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    const da = String(a).replace(/\D/g, "");
    const db = String(b).replace(/\D/g, "");
    return Boolean(da && db && da.slice(-10) && da.slice(-10) === db.slice(-10));
  }

  function findRecordByRider(storeObj, r) {
    if (!storeObj || !r) return null;
    if (r.phoneKey && storeObj[r.phoneKey]) return storeObj[r.phoneKey];
    const rPhone10 = r.phoneKey ? String(r.phoneKey).replace(/\D/g, "").slice(-10) : "";
    if (rPhone10 && storeObj[rPhone10]) return storeObj[rPhone10];
    const match = Object.entries(storeObj).find(([k, rec]) => {
      if (!rec) return false;
      if (rPhone10 && phoneKeysMatch(rec.phoneKey || k, rPhone10)) return true;
      return Boolean(r.nameKey && rec.nameKey && rec.nameKey === r.nameKey);
    });
    return match ? match[1] : null;
  }

  function findSavedStatusRecord(r) {
    return findRecordByRider(state.riderStatuses, r);
  }

  function getLocalTodayIso(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatSavedDateFallback(saved) {
    if (!saved) return "";
    if (saved.effectiveDate && String(saved.effectiveDate).trim()) return String(saved.effectiveDate).trim();
    if (saved.updatedAt) {
      const dt = new Date(saved.updatedAt);
      if (!Number.isNaN(dt.getTime())) return getLocalTodayIso(dt);
    }
    return "";
  }

  function buildHistoryMap(saved) {
    const map = {};
    if (!saved || typeof saved !== "object") return map;
    if (saved.history && typeof saved.history === "object") {
      Object.entries(saved.history).forEach(([dk, ev]) => {
        if (!ev || typeof ev !== "object") return;
        const dKey = (ev.effectiveDate && String(ev.effectiveDate).trim()) || dk;
        if (!dKey) return;
        map[dKey] = {
          status: ev.status || "working",
          effectiveDate: dKey,
          note: ev.note || "",
          updatedAt: ev.updatedAt || saved.updatedAt || ""
        };
      });
    }
    const topDate = formatSavedDateFallback(saved);
    if (topDate && !map[topDate]) {
      map[topDate] = {
        status: saved.status || "working",
        effectiveDate: topDate,
        note: saved.note || "",
        updatedAt: saved.updatedAt || ""
      };
    }
    return map;
  }

  function pickLatestHistoryEntry(historyMap) {
    const entries = Object.values(historyMap || {});
    if (!entries.length) return null;
    entries.sort((a, b) => {
      const da = a.effectiveDate || "";
      const db = b.effectiveDate || "";
      if (da !== db) return da.localeCompare(db);
      return (a.updatedAt || "").localeCompare(b.updatedAt || "");
    });
    return entries[entries.length - 1];
  }

  function getSavedStatusHistory(saved) {
    const map = buildHistoryMap(saved);
    return Object.values(map).sort((a, b) => (a.effectiveDate || "").localeCompare(b.effectiveDate || ""));
  }

  function applySavedStatusesToRiders(riders) {
    riders.forEach(r => {
      const saved = findSavedStatusRecord(r);
      const hist = getSavedStatusHistory(saved);
      const latest = hist.length ? hist[hist.length - 1] : null;
      const st = latest?.status || saved?.status || "working";
      const meta = WORK_STATUS_META[st] || WORK_STATUS_META.working;
      r.workStatus = st;
      r.workStatusLabel = meta.label;
      r.workStatusPillCls = meta.pillCls;
      r.workStatusDate = latest?.effectiveDate || formatSavedDateFallback(saved);
      r.workStatusNote = latest ? (latest.note || "") : (saved?.note || "");
      r.workStatusUpdatedAt = latest?.updatedAt || saved?.updatedAt || "";
      r.workStatusHasRecord = Boolean(saved);
      r.workStatusHistory = hist;
      r.workStatusByDate = new Map(hist.map(ev => [ev.effectiveDate, ev]));
      r.resignedWithRidesAlert = st === "resigned" && r.rides > 0;
      const histNotes = hist.map(ev => `${ev.effectiveDate} ${ev.status} ${ev.note || ""}`).join(" ");
      r.searchBlob = normalizeSearch(`${r.rider} ${r.phone} ${r.bike} ${r.needsAttention} ${r.cashTierLabel} ${r.workStatusLabel} ${r.workStatusNote} ${histNotes}`);
    });
  }

  function applySavedStatusesToAllSnapshots() {
    state.snapshots.forEach(s => {
      applySavedStatusesToRiders(s.riders);
      s.summary = computeFleetSummary(s.riders);
    });
    if (state.allRiders.length) applySavedStatusesToRiders(state.allRiders);
  }

  function setRiderWorkStatus(riderObj, status, effectiveDate = null, note = null) {
    if (!riderObj) return;
    const key = riderObj.phoneKey || riderObj.nameKey;
    const prev = findSavedStatusRecord(riderObj);
    const todayIso = getLocalTodayIso();
    const finalDate = effectiveDate && String(effectiveDate).trim() ? String(effectiveDate).trim() : todayIso;
    const finalNote = note !== null ? String(note).trim() : (prev?.note || "");
    const nowIso = new Date().toISOString();

    const history = buildHistoryMap(prev);
    history[finalDate] = {
      status,
      effectiveDate: finalDate,
      note: finalNote,
      updatedAt: nowIso
    };
    const latest = pickLatestHistoryEntry(history) || history[finalDate];

    if (prev?.key && prev.key !== key) delete state.riderStatuses[prev.key];
    state.riderStatuses[key] = {
      key,
      phoneKey: riderObj.phoneKey,
      nameKey: riderObj.nameKey,
      rider: riderObj.rider,
      phone: riderObj.phone,
      lastBike: riderObj.bikeDisplay,
      status: latest.status,
      effectiveDate: latest.effectiveDate,
      note: latest.note,
      updatedAt: nowIso,
      history
    };

    saveStatusesToStorage();
    applySavedStatusesToAllSnapshots();
    populateRiderSelector(false);
    applyFilters();
  }

  function removeSavedHistoryDateByKey(key, dateIso) {
    const rec = state.riderStatuses[key];
    if (!rec) return;
    const history = buildHistoryMap(rec);
    delete history[dateIso];
    const remaining = Object.values(history);
    if (!remaining.length) {
      delete state.riderStatuses[key];
    } else {
      const latest = pickLatestHistoryEntry(history);
      rec.history = history;
      rec.status = latest.status;
      rec.effectiveDate = latest.effectiveDate;
      rec.note = latest.note;
      rec.updatedAt = new Date().toISOString();
    }
    saveStatusesToStorage();
    applySavedStatusesToAllSnapshots();
    populateRiderSelector(false);
    applyFilters();
  }

  function removeSavedStatusByKey(key) {
    delete state.riderStatuses[key];
    saveStatusesToStorage();
    applySavedStatusesToAllSnapshots();
    populateRiderSelector(false);
    applyFilters();
  }

  function exportStatusesBackup() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      statuses: state.riderStatuses
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fleetpulse-rider-statuses-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function riderMatchesGlobalFilters(r) {
    const f = state.filters;
    const q = normalizeSearch(f.search.trim());
    if (f.workforce === "working" && r.workStatus === "resigned") return false;
    if (f.workforce === "leave" && r.workStatus !== "leave") return false;
    if (f.workforce === "resigned" && r.workStatus !== "resigned") return false;

    if (f.tier === "zero" && (r.avgDailyCash || 0) > 0) return false;
    if (f.tier === "critical" && (r.cashTier !== "critical" || (r.avgDailyCash || 0) <= 0)) return false;
    if (f.tier !== "all" && f.tier !== "zero" && f.tier !== "critical" && r.cashTier !== f.tier) return false;

    if (f.activity === "active" && r.activeDays === 0) return false;
    if (f.activity === "full" && r.activeDays < 7) return false;
    if (f.activity === "core" && (r.activeDays < 5 || r.activeDays > 6)) return false;
    if (f.activity === "part" && (r.activeDays < 1 || r.activeDays > 4)) return false;
    if (f.activity === "inactive" && r.activeDays !== 0) return false;

    if (f.bike !== "all" && r.bikeGroup !== f.bike) return false;

    if (f.attention === "attention" && !r.hasAttention) return false;
    if (f.attention === "clean" && r.hasAttention) return false;
    if (f.attention === "findings" && r.findingsWaiting <= 0) return false;
    if (f.attention === "missing" && !(r.missingDocs > 0)) return false;

    if (q && !r.searchBlob.includes(q)) return false;
    return true;
  }

  function applyFilters() {
    const f = state.filters;
    const q = normalizeSearch(f.search.trim());
    const totalResigned = state.allRiders.filter(r => r.workStatus === "resigned").length;

    state.filteredRiders = state.allRiders.filter(riderMatchesGlobalFilters);

    const isFiltered = f.workforce !== "all" || f.tier !== "all" || f.activity !== "all" || f.bike !== "all" || f.attention !== "all" || q !== "";
    document.getElementById("btn-clear-filters").classList.toggle("hidden", !isFiltered);
    const hiddenNote = f.workforce === "working" && totalResigned > 0 ? ` (${totalResigned} resigned hidden)` : "";
    const shownStatusNote = f.workforce === "all" && totalResigned > 0 ? ` (incl. ${totalResigned} resigned)` : "";
    document.getElementById("filter-count-pill").textContent =
      `${state.filteredRiders.length} / ${state.allRiders.length} riders${hiddenNote || shownStatusNote}`;

    renderAll();
  }

  // =========================================================================
  // 6. TOOLTIP HELPER FOR CUSTOM SVG CHARTS
  // =========================================================================
  const tooltipEl = document.getElementById("chart-tooltip");

  function showTooltip(evt, html) {
    tooltipEl.innerHTML = html;
    tooltipEl.classList.remove("hidden");
    positionTooltip(evt);
  }

  function positionTooltip(evt) {
    const pad = 14;
    const rect = tooltipEl.getBoundingClientRect();
    let x = evt.clientX + pad;
    let y = evt.clientY + pad;
    if (x + rect.width > window.innerWidth - 10) x = evt.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 10) y = evt.clientY - rect.height - pad;
    tooltipEl.style.left = `${Math.max(8, x)}px`;
    tooltipEl.style.top = `${Math.max(8, y)}px`;
  }

  function hideTooltip() {
    tooltipEl.classList.add("hidden");
  }

  function bindTooltip(el, htmlBuilder) {
    el.addEventListener("mouseenter", e => showTooltip(e, htmlBuilder()));
    el.addEventListener("mousemove", positionTooltip);
    el.addEventListener("mouseleave", hideTooltip);
  }

  // =========================================================================
  // 7. RENDERING: OVERVIEW TAB
  // =========================================================================
  function getOverviewScope() {
    const raw = state.filteredRiders || [];
    const riders = raw.filter(r => r.workStatus !== "resigned");
    return {
      riders,
      resignedRemoved: raw.length - riders.length,
      summary: computeFleetSummary(riders)
    };
  }

  function renderOverview(ridersIn, summaryIn, resignedRemovedIn) {
    const raw = ridersIn || state.filteredRiders || [];
    const riders = raw.filter(r => r.workStatus !== "resigned");
    const resignedRemoved = typeof resignedRemovedIn === "number" ? resignedRemovedIn : (raw.length - riders.length);
    const summary = (summaryIn && riders.length === raw.length) ? summaryIn : computeFleetSummary(riders);

    // Metadata banners
    const resignedNote = resignedRemoved > 0 ? ` · ${resignedRemoved} resigned auto-removed` : "";
    document.getElementById("csv-note-banner").textContent = summary.totalRiders
      ? `Showing ${riders.length} riders (${summary.activeCount} active, ${summary.inactiveCount} inactive${resignedNote}) · ${state.metadata.rawComment || "Weekly Scorecard"}`
      : resignedRemoved > 0
        ? `0 active/working riders in Executive Overview (${resignedRemoved} resigned auto-removed).`
        : "No riders match current filters.";

    const briefEl = document.getElementById("executive-brief-card");
    if (!riders.length) {
      briefEl.innerHTML = !state.snapshots.length
        ? `<div><h3>Welcome to FleetPulse Scorecard</h3><p>No rider CSV data is stored in this repository. Click <strong>Upload CSV(s)</strong> or <strong>Upload Folder</strong> above (or drag and drop your scorecard CSV files anywhere on this page) to generate your fleet overview, rider scorecards, daily trends, and WhatsApp outreach messages.</p></div>`
        : resignedRemoved > 0
          ? `<div><h3>Only Resigned Riders in Current Filter (${resignedRemoved} auto-removed)</h3><p>Executive Overview automatically excludes resigned riders. Change or clear the <strong>Workforce</strong> filter above to view working riders, or inspect resigned riders in <strong>Full Data Explorer</strong> and <strong>Papers &amp; Telemetry &rarr; Resigned Registry</strong>.</p></div>`
          : `<div><h3>No Matching Riders</h3><p>Adjust your global filters above to view fleet analytics.</p></div>`;
    } else {
      const topRider = [...riders].sort((a, b) => b.totalCash - a.totalCash)[0];
      const topYield = [...riders].filter(r => r.onlineHours >= 20).sort((a, b) => b.cashPerHour - a.cashPerHour)[0];
      briefEl.innerHTML = `
        <div>
          <h3>Manager Weekly Presentation Brief · ${escHtml(state.metadata.period)}</h3>
          <p>
            <strong>${summary.activeCount} active riders</strong> (${riders.length} in view${resignedRemoved > 0 ? ` · ${resignedRemoved} resigned auto-removed` : ""}) completed
            <strong>${fmtNum(summary.totalRides)} rides</strong> across <strong>${fmtNum(summary.totalHours, 1)} online hours</strong>,
            collecting <strong>${fmtNPR(summary.totalCash)}</strong> in passenger cash plus <strong>${fmtNPR(summary.totalBonus, 2)}</strong> in bonuses
            (<strong>${fmtNPR(summary.totalCashWithBonus, 2)} total</strong>).
            Weighted fleet production stands at <strong>${fmtNPR(summary.fleetCashPerActiveDay, 0)}/active rider-day</strong> and
            <strong>${fmtNPR(summary.fleetCashPerHour, 0)}/online hr</strong>.
            Top earner: <strong>${escHtml(topRider.rider)}</strong> (${fmtNPR(topRider.totalCash)})${topYield ? `; highest hourly yield (≥20h): <strong>${escHtml(topYield.rider)}</strong> (${fmtNPR(topYield.cashPerHour, 0)}/hr)` : ""}.
            Key watch-out: <strong>${summary.needsAttentionCount} riders</strong> need compliance attention (${summary.unlistedRiders.length} unlisted on Yango bikes, ${summary.totalFindingsWaiting} serious findings waiting).
          </p>
        </div>
        <div class="brief-stats">
          <div class="brief-stat-item">
            <div class="brief-stat-label">Weighted Daily Rate</div>
            <div class="brief-stat-val">${fmtNPR(summary.fleetCashPerActiveDay, 0)}</div>
          </div>
          <div class="brief-stat-item">
            <div class="brief-stat-label">Fleet Hourly Yield</div>
            <div class="brief-stat-val">${fmtNPR(summary.fleetCashPerHour, 0)}/hr</div>
          </div>
          <div class="brief-stat-item">
            <div class="brief-stat-label">Fleet Avg Fare</div>
            <div class="brief-stat-val">${fmtNPR(summary.fleetAvgFare, 1)}</div>
          </div>
        </div>
      `;
    }

    // Hero 6 KPI Cards
    const useActive = state.avgMode === "active";
    const avgLabel = useActive ? "Avg / Active Rider" : "Avg / All Roster";
    const avgCash = useActive ? summary.activeMeans.cash : summary.rosterMeans.cash;
    const avgTotCash = useActive ? summary.activeMeans.totalCash : summary.rosterMeans.totalCash;
    const avgRides = useActive ? summary.activeMeans.rides : summary.rosterMeans.rides;
    const avgHrs = useActive ? summary.activeMeans.onlineHours : summary.rosterMeans.onlineHours;
    const avgDailyCash = useActive ? summary.activeMeans.avgDailyCash : summary.rosterMeans.avgDailyCash;
    const avgUtil = useActive ? summary.activeMeans.utilization : summary.rosterMeans.utilization;
    const targetHitDaysPct = summary.totalActiveDays > 0 ? (summary.totalTarget2600 / summary.totalActiveDays) * 100 : 0;

    const heroCards = [
      {
        accent: "#059669",
        label: "Total Cash + Bonus",
        pill: `${summary.bonusEarners.length} bonus earners`,
        pillCls: "pill-ok",
        main: fmtNPR(summary.totalCashWithBonus, 2),
        sub: [
          `<span>${avgLabel}: <strong>${fmtNPR(avgTotCash, 0)}</strong></span>`,
          `<span>Cash: <strong>${fmtNPR(summary.totalCash)}</strong> · Bonus: <strong>${fmtNPR(summary.totalBonus, 2)}</strong></span>`
        ]
      },
      {
        accent: "#2563eb",
        label: "Cash Collection & Daily Rate",
        pill: `${fmtNPR(summary.fleetCashPerActiveDay, 0)}/act-day`,
        pillCls: "pill-info",
        main: fmtNPR(summary.totalCash),
        sub: [
          `<span>${avgLabel}: <strong>${fmtNPR(avgCash, 0)}</strong> (${fmtNPR(avgDailyCash, 0)}/d)</span>`,
          `<span>Fleet Avg Fare: <strong>${fmtNPR(summary.fleetAvgFare, 2)}</strong> / ride</span>`
        ]
      },
      {
        accent: "#0d9488",
        label: "Completed Rides",
        pill: `${fmtNum(summary.fleetRidesPerActiveDay, 1)}/act-day`,
        pillCls: "pill-info",
        main: fmtNum(summary.totalRides),
        sub: [
          `<span>${avgLabel}: <strong>${fmtNum(avgRides, 1)} rides</strong></span>`,
          `<span>Active Rider-Days: <strong>${fmtNum(summary.totalActiveDays)}</strong> (${fmtNum(summary.activeMeans.activeDays, 1)}d avg)</span>`
        ]
      },
      {
        accent: "#7c3aed",
        label: "Online Hours & Yield",
        pill: `${fmtNPR(summary.fleetCashPerHour, 0)}/hr`,
        pillCls: "pill-neutral",
        main: `${fmtNum(summary.totalHours, 1)} hrs`,
        sub: [
          `<span>${avgLabel}: <strong>${fmtNum(avgHrs, 1)} hrs</strong> (${fmtNum(summary.activeMeans.avgDailyOnlineHours, 1)}h/d)</span>`,
          `<span>Pace: <strong>${fmtNum(summary.fleetRidesPerHour, 2)} rides/hr</strong> · Util: <strong>${fmtPct(avgUtil, 1)}</strong></span>`
        ]
      },
      {
        accent: "#d97706",
        label: "Daily Targets Hit",
        pill: `${targetHitDaysPct.toFixed(1)}% hit NPR 2600`,
        pillCls: "pill-warn",
        main: `${summary.totalTarget2600} / ${summary.totalTarget20} / ${summary.totalTarget8h}`,
        sub: [
          `<span><strong>2600 Cash</strong> / <strong>20 Rides</strong> / <strong>8h Online</strong> days</span>`,
          `<span>Riders hitting ≥1 target: <strong>${riders.length - summary.zeroTargetRiders.length}/${riders.length}</strong></span>`
        ]
      },
      {
        accent: "#dc2626",
        label: "Compliance & Attention",
        pill: `${summary.totalFindingsWaiting} findings waiting`,
        pillCls: summary.needsAttentionCount > 0 ? "pill-bad" : "pill-ok",
        main: `${summary.needsAttentionCount} / ${riders.length} flagged`,
        sub: [
          `<span>Unlisted bikes: <strong>${summary.unlistedRiders.length}</strong> · Missing docs: <strong>${summary.totalMissingDocs}</strong></span>`,
          `<span>Mapping flags: <strong>${summary.totalMappingIssues}</strong> · Shared clusters: <strong>${summary.telemetryClusters.length}</strong></span>`
        ]
      }
    ];

    document.getElementById("hero-kpi-grid").innerHTML = heroCards.map(c => `
      <div class="hero-kpi" style="--accent:${c.accent}">
        <div class="hero-kpi-top">
          <span class="hero-kpi-label">${c.label}</span>
          <span class="pill ${c.pillCls}">${c.pill}</span>
        </div>
        <div class="hero-kpi-main">${c.main}</div>
        <div class="hero-kpi-sub">${c.sub.join("")}</div>
      </div>
    `).join("");

    renderCashTierSummary(riders, summary);
    renderAllMetricsMatrix(summary);
    renderInsightsFeed(riders, summary);
    renderCharts(riders, summary);
  }

  function renderCashTierSummary(riders, summary) {
    const barEl = document.getElementById("tier-stacked-bar");
    const cardsEl = document.getElementById("cash-tier-cards");
    const scopePill = document.getElementById("tier-summary-scope-pill");
    if (!riders.length) {
      if (scopePill) scopePill.textContent = "0 riders";
      barEl.innerHTML = "";
      cardsEl.innerHTML = `<p class="muted-note">No riders match the current date or filter selection.</p>`;
      return;
    }

    const earningRiders = riders.filter(r => (r.avgDailyCash || 0) > 0);
    const zeroCashCount = riders.length - earningRiders.length;
    const denom = earningRiders.length || 1;
    const activeTotal = earningRiders.length;
    scopePill.textContent = `${earningRiders.length} earning${zeroCashCount ? ` · ${zeroCashCount} NPR 0 excluded` : ""} (${riders.length} total)`;

    const tierStats = CASH_TIERS.map(t => {
      const grp = earningRiders.filter(r => r.cashTier === t.id);
      const actGrp = grp.filter(r => r.activeDays > 0);
      const pctAll = earningRiders.length > 0 ? (grp.length / denom) * 100 : 0;
      const pctAct = activeTotal > 0 ? (actGrp.length / activeTotal) * 100 : 0;
      const cashSum = sum(grp.map(r => r.cash));
      const cashShare = summary.totalCash > 0 ? (cashSum / summary.totalCash) * 100 : 0;
      const avgDaily = grp.length ? mean(grp.map(r => r.avgDailyCash)) : 0;
      return { tier: t, grp, actCount: actGrp.length, pctAll, pctAct, cashSum, cashShare, avgDaily };
    });

    barEl.innerHTML = tierStats
      .filter(s => s.grp.length > 0)
      .map(s => `
        <div class="tier-seg" data-jump-tier="${s.tier.id}"
             style="width:${s.pctAll.toFixed(2)}%;background:${s.tier.color}"
             title="${escHtml(s.tier.label)}: ${s.grp.length} riders (${s.pctAll.toFixed(1)}% of earning riders)">
          ${s.pctAll >= 8 ? `${escHtml(s.tier.short)} ${s.pctAll.toFixed(1)}%` : `${s.pctAll.toFixed(0)}%`}
        </div>
      `).join("");

    cardsEl.innerHTML = tierStats.map(s => `
      <div class="tier-card" data-jump-tier="${s.tier.id}" style="border-top-color:${s.tier.color}">
        <div class="tier-card-top">
          <span class="tier-card-title">${escHtml(s.tier.label)}</span>
          <span class="pill ${s.tier.pillCls}">${s.grp.length} riders</span>
        </div>
        <div class="tier-card-pct" style="color:${s.tier.color}">${s.pctAll.toFixed(1)}%</div>
        <div class="tier-card-meta">
          ${s.grp.length} / ${earningRiders.length} earning riders ·
          Cash share: <strong>${s.cashShare.toFixed(1)}%</strong> (${fmtNPR(s.cashSum)})
        </div>
        <div class="tier-card-meta">Tier Avg Daily Cash: <strong>${s.grp.length ? fmtNPR(s.avgDaily, 0) + "/d" : "—"}</strong></div>
        <div class="tier-card-cta">Review ${s.grp.length} ${escHtml(s.tier.short)} riders &rarr;</div>
      </div>
    `).join("");

    document.querySelectorAll("[data-jump-tier]").forEach(el => {
      el.addEventListener("click", () => {
        const tierId = el.dataset.jumpTier;
        state.riderTierFilter = tierId;
        state.riderExcludeZeroCash = true;
        const zeroChk = document.getElementById("rider-exclude-zero-cash");
        if (zeroChk) zeroChk.checked = true;
        state.riderSort = (tierId === "critical" || tierId === "push") ? "dailyCashAsc" : "dailyCashDesc";
        const sortSel = document.getElementById("rider-sort-select");
        if (sortSel) sortSel.value = state.riderSort;
        populateRiderSelector(true);
        switchTab("rider");
      });
    });
  }

  function renderAllMetricsMatrix(summary) {
    const grid = document.getElementById("all-metrics-kpi-grid");
    const defs = state.kpiCategory === "all"
      ? METRIC_DEFS
      : METRIC_DEFS.filter(d => d.cat === state.kpiCategory);

    grid.innerHTML = defs.map(def => {
      const totalVal = summary.sums[def.key];
      const rosterAvg = summary.rosterMeans[def.key];
      const actAvg = summary.activeMeans[def.key];
      const actMed = summary.activeMedians[def.key];
      const minV = summary.mins[def.key];
      const maxV = summary.maxs[def.key];

      const fmtV = v => {
        if (v === null || v === undefined || Number.isNaN(v)) return "—";
        if (def.unit === "%") return fmtPct(v, def.decimals);
        return fmtNum(v, def.decimals);
      };

      const totalDisplay = def.sumMode === "avgOnly"
        ? "Rate / Avg"
        : def.sumMode === "sumWarn"
          ? `${fmtV(totalVal)}*`
          : fmtV(totalVal);

      return `
        <div class="metric-tile" title="${def.sumMode === "sumWarn" ? "*Raw sum includes overlapping shared-bike odometer values" : ""}">
          <div class="metric-tile-header">
            <span class="metric-tile-name">${escHtml(def.label)}</span>
            <span class="metric-cat-tag">${escHtml(def.unit)}</span>
          </div>
          <div class="metric-tile-grid">
            <div class="metric-kv">
              <span>${def.sumMode === "avgOnly" ? "Scope" : "Fleet Total"}</span>
              <strong>${totalDisplay}</strong>
            </div>
            <div class="metric-kv">
              <span>Active Avg</span>
              <strong>${fmtV(actAvg)}</strong>
            </div>
            <div class="metric-kv">
              <span>All Roster Avg</span>
              <strong>${fmtV(rosterAvg)}</strong>
            </div>
            <div class="metric-kv">
              <span>Median / Range</span>
              <strong>${fmtV(actMed)} <small style="font-weight:500;color:#64748b">(${fmtV(minV)}–${fmtV(maxV)})</small></strong>
            </div>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderInsightsFeed(riders, summary) {
    const insights = generateInsights(riders, summary);
    const filtered = state.insightCategory === "all"
      ? insights
      : insights.filter(i => i.cat === state.insightCategory);

    const grid = document.getElementById("insights-grid");
    if (!filtered.length) {
      grid.innerHTML = `<p class="muted-note">No insights in this category for the current filter selection.</p>`;
      return;
    }

    const sevBadgeCls = {
      positive: "pill-ok",
      warning: "pill-warn",
      critical: "pill-bad",
      info: "pill-info"
    };

    grid.innerHTML = filtered.map(ins => `
      <article class="insight-card sev-${ins.sev}">
        <div class="insight-top">
          <span class="insight-title">${escHtml(ins.title)}</span>
          <span class="pill ${sevBadgeCls[ins.sev] || "pill-neutral"}">${escHtml(ins.badge)}</span>
        </div>
        <p class="insight-body">${escHtml(ins.body)}</p>
        <div class="insight-action">${escHtml(ins.action)}</div>
      </article>
    `).join("");
  }

  // =========================================================================
  // 8. INTERACTIVE SVG CHARTS
  // =========================================================================
  function renderCharts(riders, summary) {
    renderLeaderboardChart(riders, summary);
    renderQuadrantChart(riders, summary);
    renderTiersChart(riders, summary);
    renderTargetsChart(riders, summary);
    renderGroupsChart(riders);
    renderComplianceChart(riders);
  }

  function getPrimarySnapshot() {
    return state.snapshots.find(s => s.id === state.primarySnapshotId) || null;
  }

  function getCompareSnapshot() {
    return state.snapshots.find(s => s.id === state.compareSnapshotId)
      || state.snapshots.find(s => s.id !== state.primarySnapshotId)
      || null;
  }

  function findRiderInSnapshot(snap, riderObj) {
    if (!snap || !riderObj) return null;
    return snap.riderMapByPhone.get(riderObj.phoneKey)
      || snap.riderMapByName.get(riderObj.nameKey)
      || null;
  }

  function findRiderInList(list, idOrRider) {
    if (!list || !list.length || !idOrRider) return null;
    if (typeof idOrRider === "object") {
      const pk = idOrRider.phoneKey;
      const nk = idOrRider.nameKey;
      return list.find(x => (pk && x.phoneKey === pk) || (nk && x.nameKey === nk) || x.id === idOrRider.id) || null;
    }
    const direct = list.find(x => x.id === idOrRider);
    if (direct) return direct;
    const ref = state.allRiders.find(x => x.id === idOrRider);
    if (ref) {
      return list.find(x => (ref.phoneKey && x.phoneKey === ref.phoneKey) || (ref.nameKey && x.nameKey === ref.nameKey)) || null;
    }
    return null;
  }

  function buildWeeklyDivisorRiders(baseRiders, nDays) {
    const div = Math.max(1, Number(nDays) || 1);
    const cloned = (baseRiders || []).map((r, idx) => {
      const avgDailyCash = r.cash / div;
      const avgDailyBonus = r.bonus / div;
      const avgDailyTotalCash = r.totalCash / div;
      const avgRidesPerDay = r.rides / div;
      const avgDailyOnlineHours = r.onlineHours / div;
      const avgDailyKm = r.kilometers / div;
      const faresPerWindowDay = r.fares / div;
      const tierObj = getCashTier(avgDailyCash);
      return {
        ...r,
        id: `rDiv_${div}_${idx}_${r.rider}`,
        windowDays: div,
        avgDailyCash,
        avgDailyBonus,
        avgDailyTotalCash,
        avgRidesPerDay,
        avgDailyOnlineHours,
        avgDailyKm,
        faresPerWindowDay,
        cashTier: tierObj.id,
        cashTierLabel: tierObj.short,
        cashTierObj: tierObj
      };
    });
    applySavedStatusesToRiders(cloned);
    return annotatePeersAndRanks(cloned);
  }

  function getRiderScorecardScope() {
    const nDays = state.riderAvgDays;
    if (!nDays || nDays <= 0) {
      return {
        riders: state.allRiders,
        startDate: state.metadata.startDate || "",
        endDate: state.metadata.endDate || "",
        windowDays: state.metadata.windowDays || 1,
        periodLabel: state.metadata.period || "Loaded Period",
        mode: "all",
        requestedDays: null,
        actualDays: state.metadata.windowDays || 1
      };
    }

    let dailySnaps = getDailySnapshots();
    const activePrimary = getPrimarySnapshot();
    const capDate = state.customDate.active && state.customDate.to
      ? state.customDate.to
      : (activePrimary?.isDaily && state.primarySnapshotId !== DAILY_ARCHIVE_ID ? activePrimary.metadata.endDate : "");
    if (capDate) {
      const capped = dailySnaps.filter(s => s.metadata.startDate && s.metadata.startDate <= capDate);
      if (capped.length) dailySnaps = capped;
    }

    if (dailySnaps.length >= 1) {
      const sliceSnaps = dailySnaps.slice(-nDays);
      const effDays = sliceSnaps.length;
      const sDate = sliceSnaps[0].metadata.startDate || "";
      const eDate = sliceSnaps[sliceSnaps.length - 1].metadata.startDate || sDate;
      const combined = synthesizeCombinedRiders(sliceSnaps, sDate, eDate, effDays);
      return {
        riders: combined,
        startDate: sDate,
        endDate: eDate,
        windowDays: effDays,
        periodLabel: effDays === 1 ? sDate : `${sDate} to ${eDate}`,
        mode: "daily_slice",
        requestedDays: nDays,
        actualDays: effDays
      };
    }

    return {
      riders: buildWeeklyDivisorRiders(state.allRiders, nDays),
      startDate: state.metadata.startDate || "",
      endDate: state.metadata.endDate || "",
      windowDays: nDays,
      periodLabel: `${state.metadata.period || "Weekly"} (÷${nDays}d)`,
      mode: "weekly_divisor",
      requestedDays: nDays,
      actualDays: nDays
    };
  }

  function applyRiderAvgDays(newDays) {
    const prevScope = getRiderScorecardScope();
    const prevRider = findRiderInList(prevScope.riders, state.selectedRiderId) || findRiderInList(state.allRiders, state.selectedRiderId);
    const parsed = Number(newDays);
    state.riderAvgDays = (Number.isFinite(parsed) && parsed >= 1) ? Math.min(90, Math.round(parsed)) : null;
    const nextScope = getRiderScorecardScope();
    const matched = prevRider ? findRiderInList(nextScope.riders, prevRider) : null;
    state.selectedRiderId = matched ? matched.id : null;
    state.waOutreach.previewRiderId = matched ? matched.id : null;
    populateRiderSelector(true);
    renderRiderScorecard();
  }

  function openRiderProfile(riderId) {
    const scope = getRiderScorecardScope();
    const target = findRiderInList(scope.riders, riderId) || findRiderInList(state.allRiders, riderId);
    if (target) {
      if (state.riderTierFilter !== "all" && (target.cashTier !== state.riderTierFilter || (state.riderTierFilter === "critical" && (target.avgDailyCash || 0) <= 0))) {
        state.riderTierFilter = "all";
      }
      if ((target.avgDailyCash || 0) <= 0 && state.riderExcludeZeroCash) {
        state.riderExcludeZeroCash = false;
        const zChk = document.getElementById("rider-exclude-zero-cash");
        if (zChk) zChk.checked = false;
      }
      if (target.workStatus === "resigned" && !state.riderIncludeResigned) {
        state.riderIncludeResigned = true;
        const chk = document.getElementById("rider-include-resigned");
        if (chk) chk.checked = true;
      }
    }
    state.selectedRiderId = target ? target.id : riderId;
    populateRiderSelector(false);
    const sel = document.getElementById("rider-select");
    if (sel && state.selectedRiderId) sel.value = state.selectedRiderId;
    switchTab("rider");
    renderRiderScorecard();
  }

  function renderLeaderboardChart(riders, summary) {
    const el = document.getElementById("chart-leaderboard");
    if (!riders.length) {
      el.innerHTML = `<p class="muted-note">No riders to display.</p>`;
      return;
    }

    const mKey = state.leaderboardMetric;
    const lim = state.leaderboardLimit;
    const def = METRIC_DEFS.find(d => d.key === mKey) || METRIC_DEFS[0];

    const sorted = [...riders].sort((a, b) => (b[mKey] ?? -1) - (a[mKey] ?? -1));
    let slice = sorted;
    if (lim === "15") slice = sorted.slice(0, 15);
    else if (lim === "25") slice = sorted.slice(0, 25);
    else if (lim === "bottom15") slice = sorted.slice(-15).reverse();

    const avgRef = summary.activeMeans[mKey] ?? 0;
    const maxVal = Math.max(avgRef, ...slice.map(r => r[mKey] || 0), 1);

    const rowH = 26;
    const padL = 178, padR = 95, padT = 26, padB = 28;
    const width = 940;
    const plotW = width - padL - padR;
    const height = padT + slice.length * rowH + padB;
    const xScale = v => padL + (Math.max(0, v) / maxVal) * plotW;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    // Grid lines
    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const x = xScale(val);
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", x); line.setAttribute("x2", x);
      line.setAttribute("y1", padT - 4); line.setAttribute("y2", height - padB);
      line.setAttribute("stroke", "#e2e8f0");
      line.setAttribute("stroke-dasharray", i === 0 ? "" : "3,3");
      svg.appendChild(line);

      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", x); lbl.setAttribute("y", height - 10);
      lbl.setAttribute("text-anchor", "middle");
      lbl.setAttribute("font-size", "10.5");
      lbl.setAttribute("fill", "#64748b");
      lbl.textContent = def.unit === "%" ? `${fmtNum(val, 0)}%` : fmtNum(val, def.decimals > 1 ? 0 : def.decimals);
      svg.appendChild(lbl);
    }

    // Bars
    slice.forEach((r, idx) => {
      const val = r[mKey] ?? 0;
      const y = padT + idx * rowH;
      const barW = Math.max(2, xScale(val) - padL);
      const aboveAvg = val >= avgRef;
      const fill = r.activeDays === 0 ? "#cbd5e1" : aboveAvg ? "#059669" : "#3b82f6";

      const g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "svg-interactive");
      g.addEventListener("click", () => openRiderProfile(r.id));

      const nameTxt = document.createElementNS(svgNS, "text");
      nameTxt.setAttribute("x", padL - 10);
      nameTxt.setAttribute("y", y + 16);
      nameTxt.setAttribute("text-anchor", "end");
      nameTxt.setAttribute("font-size", "11.5");
      nameTxt.setAttribute("font-weight", "600");
      nameTxt.setAttribute("fill", r.workStatus === "resigned" ? "#b91c1c" : "#0f172a");
      const wfTag = r.workStatus !== "working" ? ` (${r.workStatusLabel})` : "";
      const rawLbl = r.rider + wfTag;
      nameTxt.textContent = `${idx + 1}. ${rawLbl.length > 23 ? rawLbl.slice(0, 22) + "…" : rawLbl}`;
      g.appendChild(nameTxt);

      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", padL);
      rect.setAttribute("y", y + 4);
      rect.setAttribute("width", barW);
      rect.setAttribute("height", 17);
      rect.setAttribute("rx", 4);
      rect.setAttribute("fill", fill);
      g.appendChild(rect);

      const valTxt = document.createElementNS(svgNS, "text");
      valTxt.setAttribute("x", padL + barW + 7);
      valTxt.setAttribute("y", y + 16);
      valTxt.setAttribute("font-size", "11");
      valTxt.setAttribute("font-weight", "700");
      valTxt.setAttribute("fill", "#334155");
      valTxt.textContent = `${fmtNum(val, def.decimals)} ${def.unit === "NPR" ? "" : def.unit}`.trim();
      g.appendChild(valTxt);

      bindTooltip(g, () => `
        <div class="tt-title">${escHtml(r.rider)}${r.workStatus !== "working" ? ` (${escHtml(r.workStatusLabel)})` : ""}</div>
        <div class="tt-sub">${escHtml(r.bikeDisplay)} · ${r.activeDays}/${r.windowDays} active days</div>
        <div class="tt-row"><span>${escHtml(def.label)}:</span><strong>${fmtNum(val, def.decimals)} ${escHtml(def.unit)}</strong></div>
        <div class="tt-row"><span>Total Cash:</span><strong>${fmtNPR(r.totalCash, 2)}</strong></div>
        <div class="tt-row"><span>Rides / Hours:</span><strong>${r.rides} rides · ${r.onlineHours}h</strong></div>
        <div class="tt-row"><span>Hourly Yield:</span><strong>${fmtNPR(r.cashPerHour, 1)}/hr</strong></div>
        <div style="margin-top:5px;color:#6ee7b7;font-size:11px">Click bar to open 1-on-1 Scorecard →</div>
      `);

      svg.appendChild(g);
    });

    // Fleet Active Average vertical reference line
    if (avgRef > 0) {
      const ax = xScale(avgRef);
      const refLine = document.createElementNS(svgNS, "line");
      refLine.setAttribute("x1", ax); refLine.setAttribute("x2", ax);
      refLine.setAttribute("y1", padT - 6); refLine.setAttribute("y2", height - padB);
      refLine.setAttribute("stroke", "#0f172a");
      refLine.setAttribute("stroke-width", "1.75");
      refLine.setAttribute("stroke-dasharray", "5,4");
      svg.appendChild(refLine);

      const refLbl = document.createElementNS(svgNS, "text");
      refLbl.setAttribute("x", ax);
      refLbl.setAttribute("y", 14);
      refLbl.setAttribute("text-anchor", "middle");
      refLbl.setAttribute("font-size", "10.5");
      refLbl.setAttribute("font-weight", "700");
      refLbl.setAttribute("fill", "#0f172a");
      refLbl.textContent = `Active Avg: ${fmtNum(avgRef, def.decimals)}`;
      svg.appendChild(refLbl);
    }

    el.innerHTML = "";
    el.appendChild(svg);
  }

  function renderQuadrantChart(riders, summary) {
    const el = document.getElementById("chart-quadrant");
    if (!riders.length) {
      el.innerHTML = `<p class="muted-note">No riders to display.</p>`;
      return;
    }

    const width = 940, height = 400;
    const padL = 74, padR = 118, padT = 30, padB = 46;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const maxHrs = Math.max(60, ...riders.map(r => r.onlineHours)) * 1.06;
    const maxCash = Math.max(24000, ...riders.map(r => r.totalCash)) * 1.08;
    const maxRides = Math.max(100, ...riders.map(r => r.rides));

    const xScale = h => padL + (h / maxHrs) * plotW;
    const yScale = c => padT + plotH - (c / maxCash) * plotH;

    const avgHrs = summary.activeMeans.onlineHours || 30;
    const avgCash = summary.activeMeans.totalCash || 9500;
    const slopeRate = summary.fleetCashPerHour || 300;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    // Grid + axes
    for (let i = 0; i <= 4; i++) {
      const yVal = (maxCash / 4) * i;
      const y = yScale(yVal);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", padL); gl.setAttribute("x2", width - padR);
      gl.setAttribute("y1", y); gl.setAttribute("y2", y);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);

      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", padL - 8); tl.setAttribute("y", y + 4);
      tl.setAttribute("text-anchor", "end");
      tl.setAttribute("font-size", "10.5");
      tl.setAttribute("fill", "#64748b");
      tl.textContent = `${fmtNum(yVal / 1000, 0)}k`;
      svg.appendChild(tl);
    }

    for (let i = 0; i <= 5; i++) {
      const xVal = (maxHrs / 5) * i;
      const x = xScale(xVal);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", x); gl.setAttribute("x2", x);
      gl.setAttribute("y1", padT); gl.setAttribute("y2", height - padB);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);

      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", x); tl.setAttribute("y", height - 24);
      tl.setAttribute("text-anchor", "middle");
      tl.setAttribute("font-size", "10.5");
      tl.setAttribute("fill", "#64748b");
      tl.textContent = `${fmtNum(xVal, 0)}h`;
      svg.appendChild(tl);
    }

    // Axis titles
    const xTitle = document.createElementNS(svgNS, "text");
    xTitle.setAttribute("x", padL + plotW / 2); xTitle.setAttribute("y", height - 6);
    xTitle.setAttribute("text-anchor", "middle"); xTitle.setAttribute("font-size", "11"); xTitle.setAttribute("font-weight", "600"); xTitle.setAttribute("fill", "#475569");
    xTitle.textContent = "Online Hours (Weekly Total)";
    svg.appendChild(xTitle);

    const yTitle = document.createElementNS(svgNS, "text");
    yTitle.setAttribute("transform", `translate(18, ${padT + plotH / 2}) rotate(-90)`);
    yTitle.setAttribute("text-anchor", "middle"); yTitle.setAttribute("font-size", "11"); yTitle.setAttribute("font-weight", "600"); yTitle.setAttribute("fill", "#475569");
    yTitle.textContent = "Total Cash Collection (NPR)";
    svg.appendChild(yTitle);

    // Quadrant crosshairs (Active Mean Hours & Mean Cash)
    const axX = xScale(avgHrs), axY = yScale(avgCash);
    [[axX, padT, axX, height - padB], [padL, axY, width - padR, axY]].forEach(([x1, y1, x2, y2]) => {
      const l = document.createElementNS(svgNS, "line");
      l.setAttribute("x1", x1); l.setAttribute("y1", y1); l.setAttribute("x2", x2); l.setAttribute("y2", y2);
      l.setAttribute("stroke", "#94a3b8"); l.setAttribute("stroke-dasharray", "4,4");
      svg.appendChild(l);
    });

    // Diagonal hourly yield benchmark line
    const endHrs = Math.min(maxHrs, maxCash / slopeRate);
    const diag = document.createElementNS(svgNS, "line");
    diag.setAttribute("x1", xScale(0)); diag.setAttribute("y1", yScale(0));
    diag.setAttribute("x2", xScale(endHrs)); diag.setAttribute("y2", yScale(endHrs * slopeRate));
    diag.setAttribute("stroke", "#059669"); diag.setAttribute("stroke-width", "1.5"); diag.setAttribute("stroke-dasharray", "6,4");
    svg.appendChild(diag);

    const diagLbl = document.createElementNS(svgNS, "text");
    diagLbl.setAttribute("x", xScale(endHrs) - 6);
    diagLbl.setAttribute("y", yScale(endHrs * slopeRate) - 6);
    diagLbl.setAttribute("text-anchor", "end");
    diagLbl.setAttribute("font-size", "10.5");
    diagLbl.setAttribute("font-weight", "700");
    diagLbl.setAttribute("fill", "#059669");
    diagLbl.textContent = `Fleet Slope: ${fmtNPR(slopeRate, 0)}/hr`;
    svg.appendChild(diagLbl);

    // Compute bubble positions
    const nodes = riders.map(r => ({
      r,
      cx: xScale(r.onlineHours),
      cy: yScale(r.totalCash),
      radius: Math.max(4.5, Math.sqrt(r.rides / maxRides) * 14),
      cls: classifyRider(r, summary)
    }));

    // Select up to 5 standout riders to label cleanly with collision avoidance
    const sortedCash = [...riders].sort((a, b) => b.totalCash - a.totalCash);
    const topIds = new Set(sortedCash.slice(0, 3).map(r => r.id));
    const maxHrsRider = [...riders].sort((a, b) => b.onlineHours - a.onlineHours)[0];
    if (maxHrsRider) topIds.add(maxHrsRider.id);
    const lowYieldOutlier = [...riders].filter(r => r.onlineHours >= 35).sort((a, b) => a.cashPerHour - b.cashPerHour)[0];
    if (lowYieldOutlier) topIds.add(lowYieldOutlier.id);

    // Draw bubbles first so callout labels render crisply on top
    nodes.forEach(({ r, cx, cy, radius, cls }) => {
      const g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "svg-interactive");
      g.addEventListener("click", () => openRiderProfile(r.id));

      const circle = document.createElementNS(svgNS, "circle");
      circle.setAttribute("cx", cx);
      circle.setAttribute("cy", cy);
      circle.setAttribute("r", radius);
      circle.setAttribute("fill", cls.color);
      circle.setAttribute("fill-opacity", "0.75");
      circle.setAttribute("stroke", "#ffffff");
      circle.setAttribute("stroke-width", "1.5");
      g.appendChild(circle);

      bindTooltip(g, () => `
        <div class="tt-title">${escHtml(r.rider)}${r.workStatus !== "working" ? ` (${escHtml(r.workStatusLabel)})` : ""}</div>
        <div class="tt-sub">${escHtml(cls.label)} · ${r.activeDays} active days</div>
        <div class="tt-row"><span>Total Cash:</span><strong>${fmtNPR(r.totalCash, 2)}</strong></div>
        <div class="tt-row"><span>Online Hours:</span><strong>${r.onlineHours} hrs (${r.avgDailyOnlineHours}h/d)</strong></div>
        <div class="tt-row"><span>Hourly Yield:</span><strong>${fmtNPR(r.cashPerHour, 1)}/hr</strong></div>
        <div class="tt-row"><span>Rides / Avg Fare:</span><strong>${r.rides} rides · ${fmtNPR(r.avgFare, 0)}</strong></div>
      `);

      svg.appendChild(g);
    });

    // Place non-overlapping labels for standout bubbles
    const placedBoxes = [];
    const labelNodes = nodes.filter(n => topIds.has(n.r.id));
    labelNodes.forEach(({ r, cx, cy, radius }) => {
      const shortName = r.rider.split(" ").slice(0, 2).join(" ");
      const textW = shortName.length * 6.3 + 10;
      const textH = 16;

      const candidates = [
        { x: cx + radius + 6, y: cy + 4, anchor: "start", bx: cx + radius + 4, by: cy - 8 },
        { x: cx - radius - 6, y: cy + 4, anchor: "end", bx: cx - radius - 4 - textW, by: cy - 8 },
        { x: cx, y: cy - radius - 7, anchor: "middle", bx: cx - textW / 2, by: cy - radius - 20 },
        { x: cx, y: cy + radius + 15, anchor: "middle", bx: cx - textW / 2, by: cy + radius + 3 }
      ];

      let chosen = candidates[0];
      for (const cand of candidates) {
        const insideBounds = cand.bx >= padL && (cand.bx + textW) <= (width - 8) && cand.by >= 8 && (cand.by + textH) <= (height - padB);
        if (!insideBounds) continue;
        const hitsLabel = placedBoxes.some(b => !(cand.bx + textW < b.x || cand.bx > b.x + b.w || cand.by + textH < b.y || cand.by > b.y + b.h));
        const hitsOtherBubble = nodes.some(o => {
          if (o.r.id === r.id) return false;
          const nearX = Math.max(cand.bx, Math.min(o.cx, cand.bx + textW));
          const nearY = Math.max(cand.by, Math.min(o.cy, cand.by + textH));
          return Math.hypot(o.cx - nearX, o.cy - nearY) < o.radius + 3;
        });
        if (!hitsLabel && !hitsOtherBubble) {
          chosen = cand;
          break;
        }
      }

      placedBoxes.push({ x: chosen.bx, y: chosen.by, w: textW, h: textH });

      const bg = document.createElementNS(svgNS, "rect");
      bg.setAttribute("x", chosen.bx);
      bg.setAttribute("y", chosen.by);
      bg.setAttribute("width", textW);
      bg.setAttribute("height", textH);
      bg.setAttribute("rx", 4);
      bg.setAttribute("fill", "rgba(255,255,255,0.88)");
      bg.setAttribute("stroke", "#e2e8f0");
      bg.setAttribute("pointer-events", "none");
      svg.appendChild(bg);

      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", chosen.x);
      lbl.setAttribute("y", chosen.y);
      lbl.setAttribute("text-anchor", chosen.anchor);
      lbl.setAttribute("font-size", "10.5");
      lbl.setAttribute("font-weight", "700");
      lbl.setAttribute("fill", "#0f172a");
      lbl.setAttribute("pointer-events", "none");
      lbl.textContent = shortName;
      svg.appendChild(lbl);
    });

    el.innerHTML = "";
    el.appendChild(svg);
  }

  function renderTiersChart(riders, summary) {
    const el = document.getElementById("chart-tiers");
    if (!riders.length) { el.innerHTML = `<p class="muted-note">No data.</p>`; return; }

    const tiers = [7, 6, 5, 4, 3, 2, 1, 0].map(d => {
      const grp = riders.filter(r => r.activeDays === d);
      const cash = sum(grp.map(r => r.cash));
      const riderPct = (grp.length / riders.length) * 100;
      const cashPct = summary.totalCash > 0 ? (cash / summary.totalCash) * 100 : 0;
      return { days: d, count: grp.length, cash, riderPct, cashPct };
    });

    const maxPct = Math.max(45, ...tiers.map(t => Math.max(t.riderPct, t.cashPct))) * 1.1;
    const width = 460, height = 275;
    const padL = 42, padR = 16, padT = 28, padB = 42;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const groupW = plotW / tiers.length;
    const yScale = p => padT + plotH - (p / maxPct) * plotH;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    // Legend
    svg.innerHTML += `
      <rect x="${padL}" y="6" width="10" height="10" rx="2" fill="#94a3b8"></rect>
      <text x="${padL + 15}" y="15" font-size="11" font-weight="600" fill="#475569">% of Riders</text>
      <rect x="${padL + 100}" y="6" width="10" height="10" rx="2" fill="#059669"></rect>
      <text x="${padL + 115}" y="15" font-size="11" font-weight="600" fill="#059669">% of Total Cash</text>
    `;

    [0, 15, 30, 45].forEach(p => {
      if (p > maxPct) return;
      const y = yScale(p);
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", padL); line.setAttribute("x2", width - padR);
      line.setAttribute("y1", y); line.setAttribute("y2", y);
      line.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(line);

      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", padL - 6); lbl.setAttribute("y", y + 4);
      lbl.setAttribute("text-anchor", "end"); lbl.setAttribute("font-size", "10"); lbl.setAttribute("fill", "#64748b");
      lbl.textContent = `${p}%`;
      svg.appendChild(lbl);
    });

    tiers.forEach((t, idx) => {
      const gx = padL + idx * groupW + 6;
      const bw = (groupW - 14) / 2;

      const g = document.createElementNS(svgNS, "g");

      const rH = (t.riderPct / maxPct) * plotH;
      const rRect = document.createElementNS(svgNS, "rect");
      rRect.setAttribute("x", gx); rRect.setAttribute("y", yScale(t.riderPct));
      rRect.setAttribute("width", bw); rRect.setAttribute("height", Math.max(1, rH));
      rRect.setAttribute("rx", 3); rRect.setAttribute("fill", "#94a3b8");
      g.appendChild(rRect);

      const cH = (t.cashPct / maxPct) * plotH;
      const cRect = document.createElementNS(svgNS, "rect");
      cRect.setAttribute("x", gx + bw + 3); cRect.setAttribute("y", yScale(t.cashPct));
      cRect.setAttribute("width", bw); cRect.setAttribute("height", Math.max(1, cH));
      cRect.setAttribute("rx", 3); cRect.setAttribute("fill", "#059669");
      g.appendChild(cRect);

      const xLbl = document.createElementNS(svgNS, "text");
      xLbl.setAttribute("x", gx + bw + 1); xLbl.setAttribute("y", height - 22);
      xLbl.setAttribute("text-anchor", "middle"); xLbl.setAttribute("font-size", "11"); xLbl.setAttribute("font-weight", "700"); xLbl.setAttribute("fill", "#0f172a");
      xLbl.textContent = `${t.days}d`;
      g.appendChild(xLbl);

      const subLbl = document.createElementNS(svgNS, "text");
      subLbl.setAttribute("x", gx + bw + 1); subLbl.setAttribute("y", height - 9);
      subLbl.setAttribute("text-anchor", "middle"); subLbl.setAttribute("font-size", "9.5"); subLbl.setAttribute("fill", "#64748b");
      subLbl.textContent = `(${t.count})`;
      g.appendChild(subLbl);

      bindTooltip(g, () => `
        <div class="tt-title">${t.days} Active Days Tier</div>
        <div class="tt-row"><span>Riders:</span><strong>${t.count} (${t.riderPct.toFixed(1)}%)</strong></div>
        <div class="tt-row"><span>Cash Collected:</span><strong>${fmtNPR(t.cash)} (${t.cashPct.toFixed(1)}%)</strong></div>
        <div class="tt-row"><span>Avg Cash / Rider:</span><strong>${t.count ? fmtNPR(t.cash / t.count, 0) : "—"}</strong></div>
      `);

      svg.appendChild(g);
    });

    el.innerHTML = "";
    el.appendChild(svg);
  }

  function renderTargetsChart(riders) {
    const el = document.getElementById("chart-targets");
    if (!riders.length) { el.innerHTML = `<p class="muted-note">No data.</p>`; return; }

    const targets = [
      { key: "target2600", label: "NPR 2,600+ Cash" },
      { key: "target20Rides", label: "20+ Rides / Day" },
      { key: "target8h", label: "8+ Hours Online" }
    ];

    const buckets = [
      { label: "0 days", color: "#e2e8f0", text: "#475569", fn: v => v === 0 },
      { label: "1–2 days", color: "#fbbf24", text: "#78350f", fn: v => v >= 1 && v <= 2 },
      { label: "3–4 days", color: "#3b82f6", text: "#ffffff", fn: v => v >= 3 && v <= 4 },
      { label: "5–7 days", color: "#059669", text: "#ffffff", fn: v => v >= 5 }
    ];

    const width = 480, height = 275;
    const padL = 115, padR = 16, padT = 38, rowH = 74;
    const barW = width - padL - padR;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    // Legend
    let lx = padL;
    buckets.forEach(b => {
      svg.innerHTML += `<rect x="${lx}" y="8" width="10" height="10" rx="2" fill="${b.color}"></rect>
        <text x="${lx + 14}" y="17" font-size="10.5" font-weight="600" fill="#475569">${b.label}</text>`;
      lx += 82;
    });

    targets.forEach((t, idx) => {
      const y = padT + idx * rowH;
      const hitAtLeastOne = riders.filter(r => r[t.key] > 0).length;
      const totalDays = sum(riders.map(r => r[t.key]));

      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", padL - 10); lbl.setAttribute("y", y + 19);
      lbl.setAttribute("text-anchor", "end"); lbl.setAttribute("font-size", "11.5"); lbl.setAttribute("font-weight", "700"); lbl.setAttribute("fill", "#0f172a");
      lbl.textContent = t.label;
      svg.appendChild(lbl);

      const sub = document.createElementNS(svgNS, "text");
      sub.setAttribute("x", padL - 10); sub.setAttribute("y", y + 33);
      sub.setAttribute("text-anchor", "end"); sub.setAttribute("font-size", "10"); sub.setAttribute("fill", "#64748b");
      sub.textContent = `${hitAtLeastOne}/${riders.length} riders · ${totalDays}d`;
      svg.appendChild(sub);

      let curX = padL;
      const bucketSummary = [];
      buckets.forEach(b => {
        const cnt = riders.filter(r => b.fn(r[t.key])).length;
        bucketSummary.push(`${b.label.split(" ")[0]}: ${cnt}`);
        const w = (cnt / riders.length) * barW;
        if (cnt > 0) {
          const g = document.createElementNS(svgNS, "g");
          const rect = document.createElementNS(svgNS, "rect");
          rect.setAttribute("x", curX); rect.setAttribute("y", y + 5);
          rect.setAttribute("width", Math.max(2, w - 1)); rect.setAttribute("height", 30);
          rect.setAttribute("rx", 3); rect.setAttribute("fill", b.color);
          g.appendChild(rect);

          if (w >= 18) {
            const txt = document.createElementNS(svgNS, "text");
            txt.setAttribute("x", curX + w / 2); txt.setAttribute("y", y + 24);
            txt.setAttribute("text-anchor", "middle"); txt.setAttribute("font-size", "11"); txt.setAttribute("font-weight", "700"); txt.setAttribute("fill", b.text);
            txt.textContent = cnt;
            g.appendChild(txt);
          }

          bindTooltip(g, () => `
            <div class="tt-title">${escHtml(t.label)} — ${escHtml(b.label)}</div>
            <div class="tt-row"><span>Riders:</span><strong>${cnt} / ${riders.length} (${((cnt / riders.length) * 100).toFixed(1)}%)</strong></div>
          `);
          svg.appendChild(g);
        }
        curX += w;
      });

      const breakdownTxt = document.createElementNS(svgNS, "text");
      breakdownTxt.setAttribute("x", padL);
      breakdownTxt.setAttribute("y", y + 50);
      breakdownTxt.setAttribute("font-size", "10");
      breakdownTxt.setAttribute("font-weight", "600");
      breakdownTxt.setAttribute("fill", "#475569");
      breakdownTxt.textContent = bucketSummary.join("  ·  ");
      svg.appendChild(breakdownTxt);
    });

    el.innerHTML = "";
    el.appendChild(svg);
  }

  function renderGroupsChart(riders) {
    const el = document.getElementById("chart-groups");
    const groups = ["BAPRA", "LUPRA", "UNLISTED"].map(gName => {
      const grp = riders.filter(r => r.bikeGroup === gName);
      const actDays = sum(grp.map(r => r.activeDays));
      const cash = sum(grp.map(r => r.cash));
      const rides = sum(grp.map(r => r.rides));
      const hrs = sum(grp.map(r => r.onlineHours));
      return {
        name: gName === "UNLISTED" ? "Unlisted" : gName,
        count: grp.length,
        cashPerActiveDay: actDays > 0 ? cash / actDays : 0,
        cashPerHour: hrs > 0 ? cash / hrs : 0,
        avgFare: rides > 0 ? cash / rides : 0,
        totalCash: cash
      };
    }).filter(g => g.count > 0);

    if (!groups.length) { el.innerHTML = `<p class="muted-note">No groups in view.</p>`; return; }

    const maxRate = Math.max(2200, ...groups.map(g => g.cashPerActiveDay)) * 1.15;
    const width = 460, height = 275;
    const padL = 92, padR = 85, padT = 30, rowH = 72;
    const plotW = width - padL - padR;

    const colors = { BAPRA: "#2563eb", LUPRA: "#059669", Unlisted: "#d97706" };
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    svg.innerHTML += `<text x="${padL}" y="16" font-size="11" font-weight="700" fill="#475569">Weighted Cash per Active Rider-Day (NPR)</text>`;

    groups.forEach((g, idx) => {
      const y = padT + idx * rowH;
      const w = (g.cashPerActiveDay / maxRate) * plotW;

      const grpEl = document.createElementNS(svgNS, "g");
      const nameLbl = document.createElementNS(svgNS, "text");
      nameLbl.setAttribute("x", padL - 10); nameLbl.setAttribute("y", y + 20);
      nameLbl.setAttribute("text-anchor", "end"); nameLbl.setAttribute("font-size", "12"); nameLbl.setAttribute("font-weight", "700"); nameLbl.setAttribute("fill", "#0f172a");
      nameLbl.textContent = g.name;
      grpEl.appendChild(nameLbl);

      const cntLbl = document.createElementNS(svgNS, "text");
      cntLbl.setAttribute("x", padL - 10); cntLbl.setAttribute("y", y + 35);
      cntLbl.setAttribute("text-anchor", "end"); cntLbl.setAttribute("font-size", "10.5"); cntLbl.setAttribute("fill", "#64748b");
      cntLbl.textContent = `${g.count} riders`;
      grpEl.appendChild(cntLbl);

      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", padL); rect.setAttribute("y", y + 7);
      rect.setAttribute("width", Math.max(4, w)); rect.setAttribute("height", 28);
      rect.setAttribute("rx", 5); rect.setAttribute("fill", colors[g.name] || "#64748b");
      grpEl.appendChild(rect);

      const valLbl = document.createElementNS(svgNS, "text");
      valLbl.setAttribute("x", padL + w + 8); valLbl.setAttribute("y", y + 25);
      valLbl.setAttribute("font-size", "11.5"); valLbl.setAttribute("font-weight", "700"); valLbl.setAttribute("fill", "#0f172a");
      valLbl.textContent = fmtNPR(g.cashPerActiveDay, 0);
      grpEl.appendChild(valLbl);

      const metaLbl = document.createElementNS(svgNS, "text");
      metaLbl.setAttribute("x", padL); metaLbl.setAttribute("y", y + 50);
      metaLbl.setAttribute("font-size", "10.5"); metaLbl.setAttribute("fill", "#475569");
      metaLbl.textContent = `Total Cash: ${fmtNPR(g.totalCash)} · ${fmtNPR(g.cashPerHour, 0)}/hr · Avg Fare: ${fmtNPR(g.avgFare, 1)}`;
      grpEl.appendChild(metaLbl);

      bindTooltip(grpEl, () => `
        <div class="tt-title">${escHtml(g.name)} Fleet Group</div>
        <div class="tt-row"><span>Riders:</span><strong>${g.count}</strong></div>
        <div class="tt-row"><span>Total Cash:</span><strong>${fmtNPR(g.totalCash)}</strong></div>
        <div class="tt-row"><span>Cash / Active Day:</span><strong>${fmtNPR(g.cashPerActiveDay, 1)}</strong></div>
        <div class="tt-row"><span>Hourly Yield:</span><strong>${fmtNPR(g.cashPerHour, 1)}/hr</strong></div>
        <div class="tt-row"><span>Average Fare:</span><strong>${fmtNPR(g.avgFare, 2)}</strong></div>
      `);

      svg.appendChild(grpEl);
    });

    el.innerHTML = "";
    el.appendChild(svg);
  }

  function renderComplianceChart(riders) {
    const el = document.getElementById("chart-compliance");
    if (!riders.length) { el.innerHTML = `<p class="muted-note">No data.</p>`; return; }

    const items = [
      { label: "Missing Photo", count: riders.filter(r => r.missingPapersList.includes("Photo")).length, color: "#f59e0b" },
      { label: "Unlisted Bike (No Yango Plate)", count: riders.filter(r => r.isUnlisted).length, color: "#dc2626" },
      { label: "Serious Findings Waiting", count: riders.filter(r => r.findingsWaiting > 0).length, color: "#b91c1c" },
      { label: "Mapping Issues (≥5 flags)", count: riders.filter(r => r.mappingIssues >= 5).length, color: "#7c3aed" },
      { label: "Missing >1 Document", count: riders.filter(r => (r.missingDocs || 0) > 1).length, color: "#ea580c" },
      { label: "Clean (No Attention Flag)", count: riders.filter(r => !r.hasAttention).length, color: "#059669" }
    ];

    const maxC = Math.max(10, ...items.map(i => i.count)) * 1.15;
    const width = 460, height = 275;
    const padL = 185, padR = 55, padT = 20, rowH = 40;
    const plotW = width - padL - padR;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    items.forEach((it, idx) => {
      const y = padT + idx * rowH;
      const w = (it.count / maxC) * plotW;

      const g = document.createElementNS(svgNS, "g");
      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", padL - 10); lbl.setAttribute("y", y + 18);
      lbl.setAttribute("text-anchor", "end"); lbl.setAttribute("font-size", "11"); lbl.setAttribute("font-weight", "600"); lbl.setAttribute("fill", "#0f172a");
      lbl.textContent = it.label;
      g.appendChild(lbl);

      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", padL); rect.setAttribute("y", y + 4);
      rect.setAttribute("width", Math.max(2, w)); rect.setAttribute("height", 21);
      rect.setAttribute("rx", 4); rect.setAttribute("fill", it.color);
      g.appendChild(rect);

      const val = document.createElementNS(svgNS, "text");
      val.setAttribute("x", padL + w + 8); val.setAttribute("y", y + 18);
      val.setAttribute("font-size", "11"); val.setAttribute("font-weight", "700"); val.setAttribute("fill", "#334155");
      val.textContent = `${it.count} (${((it.count / riders.length) * 100).toFixed(0)}%)`;
      g.appendChild(val);

      svg.appendChild(g);
    });

    el.innerHTML = "";
    el.appendChild(svg);
  }

  // =========================================================================
  // 9. RENDERING: INDIVIDUAL RIDER SCORECARD (1-ON-1 PRESENTATION)
  // =========================================================================
  function getSortedFilteredRidersForProfile(scopeRiders = null) {
    const compSnap = getCompareSnapshot();
    const basePool = scopeRiders || getRiderScorecardScope().riders;
    let list = state.riderIncludeResigned
      ? [...basePool]
      : basePool.filter(r => r.workStatus !== "resigned");

    if (state.riderExcludeZeroCash) {
      list = list.filter(r => (r.avgDailyCash || 0) > 0);
    }

    if (state.riderTierFilter === "critical") {
      list = list.filter(r => r.cashTier === "critical" && (r.avgDailyCash || 0) > 0);
    } else if (state.riderTierFilter !== "all") {
      list = list.filter(r => r.cashTier === state.riderTierFilter);
    }

    const getDrop = r => {
      const prev = findRiderInSnapshot(compSnap, r);
      return prev ? (r.avgDailyCash - prev.avgDailyCash) : 999999;
    };

    switch (state.riderSort) {
      case "dailyCashAsc":
        list.sort((a, b) => a.avgDailyCash - b.avgDailyCash || b.activeDays - a.activeDays);
        break;
      case "dailyCashDesc":
        list.sort((a, b) => b.avgDailyCash - a.avgDailyCash);
        break;
      case "dropDesc":
        list.sort((a, b) => getDrop(a) - getDrop(b));
        break;
      case "totalCashDesc":
        list.sort((a, b) => b.totalCash - a.totalCash);
        break;
      case "yieldDesc":
        list.sort((a, b) => b.cashPerHour - a.cashPerHour);
        break;
      case "activeDaysAsc":
        list.sort((a, b) => a.activeDays - b.activeDays || a.avgDailyCash - b.avgDailyCash);
        break;
      default:
        list.sort((a, b) => a.avgDailyCash - b.avgDailyCash);
    }
    return list;
  }

  function workStatusBadgeHtml(r) {
    if (!r || r.workStatus === "working") return "";
    return `<span class="pill ${r.workStatusPillCls}" style="padding:1px 6px;font-size:10px">${escHtml(r.workStatusLabel)}</span>`;
  }

  function populateRiderSelector(selectFirstIfMissing = true) {
    const scope = getRiderScorecardScope();
    const scopeRiders = scope.riders;

    // Sync N-day average bar controls & status pill
    const avgInput = document.getElementById("rider-avg-days-input");
    if (avgInput && document.activeElement !== avgInput) {
      avgInput.value = state.riderAvgDays ? String(state.riderAvgDays) : "";
    }
    document.querySelectorAll("[data-rider-avg-preset]").forEach(btn => {
      const pVal = btn.dataset.riderAvgPreset;
      const isAct = pVal === "all" ? !state.riderAvgDays : Number(pVal) === state.riderAvgDays;
      btn.classList.toggle("active", isAct);
    });
    const avgPill = document.getElementById("rider-avg-scope-pill");
    if (avgPill) {
      if (!state.riderAvgDays) {
        avgPill.textContent = `All Loaded (${scope.windowDays}d · ${scope.periodLabel})`;
        avgPill.className = "pill pill-info";
      } else if (scope.mode === "daily_slice") {
        const capNote = scope.actualDays < scope.requestedDays ? ` (only ${scope.actualDays} daily CSV available)` : "";
        avgPill.textContent = `Last ${scope.actualDays} Daily CSV${scope.actualDays === 1 ? "" : "s"} · ${scope.periodLabel} · Avg ÷ Active d${capNote}`;
        avgPill.className = "pill pill-ok";
      } else {
        avgPill.textContent = `Weekly CSV ÷ ${scope.requestedDays}d (Upload daily CSVs for exact rolling slice)`;
        avgPill.className = "pill pill-warn";
      }
    }

    const resignedPool = state.riderIncludeResigned
      ? scopeRiders
      : scopeRiders.filter(r => r.workStatus !== "resigned");
    const earningPool = resignedPool.filter(r => (r.avgDailyCash || 0) > 0);
    const basePool = state.riderExcludeZeroCash ? earningPool : resignedPool;
    const zeroExcludedCount = resignedPool.length - earningPool.length;
    const tierTotal = earningPool.length || 1;
    const pillsEl = document.getElementById("rider-tier-pills");
    if (pillsEl) {
      const critCnt = earningPool.filter(r => r.cashTier === "critical").length;
      const pushCnt = earningPool.filter(r => r.cashTier === "push").length;
      const goodCnt = earningPool.filter(r => r.cashTier === "good").length;
      const bestCnt = earningPool.filter(r => r.cashTier === "best").length;
      const pillDefs = [
        { id: "all", label: `All (${basePool.length}${state.riderExcludeZeroCash && zeroExcludedCount ? ` · ${zeroExcludedCount} zero-avg hidden` : ""})` },
        { id: "critical", label: `Critical <1,800 (${critCnt} · ${((critCnt / tierTotal) * 100).toFixed(0)}%)` },
        { id: "push", label: `Push 1,800–2,099 (${pushCnt} · ${((pushCnt / tierTotal) * 100).toFixed(0)}%)` },
        { id: "good", label: `Good 2,100–2,599 (${goodCnt} · ${((goodCnt / tierTotal) * 100).toFixed(0)}%)` },
        { id: "best", label: `Best ≥2,600 (${bestCnt} · ${((bestCnt / tierTotal) * 100).toFixed(0)}%)` }
      ];
      pillsEl.innerHTML = pillDefs.map(p => `
        <button class="chip ${state.riderTierFilter === p.id ? "active" : ""}" data-rider-tier="${p.id}" type="button">${escHtml(p.label)}</button>
      `).join("");
      pillsEl.querySelectorAll("[data-rider-tier]").forEach(btn => {
        btn.addEventListener("click", () => {
          state.riderTierFilter = btn.dataset.riderTier;
          populateRiderSelector(true);
          renderRiderScorecard();
        });
      });
    }

    const sorted = getSortedFilteredRidersForProfile(scopeRiders);
    const sel = document.getElementById("rider-select");
    const countSpan = document.getElementById("rider-filtered-count");
    if (countSpan) countSpan.textContent = sorted.length;

    sel.innerHTML = sorted.length
      ? sorted.map(r => `<option value="${escHtml(r.id)}">#${r.rankDailyCash} · ${r.workStatus !== "working" ? `[${escHtml(r.workStatusLabel)}] ` : ""}${escHtml(r.rider)} · ${escHtml(r.cashTierLabel)} (${fmtNPR(r.avgDailyCash, 0)}/d · ${r.activeDays}d)</option>`).join("")
      : `<option value="">No riders in this tier</option>`;

    const matchedCurrent = findRiderInList(sorted, state.selectedRiderId);
    if (matchedCurrent) {
      state.selectedRiderId = matchedCurrent.id;
    } else if (selectFirstIfMissing || !state.selectedRiderId) {
      state.selectedRiderId = sorted[0]?.id || null;
    }
    if (state.selectedRiderId && sorted.some(r => r.id === state.selectedRiderId)) {
      sel.value = state.selectedRiderId;
    }

    // Queue strip
    const compSnap = getCompareSnapshot();
    const queueTitle = document.getElementById("rider-queue-title");
    const tierObj = CASH_TIERS.find(t => t.id === state.riderTierFilter);
    if (queueTitle) {
      queueTitle.textContent = `${tierObj ? tierObj.label : "All Tiers"} Queue (${sorted.length} riders)`;
    }
    const queueEl = document.getElementById("rider-tier-queue");
    if (queueEl) {
      queueEl.innerHTML = sorted.map(r => {
        const prev = findRiderInSnapshot(compSnap, r);
        const diff = prev ? r.avgDailyCash - prev.avgDailyCash : null;
        const diffHtml = diff === null
          ? `<span style="color:#94a3b8">New</span>`
          : diff >= 0
            ? `<span style="color:#059669;font-weight:700">+${fmtNum(diff, 0)}</span>`
            : `<span style="color:#dc2626;font-weight:700">${fmtNum(diff, 0)}</span>`;
        return `
          <button class="queue-pill ${r.id === state.selectedRiderId ? "active" : ""}" data-queue-rider="${escHtml(r.id)}" type="button">
            <div>
              <div class="qp-top">
                <span>#${r.rankDailyCash} ${escHtml(r.rider.split(" ").slice(0, 2).join(" "))}</span>
                ${workStatusBadgeHtml(r) || `<span class="pill ${r.cashTierObj.pillCls}" style="padding:1px 6px;font-size:10px">${escHtml(r.cashTierLabel)}</span>`}
              </div>
              <div class="qp-sub">
                <span>${fmtNPR(r.avgDailyCash, 0)}/d · ${r.activeDays}d</span>
                ${diffHtml}
              </div>
            </div>
            ${r.workStatusNote
              ? `<div class="qp-note" title="Status Note${r.workStatusDate ? ` (${escHtml(r.workStatusDate)})` : ""}: ${escHtml(r.workStatusNote)}"><span class="qp-note-lbl">Note${r.workStatusDate ? ` (${escHtml(r.workStatusDate.slice(5))})` : ""}:</span> ${escHtml(r.workStatusNote)}</div>`
              : ""}
            ${(() => {
              const sInfo = getRiderWaSentInfo(r);
              return sInfo.count
                ? `<div class="qp-wa-sent" title="WhatsApp sent on: ${escHtml(sInfo.datesList.map(ev => ev.date).join(", "))}">Message Sent · ${escHtml(formatShortDateName(sInfo.latestDate))}${sInfo.count > 1 ? ` (${sInfo.count}d)` : ""}</div>`
                : "";
            })()}
          </button>
        `;
      }).join("");

      queueEl.querySelectorAll("[data-queue-rider]").forEach(btn => {
        btn.addEventListener("click", () => {
          state.selectedRiderId = btn.dataset.queueRider;
          sel.value = state.selectedRiderId;
          renderRiderScorecard();
        });
      });
    }

    // Quick-jump chips across current scorecard roster
    const byTotal = [...scopeRiders].sort((a, b) => b.totalCash - a.totalCash);
    const byDailyAsc = [...scopeRiders].filter(r => r.activeDays > 0).sort((a, b) => a.avgDailyCash - b.avgDailyCash);
    const mostRides = [...scopeRiders].sort((a, b) => b.rides - a.rides)[0];
    const bestYield = [...scopeRiders].filter(r => r.onlineHours >= 20).sort((a, b) => b.cashPerHour - a.cashPerHour)[0];
    const mostFindings = [...scopeRiders].sort((a, b) => b.findingsWaiting - a.findingsWaiting)[0];
    const biggestDrop = [...scopeRiders]
      .map(r => ({ r, prev: findRiderInSnapshot(compSnap, r) }))
      .filter(x => x.prev && x.prev.activeDays > 0)
      .sort((a, b) => (a.r.avgDailyCash - a.prev.avgDailyCash) - (b.r.avgDailyCash - b.prev.avgDailyCash))[0]?.r;

    const picks = [
      byTotal[0] && { label: "Top Earner", id: byTotal[0].id },
      byDailyAsc[0] && { label: "Lowest Active", id: byDailyAsc[0].id },
      biggestDrop && { label: "Biggest Drop", id: biggestDrop.id },
      mostRides && { label: "Most Rides", id: mostRides.id },
      bestYield && { label: "Best NPR/hr", id: bestYield.id },
      mostFindings && mostFindings.findingsWaiting > 0 && { label: "Most Findings", id: mostFindings.id }
    ].filter(Boolean);

    document.getElementById("rider-quick-chips").innerHTML = picks.map(p => `
      <button class="chip ${p.id === state.selectedRiderId ? "active" : ""}" data-jump-rider="${escHtml(p.id)}" type="button">${escHtml(p.label)}</button>
    `).join("");

    document.querySelectorAll("[data-jump-rider]").forEach(btn => {
      btn.addEventListener("click", () => openRiderProfile(btn.dataset.jumpRider));
    });
  }

  function computeFollowUpDiagnosis(r, fleetSummary, compareRider, compareSnap) {
    const tier = r.cashTierObj;
    const actAvg = fleetSummary.activeMeans;
    let nextTarget = null;
    let nextTierName = null;
    if (r.avgDailyCash < 1800) { nextTarget = 1800; nextTierName = "Push Needed (1,800+)"; }
    else if (r.avgDailyCash < 2100) { nextTarget = 2100; nextTierName = "Good (2,100+)"; }
    else if (r.avgDailyCash < 2600) { nextTarget = 2600; nextTierName = "Best (2,600+)"; }

    const gapNpr = nextTarget !== null ? Math.max(0, nextTarget - r.avgDailyCash) : 0;
    const refFare = r.avgFare > 0 ? r.avgFare : (fleetSummary.fleetAvgFare || 142);
    const refYield = r.cashPerHour > 0 ? r.cashPerHour : (fleetSummary.fleetCashPerHour || 300);
    const extraRidesPerDay = gapNpr > 0 ? Math.ceil(gapNpr / refFare) : 0;
    const extraHoursPerDay = gapNpr > 0 ? (gapNpr / refYield) : 0;

    const strengths = [];
    const upgradeSummary = [];
    const actionPlan = [];

    if (r.activeDays >= 6) strengths.push(`Consistent ${r.activeDays}/${r.windowDays} active days.`);
    if (r.avgDailyCash >= (actAvg.avgDailyCash || 0) && r.activeDays > 0) strengths.push(`Beats fleet active avg (${fmtNPR(actAvg.avgDailyCash, 0)}/d).`);
    if (r.cashPerHour >= fleetSummary.fleetCashPerHour && r.onlineHours > 0) strengths.push(`Strong hourly pace (${fmtNPR(r.cashPerHour, 0)}/hr).`);
    if (r.bonus > 0) strengths.push(`Earned ${fmtNPR(r.bonus, 2)} bonus.`);
    if (!r.hasAttention) strengths.push("Clean audit & papers.");
    if (!strengths.length) strengths.push(r.activeDays > 0 ? `100% ride acceptance/completion on ${r.rides} rides.` : "Listed on roster; ready to reactivate.");

    if (r.activeDays === 0) {
      upgradeSummary.push(`Currently Inactive (0 rides, yet ${fmtNum(r.kilometers, 1)} km odometer logged on ${r.bikeDisplay}). Needs NPR 1,800/day (~${Math.ceil(1800 / refFare)} rides/day) to exit Critical.`);
    } else if (nextTarget !== null) {
      upgradeSummary.push(`Currently ${tier.label} at ${fmtNPR(r.avgDailyCash, 0)}/day. Needs +${fmtNPR(gapNpr, 0)}/day to reach ${nextTierName} — about +${extraRidesPerDay} more rides/day (at ${fmtNPR(refFare, 0)} avg fare) or +${extraHoursPerDay.toFixed(1)}h/day.`);
    } else {
      upgradeSummary.push(`Top tier (${tier.label}) at ${fmtNPR(r.avgDailyCash, 0)}/day — exceeding the NPR 2,600 benchmark by +${fmtNPR(r.avgDailyCash - 2600, 0)}/day.`);
    }

    if (compareRider) {
      const d = r.avgDailyCash - compareRider.avgDailyCash;
      if (d <= -150) {
        upgradeSummary.push(`Momentum alert: down ${fmtNPR(Math.abs(d), 0)}/day vs ${compareSnap.shortLabel} (${compareRider.cashTierLabel} → ${tier.short}).`);
      } else if (d >= 150) {
        upgradeSummary.push(`Momentum up +${fmtNPR(d, 0)}/day vs ${compareSnap.shortLabel} (${compareRider.cashTierLabel} → ${tier.short}).`);
      }
    }

    if (r.activeDays === 0) {
      actionPlan.push(`Verify bike custody (${r.bikeDisplay}) & reactivate rider immediately.`);
    } else {
      if (r.avgDailyOnlineHours < 7) actionPlan.push(`Increase shift duration from ${fmtNum(r.avgDailyOnlineHours, 1)}h/d toward 8h+/d.`);
      if (r.cashPerHour < fleetSummary.fleetCashPerHour * 0.9) actionPlan.push(`Improve hourly yield (${fmtNPR(r.cashPerHour, 0)}/hr vs fleet ${fmtNPR(fleetSummary.fleetCashPerHour, 0)}/hr) by targeting peak morning/evening zones.`);
      if (r.activeDays < 6) actionPlan.push(`Raise weekly attendance from ${r.activeDays}d to 6+ active days.`);
      if (r.isUnlisted) actionPlan.push("Bind Yango bike plate assignment & collect KYC docs.");
      if (r.missingPapersList.length) actionPlan.push(`Collect missing papers: ${r.missingPapersList.join(", ")}.`);
      if (r.findingsWaiting > 0) actionPlan.push(`Review ${r.findingsWaiting} pending serious finding(s).`);
      if (!actionPlan.length) actionPlan.push("Maintain consistency and push for higher ride-volume bonus tiers.");
    }

    return { strengths, upgradeSummary, actionPlan, nextTarget, nextTierName, gapNpr, extraRidesPerDay, extraHoursPerDay };
  }

  function buildFollowUpBriefText(r, diag, compareRider, compareSnap) {
    const lines = [
      `Rider Follow-Up: ${r.rider} (${r.phone})`,
      `Period: ${state.metadata.period} | Bike: ${r.bikeDisplay}`,
      `Cash Tier: ${r.cashTierObj.label} (#${r.cashTierRank}/${r.cashTierCount} in tier · #${r.rankDailyCash}/${state.allRiders.length} overall)`,
      `Performance: ${fmtNPR(r.avgDailyCash, 0)}/day (${fmtNPR(r.cash)} total across ${r.activeDays}d, ${r.rides} rides, ${r.onlineHours}h, ${fmtNPR(r.cashPerHour, 0)}/hr)`
    ];
    if (compareRider && compareSnap) {
      const diff = r.avgDailyCash - compareRider.avgDailyCash;
      lines.push(`Vs ${compareSnap.label} (${compareSnap.metadata.period}): ${diff >= 0 ? "+" : ""}${fmtNPR(diff, 0)}/day (${compareRider.cashTierLabel} -> ${r.cashTierLabel})`);
    }
    lines.push(`Target Upgrade: ${diag.upgradeSummary.join(" ")}`);
    lines.push(`Action Focus: ${diag.actionPlan.join(" ")}`);
    return lines.join("\n");
  }

  function renderTrendLineSVG(r, metricKey) {
    const snaps = [...state.snapshots].sort((a, b) => {
      const ka = `${a.metadata.endDate || ""}_${String(a.metadata.windowDays).padStart(2, "0")}`;
      const kb = `${b.metadata.endDate || ""}_${String(b.metadata.windowDays).padStart(2, "0")}`;
      return ka.localeCompare(kb);
    });

    const metricCfg = {
      avgDailyCash: { label: "Cash Collection (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 },
      avgRidesPerDay: { label: "Avg Rides / Active Day", fmt: v => fmtNum(v, 1), decimals: 1 },
      avgDailyOnlineHours: { label: "Avg Daily Online Hours", fmt: v => fmtNum(v, 1) + "h", decimals: 1 },
      cashPerHour: { label: "Hourly Yield (NPR/hr)", fmt: v => fmtNPR(v, 0) + "/hr", decimals: 0 },
      avgFare: { label: "Average Fare (NPR)", fmt: v => fmtNPR(v, 1), decimals: 1 }
    }[metricKey] || { label: "Cash Collection (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 };

    const points = snaps.map(snap => {
      const match = findRiderInSnapshot(snap, r);
      const fleetVal = metricKey === "cashPerHour"
        ? snap.summary.fleetCashPerHour
        : metricKey === "avgFare"
          ? snap.summary.fleetAvgFare
          : (snap.summary.activeMeans[metricKey] ?? 0);
      return {
        snap,
        match,
        riderVal: match ? (match[metricKey] ?? 0) : null,
        fleetVal
      };
    });

    const validRiderVals = points.map(p => p.riderVal).filter(v => v !== null);
    if (!points.length || !validRiderVals.length) {
      return `<p class="muted-note">No historical points available for this rider.</p>`;
    }

    const width = 880, height = 275;
    const padL = 68, padR = 92, padT = 26, padB = 46;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const allVals = [...validRiderVals, ...points.map(p => p.fleetVal)];
    if (metricKey === "avgDailyCash") allVals.push(2800);
    const maxY = Math.max(...allVals, 10) * 1.1;
    const minY = 0;

    const xPos = idx => points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
    const yPos = v => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    // Shaded Tier Bands when viewing Avg Daily Cash
    if (metricKey === "avgDailyCash") {
      const bands = [
        { min: 2600, max: maxY, color: "rgba(5, 150, 105, 0.07)", label: "Best 2,600+", stroke: "#059669" },
        { min: 2100, max: Math.min(2600, maxY), color: "rgba(37, 99, 235, 0.05)", label: "Good 2,100+", stroke: "#2563eb" },
        { min: 1800, max: Math.min(2100, maxY), color: "rgba(217, 119, 6, 0.07)", label: "Push 1,800+", stroke: "#d97706" },
        { min: 0, max: Math.min(1800, maxY), color: "rgba(220, 38, 38, 0.05)", label: "Critical <1,800", stroke: "#dc2626" }
      ];
      bands.forEach(b => {
        if (b.max <= b.min) return;
        const yTop = yPos(b.max);
        const yBot = yPos(b.min);
        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("x", padL); rect.setAttribute("y", yTop);
        rect.setAttribute("width", plotW); rect.setAttribute("height", Math.max(1, yBot - yTop));
        rect.setAttribute("fill", b.color);
        svg.appendChild(rect);

        if (b.min > 0 && b.min < maxY) {
          const thrY = yPos(b.min);
          const line = document.createElementNS(svgNS, "line");
          line.setAttribute("x1", padL); line.setAttribute("x2", padL + plotW);
          line.setAttribute("y1", thrY); line.setAttribute("y2", thrY);
          line.setAttribute("stroke", b.stroke);
          line.setAttribute("stroke-opacity", "0.45");
          line.setAttribute("stroke-dasharray", "4,4");
          svg.appendChild(line);
        }

        const blbl = document.createElementNS(svgNS, "text");
        blbl.setAttribute("x", padL + plotW + 6);
        blbl.setAttribute("y", (yTop + yBot) / 2 + 3);
        blbl.setAttribute("font-size", "10");
        blbl.setAttribute("font-weight", "700");
        blbl.setAttribute("fill", b.stroke);
        blbl.textContent = b.label;
        svg.appendChild(blbl);
      });
    }

    // Y Grid
    for (let i = 0; i <= 4; i++) {
      const val = (maxY / 4) * i;
      const y = yPos(val);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", padL); gl.setAttribute("x2", padL + plotW);
      gl.setAttribute("y1", y); gl.setAttribute("y2", y);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);

      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", padL - 8); tl.setAttribute("y", y + 4);
      tl.setAttribute("text-anchor", "end"); tl.setAttribute("font-size", "10.5"); tl.setAttribute("fill", "#64748b");
      tl.textContent = fmtNum(val, metricCfg.decimals > 0 ? 1 : 0);
      svg.appendChild(tl);
    }

    // Fleet Avg dashed line
    const fleetPtsStr = points.map((p, i) => `${xPos(i).toFixed(1)},${yPos(p.fleetVal).toFixed(1)}`).join(" ");
    const fleetLine = document.createElementNS(svgNS, "polyline");
    fleetLine.setAttribute("points", fleetPtsStr);
    fleetLine.setAttribute("fill", "none");
    fleetLine.setAttribute("stroke", "#64748b");
    fleetLine.setAttribute("stroke-width", "1.8");
    fleetLine.setAttribute("stroke-dasharray", "5,4");
    svg.appendChild(fleetLine);

    // Rider solid line segments (skip missing points cleanly)
    const riderPts = points
      .map((p, i) => ({ ...p, i, x: xPos(i), y: p.riderVal !== null ? yPos(p.riderVal) : null }))
      .filter(p => p.y !== null);

    if (riderPts.length >= 2) {
      const poly = document.createElementNS(svgNS, "polyline");
      poly.setAttribute("points", riderPts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "));
      poly.setAttribute("fill", "none");
      poly.setAttribute("stroke", "#0f172a");
      poly.setAttribute("stroke-width", "2.6");
      svg.appendChild(poly);
    }

    // X labels & point markers
    points.forEach((p, i) => {
      const x = xPos(i);
      const isPrimary = p.snap.id === state.primarySnapshotId;
      const isComp = p.snap.id === state.compareSnapshotId;

      const xLbl = document.createElementNS(svgNS, "text");
      xLbl.setAttribute("x", x); xLbl.setAttribute("y", height - 22);
      xLbl.setAttribute("text-anchor", "middle"); xLbl.setAttribute("font-size", "10.5");
      xLbl.setAttribute("font-weight", isPrimary ? "800" : "600");
      xLbl.setAttribute("fill", isPrimary ? "#0f172a" : isComp ? "#2563eb" : "#475569");
      xLbl.textContent = p.snap.shortLabel;
      svg.appendChild(xLbl);

      const subLbl = document.createElementNS(svgNS, "text");
      subLbl.setAttribute("x", x); subLbl.setAttribute("y", height - 8);
      subLbl.setAttribute("text-anchor", "middle"); subLbl.setAttribute("font-size", "9.5"); subLbl.setAttribute("fill", "#64748b");
      subLbl.textContent = isPrimary ? "Current" : isComp ? "Compare" : p.snap.metadata.period.slice(5);
      svg.appendChild(subLbl);

      if (p.riderVal !== null) {
        const y = yPos(p.riderVal);
        const fy = yPos(p.fleetVal);
        const dotColor = metricKey === "avgDailyCash" ? getCashTier(p.riderVal).color : "#059669";

        const fDot = document.createElementNS(svgNS, "circle");
        fDot.setAttribute("cx", x); fDot.setAttribute("cy", fy); fDot.setAttribute("r", 3);
        fDot.setAttribute("fill", "#64748b");
        svg.appendChild(fDot);

        const g = document.createElementNS(svgNS, "g");
        g.setAttribute("class", "svg-interactive");
        g.addEventListener("click", () => {
          if (p.snap.id !== state.primarySnapshotId) {
            state.compareSnapshotId = p.snap.id;
            renderRiderScorecard();
          }
        });

        if (isPrimary) {
          const halo = document.createElementNS(svgNS, "circle");
          halo.setAttribute("cx", x); halo.setAttribute("cy", y); halo.setAttribute("r", 9);
          halo.setAttribute("fill", dotColor); halo.setAttribute("fill-opacity", "0.22");
          g.appendChild(halo);
        }

        const c = document.createElementNS(svgNS, "circle");
        c.setAttribute("cx", x); c.setAttribute("cy", y); c.setAttribute("r", isPrimary ? 5.5 : 4.5);
        c.setAttribute("fill", dotColor); c.setAttribute("stroke", "#fff"); c.setAttribute("stroke-width", "1.8");
        g.appendChild(c);

        const labelText = metricKey === "avgDailyCash" ? fmtNum(p.riderVal, 0) : metricCfg.fmt(p.riderVal);
        const fleetNearAbove = fy <= y && Math.abs(fy - (y - 12)) < 16;
        const placeBelow = fleetNearAbove && (y + 22 < padT + plotH);
        const lblY = placeBelow ? (y + 18) : Math.max(16, y - 11);
        const pillW = Math.max(32, labelText.length * 6.4 + 10);

        const lblBg = document.createElementNS(svgNS, "rect");
        lblBg.setAttribute("x", x - pillW / 2);
        lblBg.setAttribute("y", lblY - 11);
        lblBg.setAttribute("width", pillW);
        lblBg.setAttribute("height", 15);
        lblBg.setAttribute("rx", 4);
        lblBg.setAttribute("fill", "rgba(255,255,255,0.92)");
        lblBg.setAttribute("stroke", "#e2e8f0");
        lblBg.setAttribute("stroke-width", "0.8");
        g.appendChild(lblBg);

        const valLbl = document.createElementNS(svgNS, "text");
        valLbl.setAttribute("x", x); valLbl.setAttribute("y", lblY);
        valLbl.setAttribute("text-anchor", "middle"); valLbl.setAttribute("font-size", "10.5"); valLbl.setAttribute("font-weight", "800");
        valLbl.setAttribute("fill", "#0f172a");
        valLbl.textContent = labelText;
        g.appendChild(valLbl);

        bindTooltip(g, () => `
          <div class="tt-title">${escHtml(p.snap.label)} (${escHtml(p.snap.metadata.period)})</div>
          <div class="tt-sub">${p.match.activeDays}/${p.match.windowDays} active days · ${p.match.rides} rides</div>
          <div class="tt-row"><span>${escHtml(metricCfg.label)}:</span><strong>${escHtml(metricCfg.fmt(p.riderVal))}</strong></div>
          <div class="tt-row"><span>Fleet Active Avg:</span><strong>${escHtml(metricCfg.fmt(p.fleetVal))}</strong></div>
          <div class="tt-row"><span>Cash Tier:</span><strong>${escHtml(p.match.cashTierObj.label)}</strong></div>
          ${p.snap.id !== state.primarySnapshotId ? `<div style="margin-top:4px;color:#6ee7b7;font-size:11px">Click point to compare against this period →</div>` : ""}
        `);

        svg.appendChild(g);
      }
    });

    // Top-left mini legend
    svg.innerHTML += `
      <line x1="${padL}" y1="12" x2="${padL + 18}" y2="12" stroke="#0f172a" stroke-width="2.5"></line>
      <text x="${padL + 23}" y="15" font-size="10.5" font-weight="700" fill="#0f172a">${escHtml(r.rider)}</text>
      <line x1="${padL + 165}" y1="12" x2="${padL + 183}" y2="12" stroke="#64748b" stroke-width="1.8" stroke-dasharray="5,4"></line>
      <text x="${padL + 188}" y="15" font-size="10.5" font-weight="600" fill="#64748b">Fleet Active Avg</text>
    `;

    return svg.outerHTML;
  }

  const WA_SECTIONS = [
    { id: "below1800", label: "1. Below 1,800 (Bottom Performers)", match: r => r.avgDailyCash < 1800 },
    { id: "1800_2099", label: "2. 1,800–2,099", match: r => r.avgDailyCash >= 1800 && r.avgDailyCash < 2100 },
    { id: "2100_2599", label: "3. 2,100–2,599", match: r => r.avgDailyCash >= 2100 && r.avgDailyCash < 2600 },
    { id: "above2600", label: "4. > 2,600", match: r => r.avgDailyCash >= 2600 }
  ];

  function isWaCoachingSection(sectionId) {
    return sectionId === "below1800" || sectionId === "1800_2099";
  }

  function getWaSectionShortLabel(sectionId) {
    if (sectionId === "below1800") return "Below 1,800";
    if (sectionId === "1800_2099") return "1,800–2,099";
    if (sectionId === "2100_2599") return "2,100–2,599";
    if (sectionId === "above2600") return "> 2,600";
    return "";
  }

  function buildWaSentDatesMap(rec) {
    const map = {};
    if (!rec || typeof rec !== "object") return map;
    if (rec.dates && typeof rec.dates === "object") {
      Object.entries(rec.dates).forEach(([dk, ev]) => {
        if (!ev || typeof ev !== "object") return;
        const dKey = (ev.date && String(ev.date).trim()) || dk;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey)) return;
        map[dKey] = {
          date: dKey,
          at: ev.at || rec.at || "",
          section: ev.section || ""
        };
      });
      return map;
    }
    const fallbackDate = rec.date ? String(rec.date).trim() : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)) {
      map[fallbackDate] = {
        date: fallbackDate,
        at: rec.at || "",
        section: rec.section || ""
      };
    }
    return map;
  }

  function normalizeWaSentRecord(rec, fallbackKey = "") {
    if (!rec || typeof rec !== "object") return null;
    const dates = buildWaSentDatesMap(rec);
    const list = Object.values(dates).sort((a, b) => a.date.localeCompare(b.date));
    if (!list.length) return null;
    const latest = list[list.length - 1];
    return {
      key: rec.key || fallbackKey || "",
      phoneKey: rec.phoneKey || "",
      nameKey: rec.nameKey || "",
      rider: rec.rider || "",
      date: latest.date,
      at: latest.at || rec.at || "",
      dates
    };
  }

  function loadWaSentLog() {
    try {
      const raw = localStorage.getItem(WA_SENT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const normalized = {};
          Object.entries(parsed).forEach(([k, rec]) => {
            const norm = normalizeWaSentRecord(rec, k);
            if (norm) normalized[k] = norm;
          });
          state.waOutreach.sentLog = normalized;
        }
      }
    } catch {
      // Ignore storage error
    }
  }

  function saveWaSentLog() {
    try {
      localStorage.setItem(WA_SENT_STORAGE_KEY, JSON.stringify(state.waOutreach.sentLog));
    } catch {
      // Ignore storage error
    }
    if (state.hasWaSentApi && window.location.protocol.startsWith("http")) {
      fetch("/api/wa-sent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentLog: state.waOutreach.sentLog })
      }).catch(() => {});
    }
  }

  async function syncWaSentWithServer() {
    if (!window.location.protocol.startsWith("http")) return;
    try {
      const hResp = await fetch("/api/health", { cache: "no-store" });
      if (!hResp.ok) return;
      const health = await hResp.json();
      state.hasWaSentApi = Boolean(health?.hasWaSentApi);
      if (!state.hasWaSentApi) return;

      const resp = await fetch("/api/wa-sent", { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      const srv = data?.sentLog;
      if (srv && typeof srv === "object") {
        const merged = {};
        let changedServer = false;
        Object.entries(srv).forEach(([k, rec]) => {
          const norm = normalizeWaSentRecord(rec, k);
          if (norm) merged[k] = norm;
        });
        Object.entries(state.waOutreach.sentLog).forEach(([k, locRec]) => {
          const locNorm = normalizeWaSentRecord(locRec, k);
          if (!locNorm) return;
          const srvNorm = merged[k];
          if (!srvNorm) {
            merged[k] = locNorm;
            changedServer = true;
          } else {
            const combinedDates = { ...srvNorm.dates };
            Object.entries(locNorm.dates).forEach(([dKey, locEv]) => {
              const sEv = combinedDates[dKey];
              if (!sEv || (locEv.at || "") > (sEv.at || "")) {
                combinedDates[dKey] = locEv;
                changedServer = true;
              }
            });
            merged[k] = normalizeWaSentRecord({
              ...srvNorm,
              ...locNorm,
              dates: combinedDates
            }, k);
          }
        });
        state.waOutreach.sentLog = merged;
        try {
          localStorage.setItem(WA_SENT_STORAGE_KEY, JSON.stringify(merged));
        } catch {
          // Ignore storage error
        }
        if (changedServer) {
          saveWaSentLog();
        }
      }
    } catch {
      // Older server instance fallback: localStorage continues seamlessly
    }
  }

  function getRiderWaKey(r) {
    return r ? (r.phoneKey || r.nameKey || r.id) : "";
  }

  function findWaSentRecord(r) {
    if (!r) return null;
    const log = state.waOutreach.sentLog;
    if (r.phoneKey && log[r.phoneKey]) return { key: r.phoneKey, rec: log[r.phoneKey] };
    if (r.nameKey && log[r.nameKey]) return { key: r.nameKey, rec: log[r.nameKey] };
    const idKey = getRiderWaKey(r);
    if (idKey && log[idKey]) return { key: idKey, rec: log[idKey] };
    const entry = Object.entries(log).find(([, rec]) => rec && rec.nameKey && r.nameKey && rec.nameKey === r.nameKey);
    return entry ? { key: entry[0], rec: entry[1] } : null;
  }

  function getRiderWaSentHistory(r) {
    const found = findWaSentRecord(r);
    if (!found) return [];
    const dates = buildWaSentDatesMap(found.rec);
    return Object.values(dates).sort((a, b) => a.date.localeCompare(b.date));
  }

  function getRiderWaSentInfo(r) {
    const datesList = getRiderWaSentHistory(r);
    const latest = datesList.length ? datesList[datesList.length - 1] : null;
    const todayIso = getLocalTodayIso();
    return {
      count: datesList.length,
      latestDate: latest?.date || "",
      latestAt: latest?.at || "",
      datesList,
      sentToday: Boolean(datesList.some(ev => ev.date === todayIso))
    };
  }

  function markWaSent(r, dateIso = null, sectionId = null) {
    const k = getRiderWaKey(r);
    if (!k) return;
    const found = findWaSentRecord(r);
    const trimmedDate = dateIso ? String(dateIso).trim() : "";
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmedDate) ? trimmedDate : getLocalTodayIso();
    const nowIso = new Date().toISOString();
    const prevDates = found ? buildWaSentDatesMap(found.rec) : {};
    prevDates[targetDate] = {
      date: targetDate,
      at: nowIso,
      section: sectionId || getWhatsAppSectionForValue(r.avgDailyCash)
    };
    if (found && found.key !== k) delete state.waOutreach.sentLog[found.key];
    state.waOutreach.sentLog[k] = normalizeWaSentRecord({
      key: k,
      phoneKey: r.phoneKey || found?.rec?.phoneKey || "",
      nameKey: r.nameKey || found?.rec?.nameKey || "",
      rider: r.rider || found?.rec?.rider || "",
      dates: prevDates
    }, k);
    saveWaSentLog();
  }

  function removeWaSentDate(r, dateIso) {
    const found = findWaSentRecord(r);
    if (!found || !dateIso) return;
    const dates = buildWaSentDatesMap(found.rec);
    delete dates[dateIso];
    const norm = normalizeWaSentRecord({
      key: found.rec.key || found.key,
      phoneKey: found.rec.phoneKey || "",
      nameKey: found.rec.nameKey || "",
      rider: found.rec.rider || "",
      dates
    }, found.key);
    if (!norm) {
      delete state.waOutreach.sentLog[found.key];
    } else {
      state.waOutreach.sentLog[found.key] = norm;
    }
    saveWaSentLog();
  }

  function clearTodayWaSent() {
    const todayIso = getLocalTodayIso();
    const nextLog = {};
    Object.entries(state.waOutreach.sentLog).forEach(([k, rec]) => {
      const dates = buildWaSentDatesMap(rec);
      delete dates[todayIso];
      const norm = normalizeWaSentRecord({
        key: rec?.key || k,
        phoneKey: rec?.phoneKey || "",
        nameKey: rec?.nameKey || "",
        rider: rec?.rider || "",
        dates
      }, k);
      if (norm) nextLog[k] = norm;
    });
    state.waOutreach.sentLog = nextLog;
    saveWaSentLog();
  }

  function refreshAfterWaSentChange(affectedRiderId = null) {
    populateRiderSelector(false);
    if (!affectedRiderId || affectedRiderId === state.selectedRiderId) {
      renderRiderScorecard();
    } else {
      renderWhatsAppOutreach();
    }
  }

  function loadSavedWaPhones() {
    try {
      const raw = localStorage.getItem(WA_PHONES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") state.waPhones = parsed;
      }
    } catch {
      // Ignore storage error
    }
  }

  function saveWaPhonesToStorage() {
    try {
      localStorage.setItem(WA_PHONES_STORAGE_KEY, JSON.stringify(state.waPhones));
    } catch {
      // Ignore storage error
    }
    if (state.hasPhonesApi && window.location.protocol.startsWith("http")) {
      fetch("/api/phones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phones: state.waPhones })
      }).catch(() => {});
    }
  }

  async function syncWaPhonesWithServer() {
    if (!window.location.protocol.startsWith("http")) return;
    try {
      const hResp = await fetch("/api/health", { cache: "no-store" });
      if (!hResp.ok) return;
      const health = await hResp.json();
      state.hasPhonesApi = Boolean(health?.hasPhonesApi);
      if (!state.hasPhonesApi) return;

      const resp = await fetch("/api/phones", { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      const srv = data?.phones;
      if (srv && typeof srv === "object") {
        const merged = { ...srv };
        let changedServer = false;
        Object.entries(state.waPhones).forEach(([k, loc]) => {
          const sRec = merged[k];
          if (!sRec || (loc.updatedAt || "") > (sRec.updatedAt || "")) {
            merged[k] = loc;
            changedServer = true;
          }
        });
        state.waPhones = merged;
        localStorage.setItem(WA_PHONES_STORAGE_KEY, JSON.stringify(merged));
        if (changedServer || Object.keys(merged).length > Object.keys(srv).length) {
          saveWaPhonesToStorage();
        }
      }
    } catch {
      // Older server instance fallback: localStorage continues seamlessly
    }
  }

  function findSavedWaPhoneRecord(r) {
    if (!r) return null;
    if (r.phoneKey && state.waPhones[r.phoneKey]) return state.waPhones[r.phoneKey];
    const byName = Object.values(state.waPhones).find(rec => rec.nameKey && rec.nameKey === r.nameKey);
    return byName || null;
  }

  function getEffectiveWhatsAppPhone(r) {
    const rec = findSavedWaPhoneRecord(r);
    if (rec?.waPhone && formatWhatsAppDigits(rec.waPhone)) return rec.waPhone;
    return r?.phone || "";
  }

  function isCustomWaPhone(r) {
    const rec = findSavedWaPhoneRecord(r);
    return Boolean(rec?.waPhone && formatWhatsAppDigits(rec.waPhone));
  }

  function setCustomWaPhone(riderObj, rawPhone) {
    if (!riderObj) return false;
    const trimmed = String(rawPhone || "").trim();
    const key = riderObj.phoneKey || riderObj.nameKey;
    const prev = findSavedWaPhoneRecord(riderObj);
    if (!trimmed) {
      return clearCustomWaPhone(riderObj);
    }
    const digits = formatWhatsAppDigits(trimmed);
    if (digits.length < 7) return false;

    if (prev?.key && prev.key !== key) delete state.waPhones[prev.key];
    state.waPhones[key] = {
      key,
      phoneKey: riderObj.phoneKey,
      nameKey: riderObj.nameKey,
      rider: riderObj.rider,
      csvPhone: riderObj.phone || "",
      waPhone: trimmed,
      updatedAt: new Date().toISOString()
    };
    saveWaPhonesToStorage();
    const curScopeRiders = getRiderScorecardScope().riders;
    const curActive = findRiderInList(curScopeRiders, state.selectedRiderId);
    if (curActive) updateActiveRiderWhatsAppButton(curActive);
    renderWhatsAppOutreach();
    return true;
  }

  function clearCustomWaPhone(riderObj) {
    if (!riderObj) return false;
    const key = riderObj.phoneKey || riderObj.nameKey;
    const prev = findSavedWaPhoneRecord(riderObj);
    delete state.waPhones[key];
    if (prev?.key) delete state.waPhones[prev.key];
    saveWaPhonesToStorage();
    const curScopeRiders = getRiderScorecardScope().riders;
    const curActive = findRiderInList(curScopeRiders, state.selectedRiderId);
    if (curActive) updateActiveRiderWhatsAppButton(curActive);
    renderWhatsAppOutreach();
    return true;
  }

  function formatWhatsAppDigits(rawPhone) {
    const digits = String(rawPhone || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("977") && digits.length >= 13) return digits;
    if (digits.length === 10 && digits.startsWith("9")) return `977${digits}`;
    if (digits.length === 11 && digits.startsWith("09")) return `977${digits.slice(1)}`;
    return digits;
  }

  function formatDisplayPhone(rawPhone) {
    const digits = formatWhatsAppDigits(rawPhone);
    if (digits.startsWith("977") && digits.length === 13) return digits.slice(3);
    return String(rawPhone || "").trim() || "No Phone";
  }

  function formatShortDateName(iso) {
    if (!iso) return "";
    const parts = iso.split("-");
    const mos = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${mos[Number(parts[1])] || parts[1]} ${Number(parts[2])}`;
  }

  function getLastNDailyCashBreakdown(riderObj, daysCount = null) {
    const nDays = Math.max(1, Number(daysCount || state.riderAvgDays || 4));
    let dailySnaps = getDailySnapshots();
    const activePrimary = getPrimarySnapshot();
    const capDate = (state.customDate.active && state.customDate.to)
      ? state.customDate.to
      : (activePrimary?.isDaily && state.primarySnapshotId !== DAILY_ARCHIVE_ID ? activePrimary.metadata.endDate : "");
    if (capDate) {
      const scoped = dailySnaps.filter(s => s.metadata.startDate <= capDate);
      if (scoped.length) dailySnaps = scoped;
    }
    const lastNAsc = dailySnaps.slice(-nDays);
    const desc = [...lastNAsc].reverse();
    const entries = desc.map((snap, idx) => {
      const match = findRiderInSnapshot(snap, riderObj);
      const cashVal = match ? Math.round(match.cash) : 0;
      const dateIso = snap.metadata.startDate || "";
      const shortDate = formatShortDateName(dateIso);
      const lineLabel = idx === 0 ? "Hijo" : idx === 1 ? "Day Before Yesterday" : (shortDate || dateIso);
      return { idx, dateIso, shortDate, lineLabel, cash: cashVal, presentInCsv: Boolean(match) };
    });

    const yesterdayCash = entries.length ? entries[0].cash : Math.round(riderObj?.avgDailyCash || 0);
    const nonZeroEntries = entries.filter(e => e.cash > 0);
    const nDayAvg = entries.length
      ? (nonZeroEntries.length ? Math.round(sum(nonZeroEntries.map(e => e.cash)) / nonZeroEntries.length) : 0)
      : Math.round(riderObj?.avgDailyCash || 0);
    const windowRange = entries.length
      ? (entries.length === 1 ? entries[0].shortDate : `${entries[entries.length - 1].shortDate} – ${entries[0].shortDate}`)
      : (state.metadata.period || "Current Period");

    return { entries, nDays: entries.length || nDays, yesterdayCash, fourDayAvg: nDayAvg, nDayAvg, windowRange };
  }

  function buildDefaultWhatsAppMessage(riderObj, sectionId = "below1800") {
    if (!riderObj || !isWaCoachingSection(sectionId)) return "";
    const targetDays = Math.max(1, Number(state.riderAvgDays || 4));
    const { entries, yesterdayCash, nDayAvg } = getLastNDailyCashBreakdown(riderObj, targetDays);
    const slotsCount = entries.length ? entries.length : targetDays;
    const breakdownLines = Array.from({ length: slotsCount }, (_, idx) => {
      const ent = entries[idx];
      if (ent) return `- ${ent.lineLabel}: NPR ${fmtNum(ent.cash, 0)}`;
      const fbLabel = idx === 0 ? "Hijo" : idx === 1 ? "Day Before Yesterday" : `Day -${idx}`;
      return `- ${fbLabel}: NPR 0`;
    }).join("\n");
    const daySpanPhrase = slotsCount === 1
      ? `Aaja / latest 1 din ko tapai ko cash collection:`
      : `Sathai, pachhillo ${slotsCount} din ko tapai ko cash collection:`;
    const avgSentence = slotsCount === 1
      ? `Yasari tapai ko average cash collection NPR ${fmtNum(nDayAvg, 0)} matra huncha. Kripaya yeslai ali improve garna focus garnuhola hai.`
      : `Yasari pachhillo ${slotsCount} din ko average cash collection NPR ${fmtNum(nDayAvg, 0)} matra huncha. Kripaya yeslai ali improve garna focus garnuhola hai.`;

    return [
      `Hello ${riderObj.rider} ji,`,
      ``,
      `Hijo tapai ko cash collection NPR ${fmtNum(yesterdayCash, 0)} matra bhayeko dekhincha. Kehi karan le cash collection kam bhayeko ho?`,
      ``,
      daySpanPhrase,
      breakdownLines,
      ``,
      avgSentence,
      ``,
      `Euta sano calculation hernus:`,
      ``,
      `- NPR 1,800 cash collection garda tapai ko tyo din ko salary NPR 769 huncha.`,
      `- Tara NPR 2,100 cash collection garda tapai ko tyo din ko salary NPR 1,038 huncha.`,
      ``,
      `Arthat, cash collection NPR 300 matra badhauda tapai ko salary NPR 269 le badhna sakcha. Tesaile minimum NPR 2,100 daily cash collection pura garna sakdo prayas garnuhola.`,
      ``,
      `Yadi kunai samasya wa garo paristhiti le garda target pura garna sakirakhnu bhayeko chaina bhane malai WhatsApp garnu hola. Hami kura garera samadhan khojne chhau.`,
      ``,
      `Dhanyabad,`,
      `Sulav`
    ].join("\n");
  }

  function getWhatsAppMessageForRider(riderObj, sectionId) {
    if (!riderObj) return "";
    const draftKey = `${sectionId}::${getRiderWaKey(riderObj)}`;
    if (Object.prototype.hasOwnProperty.call(state.waOutreach.drafts, draftKey)) {
      return state.waOutreach.drafts[draftKey];
    }
    return buildDefaultWhatsAppMessage(riderObj, sectionId);
  }

  function buildWhatsAppUrl(rawPhone, messageText) {
    const digits = formatWhatsAppDigits(rawPhone);
    if (!digits) return "";
    const msg = String(messageText || "").trim();
    return msg ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : `https://wa.me/${digits}`;
  }

  function getWhatsAppSectionForValue(avgCash) {
    const v = Number(avgCash) || 0;
    if (v < 1800) return "below1800";
    if (v < 2100) return "1800_2099";
    if (v < 2600) return "2100_2599";
    return "above2600";
  }

  function updateActiveRiderWhatsAppButton(riderObj) {
    const btn = document.getElementById("btn-wa-active-rider");
    if (!btn) return;
    const effectivePhone = getEffectiveWhatsAppPhone(riderObj);
    if (!riderObj || !formatWhatsAppDigits(effectivePhone)) {
      btn.setAttribute("href", "#");
      btn.classList.add("is-disabled");
      btn.title = "No valid phone number available for this rider";
      return;
    }
    const secId = getWhatsAppSectionForValue(riderObj.avgDailyCash);
    const msg = getWhatsAppMessageForRider(riderObj, secId);
    const sentInfo = getRiderWaSentInfo(riderObj);
    const sentSuffix = sentInfo.count ? ` · Sent: ${sentInfo.datesList.map(ev => ev.date).join(", ")}` : "";
    btn.setAttribute("href", buildWhatsAppUrl(effectivePhone, msg));
    btn.classList.remove("is-disabled");
    btn.title = `Open WhatsApp Click-to-Chat for ${riderObj.rider} (${effectivePhone}${isCustomWaPhone(riderObj) ? " · Custom WA" : ""}${sentSuffix})`;
  }

  function getWhatsAppSectionRiders(sectionId) {
    const cfg = WA_SECTIONS.find(s => s.id === sectionId) || WA_SECTIONS[0];
    let pool = getRiderScorecardScope().riders.filter(cfg.match);
    if (state.waOutreach.excludeInactive) {
      pool = pool.filter(r => r.workStatus === "working");
    }
    if (state.waOutreach.hideZero) {
      pool = pool.filter(r => r.avgDailyCash > 0);
    }
    pool.sort((a, b) => {
      const aPos = a.avgDailyCash > 0 ? 0 : 1;
      const bPos = b.avgDailyCash > 0 ? 0 : 1;
      if (aPos !== bPos) return aPos - bPos;
      return a.avgDailyCash - b.avgDailyCash || b.activeDays - a.activeDays || a.rider.localeCompare(b.rider);
    });
    return pool;
  }

  function renderWhatsAppOutreach() {
    const panel = document.getElementById("whatsapp-outreach-panel");
    const tabsEl = document.getElementById("wa-section-tabs");
    const bodyEl = document.getElementById("wa-outreach-body");
    const listEl = document.getElementById("wa-rider-list");
    const compEl = document.getElementById("wa-composer-box");
    const toggleBtn = document.getElementById("btn-toggle-wa-panel");
    const phoneToggleBtn = document.getElementById("btn-toggle-wa-phone-editor");
    const clearSentBtn = document.getElementById("btn-clear-wa-sent");
    const subEl = document.getElementById("wa-panel-sub");
    if (!panel || !tabsEl || !listEl || !compEl) return;

    if (bodyEl) bodyEl.classList.toggle("hidden", state.waOutreach.collapsed);
    if (toggleBtn) toggleBtn.textContent = state.waOutreach.collapsed ? "Expand" : "Collapse";
    if (phoneToggleBtn) {
      phoneToggleBtn.textContent = state.waOutreach.phoneEditorOpen ? "Hide Custom Numbers" : "Custom Numbers";
      phoneToggleBtn.classList.toggle("btn-custom-active", state.waOutreach.phoneEditorOpen);
    }

    const todayIso = getLocalTodayIso();
    const hasSentToday = Object.values(state.waOutreach.sentLog).some(rec => Boolean(buildWaSentDatesMap(rec)[todayIso]));
    if (clearSentBtn) clearSentBtn.classList.toggle("hidden", !hasSentToday);

    const waTargetDays = Math.max(1, Number(state.riderAvgDays || 4));
    let dailySnaps = getDailySnapshots();
    const activePrimary = getPrimarySnapshot();
    const waCapDate = (state.customDate.active && state.customDate.to)
      ? state.customDate.to
      : (activePrimary?.isDaily && state.primarySnapshotId !== DAILY_ARCHIVE_ID ? activePrimary.metadata.endDate : "");
    if (waCapDate) {
      const capped = dailySnaps.filter(s => s.metadata.startDate && s.metadata.startDate <= waCapDate);
      if (capped.length) dailySnaps = capped;
    }
    const lastN = dailySnaps.slice(-waTargetDays);
    const spanTxt = lastN.length
      ? (lastN.length === 1
          ? `${formatShortDateName(lastN[0].metadata.startDate)} (1d)`
          : `${formatShortDateName(lastN[0].metadata.startDate)} – ${formatShortDateName(lastN[lastN.length - 1].metadata.startDate)} (${lastN.length}d)`)
      : state.metadata.period;
    if (subEl) {
      subEl.textContent = `Lowest positive earners sorted first (NPR 0 at bottom) · ${lastN.length || waTargetDays}-day cash window: ${spanTxt}`;
    }

    tabsEl.innerHTML = WA_SECTIONS.map(sec => {
      const cnt = getWhatsAppSectionRiders(sec.id).length;
      const active = state.waOutreach.section === sec.id;
      return `<button class="chip ${active ? "active" : ""}" data-wa-sec="${escHtml(sec.id)}" type="button">${escHtml(sec.label)} (${cnt})</button>`;
    }).join("");

    tabsEl.querySelectorAll("[data-wa-sec]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.waOutreach.section = btn.dataset.waSec;
        state.waOutreach.previewRiderId = null;
        renderWhatsAppOutreach();
      });
    });

    if (state.waOutreach.collapsed) return;

    const riders = getWhatsAppSectionRiders(state.waOutreach.section);
    if (!riders.length) {
      listEl.innerHTML = `<div style="padding:18px;color:#64748b;font-size:13px">No riders in this cash range with current filters.</div>`;
      compEl.innerHTML = `<div class="muted-note">Select another section above or adjust filters to compose a WhatsApp message.</div>`;
      return;
    }

    if (!state.waOutreach.previewRiderId || !riders.some(x => x.id === state.waOutreach.previewRiderId)) {
      state.waOutreach.previewRiderId = riders.some(x => x.id === state.selectedRiderId)
        ? state.selectedRiderId
        : riders[0].id;
    }

    const previewRider = riders.find(x => x.id === state.waOutreach.previewRiderId) || riders[0];
    const prevListScroll = listEl.scrollTop;
    let seenZeroBoundary = false;

    listEl.innerHTML = riders.map((item, idx) => {
      const isZeroBoundary = idx > 0 && item.avgDailyCash === 0 && !seenZeroBoundary;
      if (item.avgDailyCash === 0) seenZeroBoundary = true;

      const effectivePhone = getEffectiveWhatsAppPhone(item);
      const customPhoneUsed = isCustomWaPhone(item);
      const phoneDisp = formatDisplayPhone(effectivePhone);
      const csvPhoneDisp = formatDisplayPhone(item.phone);
      const waDigits = formatWhatsAppDigits(effectivePhone);
      const msg = getWhatsAppMessageForRider(item, state.waOutreach.section);
      const waUrl = buildWhatsAppUrl(effectivePhone, msg);
      const sentInfo = getRiderWaSentInfo(item);
      const sentDatesFull = sentInfo.datesList.map(ev => ev.date).join(", ");
      const b4d = isWaCoachingSection(state.waOutreach.section) ? getLastNDailyCashBreakdown(item, state.riderAvgDays || 4) : null;

      let statusBadge = "";
      if (item.workStatus !== "working") {
        statusBadge = `<span class="pill ${item.workStatusPillCls}">${escHtml(item.workStatusLabel)}</span>`;
      } else if (item.avgDailyCash < 1800) {
        statusBadge = `<span class="pill pill-bad">${item.hasAttention ? "Needs attention" : "Critical"}</span>`;
      } else if (item.avgDailyCash < 2100) {
        statusBadge = `<span class="pill pill-warn">Push Needed</span>`;
      } else if (item.avgDailyCash >= 2600) {
        statusBadge = `<span class="pill pill-ok">Best</span>`;
      } else {
        statusBadge = `<span class="pill pill-info">Good</span>`;
      }

      return `
        <div class="wa-rider-row ${item.id === previewRider.id ? "active" : ""} ${isZeroBoundary ? "is-zero-divider" : ""}" data-wa-row="${escHtml(item.id)}">
          <div class="wa-row-info">
            <div class="wa-row-name">
              <span>${escHtml(item.rider)}</span>
              ${customPhoneUsed ? `<span class="pill pill-info" style="padding:1px 6px;font-size:10px" title="CSV number: ${escHtml(csvPhoneDisp)}">Custom WA</span>` : ""}
              ${sentInfo.count
                ? `<span class="pill ${sentInfo.sentToday ? "pill-ok" : "pill-wa-past"}" style="padding:1px 6px;font-size:10px" title="WhatsApp message sent on: ${escHtml(sentDatesFull)}">Message Sent · ${escHtml(formatShortDateName(sentInfo.latestDate))}${sentInfo.sentToday ? " (Today)" : ""}${sentInfo.count > 1 ? ` (${sentInfo.count}d)` : ""}</span>`
                : ""}
            </div>
            <div class="wa-row-sub">
              ${escHtml(phoneDisp)}${customPhoneUsed && csvPhoneDisp !== phoneDisp ? ` <span style="color:#64748b">(CSV: ${escHtml(csvPhoneDisp)})</span>` : ""} · NPR ${fmtNum(item.avgDailyCash, 0)} average
              ${b4d ? ` · <span style="color:#64748b">Hijo: NPR ${fmtNum(b4d.yesterdayCash, 0)} · ${b4d.nDays}d avg: NPR ${fmtNum(b4d.nDayAvg, 0)}</span>` : ""}
            </div>
          </div>
          <div class="wa-row-actions">
            ${statusBadge}
            <a class="btn-wa-chat ${waDigits ? "" : "is-disabled"}"
               href="${escHtml(waUrl || "#")}"
               target="_blank"
               rel="noopener noreferrer"
               data-wa-chat-rider="${escHtml(item.id)}"
               title="${waDigits ? `Send WhatsApp message to ${escHtml(item.rider)} (${escHtml(phoneDisp)})` : "No phone number"}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
              <span>${waDigits ? "Chat" : "No Phone"}</span>
            </a>
          </div>
        </div>
      `;
    }).join("");

    // Composer / Preview panel for previewRider
    listEl.scrollTop = prevListScroll;
    const pMsg = getWhatsAppMessageForRider(previewRider, state.waOutreach.section);
    const pCustomRec = findSavedWaPhoneRecord(previewRider);
    const pHasCustom = isCustomWaPhone(previewRider);
    const pEffectivePhone = getEffectiveWhatsAppPhone(previewRider);
    const pPhone = formatDisplayPhone(pEffectivePhone);
    const pCsvPhone = formatDisplayPhone(previewRider.phone);
    const pUrl = buildWhatsAppUrl(pEffectivePhone, pMsg);
    const pDigits = formatWhatsAppDigits(pEffectivePhone);
    const pKey = getRiderWaKey(previewRider);
    const pSentInfo = getRiderWaSentInfo(previewRider);
    const draftKey = `${state.waOutreach.section}::${pKey}`;
    const isCustomEdited = Object.prototype.hasOwnProperty.call(state.waOutreach.drafts, draftKey);
    const noDraftSection = !isWaCoachingSection(state.waOutreach.section);

    compEl.innerHTML = `
      <div class="wa-comp-head">
        <div>
          <div style="font-size:13.5px;font-weight:800;color:#0f172a">
            Message Preview · ${escHtml(previewRider.rider)}
          </div>
          <div style="font-size:11.5px;color:#64748b;margin-top:2px">
            WhatsApp: <strong>+${escHtml(pDigits || "N/A")}</strong> (${escHtml(pPhone)})
            ${pHasCustom ? `<span class="pill pill-info" style="padding:1px 6px;font-size:10px;margin-left:4px">Custom WA</span>` : ""}
            · Avg: <strong>NPR ${fmtNum(previewRider.avgDailyCash, 0)}/d</strong>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button id="btn-composer-toggle-phone" class="btn btn-secondary btn-xs" type="button">
            ${state.waOutreach.phoneEditorOpen ? "Hide Number Entry" : "Edit Number"}
          </button>
          <button id="btn-wa-reset-draft" class="btn btn-ghost btn-xs ${!noDraftSection && isCustomEdited ? "" : "hidden"}" type="button">Reset Default Draft</button>
        </div>
      </div>

      <div class="wa-sent-bar">
        <div class="wa-sent-chips">
          ${pSentInfo.count
            ? `<strong>Message Sent:</strong> ${pSentInfo.datesList.map(ev => `
                <span class="wa-sent-chip" title="WhatsApp sent on ${escHtml(ev.date)}">
                  <span>${escHtml(formatShortDateName(ev.date))}${ev.date === todayIso ? " (Today)" : ""}</span>
                  <button class="wf-hist-del" type="button" data-del-comp-wa-date="${escHtml(ev.date)}" title="Remove sent mark for ${escHtml(ev.date)}">&times;</button>
                </span>
              `).join("")}`
            : `<span style="color:#64748b">No WhatsApp message marked as sent yet</span>`}
        </div>
        <div class="wa-sent-manual">
          <input id="wa-manual-sent-date" class="wf-input wa-sent-date-input" type="date" value="${escHtml(todayIso)}" title="Pick date WhatsApp message was sent" />
          <button id="btn-wa-mark-sent-date" class="btn btn-secondary btn-xs" type="button" title="Log WhatsApp message sent on selected date">Mark Sent</button>
        </div>
      </div>

      <div id="wa-phone-editor" class="wa-phone-editor ${state.waOutreach.phoneEditorOpen ? "" : "hidden"}">
        <div class="wa-pe-head">
          <span><strong>Custom WhatsApp Number</strong> · ${escHtml(previewRider.rider)}</span>
          <span class="wa-pe-sub">CSV: ${escHtml(pCsvPhone)} (preserved across future CSVs)</span>
        </div>
        <div class="wa-pe-controls">
          <input id="wa-custom-phone-input" class="wf-input" type="tel"
                 value="${escHtml(pCustomRec?.waPhone || "")}"
                 placeholder="Enter WhatsApp number (e.g. 98XXXXXXXX or +977...)" />
          <button id="btn-save-wa-phone" class="btn btn-primary btn-xs" type="button">Save Number</button>
          ${pHasCustom ? `<button id="btn-clear-wa-phone" class="btn btn-ghost btn-xs" type="button" style="color:#dc2626">Use CSV Number</button>` : ""}
        </div>
      </div>

      ${noDraftSection
        ? `<div class="pill pill-neutral" style="align-self:flex-start;font-size:11px">No default template set for this section yet — write a custom message below or click Chat to open directly.</div>`
        : ""}
      <textarea id="wa-message-textarea" class="wa-comp-textarea" placeholder="${noDraftSection ? "Optional custom WhatsApp message for this rider..." : "Customize coaching message..."}">${escHtml(pMsg)}</textarea>
      <div class="wa-comp-foot">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="btn-wa-copy-msg" class="btn btn-secondary btn-xs" type="button">Copy Message</button>
          <button id="btn-wa-open-scorecard" class="btn btn-ghost btn-xs" type="button">Open Full Scorecard</button>
        </div>
        <a id="btn-wa-send-preview"
           class="btn-wa-chat ${pDigits ? "" : "is-disabled"}"
           href="${escHtml(pUrl || "#")}"
           target="_blank"
           rel="noopener noreferrer">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
          <span>Send on WhatsApp</span>
        </a>
      </div>
    `;

    // Bind row selection
    listEl.querySelectorAll("[data-wa-row]").forEach(row => {
      row.addEventListener("click", e => {
        if (e.target.closest("[data-wa-chat-rider]")) return;
        const rid = row.dataset.waRow;
        state.waOutreach.previewRiderId = rid;
        state.selectedRiderId = rid;
        const sel = document.getElementById("rider-select");
        if (sel && Array.from(sel.options).some(o => o.value === rid)) sel.value = rid;
        renderRiderScorecard();
      });
    });

    listEl.querySelectorAll("[data-wa-chat-rider]").forEach(link => {
      link.addEventListener("click", e => {
        e.stopPropagation();
        const rid = link.dataset.waChatRider;
        const target = riders.find(x => x.id === rid);
        if (!target || !formatWhatsAppDigits(getEffectiveWhatsAppPhone(target))) {
          e.preventDefault();
          return;
        }
        markWaSent(target, null, state.waOutreach.section);
        state.waOutreach.previewRiderId = rid;
        setTimeout(() => refreshAfterWaSentChange(target.id), 60);
      });
    });

    compEl.querySelectorAll("[data-del-comp-wa-date]").forEach(btn => {
      btn.addEventListener("click", () => {
        removeWaSentDate(previewRider, btn.dataset.delCompWaDate);
        refreshAfterWaSentChange(previewRider.id);
      });
    });

    const manualSentDateInput = document.getElementById("wa-manual-sent-date");
    const markSentDateBtn = document.getElementById("btn-wa-mark-sent-date");
    if (markSentDateBtn) {
      markSentDateBtn.addEventListener("click", () => {
        const picked = manualSentDateInput?.value || getLocalTodayIso();
        markWaSent(previewRider, picked, state.waOutreach.section);
        refreshAfterWaSentChange(previewRider.id);
      });
    }

    const togglePhoneCompBtn = document.getElementById("btn-composer-toggle-phone");
    if (togglePhoneCompBtn) {
      togglePhoneCompBtn.addEventListener("click", () => {
        state.waOutreach.phoneEditorOpen = !state.waOutreach.phoneEditorOpen;
        renderWhatsAppOutreach();
      });
    }

    const phoneInput = document.getElementById("wa-custom-phone-input");
    const savePhoneBtn = document.getElementById("btn-save-wa-phone");
    const clearPhoneBtn = document.getElementById("btn-clear-wa-phone");
    if (savePhoneBtn && phoneInput) {
      savePhoneBtn.addEventListener("click", () => {
        const val = phoneInput.value.trim();
        if (val && formatWhatsAppDigits(val).length < 7) {
          alert("Please enter a valid WhatsApp phone number (at least 7 digits).");
          phoneInput.focus();
          return;
        }
        setCustomWaPhone(previewRider, val);
      });
    }
    if (phoneInput && savePhoneBtn) {
      phoneInput.addEventListener("keydown", e => {
        if (e.key === "Enter") {
          e.preventDefault();
          savePhoneBtn.click();
        }
      });
    }
    if (clearPhoneBtn) {
      clearPhoneBtn.addEventListener("click", () => {
        clearCustomWaPhone(previewRider);
      });
    }

    const ta = document.getElementById("wa-message-textarea");
    const sendPreviewBtn = document.getElementById("btn-wa-send-preview");
    const resetDraftBtn = document.getElementById("btn-wa-reset-draft");
    if (ta) {
      ta.addEventListener("input", () => {
        const val = ta.value;
        state.waOutreach.drafts[draftKey] = val;
        const newUrl = buildWhatsAppUrl(pEffectivePhone, val) || "#";
        if (sendPreviewBtn) sendPreviewBtn.setAttribute("href", newUrl);
        const rowLink = listEl.querySelector(`[data-wa-chat-rider="${CSS.escape(previewRider.id)}"]`);
        if (rowLink) rowLink.setAttribute("href", newUrl);
        if (resetDraftBtn && !noDraftSection) resetDraftBtn.classList.remove("hidden");
        if (state.selectedRiderId === previewRider.id) updateActiveRiderWhatsAppButton(previewRider);
      });
    }

    if (sendPreviewBtn) {
      sendPreviewBtn.addEventListener("click", e => {
        if (!pDigits) {
          e.preventDefault();
          return;
        }
        markWaSent(previewRider, null, state.waOutreach.section);
        setTimeout(() => refreshAfterWaSentChange(previewRider.id), 60);
      });
    }

    if (resetDraftBtn) {
      resetDraftBtn.addEventListener("click", () => {
        delete state.waOutreach.drafts[draftKey];
        const curActive = findRiderInList(getRiderScorecardScope().riders, state.selectedRiderId);
        if (curActive) updateActiveRiderWhatsAppButton(curActive);
        renderWhatsAppOutreach();
      });
    }

    const copyMsgBtn = document.getElementById("btn-wa-copy-msg");
    if (copyMsgBtn && ta) {
      copyMsgBtn.addEventListener("click", async () => {
        const txt = ta.value;
        try {
          await navigator.clipboard.writeText(txt);
          const old = copyMsgBtn.textContent;
          copyMsgBtn.textContent = "Copied!";
          setTimeout(() => { copyMsgBtn.textContent = old; }, 1500);
        } catch {
          ta.select();
        }
      });
    }

    const openScorecardBtn = document.getElementById("btn-wa-open-scorecard");
    if (openScorecardBtn) {
      openScorecardBtn.addEventListener("click", () => {
        state.selectedRiderId = previewRider.id;
        const sel = document.getElementById("rider-select");
        if (sel && Array.from(sel.options).some(o => o.value === previewRider.id)) sel.value = previewRider.id;
        renderRiderScorecard();
        document.getElementById("rider-scorecard-content")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  function renderRiderScorecard() {
    const container = document.getElementById("rider-scorecard-content");
    const scope = getRiderScorecardScope();
    const r = findRiderInList(scope.riders, state.selectedRiderId);
    if (!r) {
      updateActiveRiderWhatsAppButton(null);
      renderWhatsAppOutreach();
      container.innerHTML = !state.snapshots.length
        ? `<div class="card panel"><p>No CSV data loaded yet. Upload one or more scorecard CSV files or a daily folder above to inspect individual riders.</p></div>`
        : `<div class="card panel"><p>No rider matches the selected cash tier. Try selecting "All" above.</p></div>`;
      return;
    }

    // Highlight active quick & queue chips
    document.querySelectorAll("[data-jump-rider]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.jumpRider === r.id);
    });
    document.querySelectorAll("[data-queue-rider]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.queueRider === r.id);
    });

    const fleetSummary = computeFleetSummary(scope.riders);
    const cls = classifyRider(r, fleetSummary);
    const actAvg = fleetSummary.activeMeans;
    const compareSnap = getCompareSnapshot();
    const compareRider = findRiderInSnapshot(compareSnap, r);
    const diag = computeFollowUpDiagnosis(r, fleetSummary, compareRider, compareSnap);
    state._lastFollowUpBrief = buildFollowUpBriefText(r, diag, compareRider, compareSnap);
    updateActiveRiderWhatsAppButton(r);
    renderWhatsAppOutreach();

    const deltaHtml = (val, ref, suffix = "", decimals = 0, invert = false) => {
      if (ref === null || ref === 0) return `<span class="delta-flat">No fleet ref</span>`;
      const pct = ((val - ref) / ref) * 100;
      const isGood = invert ? pct <= 0 : pct >= 0;
      const sign = pct > 0 ? "+" : "";
      const c = Math.abs(pct) < 2 ? "delta-flat" : isGood ? "delta-pos" : "delta-neg";
      return `<span class="${c}">${sign}${pct.toFixed(1)}% vs fleet (${fmtNum(ref, decimals)}${suffix})</span>`;
    };

    const kpiCards = [
      { label: "Total Cash (Cash + Bonus)", val: fmtNPR(r.totalCash, 2), sub: deltaHtml(r.totalCash, actAvg.totalCash, " NPR", 0) },
      { label: "Avg Daily Cash", val: fmtNPR(r.avgDailyCash, 0) + "/d", sub: deltaHtml(r.avgDailyCash, actAvg.avgDailyCash, " NPR", 0) },
      { label: "Completed Rides", val: `${r.rides} (${fmtNum(r.avgRidesPerDay, 1)}/d)`, sub: deltaHtml(r.rides, actAvg.rides, "", 1) },
      { label: "Hourly Earning Yield", val: fmtNPR(r.cashPerHour, 0) + "/hr", sub: deltaHtml(r.cashPerHour, fleetSummary.fleetCashPerHour, " NPR/hr", 0) },
      { label: "Online Hours", val: `${fmtNum(r.onlineHours, 1)}h (${fmtNum(r.avgDailyOnlineHours, 1)}h/d)`, sub: deltaHtml(r.onlineHours, actAvg.onlineHours, "h", 1) },
      { label: "Average Fare", val: fmtNPR(r.avgFare, 2), sub: deltaHtml(r.avgFare, fleetSummary.fleetAvgFare, " NPR", 1) },
      { label: "Bonus Earned", val: fmtNPR(r.bonus, 2), sub: `<span>${r.bonus > 0 ? `${fmtNPR(r.avgDailyBonus, 1)}/active day` : "No bonus triggered"}</span>` },
      { label: "Vehicle Utilization & Km", val: `${fmtPct(r.utilization, 1)} · ${fmtNum(r.kilometers, 0)} km`, sub: deltaHtml(r.utilization, actAvg.utilization, "%", 1) }
    ];

    const benchMetrics = [
      { label: "Avg Daily Cash (NPR/d)", rVal: r.avgDailyCash, fAvg: actAvg.avgDailyCash, fMax: fleetSummary.maxs.avgDailyCash, fmt: v => fmtNPR(v, 0) },
      { label: "Rides / Active Day", rVal: r.avgRidesPerDay, fAvg: actAvg.avgRidesPerDay, fMax: fleetSummary.maxs.avgRidesPerDay, fmt: v => fmtNum(v, 1) },
      { label: "Online Hours / Day", rVal: r.avgDailyOnlineHours, fAvg: actAvg.avgDailyOnlineHours, fMax: fleetSummary.maxs.avgDailyOnlineHours, fmt: v => fmtNum(v, 1) + "h" },
      { label: "Hourly Yield (NPR/hr)", rVal: r.cashPerHour, fAvg: fleetSummary.fleetCashPerHour, fMax: fleetSummary.maxs.cashPerHour, fmt: v => fmtNPR(v, 0) + "/hr" },
      { label: "Average Fare (NPR)", rVal: r.avgFare, fAvg: fleetSummary.fleetAvgFare, fMax: fleetSummary.maxs.avgFare, fmt: v => fmtNPR(v, 1) },
      { label: "Vehicle Utilization (%)", rVal: r.utilization, fAvg: actAvg.utilization, fMax: fleetSummary.maxs.utilization, fmt: v => fmtPct(v, 1) }
    ];

    const pipBar = (hits, total = r.windowDays || 7) => {
      let html = "";
      for (let i = 0; i < total; i++) html += `<span class="pip ${i < hits ? "hit" : ""}"></span>`;
      return html;
    };

    const radarSvg = buildRiderRadarSVG(r, fleetSummary, scope);

    const sentInfo = getRiderWaSentInfo(r);
    const sentDatesSummary = sentInfo.datesList.map(ev => formatShortDateName(ev.date)).join(", ");
    const sentDatesFull = sentInfo.datesList.map(ev => ev.date).join(", ");

    // Period Comparison Delta Cards
    const otherSnaps = state.snapshots.filter(s => s.id !== state.primarySnapshotId);
    const compStats = compareRider ? [
      { label: "Avg Daily Cash", curr: fmtNPR(r.avgDailyCash, 0), prev: fmtNPR(compareRider.avgDailyCash, 0), diff: r.avgDailyCash - compareRider.avgDailyCash, prevBase: compareRider.avgDailyCash, fmtD: d => `${d >= 0 ? "+" : ""}${fmtNPR(d, 0)}/d` },
      { label: "Rides / Active Day", curr: fmtNum(r.avgRidesPerDay, 1), prev: fmtNum(compareRider.avgRidesPerDay, 1), diff: r.avgRidesPerDay - compareRider.avgRidesPerDay, prevBase: compareRider.avgRidesPerDay, fmtD: d => `${d >= 0 ? "+" : ""}${fmtNum(d, 1)}/d` },
      { label: "Online Hours / Day", curr: fmtNum(r.avgDailyOnlineHours, 1) + "h", prev: fmtNum(compareRider.avgDailyOnlineHours, 1) + "h", diff: r.avgDailyOnlineHours - compareRider.avgDailyOnlineHours, prevBase: compareRider.avgDailyOnlineHours, fmtD: d => `${d >= 0 ? "+" : ""}${fmtNum(d, 1)}h/d` },
      { label: "Hourly Yield", curr: fmtNPR(r.cashPerHour, 0) + "/hr", prev: fmtNPR(compareRider.cashPerHour, 0) + "/hr", diff: r.cashPerHour - compareRider.cashPerHour, prevBase: compareRider.cashPerHour, fmtD: d => `${d >= 0 ? "+" : ""}${fmtNPR(d, 0)}/hr` },
      { label: "Average Fare", curr: fmtNPR(r.avgFare, 1), prev: fmtNPR(compareRider.avgFare, 1), diff: r.avgFare - compareRider.avgFare, prevBase: compareRider.avgFare, fmtD: d => `${d >= 0 ? "+" : ""}${fmtNPR(d, 1)}` },
      { label: "Active / Window Days", curr: `${r.activeDays}/${r.windowDays}d`, prev: `${compareRider.activeDays}/${compareRider.windowDays}d`, diff: (r.activeDays / Math.max(1, r.windowDays)) - (compareRider.activeDays / Math.max(1, compareRider.windowDays)), prevBase: 1, fmtD: d => `${d >= 0 ? "+" : ""}${(d * 100).toFixed(0)}% rate` }
    ] : [];

    container.innerHTML = `
      <div class="rider-hero">
        <div class="rider-identity">
          <div class="rider-avatar">${escHtml(initials(r.rider))}</div>
          <div>
            <div class="rider-name-row">
              <h2 id="rider-heading">${escHtml(r.rider)}</h2>
              <span class="pill ${r.workStatusPillCls}">${escHtml(r.workStatusLabel)}</span>
              ${r.resignedWithRidesAlert ? `<span class="pill pill-bad">Alert: Rides Logged While Resigned!</span>` : ""}
              ${(r.avgDailyCash || 0) > 0
                ? `<span class="pill ${r.cashTierObj.pillCls}">${escHtml(r.cashTierObj.label)}</span>`
                : `<span class="pill pill-neutral">Zero Avg (NPR 0)</span>`}
              <span class="pill ${cls.cls}">${escHtml(cls.label)}</span>
              ${r.hasAttention ? `<span class="pill pill-bad">Needs Attention</span>` : `<span class="pill pill-ok">Clean</span>`}
              ${sentInfo.count
                ? `<span class="pill ${sentInfo.sentToday ? "pill-ok" : "pill-wa-past"}" title="WhatsApp message sent on: ${escHtml(sentDatesFull)}">Message Sent · ${escHtml(formatShortDateName(sentInfo.latestDate))}${sentInfo.sentToday ? " (Today)" : ""}${sentInfo.count > 1 ? ` (${sentInfo.count}d)` : ""}</span>`
                : ""}
            </div>
            <div class="rider-meta-row">
              <span><strong>Phone:</strong> ${escHtml(r.phone)}</span>
              <span><strong>Bike:</strong> <code>${escHtml(r.bikeDisplay)}</code></span>
              <span><strong>Attendance:</strong> ${r.activeDays} / ${r.windowDays} active days</span>
              <span><strong>Acceptance / Completion:</strong> ${r.acceptanceRate !== null ? fmtPct(r.acceptanceRate, 0) : "—"} / ${r.completedRate !== null ? fmtPct(r.completedRate, 0) : "—"}</span>
            </div>
          </div>
        </div>
        <div class="rider-ranks">
          <div class="rank-box">
            <span>Tier Rank</span>
            ${(r.avgDailyCash || 0) > 0
              ? `<strong style="color:${r.cashTierObj.color}">#${r.cashTierRank} <small style="font-size:11px;font-weight:500;color:#64748b">/ ${r.cashTierCount} ${escHtml(r.cashTierLabel)}</small></strong>`
              : `<strong style="color:#64748b">Excluded <small style="font-size:11px;font-weight:500;color:#64748b">(NPR 0 avg)</small></strong>`}
          </div>
          <div class="rank-box">
            <span>Daily Cash Rank</span>
            <strong>#${r.rankDailyCash} <small style="font-size:11px;font-weight:500;color:#64748b">/ ${scope.riders.length}</small></strong>
          </div>
          <div class="rank-box">
            <span>Total Cash Rank</span>
            <strong>#${r.rankTotalCash} <small style="font-size:11px;font-weight:500;color:#64748b">/ ${scope.riders.length}</small></strong>
          </div>
        </div>
      </div>

      ${r.hasTimeTelemetry ? `
        <div class="time-gate-bar ${r.isOutsideFlagged ? "is-flagged" : ""}">
          <div>
            <strong>Gate &amp; Time Check:</strong>
            Exit: <strong>${escHtml(r.exitTime || "—")}</strong> ·
            Entry: <strong>${escHtml(r.entryTime || "—")}</strong> ·
            Hrs Outside: <strong>${r.hrsOutside !== null ? `${fmtNum(r.hrsOutside, 1)}h` : "—"}</strong> ·
            Working (Online): <strong>${fmtNum(r.onlineHours, 1)}h</strong> ·
            Diff: <strong style="color:${r.isOutsideFlagged ? "#dc2626" : r.outsideDiff > 0 ? "#d97706" : "#059669"}">${r.outsideDiff !== null ? `${r.outsideDiff >= 0 ? "+" : ""}${fmtNum(r.outsideDiff, 1)}h` : "—"}</strong>
            ${r.gateDays > 1 && r.avgOutsideDiffPerDay !== null ? ` (<span style="color:#475569">${r.avgOutsideDiffPerDay >= 0 ? "+" : ""}${fmtNum(r.avgOutsideDiffPerDay, 1)}h/gate day avg</span>)` : ""}
          </div>
          <div>
            ${r.isOutsideFlagged
              ? `<span class="pill pill-bad">Flagged: Hrs Outside &gt; Working by &gt;2h${r.flaggedOutsideDays > 1 ? ` (${r.flaggedOutsideDays}d)` : ""}</span>`
              : `<span class="pill pill-ok">Within 2h Tolerance</span>`}
          </div>
        </div>
      ` : ""}

      <!-- Persistent Workforce Status Controls -->
      <div class="workforce-bar no-print ${r.workStatus === "resigned" ? "is-resigned" : r.workStatus === "leave" ? "is-leave" : (r.workStatusHasRecord || r.workStatusNote || r.workStatusDate) ? "is-working-saved" : ""}">
        <div style="flex:1 1 320px">
          <div style="font-size:11.5px;font-weight:750;text-transform:uppercase;letter-spacing:0.04em;color:#475569">
            Manual Workforce Status <span style="font-weight:500;color:#64748b">(Pick any date to pin notes/status on the trend chart)</span>
          </div>
          ${(r.workStatus !== "working" || r.workStatusHasRecord || r.workStatusNote || r.workStatusDate)
            ? `<div style="margin-top:4px;font-size:12.5px;font-weight:600;color:${r.workStatus === "resigned" ? "#b91c1c" : r.workStatus === "leave" ? "#b45309" : "#047857"}">
                 Marked <strong>${escHtml(r.workStatusLabel)}</strong>${r.workStatusDate ? ` · Saved on <strong>${escHtml(r.workStatusDate)}</strong>` : ""}${r.workStatusNote ? ` · Note: "${escHtml(r.workStatusNote)}"` : ""}
               </div>`
            : `<div style="margin-top:4px;font-size:12px;color:#64748b">Currently active in working fleet. Pick a status or write a note below (auto-saves today's date).</div>`}
          ${r.workStatusHistory && r.workStatusHistory.length ? `
            <div class="wf-history-row">
              <span style="font-size:11px;font-weight:700;color:#64748b">Dated Log:</span>
              ${r.workStatusHistory.map(ev => {
                const stMeta = WORK_STATUS_META[ev.status] || WORK_STATUS_META.working;
                const recKey = findSavedStatusRecord(r)?.key || r.phoneKey || r.nameKey;
                return `
                  <span class="wf-hist-chip is-${escHtml(ev.status)}" data-load-wf-date="${escHtml(ev.effectiveDate)}" title="Click to load/edit ${escHtml(ev.effectiveDate)}">
                    <span><strong>${escHtml(ev.effectiveDate.slice(5))}</strong> · ${escHtml(stMeta.label)}${ev.note ? `: "${escHtml(ev.note)}"` : ""}</span>
                    <button class="wf-hist-del" type="button" data-del-wf-date="${escHtml(ev.effectiveDate)}" data-del-wf-key="${escHtml(recKey)}" title="Delete entry for ${escHtml(ev.effectiveDate)}">&times;</button>
                  </span>
                `;
              }).join("")}
            </div>
          ` : ""}
        </div>
        <div class="workforce-controls">
          <button class="wf-btn ${r.workStatus === "working" ? "active-working" : ""}" data-set-wf="working" type="button">Working</button>
          <button class="wf-btn ${r.workStatus === "leave" ? "active-leave" : ""}" data-set-wf="leave" type="button">On Leave</button>
          <button class="wf-btn ${r.workStatus === "resigned" ? "active-resigned" : ""}" data-set-wf="resigned" type="button">Mark Resigned</button>
          <input id="wf-date-input" class="wf-input" type="date" value="${escHtml(r.workStatusDate || getLocalTodayIso())}" title="Date for this status/note (defaults to today; set an earlier date like Dec 5 to annotate that date on the chart)" />
          <input id="wf-note-input" class="wf-input" type="text" style="min-width:210px" value="${escHtml(r.workStatusNote || "")}" placeholder="Status note (Working / Leave / Resigned)..." />
          <button id="wf-save-note" class="btn btn-secondary btn-xs" type="button">Save Status &amp; Note</button>
        </div>
      </div>

      <div class="coaching-box" style="border-left-color:${r.cashTierObj.color}">
        <div class="coaching-col">
          <h4>Strengths</h4>
          <p>${escHtml(diag.strengths.join(" "))}</p>
        </div>
        <div class="coaching-col">
          <h4>Tier &amp; Momentum Diagnostic</h4>
          <p>${escHtml(diag.upgradeSummary.join(" "))}</p>
        </div>
        <div class="coaching-col">
          <h4>Immediate Follow-Up Coaching Plan</h4>
          <p>${escHtml(diag.actionPlan.join(" "))}</p>
        </div>
      </div>

      <!-- Period Comparison & Trend Line Graph Panel -->
      <section class="card panel">
        <div class="panel-header">
          <div>
            <h3>Historical Period Comparison &amp; Performance Trend</h3>
            <p class="panel-sub">
              Comparing <strong>${escHtml(scope.periodLabel)} (${scope.windowDays}d)</strong>
              vs. <strong>${compareSnap ? `${escHtml(compareSnap.label)} (${escHtml(compareSnap.metadata.period)})` : "None"}</strong>
              ${compareRider ? ` · Tier Shift: <strong>${escHtml(compareRider.cashTierLabel)} &rarr; ${escHtml(r.cashTierLabel)}</strong>` : ""}
              ${sentInfo.count ? ` · <span style="color:#15803d;font-weight:700" title="WhatsApp sent dates: ${escHtml(sentDatesFull)}">Message Sent: ${escHtml(sentDatesSummary)}</span>` : ""}
            </p>
          </div>
          <div class="compare-panel-controls no-print">
            <select id="trend-window-select" title="Select days plotted in line chart (10 days by default)">
              <option value="10d" ${state.trendWindow === "10d" ? "selected" : ""}>Chart: Latest 10 Days</option>
              ${(state.customDate.active || scope.mode === "daily_slice") ? `<option value="selected" ${state.trendWindow === "selected" ? "selected" : ""}>Chart: Selected (${scope.windowDays}d)</option>` : ""}
              <option value="all" ${state.trendWindow === "all" ? "selected" : ""}>Chart: All History</option>
            </select>
            <select id="compare-snapshot-select" title="Choose comparison snapshot period">
              ${otherSnaps.length
                ? otherSnaps.map(s => `<option value="${escHtml(s.id)}" ${compareSnap && s.id === compareSnap.id ? "selected" : ""}>vs ${escHtml(s.label)} (${escHtml(s.metadata.period)})</option>`).join("")
                : `<option value="">Upload a 1d/3d/prev-week CSV to compare</option>`}
            </select>
            <select id="trend-metric-select" title="Select metric for trend line chart">
              <option value="avgDailyCash" ${state.trendMetric === "avgDailyCash" ? "selected" : ""}>Trend: Cash Collection (10d Default)</option>
              <option value="avgRidesPerDay" ${state.trendMetric === "avgRidesPerDay" ? "selected" : ""}>Trend: Rides / Day</option>
              <option value="avgDailyOnlineHours" ${state.trendMetric === "avgDailyOnlineHours" ? "selected" : ""}>Trend: Online Hours / Day</option>
              <option value="cashPerHour" ${state.trendMetric === "cashPerHour" ? "selected" : ""}>Trend: Hourly Yield (NPR/hr)</option>
              <option value="avgFare" ${state.trendMetric === "avgFare" ? "selected" : ""}>Trend: Avg Fare</option>
            </select>
            <label class="btn btn-secondary btn-xs" for="compare-csv-input" title="Upload an additional 1-day, 3-day, or last-week scorecard CSV">
              + Add Period CSV
            </label>
            <input id="compare-csv-input" type="file" accept=".csv,text/csv" multiple class="sr-only" />
          </div>
        </div>

        ${compareRider ? `
          <div class="compare-delta-grid">
            ${compStats.map(cs => {
              const pct = cs.prevBase > 0 && cs.label !== "Active / Window Days" ? ((cs.diff / cs.prevBase) * 100) : null;
              const clsD = Math.abs(cs.diff) < 0.01 ? "delta-flat" : cs.diff > 0 ? "delta-pos" : "delta-neg";
              return `
                <div class="compare-stat-box">
                  <div class="cs-label">${escHtml(cs.label)}</div>
                  <div class="cs-vals">
                    <span class="cs-curr">${escHtml(cs.curr)}</span>
                    <span class="cs-prev">was ${escHtml(cs.prev)}</span>
                  </div>
                  <div class="cs-delta ${clsD}">${escHtml(cs.fmtD(cs.diff))}${pct !== null ? ` (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)` : ""}</div>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<p class="muted-note" style="margin-bottom:12px">This rider was not present in <strong>${compareSnap ? escHtml(compareSnap.label) : "the selected comparison snapshot"}</strong>. Choose another snapshot or upload a 1d/3d/last-week CSV.</p>`}

        <div id="rider-trend-chart-wrap" class="chart-container"></div>
        <div id="rider-trend-notes-strip" class="trend-notes-strip"></div>
      </section>

      <div class="rider-kpi-grid">
        ${kpiCards.map(k => `
          <div class="rider-kpi-card">
            <div class="rk-label">${escHtml(k.label)}</div>
            <div class="rk-val">${escHtml(k.val)}</div>
            <div class="rk-foot">${k.sub}</div>
          </div>
        `).join("")}
      </div>

      <div class="rider-visual-grid">
        <section class="card panel" style="margin-bottom:0">
          <div class="panel-header">
            <div>
              <h3>Performance Profile vs. Fleet Average</h3>
              <p class="panel-sub">Green polygon = ${escHtml(r.rider)} · Dashed navy = Fleet Active Average</p>
            </div>
          </div>
          <div style="max-width:390px;margin:0 auto">${radarSvg}</div>
        </section>

        <section class="card panel" style="margin-bottom:0">
          <div class="panel-header">
            <div>
              <h3>Benchmark Bars &amp; Daily Target Tracker</h3>
              <p class="panel-sub">Vertical dark marker indicates Fleet Active Average on each bar.</p>
            </div>
          </div>
          <div class="bench-bar-list">
            ${benchMetrics.map(m => {
              const max = Math.max(m.fMax || 1, m.fAvg || 1, m.rVal || 1);
              const pct = Math.min(100, (m.rVal / max) * 100);
              const avgPct = Math.min(100, ((m.fAvg || 0) / max) * 100);
              const barColor = m.rVal >= (m.fAvg || 0) ? "#059669" : "#3b82f6";
              return `
                <div>
                  <div class="bench-item-head">
                    <span style="font-weight:600">${escHtml(m.label)}</span>
                    <span class="tabular"><strong>${escHtml(m.fmt(m.rVal))}</strong> <span style="color:#64748b">(Avg: ${escHtml(m.fmt(m.fAvg))})</span></span>
                  </div>
                  <div class="bench-track">
                    <div class="bench-fill" style="width:${pct.toFixed(1)}%;background:${barColor}"></div>
                    <div class="bench-avg-marker" style="left:${avgPct.toFixed(1)}%" title="Fleet Average: ${escHtml(m.fmt(m.fAvg))}"></div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>

          <div class="target-pips-grid">
            <div class="target-pip-box">
              <div class="tp-title">NPR 2,600 Cash</div>
              <div class="tp-score">${r.target2600} / ${r.windowDays} days</div>
              <div class="pip-row">${pipBar(r.target2600)}</div>
            </div>
            <div class="target-pip-box">
              <div class="tp-title">20+ Rides</div>
              <div class="tp-score">${r.target20Rides} / ${r.windowDays} days</div>
              <div class="pip-row">${pipBar(r.target20Rides)}</div>
            </div>
            <div class="target-pip-box">
              <div class="tp-title">8h Working</div>
              <div class="tp-score">${r.target8h} / ${r.windowDays} days</div>
              <div class="pip-row">${pipBar(r.target8h)}</div>
            </div>
          </div>
        </section>
      </div>

      <section class="card panel" style="margin-top:16px">
        <div class="panel-header">
          <div>
            <h3>Documents, Findings &amp; Bike Telemetry Status</h3>
            <p class="panel-sub">Items directly affecting bike eligibility, payouts, and audit score.</p>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px">
          <div>
            <div style="font-size:11.5px;font-weight:700;color:#64748b;text-transform:uppercase">Needs Attention Flag</div>
            <p style="margin:4px 0 0;font-weight:600;color:${r.hasAttention ? "#b91c1c" : "#059669"}">${r.needsAttention ? escHtml(r.needsAttention) : "None — all clear!"}</p>
          </div>
          <div>
            <div style="font-size:11.5px;font-weight:700;color:#64748b;text-transform:uppercase">Documents &amp; Findings</div>
            <p style="margin:4px 0 0">Missing: <strong>${r.missingDocs ?? "Unknown (Unlisted)"}</strong> · Expired: <strong>${r.expiredDocs ?? "Unknown"}</strong> · Waiting Findings: <strong>${r.findingsWaiting}</strong> · Mapping Issues: <strong>${r.mappingIssues}</strong></p>
          </div>
          <div>
            <div style="font-size:11.5px;font-weight:700;color:#64748b;text-transform:uppercase">Telemetry &amp; Shared Bike Check</div>
            <p style="margin:4px 0 0">
              ${r.sharedTelemetryPeers.length
                ? `<span style="color:#d97706;font-weight:600">Shares identical ${r.kilometers} km / ${r.utilization}% telemetry with: ${escHtml(r.sharedTelemetryPeers.map(p => `${p.rider} (${p.bikeDisplay})`).join(", "))}</span>`
                : r.sharedPlatePeers.length
                  ? `<span style="color:#d97706;font-weight:600">Plate ${escHtml(r.bike)} also listed for: ${escHtml(r.sharedPlatePeers.join(", "))}</span>`
                  : "Unique bike telemetry for this window."}
            </p>
          </div>
        </div>
      </section>
      ${buildRiderFuelCardHtml(r, scope)}
    `;

    // Render SVG Trend Line Chart with live DOM tooltip bindings
    const trendWrap = document.getElementById("rider-trend-chart-wrap");
    const trendNotesEl = document.getElementById("rider-trend-notes-strip");
    if (trendWrap) {
      trendWrap.innerHTML = "";
      const trendInfo = getTrendSnapshots(scope, r);
      const svgEl = buildTrendLineSVGElement(r, state.trendMetric, scope, trendInfo);
      if (trendInfo.usedRiderFallback && trendInfo.snaps.length && typeof svgEl !== "string") {
        const noteP = document.createElement("p");
        noteP.className = "muted-note";
        noteP.style.margin = "0 0 8px";
        const s0 = trendInfo.snaps[0].metadata.startDate || trendInfo.snaps[0].shortLabel;
        const s1 = trendInfo.snaps[trendInfo.snaps.length - 1].metadata.endDate || trendInfo.snaps[trendInfo.snaps.length - 1].shortLabel;
        noteP.textContent = `Not present in the fleet's latest 10 CSVs — showing ${r.rider}'s latest ${trendInfo.snaps.length} available day(s) (${s0} to ${s1}).`;
        trendWrap.appendChild(noteP);
      }
      if (typeof svgEl === "string") trendWrap.innerHTML = svgEl;
      else trendWrap.appendChild(svgEl);
    }
    if (trendNotesEl) {
      const workHist = (r.workStatusHistory || []).map(ev => ({ ...ev, kind: "work" }));
      const waHist = sentInfo.datesList.map(ev => ({
        kind: "wa_sent",
        status: "wa_sent",
        effectiveDate: ev.date,
        section: ev.section || "",
        note: ev.section ? `WhatsApp outreach (${getWaSectionShortLabel(ev.section)})` : "WhatsApp outreach"
      }));
      const combinedHist = [...workHist, ...waHist].sort((a, b) => (a.effectiveDate || "").localeCompare(b.effectiveDate || ""));
      if (!combinedHist.length) {
        trendNotesEl.innerHTML = "";
      } else {
        const plottedRanges = getTrendSnapshots(scope, r).snaps.map(s => ({ s: s.metadata.startDate, e: s.metadata.endDate }));
        trendNotesEl.innerHTML = combinedHist.map(ev => {
          const onChart = plottedRanges.some(rng => rng.s && rng.e && ev.effectiveDate >= rng.s && ev.effectiveDate <= rng.e);
          if (ev.kind === "wa_sent") {
            return `
              <div class="trend-note-chip is-wa-sent">
                <span class="pill pill-wa-sent" style="padding:1px 6px;font-size:10px">Message Sent</span>
                <strong>${escHtml(ev.effectiveDate)}</strong>
                <span>${escHtml(formatShortDateName(ev.effectiveDate))} · ${escHtml(ev.note)}</span>
                ${onChart ? `<span style="font-size:10px;color:#64748b">(Pinned on chart)</span>` : `<span style="font-size:10px;color:#64748b">(Outside current CSV dates)</span>`}
                <button class="wf-hist-del no-print" type="button" data-del-wa-date="${escHtml(ev.effectiveDate)}" title="Remove sent log for ${escHtml(ev.effectiveDate)}">&times;</button>
              </div>
            `;
          }
          const stMeta = WORK_STATUS_META[ev.status] || WORK_STATUS_META.working;
          const lbl = ev.status === "working" ? "Note" : stMeta.label;
          return `
            <div class="trend-note-chip is-${escHtml(ev.status)}">
              <span class="pill ${stMeta.pillCls}" style="padding:1px 6px;font-size:10px">${escHtml(lbl)}</span>
              <strong>${escHtml(ev.effectiveDate)}</strong>
              <span>${ev.note ? `"${escHtml(ev.note)}"` : "Status updated"}</span>
              ${onChart ? `<span style="font-size:10px;color:#64748b">(Pinned on chart)</span>` : `<span style="font-size:10px;color:#64748b">(Outside current CSV dates)</span>`}
            </div>
          `;
        }).join("");
        trendNotesEl.querySelectorAll("[data-del-wa-date]").forEach(btn => {
          btn.addEventListener("click", e => {
            e.stopPropagation();
            removeWaSentDate(r, btn.dataset.delWaDate);
            refreshAfterWaSentChange(r.id);
          });
        });
      }
    }

    document.querySelectorAll("[data-rider-cost-toggle]").forEach(chk => {
      chk.addEventListener("change", () => {
        if (chk.dataset.riderCostToggle === "cash") state.costPrefs.includeCash = chk.checked;
        if (chk.dataset.riderCostToggle === "bonus") state.costPrefs.includeBonus = chk.checked;
        saveFuelPrefs();
        renderRiderScorecard();
        renderCostTab(state.filteredRiders);
      });
    });

    // Bind dynamic comparison & trend controls inside rendered panel
    const cmpSel = document.getElementById("compare-snapshot-select");
    if (cmpSel) {
      cmpSel.addEventListener("change", e => {
        state.compareSnapshotId = e.target.value;
        populateRiderSelector(false);
        renderRiderScorecard();
      });
    }
    const tmSel = document.getElementById("trend-metric-select");
    if (tmSel) {
      tmSel.addEventListener("change", e => {
        state.trendMetric = e.target.value;
        renderRiderScorecard();
      });
    }
    const twSel = document.getElementById("trend-window-select");
    if (twSel) {
      twSel.addEventListener("change", e => {
        state.trendWindow = e.target.value;
        state.customDate.showFullTrend = e.target.value === "all";
        renderRiderScorecard();
      });
    }
    const cmpUpload = document.getElementById("compare-csv-input");
    if (cmpUpload) {
      cmpUpload.addEventListener("change", async e => {
        const files = Array.from(e.target.files || []).filter(f => f.name.toLowerCase().endsWith(".csv"));
        if (!files.length) return;
        const archivePayload = [];
        let lastSnap = null;
        for (const f of files) {
          try {
            const text = await f.text();
            lastSnap = registerSnapshot(text, f.name, null, true);
            archivePayload.push({ fileName: f.name, csv: text });
          } catch (err) {
            alert(`Could not parse ${f.name}: ${err.message}`);
          }
        }
        e.target.value = "";
        if (!archivePayload.length) return;
        await persistFilesToArchive(archivePayload);
        if (lastSnap) {
          state.compareSnapshotId = (state.snapshots.find(s => s.id === lastSnap.id) || lastSnap).id;
        }
        if (state.customDate.active && state.customDate.from) {
          applyCustomDateScope(state.customDate.from, state.customDate.to, state.customDate.mode);
        } else {
          selectPrimarySnapshot(state.primarySnapshotId || DAILY_ARCHIVE_ID, false);
        }
      });
    }

    // Bind persistent workforce status controls
    const wfDateInput = document.getElementById("wf-date-input");
    const wfNoteInput = document.getElementById("wf-note-input");
    if (wfDateInput) {
      wfDateInput.addEventListener("change", () => {
        wfDateInput.dataset.dirty = "1";
      });
    }
    const resolveSaveDate = () => {
      if (wfDateInput?.dataset.dirty === "1" && wfDateInput.value) return wfDateInput.value;
      return getLocalTodayIso();
    };
    document.querySelectorAll("[data-set-wf]").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = btn.dataset.setWf;
        const nVal = wfNoteInput?.value || "";
        setRiderWorkStatus(r, st, resolveSaveDate(), nVal);
      });
    });
    const saveNoteBtn = document.getElementById("wf-save-note");
    if (saveNoteBtn) {
      saveNoteBtn.addEventListener("click", () => {
        const nVal = wfNoteInput?.value || "";
        setRiderWorkStatus(r, r.workStatus, resolveSaveDate(), nVal);
      });
    }
    if (wfNoteInput && saveNoteBtn) {
      wfNoteInput.addEventListener("keydown", e => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveNoteBtn.click();
        }
      });
    }
    document.querySelectorAll("[data-load-wf-date]").forEach(chip => {
      chip.addEventListener("click", e => {
        if (e.target.closest("[data-del-wf-date]")) return;
        const ev = (r.workStatusHistory || []).find(x => x.effectiveDate === chip.dataset.loadWfDate);
        if (!ev) return;
        if (wfDateInput) {
          wfDateInput.value = ev.effectiveDate;
          wfDateInput.dataset.dirty = "1";
        }
        if (wfNoteInput) {
          wfNoteInput.value = ev.note || "";
          wfNoteInput.focus();
        }
      });
    });
    document.querySelectorAll("[data-del-wf-date]").forEach(delBtn => {
      delBtn.addEventListener("click", e => {
        e.stopPropagation();
        removeSavedHistoryDateByKey(delBtn.dataset.delWfKey, delBtn.dataset.delWfDate);
      });
    });
  }

  function getTrendSnapshots(scope = null, r = null) {
    const dailySnaps = getDailySnapshots();
    const activePrimary = getPrimarySnapshot();
    const winMode = (state.trendWindow === "selected" && !(scope?.mode === "daily_slice" || state.customDate.active))
      ? "10d"
      : (state.trendWindow || "10d");
    const useDailySeries = dailySnaps.length >= 2 && (
      state.primarySnapshotId === DAILY_ARCHIVE_ID
      || state.customDate.matchType === "daily"
      || state.customDate.matchType === "partial_daily"
      || activePrimary?.isDaily
      || winMode === "10d"
    );

    let snaps = useDailySeries
      ? [...dailySnaps]
      : [...state.snapshots].sort((a, b) => {
          const ka = `${a.metadata.endDate || ""}_${String(a.metadata.windowDays).padStart(2, "0")}`;
          const kb = `${b.metadata.endDate || ""}_${String(b.metadata.windowDays).padStart(2, "0")}`;
          return ka.localeCompare(kb);
        });
    let usedRiderFallback = false;

    if (winMode === "selected") {
      if (scope?.mode === "daily_slice" && scope.startDate && scope.endDate) {
        const scoped = snaps.filter(s =>
          s.metadata.startDate && s.metadata.endDate
          && s.metadata.startDate >= scope.startDate
          && s.metadata.endDate <= scope.endDate
        );
        if (scoped.length) snaps = scoped;
      } else if (state.customDate.active && state.customDate.from && state.customDate.to) {
        const scoped = snaps.filter(s =>
          s.metadata.startDate && s.metadata.endDate
          && s.metadata.startDate >= state.customDate.from
          && s.metadata.endDate <= state.customDate.to
        );
        if (scoped.length) snaps = scoped;
      }
    } else if (winMode === "10d") {
      const capEnd = (scope?.mode === "daily_slice" && scope.endDate)
        ? scope.endDate
        : (state.customDate.active && state.customDate.to ? state.customDate.to : "");
      if (capEnd && useDailySeries) {
        const capped = snaps.filter(s => s.metadata.endDate && s.metadata.endDate <= capEnd);
        if (capped.length) snaps = capped;
      }
      const tail10 = snaps.slice(-10);
      if (r && tail10.length && !tail10.some(s => findRiderInSnapshot(s, r))) {
        let lastMatchIdx = -1;
        for (let i = snaps.length - 1; i >= 0; i--) {
          if (findRiderInSnapshot(snaps[i], r)) {
            lastMatchIdx = i;
            break;
          }
        }
        if (lastMatchIdx >= 0) {
          let anchorEnd = lastMatchIdx;
          const evDates = [
            ...(r.workStatusHistory || []).map(ev => ev.effectiveDate),
            ...getRiderWaSentHistory(r).map(ev => ev.date)
          ].filter(Boolean);
          for (let j = lastMatchIdx + 1; j <= Math.min(snaps.length - 1, lastMatchIdx + 2); j++) {
            const sd = snaps[j].metadata.startDate;
            const ed = snaps[j].metadata.endDate;
            if (sd && ed && evDates.some(dt => dt >= sd && dt <= ed)) anchorEnd = j;
          }
          snaps = snaps.slice(Math.max(0, anchorEnd - 9), anchorEnd + 1);
          usedRiderFallback = true;
        } else {
          snaps = tail10;
        }
      } else {
        snaps = tail10;
      }
    }
    return { snaps, usedRiderFallback };
  }

  function buildTrendLineSVGElement(r, metricKey, scope = null, precomputedTrend = null) {
    const snaps = (precomputedTrend || getTrendSnapshots(scope, r)).snaps;

    const metricCfg = {
      avgDailyCash: { label: "Cash Collection (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 },
      avgRidesPerDay: { label: "Avg Rides / Active Day", fmt: v => fmtNum(v, 1), decimals: 1 },
      avgDailyOnlineHours: { label: "Avg Daily Online Hours", fmt: v => fmtNum(v, 1) + "h", decimals: 1 },
      cashPerHour: { label: "Hourly Yield (NPR/hr)", fmt: v => fmtNPR(v, 0) + "/hr", decimals: 0 },
      avgFare: { label: "Average Fare (NPR)", fmt: v => fmtNPR(v, 1), decimals: 1 }
    }[metricKey] || { label: "Cash Collection (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 };

    const historyList = r.workStatusHistory || [];
    const waSentList = getRiderWaSentHistory(r).map(ev => ({
      kind: "wa_sent",
      status: "wa_sent",
      effectiveDate: ev.date,
      at: ev.at || "",
      section: ev.section || "",
      note: `WhatsApp message sent (${formatShortDateName(ev.date)})`
    }));
    const points = snaps.map(snap => {
      const match = findRiderInSnapshot(snap, r);
      const fleetVal = metricKey === "cashPerHour"
        ? snap.summary.fleetCashPerHour
        : metricKey === "avgFare"
          ? snap.summary.fleetAvgFare
          : (snap.summary.activeMeans[metricKey] ?? 0);
      const sDate = snap.metadata.startDate || "";
      const eDate = snap.metadata.endDate || "";
      const workAnnotations = (sDate && eDate)
        ? historyList.filter(ev => ev.effectiveDate >= sDate && ev.effectiveDate <= eDate).map(ev => ({ ...ev, kind: "work" }))
        : [];
      const waAnnotations = (sDate && eDate)
        ? waSentList.filter(ev => ev.effectiveDate >= sDate && ev.effectiveDate <= eDate)
        : [];
      const annotations = [...workAnnotations, ...waAnnotations];
      return { snap, match, riderVal: match ? (match[metricKey] ?? 0) : null, fleetVal, workAnnotations, waAnnotations, annotations };
    });

    const validRiderVals = points.map(p => p.riderVal).filter(v => v !== null);
    if (!points.length || !validRiderVals.length) {
      return `<p class="muted-note">No historical points available for this rider.</p>`;
    }

    const hasWorkAnnotations = points.some(p => p.workAnnotations.length > 0);
    const hasWaAnnotations = points.some(p => p.waAnnotations.length > 0);
    const hasAnnotations = hasWorkAnnotations || hasWaAnnotations;
    const width = 880, height = hasAnnotations ? 318 : 275;
    const padL = 68, padR = 96, padT = hasAnnotations ? 38 : 28, padB = hasAnnotations ? 52 : 46;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const innerPadL = 32, innerPadR = 18;
    const lineW = Math.max(40, plotW - innerPadL - innerPadR);

    const allVals = [...validRiderVals, ...points.map(p => p.fleetVal)];
    if (metricKey === "avgDailyCash") allVals.push(2800);
    const maxY = Math.max(...allVals, 10) * 1.12;

    const xPos = idx => points.length === 1 ? padL + plotW / 2 : padL + innerPadL + (idx / (points.length - 1)) * lineW;
    const yPos = v => padT + plotH - (v / maxY) * plotH;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    if (metricKey === "avgDailyCash") {
      const bands = [
        { min: 2600, max: maxY, color: "rgba(5, 150, 105, 0.07)", label: "Best 2,600+", stroke: "#059669" },
        { min: 2100, max: Math.min(2600, maxY), color: "rgba(37, 99, 235, 0.05)", label: "Good 2,100+", stroke: "#2563eb" },
        { min: 1800, max: Math.min(2100, maxY), color: "rgba(217, 119, 6, 0.07)", label: "Push 1,800+", stroke: "#d97706" },
        { min: 0, max: Math.min(1800, maxY), color: "rgba(220, 38, 38, 0.05)", label: "Critical <1,800", stroke: "#dc2626" }
      ];
      bands.forEach(b => {
        if (b.max <= b.min) return;
        const yTop = yPos(b.max);
        const yBot = yPos(b.min);
        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("x", padL); rect.setAttribute("y", yTop);
        rect.setAttribute("width", plotW); rect.setAttribute("height", Math.max(1, yBot - yTop));
        rect.setAttribute("fill", b.color);
        svg.appendChild(rect);

        if (b.min > 0 && b.min < maxY) {
          const thrY = yPos(b.min);
          const line = document.createElementNS(svgNS, "line");
          line.setAttribute("x1", padL); line.setAttribute("x2", padL + plotW);
          line.setAttribute("y1", thrY); line.setAttribute("y2", thrY);
          line.setAttribute("stroke", b.stroke);
          line.setAttribute("stroke-opacity", "0.45");
          line.setAttribute("stroke-dasharray", "4,4");
          svg.appendChild(line);
        }

        const blbl = document.createElementNS(svgNS, "text");
        blbl.setAttribute("x", padL + plotW + 6);
        blbl.setAttribute("y", (yTop + yBot) / 2 + 3);
        blbl.setAttribute("font-size", "10");
        blbl.setAttribute("font-weight", "700");
        blbl.setAttribute("fill", b.stroke);
        blbl.textContent = b.label;
        svg.appendChild(blbl);
      });
    }

    for (let i = 0; i <= 4; i++) {
      const val = (maxY / 4) * i;
      const y = yPos(val);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", padL); gl.setAttribute("x2", padL + plotW);
      gl.setAttribute("y1", y); gl.setAttribute("y2", y);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);

      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", padL - 8); tl.setAttribute("y", y + 4);
      tl.setAttribute("text-anchor", "end"); tl.setAttribute("font-size", "10.5"); tl.setAttribute("fill", "#64748b");
      tl.textContent = fmtNum(val, metricCfg.decimals > 0 ? 1 : 0);
      svg.appendChild(tl);
    }

    const fleetPtsStr = points.map((p, i) => `${xPos(i).toFixed(1)},${yPos(p.fleetVal).toFixed(1)}`).join(" ");
    const fleetLine = document.createElementNS(svgNS, "polyline");
    fleetLine.setAttribute("points", fleetPtsStr);
    fleetLine.setAttribute("fill", "none");
    fleetLine.setAttribute("stroke", "#64748b");
    fleetLine.setAttribute("stroke-width", "1.8");
    fleetLine.setAttribute("stroke-dasharray", "5,4");
    svg.appendChild(fleetLine);

    const riderPts = points
      .map((p, i) => ({ ...p, i, x: xPos(i), y: p.riderVal !== null ? yPos(p.riderVal) : null }))
      .filter(p => p.y !== null);

    if (riderPts.length >= 2) {
      const poly = document.createElementNS(svgNS, "polyline");
      poly.setAttribute("points", riderPts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "));
      poly.setAttribute("fill", "none");
      poly.setAttribute("stroke", "#0f172a");
      poly.setAttribute("stroke-width", "2.6");
      svg.appendChild(poly);
    }

    const annoMetaMap = {
      resigned: { stroke: "#b91c1c", bg: "#fef2f2", border: "#fca5a5", short: "Resigned" },
      leave: { stroke: "#b45309", bg: "#fffbeb", border: "#fcd34d", short: "On Leave" },
      working: { stroke: "#6d28d9", bg: "#f5f3ff", border: "#c4b5fd", short: "Note" },
      wa_sent: { stroke: "#15803d", bg: "#dcfce7", border: "#86efac", short: "Msg Sent" }
    };
    const placedBoxes = [];
    const annotationTargets = [];

    points.forEach((p, i) => {
      const x = xPos(i);
      const isPrimary = p.snap.id === state.primarySnapshotId;
      const isComp = p.snap.id === state.compareSnapshotId;
      const primaryWorkEv = p.workAnnotations.length ? p.workAnnotations[p.workAnnotations.length - 1] : null;
      const primaryWaEv = p.waAnnotations.length ? p.waAnnotations[p.waAnnotations.length - 1] : null;
      const primaryEv = primaryWorkEv || primaryWaEv;
      const evStyle = primaryEv ? (annoMetaMap[primaryEv.status] || annoMetaMap.working) : null;

      if (primaryEv) {
        const pinLine = document.createElementNS(svgNS, "line");
        pinLine.setAttribute("x1", x); pinLine.setAttribute("x2", x);
        pinLine.setAttribute("y1", padT); pinLine.setAttribute("y2", padT + plotH);
        pinLine.setAttribute("stroke", evStyle.stroke);
        pinLine.setAttribute("stroke-opacity", "0.35");
        pinLine.setAttribute("stroke-width", "1.4");
        pinLine.setAttribute("stroke-dasharray", "3,3");
        svg.appendChild(pinLine);
      }

      const xLbl = document.createElementNS(svgNS, "text");
      xLbl.setAttribute("x", x); xLbl.setAttribute("y", height - (hasAnnotations ? 26 : 22));
      xLbl.setAttribute("text-anchor", "middle"); xLbl.setAttribute("font-size", "10.5");
      xLbl.setAttribute("font-weight", (isPrimary || primaryEv) ? "800" : "600");
      xLbl.setAttribute("fill", evStyle ? evStyle.stroke : isPrimary ? "#0f172a" : isComp ? "#2563eb" : "#475569");
      xLbl.textContent = p.snap.isDaily ? p.snap.shortLabel.replace(/\s*\(1d\)$/i, "") : p.snap.shortLabel;
      svg.appendChild(xLbl);

      const subLbl = document.createElementNS(svgNS, "text");
      subLbl.setAttribute("x", x); subLbl.setAttribute("y", height - (hasAnnotations ? 12 : 8));
      subLbl.setAttribute("text-anchor", "middle"); subLbl.setAttribute("font-size", "9.5");
      subLbl.setAttribute("fill", evStyle ? evStyle.stroke : "#64748b");
      subLbl.setAttribute("font-weight", primaryEv ? "700" : "400");
      subLbl.textContent = primaryWorkEv && primaryWaEv
        ? `${primaryWorkEv.status === "working" ? "Note" : evStyle.short} + WA`
        : primaryWaEv
          ? "Msg Sent"
          : primaryWorkEv
            ? (primaryWorkEv.status === "working" ? "Note" : evStyle.short)
            : isPrimary
              ? "Current"
              : isComp
                ? "Compare"
                : p.snap.isDaily
                  ? (p.snap.metadata.startDate ? p.snap.metadata.startDate.slice(5) : "")
                  : p.snap.metadata.period.slice(5);
      svg.appendChild(subLbl);

      const dotY = p.riderVal !== null ? yPos(p.riderVal) : yPos(0);

      if (p.riderVal !== null) {
        const y = dotY;
        const fy = yPos(p.fleetVal);
        const dotColor = metricKey === "avgDailyCash" ? getCashTier(p.riderVal).color : "#059669";

        const fDot = document.createElementNS(svgNS, "circle");
        fDot.setAttribute("cx", x); fDot.setAttribute("cy", fy); fDot.setAttribute("r", 3);
        fDot.setAttribute("fill", "#64748b");
        svg.appendChild(fDot);

        const g = document.createElementNS(svgNS, "g");
        g.setAttribute("class", "svg-interactive");
        g.addEventListener("click", () => {
          if (p.snap.id !== state.primarySnapshotId) {
            state.compareSnapshotId = p.snap.id;
            populateRiderSelector(false);
            renderRiderScorecard();
          }
        });

        if (isPrimary) {
          const halo = document.createElementNS(svgNS, "circle");
          halo.setAttribute("cx", x); halo.setAttribute("cy", y); halo.setAttribute("r", 9);
          halo.setAttribute("fill", dotColor); halo.setAttribute("fill-opacity", "0.22");
          g.appendChild(halo);
        }

        if (primaryEv) {
          const evRing = document.createElementNS(svgNS, "circle");
          evRing.setAttribute("cx", x); evRing.setAttribute("cy", y); evRing.setAttribute("r", 8.5);
          evRing.setAttribute("fill", "none"); evRing.setAttribute("stroke", evStyle.stroke);
          evRing.setAttribute("stroke-width", "2");
          g.appendChild(evRing);
        }
        if (primaryWorkEv && primaryWaEv) {
          const waRing = document.createElementNS(svgNS, "circle");
          waRing.setAttribute("cx", x); waRing.setAttribute("cy", y); waRing.setAttribute("r", 11.5);
          waRing.setAttribute("fill", "none"); waRing.setAttribute("stroke", annoMetaMap.wa_sent.stroke);
          waRing.setAttribute("stroke-width", "1.6");
          waRing.setAttribute("stroke-dasharray", "3,2");
          g.appendChild(waRing);
        }

        const c = document.createElementNS(svgNS, "circle");
        c.setAttribute("cx", x); c.setAttribute("cy", y); c.setAttribute("r", isPrimary ? 5.5 : 4.5);
        c.setAttribute("fill", dotColor); c.setAttribute("stroke", "#fff"); c.setAttribute("stroke-width", "1.8");
        g.appendChild(c);

        const labelText = metricKey === "avgDailyCash" ? fmtNum(p.riderVal, 0) : metricCfg.fmt(p.riderVal);
        const fleetNearAbove = fy <= y && Math.abs(fy - (y - 12)) < 16;
        const placeBelow = fleetNearAbove && (y + 22 < padT + plotH);
        const lblY = placeBelow ? (y + 18) : Math.max(padT + 14, y - 11);
        const pillW = Math.max(32, labelText.length * 6.4 + 10);

        placedBoxes.push({ x: x - pillW / 2, y: lblY - 11, w: pillW, h: 15 });

        const lblBg = document.createElementNS(svgNS, "rect");
        lblBg.setAttribute("x", x - pillW / 2);
        lblBg.setAttribute("y", lblY - 11);
        lblBg.setAttribute("width", pillW);
        lblBg.setAttribute("height", 15);
        lblBg.setAttribute("rx", 4);
        lblBg.setAttribute("fill", "rgba(255,255,255,0.92)");
        lblBg.setAttribute("stroke", "#e2e8f0");
        lblBg.setAttribute("stroke-width", "0.8");
        g.appendChild(lblBg);

        const valLbl = document.createElementNS(svgNS, "text");
        valLbl.setAttribute("x", x); valLbl.setAttribute("y", lblY);
        valLbl.setAttribute("text-anchor", "middle"); valLbl.setAttribute("font-size", "10.5"); valLbl.setAttribute("font-weight", "800");
        valLbl.setAttribute("fill", "#0f172a");
        valLbl.textContent = labelText;
        g.appendChild(valLbl);

        const annoTooltipHtml = p.annotations.length
          ? `<div style="margin-top:6px;padding-top:5px;border-top:1px solid rgba(255,255,255,0.2)">
               ${p.annotations.map(ev => {
                 if (ev.kind === "wa_sent") {
                   return `<div style="margin-top:2px"><strong style="color:#86efac">${escHtml(ev.effectiveDate)} · WhatsApp Message Sent</strong></div>`;
                 }
                 const m = WORK_STATUS_META[ev.status] || WORK_STATUS_META.working;
                 return `<div style="margin-top:2px"><strong style="color:#fde68a">${escHtml(ev.effectiveDate)} · ${escHtml(m.label)}</strong>${ev.note ? `: ${escHtml(ev.note)}` : ""}</div>`;
               }).join("")}
             </div>`
          : "";

        bindTooltip(g, () => `
          <div class="tt-title">${escHtml(p.snap.label)} (${escHtml(p.snap.metadata.period)})</div>
          <div class="tt-sub">${p.match.activeDays}/${p.match.windowDays} active days · ${p.match.rides} rides</div>
          <div class="tt-row"><span>${escHtml(metricCfg.label)}:</span><strong>${escHtml(metricCfg.fmt(p.riderVal))}</strong></div>
          <div class="tt-row"><span>Fleet Active Avg:</span><strong>${escHtml(metricCfg.fmt(p.fleetVal))}</strong></div>
          <div class="tt-row"><span>Cash Tier:</span><strong>${escHtml(p.match.cashTierObj.label)}</strong></div>
          ${annoTooltipHtml}
          ${p.snap.id !== state.primarySnapshotId ? `<div style="margin-top:4px;color:#6ee7b7;font-size:11px">Click dot to compare against this period →</div>` : ""}
        `);

        svg.appendChild(g);
      }

      let drewMissDot = false;
      if (primaryWorkEv) {
        const workStyle = annoMetaMap[primaryWorkEv.status] || annoMetaMap.working;
        const prefix = primaryWorkEv.status === "working" ? (primaryWorkEv.note ? "" : "Working") : (primaryWorkEv.note ? `${workStyle.short}: ` : workStyle.short);
        const rawText = `${prefix}${primaryWorkEv.note || ""}${p.workAnnotations.length > 1 ? ` (+${p.workAnnotations.length - 1})` : ""}`;
        annotationTargets.push({
          p,
          x,
          dotY,
          evStyle: workStyle,
          evList: p.workAnnotations,
          rawText,
          title: `Manual Status / Note · ${p.snap.metadata.period}`,
          drawMissDot: p.riderVal === null && !drewMissDot
        });
        drewMissDot = true;
      }
      if (primaryWaEv) {
        const waStyle = annoMetaMap.wa_sent;
        const shortDt = formatShortDateName(primaryWaEv.effectiveDate);
        const rawText = p.waAnnotations.length === 1
          ? `Msg Sent · ${shortDt}`
          : `Msg Sent (${p.waAnnotations.length}): ${shortDt}`;
        annotationTargets.push({
          p,
          x,
          dotY,
          evStyle: waStyle,
          evList: p.waAnnotations,
          rawText,
          title: `WhatsApp Message Sent · ${p.snap.metadata.period}`,
          drawMissDot: p.riderVal === null && !drewMissDot
        });
        drewMissDot = true;
      }
    });

    // Place non-overlapping in-chart callout pills for annotated dates (rendered above chart lines/dots)
    const boxesOverlap = (a, b, pad = 4) => !(
      a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x
      || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y
    );

    annotationTargets.forEach(({ p, x, dotY, evStyle, evList, rawText, title, drawMissDot }) => {
      const shortText = rawText.length > 22 ? rawText.slice(0, 21) + "…" : rawText;
      const boxW = Math.min(168, Math.max(54, shortText.length * 6.1 + 14));
      const boxH = 19;
      const boxX = Math.max(padL + 2, Math.min(padL + plotW - boxW - 2, x - boxW / 2));

      const candYs = [
        dotY - 40,
        dotY + 26,
        dotY - 62,
        dotY + 48,
        padT + 2,
        padT + 24,
        padT + 46,
        padT + plotH - boxH - 4,
        padT + plotH - boxH - 26
      ].map(cy => Math.max(padT - 12, Math.min(padT + plotH - boxH - 2, cy)));

      let chosenY = candYs[0];
      for (const cy of candYs) {
        const candBox = { x: boxX, y: cy, w: boxW, h: boxH };
        if (!placedBoxes.some(pb => boxesOverlap(candBox, pb, 4))) {
          chosenY = cy;
          break;
        }
      }
      placedBoxes.push({ x: boxX, y: chosenY, w: boxW, h: boxH });

      const cg = document.createElementNS(svgNS, "g");
      cg.setAttribute("class", "svg-interactive");

      const anchorX = Math.max(boxX + 6, Math.min(boxX + boxW - 6, x));
      const anchorY = chosenY + boxH / 2 < dotY ? chosenY + boxH : chosenY;
      const stem = document.createElementNS(svgNS, "line");
      stem.setAttribute("x1", x); stem.setAttribute("y1", dotY);
      stem.setAttribute("x2", anchorX); stem.setAttribute("y2", anchorY);
      stem.setAttribute("stroke", evStyle.stroke);
      stem.setAttribute("stroke-width", "1.3");
      stem.setAttribute("stroke-dasharray", "3,2");
      cg.appendChild(stem);

      if (drawMissDot) {
        const missDot = document.createElementNS(svgNS, "circle");
        missDot.setAttribute("cx", x); missDot.setAttribute("cy", dotY); missDot.setAttribute("r", 4.5);
        missDot.setAttribute("fill", evStyle.stroke); missDot.setAttribute("stroke", "#fff"); missDot.setAttribute("stroke-width", "1.5");
        cg.appendChild(missDot);
      }

      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", boxX); rect.setAttribute("y", chosenY);
      rect.setAttribute("width", boxW); rect.setAttribute("height", boxH);
      rect.setAttribute("rx", 5);
      rect.setAttribute("fill", evStyle.bg);
      rect.setAttribute("stroke", evStyle.border);
      rect.setAttribute("stroke-width", "1.2");
      cg.appendChild(rect);

      const txt = document.createElementNS(svgNS, "text");
      txt.setAttribute("x", boxX + boxW / 2); txt.setAttribute("y", chosenY + 13);
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("font-size", "10");
      txt.setAttribute("font-weight", "700");
      txt.setAttribute("fill", evStyle.stroke);
      txt.textContent = shortText;
      cg.appendChild(txt);

      bindTooltip(cg, () => `
        <div class="tt-title">${escHtml(title)}</div>
        ${evList.map(ev => {
          if (ev.kind === "wa_sent") {
            return `<div class="tt-row"><span>${escHtml(ev.effectiveDate)}:</span><strong>WhatsApp Message Sent${ev.section ? ` (${escHtml(getWaSectionShortLabel(ev.section))})` : ""}</strong></div>`;
          }
          const evMeta = WORK_STATUS_META[ev.status] || WORK_STATUS_META.working;
          return `<div class="tt-row"><span>${escHtml(ev.effectiveDate)} (${escHtml(evMeta.label)}):</span><strong>${escHtml(ev.note || "No note text")}</strong></div>`;
        }).join("")}
      `);

      svg.appendChild(cg);
    });

    const legendWorkHtml = hasWorkAnnotations
      ? `<rect x="${padL + 298}" y="5" width="12" height="12" rx="3" fill="#f5f3ff" stroke="#6d28d9" stroke-width="1.2"></rect>
         <text x="${padL + 315}" y="15" font-size="10.5" font-weight="700" fill="#6d28d9">Saved Status / Note</text>`
      : "";
    const waLegendOffset = hasWorkAnnotations ? 448 : 298;
    const legendWaHtml = hasWaAnnotations
      ? `<rect x="${padL + waLegendOffset}" y="5" width="12" height="12" rx="3" fill="#dcfce7" stroke="#15803d" stroke-width="1.2"></rect>
         <text x="${padL + waLegendOffset + 17}" y="15" font-size="10.5" font-weight="700" fill="#15803d">WhatsApp Message Sent</text>`
      : "";

    svg.insertAdjacentHTML("beforeend", `
      <line x1="${padL}" y1="12" x2="${padL + 18}" y2="12" stroke="#0f172a" stroke-width="2.5"></line>
      <text x="${padL + 23}" y="15" font-size="10.5" font-weight="700" fill="#0f172a">${escHtml(r.rider)}</text>
      <line x1="${padL + 165}" y1="12" x2="${padL + 183}" y2="12" stroke="#64748b" stroke-width="1.8" stroke-dasharray="5,4"></line>
      <text x="${padL + 188}" y="15" font-size="10.5" font-weight="600" fill="#64748b">Fleet Active Avg</text>
      ${legendWorkHtml}
      ${legendWaHtml}
    `);

    return svg;
  }

  function buildRiderRadarSVG(r, summary, scope = null) {
    const scopePool = scope?.riders || state.allRiders;
    const targetMaxRef = Math.max(scope?.windowDays ? scope.windowDays * 3 : 3, ...scopePool.map(x => x.totalTargetHits || 0));
    const axes = [
      { label: "Daily Cash", val: r.avgDailyCash, avg: summary.activeMeans.avgDailyCash, max: summary.maxs.avgDailyCash },
      { label: "Rides/Day", val: r.avgRidesPerDay, avg: summary.activeMeans.avgRidesPerDay, max: summary.maxs.avgRidesPerDay },
      { label: "Online Hrs", val: r.onlineHours, avg: summary.activeMeans.onlineHours, max: summary.maxs.onlineHours },
      { label: "NPR / Hr", val: r.cashPerHour, avg: summary.fleetCashPerHour, max: summary.maxs.cashPerHour },
      { label: "Avg Fare", val: r.avgFare, avg: summary.fleetAvgFare, max: summary.maxs.avgFare },
      { label: "Targets Hit", val: r.totalTargetHits, avg: summary.activeMeans.totalTargetHits || 1, max: targetMaxRef }
    ];

    const cx = 215, cy = 165, radius = 92;
    const n = axes.length;
    const angle = i => (-Math.PI / 2) + (i * 2 * Math.PI) / n;

    const pt = (i, norm) => {
      const a = angle(i);
      const rad = Math.max(0, Math.min(1, norm)) * radius;
      return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
    };

    let rings = "";
    [0.25, 0.5, 0.75, 1].forEach(level => {
      const pts = axes.map((_, i) => pt(i, level).map(v => v.toFixed(1)).join(",")).join(" ");
      rings += `<polygon points="${pts}" fill="none" stroke="#e2e8f0" stroke-width="1"></polygon>`;
    });

    let spokes = "";
    axes.forEach((ax, i) => {
      const a = angle(i);
      const [x2, y2] = pt(i, 1);
      const labelRad = radius + 24;
      const lx = cx + Math.cos(a) * labelRad;
      const ly = cy + Math.sin(a) * labelRad;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const anchor = Math.abs(cosA) < 0.2 ? "middle" : cosA > 0 ? "start" : "end";
      const dy = sinA < -0.6 ? -4 : sinA > 0.6 ? 12 : 4;
      spokes += `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#cbd5e1" stroke-width="1"></line>`;
      spokes += `<text x="${lx.toFixed(1)}" y="${(ly + dy).toFixed(1)}" text-anchor="${anchor}" font-size="11.5" font-weight="700" fill="#334155">${escHtml(ax.label)}</text>`;
    });

    const avgPts = axes.map((ax, i) => pt(i, (ax.avg || 0) / (ax.max || 1)).map(v => v.toFixed(1)).join(",")).join(" ");
    const rCoords = axes.map((ax, i) => pt(i, (ax.val || 0) / (ax.max || 1)));
    const rPts = rCoords.map(c => c.map(v => v.toFixed(1)).join(",")).join(" ");
    const dots = rCoords.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#059669" stroke="#fff" stroke-width="1.2"></circle>`).join("");

    return `
      <svg viewBox="0 0 430 330">
        ${rings}
        ${spokes}
        <polygon points="${avgPts}" fill="rgba(15, 23, 42, 0.08)" stroke="#0f172a" stroke-width="1.8" stroke-dasharray="4,3"></polygon>
        <polygon points="${rPts}" fill="rgba(5, 150, 105, 0.24)" stroke="#059669" stroke-width="2.4"></polygon>
        ${dots}
      </svg>
    `;
  }

  function renderWorkforceRegistry() {
    const wrap = document.getElementById("table-workforce-registry");
    if (!wrap) return;
    const savedList = Object.values(state.riderStatuses).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    if (!savedList.length) {
      wrap.innerHTML = `<p class="muted-note">No riders marked Resigned or On Leave yet. Use the status buttons on any <strong>Individual Rider Scorecard</strong> or the <strong>Workforce</strong> dropdown in <strong>Full Data Explorer</strong> — saved entries automatically stay preserved across all future CSV uploads.</p>`;
      return;
    }

    const currentByPhone = new Map();
    const currentByName = new Map();
    state.allRiders.forEach(r => {
      if (r.phoneKey) currentByPhone.set(r.phoneKey, r);
      if (r.nameKey) currentByName.set(r.nameKey, r);
    });

    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Rider</th>
            <th>Phone</th>
            <th>Last Bike</th>
            <th>Status</th>
            <th>Effective Date</th>
            <th>Note</th>
            <th>Current CSV Presence</th>
            <th class="no-print">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${savedList.map(rec => {
            const match = (rec.phoneKey && currentByPhone.get(rec.phoneKey)) || (rec.nameKey && currentByName.get(rec.nameKey)) || null;
            const meta = WORK_STATUS_META[rec.status] || WORK_STATUS_META.working;
            const presenceBadge = match
              ? match.resignedWithRidesAlert
                ? `<span class="pill pill-bad">In CSV (${match.rides} rides logged!)</span>`
                : `<span class="pill pill-info">In CSV (${match.activeDays}d, ${match.rides} rides)</span>`
              : `<span class="pill pill-neutral">Not in current CSV (Preserved)</span>`;
            return `
              <tr class="${match ? "clickable-row" : ""}" ${match ? `data-open-rider="${escHtml(match.id)}"` : ""}>
                <td><strong>${escHtml(rec.rider)}</strong></td>
                <td>${escHtml(rec.phone || "—")}</td>
                <td><code>${escHtml(rec.lastBike || "—")}</code></td>
                <td><span class="pill ${meta.pillCls}">${escHtml(meta.label)}</span></td>
                <td>${escHtml(formatSavedDateFallback(rec) || "—")}</td>
                <td>${escHtml(rec.note || "—")}</td>
                <td>${presenceBadge}</td>
                <td class="no-print">
                  <button class="btn btn-xs btn-secondary" data-restore-key="${escHtml(rec.key)}" type="button">Restore Working</button>
                  <button class="btn btn-xs btn-ghost" data-remove-key="${escHtml(rec.key)}" type="button" title="Delete saved record">Remove</button>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll("[data-restore-key]").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        removeSavedStatusByKey(btn.dataset.restoreKey);
      });
    });
    wrap.querySelectorAll("[data-remove-key]").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        removeSavedStatusByKey(btn.dataset.removeKey);
      });
    });
  }

  // =========================================================================
  // 10. RENDERING: COMPLIANCE & TELEMETRY TAB
  // =========================================================================
  function renderDailyArchiveTable() {
    const container = document.getElementById("table-daily-archive");
    if (!container) return;

    const dailySnaps = [...getDailySnapshots()].sort((a, b) => b.metadata.startDate.localeCompare(a.metadata.startDate));
    const rangeSnaps = state.snapshots.filter(s => !s.isDaily && s.onDisk);
    const modeNote = state.serverConnected
      ? `<span class="pill pill-ok">Connected to Disk Folder: daily_csvs/</span>`
      : `<span class="pill pill-warn">Offline / file:// Mode (Saved in Browser Storage — run start_dashboard.bat for disk folder)</span>`;

    const msgHtml = state.archiveMessage
      ? `<span class="pill pill-info">${escHtml(state.archiveMessage)}</span>`
      : "";

    const rowsHtml = dailySnaps.length ? `
      <table class="data-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Archive File</th>
            <th class="num">Riders</th>
            <th class="num">Working Active</th>
            <th class="num">Total Rides</th>
            <th class="num">Total Cash (NPR)</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${dailySnaps.map(s => {
            const workingActive = s.riders.filter(r => r.workStatus !== "resigned" && r.activeDays > 0).length;
            const totCash = sum(s.riders.filter(r => r.workStatus !== "resigned").map(r => r.totalCash));
            const totRides = sum(s.riders.filter(r => r.workStatus !== "resigned").map(r => r.rides));
            const isOpen = state.primarySnapshotId === s.id || (state.customDate.active && state.customDate.from === s.metadata.startDate && state.customDate.to === s.metadata.endDate);
            return `
              <tr>
                <td><strong>${escHtml(s.metadata.startDate)}</strong></td>
                <td><code>${escHtml(s.diskFileName || s.fileName)}</code> ${s.onDisk ? `<span class="pill pill-ok">On Disk</span>` : `<span class="pill pill-muted">Bundled</span>`}</td>
                <td class="num">${s.riders.length}</td>
                <td class="num">${workingActive}</td>
                <td class="num">${fmtNum(totRides, 0)}</td>
                <td class="num">${fmtNPR(totCash, 0)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button class="btn btn-secondary btn-xs" data-open-archive="${escHtml(s.id)}" type="button" ${isOpen ? "disabled" : ""}>${isOpen ? "Viewing" : "Open Date"}</button>
                    <button class="btn btn-ghost btn-xs" data-del-archive="${escHtml(s.id)}" type="button" style="color:#dc2626">Delete</button>
                  </div>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    ` : `<p class="muted-note">No 1-day daily CSVs archived yet. Upload individual daily CSV files or an entire folder using <strong>+ Append Folder of Daily CSVs</strong> above.</p>`;

    const spanText = dailySnaps.length >= 2
      ? `${dailySnaps[dailySnaps.length - 1].metadata.startDate} to ${dailySnaps[0].metadata.startDate}`
      : dailySnaps.length === 1
        ? dailySnaps[0].metadata.startDate
        : "None";

    container.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        ${modeNote}
        <span class="pill pill-muted">${dailySnaps.length} daily CSV(s) · Span: ${escHtml(spanText)}</span>
        ${rangeSnaps.length ? `<span class="pill pill-muted">${rangeSnaps.length} range CSV(s) on disk</span>` : ""}
        ${msgHtml}
      </div>
      ${rowsHtml}
    `;

    container.querySelectorAll("[data-open-archive]").forEach(btn => {
      btn.addEventListener("click", () => {
        const s = state.snapshots.find(x => x.id === btn.dataset.openArchive);
        if (!s) return;
        applyCustomDateScope(s.metadata.startDate, s.metadata.endDate, "single");
      });
    });

    container.querySelectorAll("[data-del-archive]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const s = state.snapshots.find(x => x.id === btn.dataset.delArchive);
        if (!s) return;
        await deleteArchiveFile(s);
      });
    });
  }

  function renderComplianceTab(riders, summary) {
    document.getElementById("tab-badge-compliance").textContent = summary.needsAttentionCount;
    renderDailyArchiveTable();
    renderWorkforceRegistry();

    const cards = [
      { accent: "#dc2626", label: "Flagged Riders", main: `${summary.needsAttentionCount} / ${riders.length}`, sub: `${((summary.needsAttentionCount / Math.max(1, riders.length)) * 100).toFixed(1)}% carry Needs Attention` },
      { accent: "#ea580c", label: "Unlisted Bike Exposure", main: `${summary.unlistedRiders.length} riders`, sub: `${fmtNPR(sum(summary.unlistedRiders.map(r => r.cash)))} collected with papers unknown` },
      { accent: "#b91c1c", label: "Findings Waiting", main: `${summary.totalFindingsWaiting} cases`, sub: `Across ${riders.filter(r => r.findingsWaiting > 0).length} riders (0 confirmed)` },
      { accent: "#d97706", label: "Missing Documents", main: `${summary.totalMissingDocs} docs`, sub: `Across ${riders.filter(r => (r.missingDocs || 0) > 0).length} listed riders (0 expired)` },
      { accent: "#7c3aed", label: "Shared-Bike Odometer", main: `${summary.telemetryClusters.length} clusters`, sub: `Raw ${fmtNum(summary.totalKm, 0)} km vs ${fmtNum(summary.dedupKm, 0)} km dedup` }
    ];

    document.getElementById("compliance-summary-cards").innerHTML = cards.map(c => `
      <div class="hero-kpi" style="--accent:${c.accent}">
        <div class="hero-kpi-label">${c.label}</div>
        <div class="hero-kpi-main">${c.main}</div>
        <div class="hero-kpi-sub"><span>${c.sub}</span></div>
      </div>
    `).join("");

    // Findings waiting table
    const fwRows = riders.filter(r => r.findingsWaiting > 0).sort((a, b) => b.findingsWaiting - a.findingsWaiting);
    document.getElementById("table-findings-waiting").innerHTML = fwRows.length ? `
      <table class="data-table">
        <thead><tr><th>Rider</th><th>Bike</th><th class="num">Waiting</th><th class="num">Cash</th><th>Attention Note</th></tr></thead>
        <tbody>
          ${fwRows.map(r => `
            <tr class="clickable-row" data-open-rider="${escHtml(r.id)}">
              <td><strong>${escHtml(r.rider)}</strong> ${workStatusBadgeHtml(r)}</td>
              <td><code>${escHtml(r.bikeDisplay)}</code></td>
              <td class="num"><span class="pill pill-bad">${r.findingsWaiting}</span></td>
              <td class="num">${fmtNPR(r.cash)}</td>
              <td>${escHtml(r.needsAttention)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>` : `<p class="muted-note">No pending findings waiting in this scope.</p>`;

    // Telemetry clusters
    document.getElementById("telemetry-clusters-list").innerHTML = summary.telemetryClusters.length
      ? summary.telemetryClusters.map(c => `
        <div class="cluster-box">
          <div class="cluster-head">
            <span>Shared Telemetry: ${fmtNum(c.kilometers, 1)} km · ${fmtPct(c.utilization, 1)} utilization</span>
            <span class="pill pill-warn">${c.riders.length} riders share this bike</span>
          </div>
          <div class="cluster-riders">
            ${c.riders.map(r => `
              <div class="cluster-rider-link" data-open-rider="${escHtml(r.id)}">
                <span><strong>${escHtml(r.rider)}</strong> · <code>${escHtml(r.bikeDisplay)}</code></span>
                <span class="tabular">${r.activeDays}d · ${r.rides} rides · ${fmtNPR(r.cash)}</span>
              </div>
            `).join("")}
          </div>
        </div>
      `).join("")
      : `<p class="muted-note">No shared odometer clusters detected in this scope.</p>`;

    // Unlisted riders
    const unlisted = [...summary.unlistedRiders].sort((a, b) => b.cash - a.cash);
    document.getElementById("table-unlisted-riders").innerHTML = unlisted.length ? `
      <table class="data-table">
        <thead><tr><th>Rider</th><th>Phone</th><th class="num">Active d</th><th class="num">Rides</th><th class="num">Cash (NPR)</th><th class="num">Hours</th><th class="num">Km</th><th>Possible Bike Match (via Telemetry)</th></tr></thead>
        <tbody>
          ${unlisted.map(r => {
            const match = r.sharedTelemetryPeers.find(p => p.bike);
            return `
              <tr class="clickable-row" data-open-rider="${escHtml(r.id)}">
                <td><strong>${escHtml(r.rider)}</strong> ${workStatusBadgeHtml(r)}</td>
                <td>${escHtml(r.phone)}</td>
                <td class="num">${r.activeDays}</td>
                <td class="num">${r.rides}</td>
                <td class="num">${fmtNPR(r.cash)}</td>
                <td class="num">${r.onlineHours}</td>
                <td class="num">${fmtNum(r.kilometers, 1)}</td>
                <td>${match ? `<span class="pill pill-info">Matches ${escHtml(match.bike)} (${escHtml(match.rider)})</span>` : `<span style="color:#64748b">Needs manual check</span>`}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>` : `<p class="muted-note">All riders in this scope have listed bikes.</p>`;

    // Missing docs
    const missingRows = riders.filter(r => (r.missingDocs || 0) > 0).sort((a, b) => b.missingDocs - a.missingDocs);
    document.getElementById("table-missing-docs").innerHTML = missingRows.length ? `
      <table class="data-table">
        <thead><tr><th>Rider</th><th>Bike</th><th class="num">Missing</th><th>Papers Needed</th></tr></thead>
        <tbody>
          ${missingRows.map(r => `
            <tr class="clickable-row" data-open-rider="${escHtml(r.id)}">
              <td><strong>${escHtml(r.rider)}</strong> ${workStatusBadgeHtml(r)}</td>
              <td><code>${escHtml(r.bikeDisplay)}</code></td>
              <td class="num"><span class="pill ${r.missingDocs >= 3 ? "pill-bad" : "pill-warn"}">${r.missingDocs}</span></td>
              <td>${escHtml(r.missingPapersList.join(", ") || r.needsAttention)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>` : `<p class="muted-note">No missing documents for listed bikes in this scope.</p>`;

    // Mapping & Ghost KM alerts
    const mapAlerts = riders.filter(r => r.mappingIssues >= 5 || (r.rides === 0 && r.kilometers > 0))
      .sort((a, b) => b.mappingIssues - a.mappingIssues);
    document.getElementById("table-mapping-alerts").innerHTML = mapAlerts.length ? `
      <table class="data-table">
        <thead><tr><th>Rider</th><th>Bike</th><th class="num">Mapping Issues</th><th class="num">Rides</th><th class="num">Km</th><th>Alert</th></tr></thead>
        <tbody>
          ${mapAlerts.map(r => `
            <tr class="clickable-row" data-open-rider="${escHtml(r.id)}">
              <td><strong>${escHtml(r.rider)}</strong> ${workStatusBadgeHtml(r)}</td>
              <td><code>${escHtml(r.bikeDisplay)}</code></td>
              <td class="num">${r.mappingIssues}</td>
              <td class="num">${r.rides}</td>
              <td class="num">${fmtNum(r.kilometers, 1)}</td>
              <td>${r.rides === 0 && r.kilometers > 0 ? `<span class="pill pill-bad">Ghost KM (0 rides)</span>` : `<span class="pill pill-warn">High mapping count</span>`}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>` : `<p class="muted-note">No mapping/ghost-km alerts in this scope.</p>`;

    // Row click handlers
    document.querySelectorAll("[data-open-rider]").forEach(el => {
      el.addEventListener("click", () => openRiderProfile(el.dataset.openRider));
    });
  }

  // =========================================================================
  // 11. RENDERING: FULL DATA EXPLORER TABLE
  // =========================================================================
  function renderExplorerTable(riders) {
    const cols = EXPLORER_COLUMNS[state.columnPreset] || EXPLORER_COLUMNS.essentials;
    const sorted = [...riders].sort((a, b) => {
      const av = a[state.sortKey];
      const bv = b[state.sortKey];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "number" && typeof bv === "number") {
        return state.sortDir === "asc" ? av - bv : bv - av;
      }
      return state.sortDir === "asc"
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });

    const formatCell = (r, key) => {
      const v = r[key];
      if (key === "workStatusLabel") {
        return `
          <select class="inline-status-select st-${escHtml(r.workStatus)}" data-inline-status="${escHtml(r.id)}" title="Change persistent workforce status">
            <option value="working" ${r.workStatus === "working" ? "selected" : ""}>Working</option>
            <option value="leave" ${r.workStatus === "leave" ? "selected" : ""}>On Leave</option>
            <option value="resigned" ${r.workStatus === "resigned" ? "selected" : ""}>Resigned</option>
          </select>
        `;
      }
      if (v === null || v === undefined || v === "") return `<span style="color:#94a3b8">—</span>`;
      if (key === "rider") return `<strong>${escHtml(v)}</strong>`;
      if (key === "vehicleType") return v ? `<span class="pill pill-neutral" style="text-transform:capitalize">${escHtml(v)}</span>` : `<span style="color:#94a3b8">—</span>`;
      if (key === "bikeDisplay") return r.isUnlisted ? `<span class="pill pill-warn">Unlisted</span>` : `<code>${escHtml(v)}</code>`;
      if (key === "cashTierLabel") return `<span class="pill ${r.cashTierObj.pillCls}">${escHtml(v)}</span>`;
      if (key === "outsideDiff") {
        const clsDiff = r.isOutsideFlagged ? "pill-bad" : v > 0 ? "pill-warn" : "pill-ok";
        return `<span class="pill ${clsDiff}">${v >= 0 ? "+" : ""}${fmtNum(v, 1)}h</span>`;
      }
      if (key === "needsAttention") return v ? `<span style="color:#b91c1c">${escHtml(v)}</span>` : `<span class="pill pill-ok">Clean</span>`;
      if (["cash", "bonus", "totalCash", "avgDailyCash", "avgDailyBonus", "avgDailyTotalCash", "avgFare", "fares", "faresPerWindowDay", "cashPerHour", "outsideCashPerHour", "cashPerKm"].includes(key)) {
        return fmtNum(v, key === "cash" || key === "fares" ? 0 : 2);
      }
      if (["acceptanceRate", "completedRate", "onlineOrdersPct", "utilization"].includes(key)) return fmtNum(v, 1) + "%";
      if (["avgRidesPerDay", "onlineHours", "avgDailyOnlineHours", "hrsOutside", "kilometers", "avgDailyKm", "ridesPerHour", "kmPerRide"].includes(key)) return fmtNum(v, 1);
      return escHtml(v);
    };

    const wrap = document.getElementById("explorer-table-wrap");
    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>#</th>
            ${cols.map(k => {
              const meta = COLUMN_LABELS[k] || { label: k, num: false };
              const arrow = state.sortKey === k ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
              return `<th class="sortable ${meta.num ? "num" : ""}" data-sort-key="${escHtml(k)}">${escHtml(meta.label)}${arrow}</th>`;
            }).join("")}
          </tr>
        </thead>
        <tbody>
          ${sorted.length ? sorted.map((r, i) => `
            <tr class="clickable-row" data-explorer-rider="${escHtml(r.id)}">
              <td style="color:#64748b">${i + 1}</td>
              ${cols.map(k => {
                const meta = COLUMN_LABELS[k] || { num: false };
                return `<td class="${meta.num ? "num" : ""}">${formatCell(r, k)}</td>`;
              }).join("")}
            </tr>
          `).join("") : `
            <tr><td colspan="${cols.length + 1}" style="text-align:center;padding:24px;color:#64748b">No rider records for the selected date or filters.</td></tr>
          `}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll("[data-sort-key]").forEach(th => {
      th.addEventListener("click", () => {
        const key = th.dataset.sortKey;
        if (state.sortKey === key) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        else { state.sortKey = key; state.sortDir = COLUMN_LABELS[key]?.num ? "desc" : "asc"; }
        renderExplorerTable(state.filteredRiders);
      });
    });

    wrap.querySelectorAll("[data-explorer-rider]").forEach(tr => {
      tr.addEventListener("click", () => openRiderProfile(tr.dataset.explorerRider));
    });

    wrap.querySelectorAll("[data-inline-status]").forEach(sel => {
      sel.addEventListener("click", e => e.stopPropagation());
      sel.addEventListener("change", e => {
        e.stopPropagation();
        const riderObj = state.allRiders.find(x => x.id === sel.dataset.inlineStatus);
        if (riderObj) {
          const st = sel.value;
          setRiderWorkStatus(riderObj, st, getLocalTodayIso(), riderObj.workStatusNote || "");
        }
      });
    });
  }

  function exportFilteredCSV() {
    const cols = EXPLORER_COLUMNS.all;
    const lines = [cols.map(c => `"${COLUMN_LABELS[c]?.label || c}"`).join(",")];
    state.filteredRiders.forEach(r => {
      lines.push(cols.map(c => {
        const val = r[c] ?? "";
        return `"${String(val).replace(/"/g, '""')}"`;
      }).join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `filtered-${state.fileName || "scorecard.csv"}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // =========================================================================
  // 11B. FUEL LOG PARSER, BS->AD CONVERTER, NAME MATCHER & COST-REVENUE TAB
  // =========================================================================
  const BS_CALENDAR = {
    2080: { adStart: "2023-04-14", months: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30] },
    2081: { adStart: "2024-04-13", months: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31] },
    2082: { adStart: "2025-04-14", months: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30] },
    2083: { adStart: "2026-04-14", months: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30] },
    2084: { adStart: "2027-04-14", months: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31] }
  };

  function bsToAdIso(bsIso) {
    const m = String(bsIso || "").trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return "";
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const cfg = BS_CALENDAR[y];
    if (!cfg || mo < 1 || mo > 12 || d < 1 || d > cfg.months[mo - 1]) return "";
    let offset = d - 1;
    for (let i = 0; i < mo - 1; i++) offset += cfg.months[i];
    return addDaysIso(cfg.adStart, offset);
  }

  function loadFuelDataFromStorage() {
    try {
      const rawLogs = localStorage.getItem(FUEL_LOGS_STORAGE_KEY);
      if (rawLogs) {
        const parsed = JSON.parse(rawLogs);
        if (parsed && Array.isArray(parsed.entries)) {
          state.fuelLogs = parsed;
        }
      }
      const rawMaps = localStorage.getItem(FUEL_MAPPINGS_STORAGE_KEY);
      if (rawMaps) {
        const parsed = JSON.parse(rawMaps);
        if (parsed && typeof parsed === "object") state.fuelMappings = parsed;
      }
      const rawPrefs = localStorage.getItem(FUEL_PREFS_STORAGE_KEY);
      if (rawPrefs) {
        const parsed = JSON.parse(rawPrefs);
        if (parsed && typeof parsed === "object") {
          state.costPrefs = { ...state.costPrefs, ...parsed };
        }
      }
    } catch {
      // Ignore storage error
    }
  }

  function saveFuelPrefs() {
    try {
      localStorage.setItem(FUEL_PREFS_STORAGE_KEY, JSON.stringify({
        includeCash: Boolean(state.costPrefs.includeCash),
        includeBonus: Boolean(state.costPrefs.includeBonus),
        dateScope: state.costPrefs.dateScope
      }));
    } catch {
      // Ignore storage error
    }
  }

  function saveFuelLogsToStorage() {
    try {
      localStorage.setItem(FUEL_LOGS_STORAGE_KEY, JSON.stringify(state.fuelLogs));
    } catch {
      // Ignore storage error
    }
    if (state.hasFuelApi && window.location.protocol.startsWith("http")) {
      fetch("/api/fuel-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fuelLogs: state.fuelLogs })
      }).catch(() => {});
    }
  }

  function saveFuelMappingsToStorage() {
    try {
      localStorage.setItem(FUEL_MAPPINGS_STORAGE_KEY, JSON.stringify(state.fuelMappings));
    } catch {
      // Ignore storage error
    }
    if (state.hasFuelApi && window.location.protocol.startsWith("http")) {
      fetch("/api/fuel-mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fuelMappings: state.fuelMappings })
      }).catch(() => {});
    }
  }

  async function syncFuelWithServer() {
    if (!window.location.protocol.startsWith("http")) return;
    try {
      const hResp = await fetch("/api/health", { cache: "no-store" });
      if (!hResp.ok) return;
      const health = await hResp.json();
      state.hasFuelApi = Boolean(health?.hasFuelApi);
      if (!state.hasFuelApi) return;

      const resp = await fetch("/api/fuel-log", { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      const srvLogs = data?.fuelLogs;
      const srvMaps = data?.fuelMappings;

      if (srvLogs && Array.isArray(srvLogs.entries) && srvLogs.entries.length) {
        if (!state.fuelLogs.entries.length || (srvLogs.updatedAt || "") >= (state.fuelLogs.updatedAt || "")) {
          state.fuelLogs = srvLogs;
          try { localStorage.setItem(FUEL_LOGS_STORAGE_KEY, JSON.stringify(srvLogs)); } catch {}
        } else {
          saveFuelLogsToStorage();
        }
      } else if (state.fuelLogs.entries.length) {
        saveFuelLogsToStorage();
      }

      if (srvMaps && typeof srvMaps === "object") {
        const merged = { ...srvMaps };
        let changed = false;
        Object.entries(state.fuelMappings).forEach(([k, loc]) => {
          const sRec = merged[k];
          if (!sRec || (loc?.updatedAt || "") > (sRec?.updatedAt || "")) {
            merged[k] = loc;
            changed = true;
          }
        });
        state.fuelMappings = merged;
        try { localStorage.setItem(FUEL_MAPPINGS_STORAGE_KEY, JSON.stringify(merged)); } catch {}
        if (changed) saveFuelMappingsToStorage();
      }
    } catch {
      // Older server instance fallback: localStorage continues seamlessly
    }
  }

  function colLettersToIdx(ref) {
    const letters = String(ref || "").replace(/[^A-Za-z]/g, "").toUpperCase();
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return Math.max(0, idx - 1);
  }

  function excelSerialToIso(valStr) {
    const num = Number(valStr);
    if (!Number.isFinite(num) || num < 20000 || num > 100000) return String(valStr || "");
    const ms = Date.UTC(1899, 11, 30) + Math.round(num) * 86400000;
    return new Date(ms).toISOString().slice(0, 10);
  }

  async function parseXlsxBufferJS(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    let eocdOffset = -1;
    const minOff = Math.max(0, bytes.length - 65558);
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) throw new Error("Invalid .xlsx file (missing ZIP directory)");

    const cdCount = dv.getUint16(eocdOffset + 10, true);
    let cdOffset = dv.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder("utf-8");
    const entries = new Map();

    for (let i = 0; i < cdCount && cdOffset + 46 <= bytes.length; i++) {
      if (dv.getUint32(cdOffset, true) !== 0x02014b50) break;
      const method = dv.getUint16(cdOffset + 10, true);
      const compSize = dv.getUint32(cdOffset + 20, true);
      const nameLen = dv.getUint16(cdOffset + 28, true);
      const extraLen = dv.getUint16(cdOffset + 30, true);
      const cmtLen = dv.getUint16(cdOffset + 32, true);
      const localOff = dv.getUint32(cdOffset + 42, true);
      const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
      entries.set(name, { name, method, compSize, localOff });
      cdOffset += 46 + nameLen + extraLen + cmtLen;
    }

    const readEntryText = async path => {
      const ent = entries.get(path);
      if (!ent) return "";
      const lNameLen = dv.getUint16(ent.localOff + 26, true);
      const lExtraLen = dv.getUint16(ent.localOff + 28, true);
      const dataStart = ent.localOff + 30 + lNameLen + lExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + ent.compSize);
      if (ent.method === 0) return decoder.decode(slice);
      if (ent.method === 8 && typeof DecompressionStream !== "undefined") {
        const ds = new DecompressionStream("deflate-raw");
        const outBuf = await new Response(new Blob([slice]).stream().pipeThrough(ds)).arrayBuffer();
        return decoder.decode(outBuf);
      }
      throw new Error(`Unsupported ZIP compression method (${ent.method}) in browser mode`);
    };

    const domParser = new DOMParser();
    const sharedStrings = [];
    const ssXml = await readEntryText("xl/sharedStrings.xml");
    if (ssXml) {
      const ssDoc = domParser.parseFromString(ssXml, "application/xml");
      Array.from(ssDoc.getElementsByTagName("si")).forEach(si => {
        const tNodes = Array.from(si.getElementsByTagName("t"));
        sharedStrings.push(tNodes.map(t => t.textContent || "").join(""));
      });
    }

    const relsMap = {};
    const relsXml = await readEntryText("xl/_rels/workbook.xml.rels");
    if (relsXml) {
      const relDoc = domParser.parseFromString(relsXml, "application/xml");
      Array.from(relDoc.getElementsByTagName("Relationship")).forEach(rel => {
        const id = rel.getAttribute("Id") || "";
        let target = (rel.getAttribute("Target") || "").replace(/^\/+/, "");
        if (!target.startsWith("xl/")) target = `xl/${target}`;
        relsMap[id] = target;
      });
    }

    const sheets = [];
    const wbXml = await readEntryText("xl/workbook.xml");
    if (wbXml) {
      const wbDoc = domParser.parseFromString(wbXml, "application/xml");
      Array.from(wbDoc.getElementsByTagName("sheet")).forEach(sh => {
        const name = sh.getAttribute("name") || "";
        const rid = sh.getAttribute("r:id") || sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || "";
        const target = relsMap[rid] || "";
        if (target && entries.has(target)) sheets.push({ name, path: target });
      });
    }
    if (!sheets.length) {
      Array.from(entries.keys()).filter(k => k.startsWith("xl/worksheets/sheet") && k.endsWith(".xml")).sort().forEach(p => {
        sheets.push({ name: p, path: p });
      });
    }

    sheets.sort((a, b) => {
      const rank = s => s.name.trim().toLowerCase() === "fuel log" ? 0 : s.name.toLowerCase().includes("fuel") ? 1 : 2;
      return rank(a) - rank(b);
    });

    const extractSheetRows = async path => {
      const xml = await readEntryText(path);
      const doc = domParser.parseFromString(xml, "application/xml");
      const rowsOut = [];
      let dateColIdx = null;
      Array.from(doc.getElementsByTagName("row")).forEach(rowEl => {
        const cells = {};
        let maxCol = -1;
        Array.from(rowEl.getElementsByTagName("c")).forEach(cEl => {
          const ref = cEl.getAttribute("r") || "";
          const cIdx = ref ? colLettersToIdx(ref) : (maxCol + 1);
          if (cIdx > maxCol) maxCol = cIdx;
          const cType = cEl.getAttribute("t") || "";
          let val = "";
          if (cType === "s") {
            const vEl = cEl.getElementsByTagName("v")[0];
            const sIdx = vEl ? Number(vEl.textContent) : -1;
            val = (sIdx >= 0 && sIdx < sharedStrings.length) ? sharedStrings[sIdx] : "";
          } else if (cType === "inlineStr") {
            const tNodes = Array.from(cEl.getElementsByTagName("t"));
            val = tNodes.map(t => t.textContent || "").join("");
          } else if (cType !== "e") {
            const vEl = cEl.getElementsByTagName("v")[0];
            if (vEl && vEl.textContent !== null) {
              val = vEl.textContent;
              if (dateColIdx !== null && cIdx === dateColIdx && (cType === "" || cType === "n")) {
                val = excelSerialToIso(val);
              }
            }
          }
          cells[cIdx] = String(val || "").trim();
        });
        if (maxCol < 0) return;
        const dense = [];
        for (let c = 0; c <= maxCol; c++) dense.push(cells[c] || "");
        if (dense.some(x => x !== "")) {
          if (dateColIdx === null && dense.filter(Boolean).length >= 3) {
            const idx = dense.findIndex(h => {
              const hl = h.toLowerCase();
              return hl === "date" || hl.startsWith("date ") || hl.startsWith("date(");
            });
            if (idx >= 0) dateColIdx = idx;
          }
          rowsOut.push(dense);
        }
      });
      return rowsOut;
    };

    for (const sh of sheets) {
      const rows = await extractSheetRows(sh.path);
      const isFuel = rows.slice(0, 10).some(r => {
        const j = r.join(" ").toLowerCase();
        return (j.includes("driver") || j.includes("rider")) && (j.includes("petrol") || j.includes("amount") || j.includes("ticket"));
      });
      if (isFuel) return { sheetName: sh.name, rows };
    }
    if (sheets.length) return { sheetName: sheets[0].name, rows: await extractSheetRows(sheets[0].path) };
    throw new Error("No worksheet found inside .xlsx file");
  }

  function computeFuelOdometerChecks(entries) {
    entries.forEach(e => { e.kmAnomaly = ""; e.kmDelta = null; });
    const byVeh = new Map();
    entries.forEach(e => {
      if (!e.vehicleDigits || e.currentKm === null) return;
      if (!byVeh.has(e.vehicleDigits)) byVeh.set(e.vehicleDigits, []);
      byVeh.get(e.vehicleDigits).push(e);
    });
    byVeh.forEach(list => {
      list.sort((a, b) => (a.dateBs || "").localeCompare(b.dateBs || "") || (a.ticketNum || 0) - (b.ticketNum || 0) || a.rowOrder - b.rowOrder);
      for (let i = 1; i < list.length; i++) {
        const prev = list[i - 1];
        const cur = list[i];
        const delta = cur.currentKm - prev.currentKm;
        cur.kmDelta = delta;
        if (delta < 0) {
          cur.kmAnomaly = `KM dropped (${fmtNum(prev.currentKm, 1)} → ${fmtNum(cur.currentKm, 1)})`;
        } else if (delta === 0) {
          cur.kmAnomaly = `Duplicate KM (${fmtNum(cur.currentKm, 1)})`;
        } else if (delta > 1500) {
          cur.kmAnomaly = `Large KM jump (+${fmtNum(delta, 1)} km — check decimal/bike)`;
        }
      }
    });
  }

  function parseFuelLogMatrix(matrix, fileName, sheetName = "Fuel Log") {
    if (!Array.isArray(matrix) || matrix.length < 2) {
      throw new Error("Fuel log appears empty.");
    }
    let headerIdx = -1;
    for (let i = 0; i < Math.min(12, matrix.length); i++) {
      const joined = matrix[i].join(" ").toLowerCase();
      if ((joined.includes("driver") || joined.includes("rider")) && (joined.includes("petrol") || joined.includes("litre") || joined.includes("amount") || joined.includes("ticket"))) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) {
      throw new Error("Could not locate Fuel Log headers (expected Driver Name, Petrol (L), Amount (Rs), Ticket No.).");
    }

    const headers = matrix[headerIdx].map(h => String(h || "").trim());
    const findCol = (...preds) => headers.findIndex(h => {
      const hl = h.toLowerCase();
      return preds.some(p => hl.includes(p));
    });

    const col = {
      row: findCol("row"),
      date: findCol("date"),
      ticket: findCol("ticket"),
      driver: findCol("driver", "rider name"),
      vehicle: findCol("vehicle", "bike"),
      km: findCol("current km", "odometer", "km"),
      petrol: findCol("petrol", "litre", "liter"),
      rate: findCol("rate"),
      amount: findCol("amount"),
      riderSigned: findCol("rider sign"),
      attendantSigned: findCol("attendant sign"),
      notes: findCol("note", "remark")
    };

    const getCell = (row, idx) => (idx >= 0 && idx < row.length) ? String(row[idx] ?? "").trim() : "";

    // Pre-scan any full BS year (e.g. 2083) so truncated MM-DD rows at the bottom inherit it cleanly
    let defaultBsYear = 2083;
    for (let i = headerIdx + 1; i < matrix.length; i++) {
      const rawD = getCell(matrix[i], col.date);
      const ym = rawD.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (ym) {
        defaultBsYear = Number(ym[1]);
        break;
      }
    }
    let lastBsYear = defaultBsYear;

    const entries = [];
    let skippedPlaceholders = 0;
    const dataRows = matrix.slice(headerIdx + 1);

    dataRows.forEach((row, rOffset) => {
      const rowNumText = getCell(row, col.row);
      const rawDate = getCell(row, col.date);
      const rawTicket = getCell(row, col.ticket);
      const rawDriver = getCell(row, col.driver);
      const rawVehicle = getCell(row, col.vehicle);
      const rawKm = getCell(row, col.km);
      const rawPetrol = getCell(row, col.petrol);
      const rawRate = getCell(row, col.rate);
      const rawAmount = getCell(row, col.amount);
      const rawRiderSign = getCell(row, col.riderSigned).toLowerCase();
      const rawAttSign = getCell(row, col.attendantSigned).toLowerCase();
      const rawNotes = getCell(row, col.notes);

      if (rawDriver.toLowerCase() === "total") return;

      const petrolL = parseNum(rawPetrol);
      const rate = parseNum(rawRate);
      let amount = parseNum(String(rawAmount).replace(/\*/g, ""));
      if (amount === null && petrolL !== null && rate !== null) {
        amount = petrolL * rate;
      }

      if (!rawDriver && petrolL === null && amount === null) {
        if (rawTicket) skippedPlaceholders++;
        return;
      }

      let dateBs = "";
      let dateYearInferred = false;
      const fullDm = rawDate.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (fullDm) {
        lastBsYear = Number(fullDm[1]);
        dateBs = `${fullDm[1]}-${String(Number(fullDm[2])).padStart(2, "0")}-${String(Number(fullDm[3])).padStart(2, "0")}`;
      } else {
        const shortDm = rawDate.match(/^(\d{1,2})[-/](\d{1,2})$/);
        if (shortDm) {
          dateYearInferred = true;
          dateBs = `${lastBsYear}-${String(Number(shortDm[1])).padStart(2, "0")}-${String(Number(shortDm[2])).padStart(2, "0")}`;
        }
      }
      const dateAd = dateBs ? bsToAdIso(dateBs) : "";

      const driverClean = rawDriver.replace(/\s+/g, " ").trim();
      const ticketClean = rawTicket.replace(/\s+/g, " ").trim();
      const ticketNum = parseNum(ticketClean);
      const vehDigitsMatch = rawVehicle.replace(/\s+/g, "").match(/\d+/g);
      const vehDigitsAll = vehDigitsMatch ? vehDigitsMatch.join("") : "";
      const vehicleDigits = vehDigitsAll.length > 4 ? vehDigitsAll.slice(-4) : vehDigitsAll;
      const currentKm = parseNum(rawKm);

      const normSign = s => {
        if (!s) return "";
        if (s.startsWith("y")) return "yes";
        if (s.startsWith("n")) return "no";
        return s;
      };

      const driverKey = normalizeSearch(driverClean);
      const entryKey = ticketClean
        ? `t_${ticketClean}`
        : `r_${dateBs}_${driverKey}_${vehicleDigits}_${amount ?? 0}_${rOffset}`;

      entries.push({
        entryKey,
        rowOrder: rOffset,
        sheetRow: rowNumText,
        dateBs,
        dateAd,
        dateYearInferred,
        ticketNo: ticketClean,
        ticketNum,
        driverRaw: driverClean,
        driverKey,
        vehicleRaw: rawVehicle,
        vehicleDigits,
        currentKm,
        petrolL: petrolL ?? 0,
        rate: rate ?? 0,
        amount: amount ?? 0,
        riderSigned: normSign(rawRiderSign),
        attendantSigned: normSign(rawAttSign),
        notes: rawNotes,
        sourceFile: fileName,
        sourceSheet: sheetName,
        kmAnomaly: "",
        kmDelta: null
      });
    });

    if (!entries.length) {
      throw new Error("No populated fuel entries found in Fuel Log.");
    }
    return { entries, skippedPlaceholders };
  }

  function upsertFuelEntries(newEntries, fileName, sheetName) {
    const map = new Map();
    (state.fuelLogs.entries || []).forEach(e => {
      map.set(e.entryKey, e);
    });
    newEntries.forEach(e => {
      map.set(e.entryKey, e);
    });
    const merged = Array.from(map.values()).sort((a, b) =>
      (a.dateBs || "").localeCompare(b.dateBs || "")
      || (a.ticketNum || 0) - (b.ticketNum || 0)
      || a.rowOrder - b.rowOrder
    );
    computeFuelOdometerChecks(merged);

    const files = Array.isArray(state.fuelLogs.files) ? state.fuelLogs.files.filter(f => f.fileName !== fileName) : [];
    files.push({ fileName, sheetName, count: newEntries.length, uploadedAt: new Date().toISOString() });
    state.fuelLogs = {
      files,
      entries: merged,
      updatedAt: new Date().toISOString()
    };
    saveFuelLogsToStorage();
  }

  // ---- Rider Name Normalization & First-Last <-> Last-First Matcher ----
  const FUEL_WORD_CANON = {
    budhathoki: "budathoki",
    abhishek: "abhisek",
    abishek: "abhisek",
    bikesh: "bikash",
    bikosh: "bikash",
    dipak: "deepak",
    pradan: "pradhan",
    pardhan: "pradhan",
    radhan: "pradhan",
    sirjal: "sarjal",
    sanet: "sanit",
    susil: "sushil",
    nishan: "nishant",
    gurg: "gurung"
  };

  const FUEL_FULL_ALIASES = {
    "sirjal sherastha": "sarjal shrish"
  };

  function canonicalFuelWord(w) {
    const clean = String(w || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return FUEL_WORD_CANON[clean] || clean;
  }

  function phoneticFuelWord(w) {
    return canonicalFuelWord(w)
      .replace(/ph/g, "f")
      .replace(/bh/g, "b")
      .replace(/dh/g, "d")
      .replace(/th/g, "t")
      .replace(/sh/g, "s")
      .replace(/ee/g, "i")
      .replace(/oo/g, "u")
      .replace(/aa/g, "a")
      .replace(/(.)\1+/g, "$1");
  }

  function levenshteinDist(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    const dp = Array.from({ length: m + 1 }, (_, i) => i);
    for (let j = 1; j <= n; j++) {
      let prev = dp[0];
      dp[0] = j;
      for (let i = 1; i <= m; i++) {
        const tmp = dp[i];
        dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
        prev = tmp;
      }
    }
    return dp[m];
  }

  function tokenizeFuelName(rawName) {
    const base = normalizeSearch(String(rawName || "").replace(/\./g, " "));
    const aliased = FUEL_FULL_ALIASES[base] || base;
    const rawTokens = aliased.split(/\s+/).filter(Boolean).map(canonicalFuelWord).filter(Boolean);
    const merged = [];
    for (let i = 0; i < rawTokens.length; i++) {
      if (rawTokens[i].length === 1 && i + 1 < rawTokens.length && rawTokens[i + 1].length === 1) {
        merged.push(rawTokens[i] + rawTokens[i + 1]);
        i++;
      } else {
        merged.push(rawTokens[i]);
      }
    }
    return {
      rawKey: normalizeSearch(rawName),
      tokens: rawTokens,
      mergedTokens: merged,
      sortedSig: [...rawTokens].sort().join("|"),
      mergedSortedSig: [...merged].sort().join("|"),
      phoneticSortedSig: [...merged].map(phoneticFuelWord).sort().join("|")
    };
  }

  function getBikeSuffix4(bikeStr) {
    const digits = String(bikeStr || "").replace(/\D/g, "");
    return digits.length >= 4 ? digits.slice(-4) : digits;
  }

  function buildRiderMatchPool(ridersPool) {
    return ridersPool.map(r => ({
      rider: r,
      key: r.phoneKey || r.nameKey,
      bike4: getBikeSuffix4(r.bike),
      tok: tokenizeFuelName(r.rider)
    }));
  }

  function matchFuelDriverToRider(driverRaw, vehicleSet, matchPool) {
    const dKey = normalizeSearch(driverRaw);
    if (!dKey) return { rider: null, matchSource: "unmatched", driverKey: dKey };

    const manual = state.fuelMappings[dKey];
    if (manual?.riderKey === "__NON_FLEET__") {
      return { rider: null, matchSource: "non_fleet", driverKey: dKey };
    }
    if (manual?.riderKey) {
      const found = matchPool.find(x => x.key === manual.riderKey || x.rider.nameKey === manual.riderKey || x.rider.phoneKey === manual.riderKey);
      if (found) return { rider: found.rider, matchSource: "manual", driverKey: dKey };
      return { rider: null, matchSource: "manual_missing", driverKey: dKey };
    }

    const dt = tokenizeFuelName(driverRaw);
    const hasBikeMatch = cand => cand.bike4 && vehicleSet && vehicleSet.has(cand.bike4);

    // 1. Exact unordered token match (First Middle Last <-> Last First Middle)
    const exactCands = matchPool.filter(c =>
      (c.tok.sortedSig && c.tok.sortedSig === dt.sortedSig)
      || (c.tok.mergedSortedSig && c.tok.mergedSortedSig === dt.mergedSortedSig)
    );
    if (exactCands.length === 1) return { rider: exactCands[0].rider, matchSource: "exact", driverKey: dKey };
    if (exactCands.length > 1) {
      const bikeHit = exactCands.find(hasBikeMatch);
      if (bikeHit) return { rider: bikeHit.rider, matchSource: "exact", driverKey: dKey };
    }

    // 2. Phonetic unordered token match
    const phonCands = matchPool.filter(c => c.tok.phoneticSortedSig && c.tok.phoneticSortedSig === dt.phoneticSortedSig);
    if (phonCands.length === 1) return { rider: phonCands[0].rider, matchSource: "fuzzy", driverKey: dKey };
    if (phonCands.length > 1) {
      const bikeHit = phonCands.find(hasBikeMatch);
      if (bikeHit) return { rider: bikeHit.rider, matchSource: "fuzzy", driverKey: dKey };
    }

    // 3. Middle-name subset match (3 tokens <-> 2 tokens when unique or vehicle-confirmed)
    const subsetCands = matchPool.filter(c => {
      const a = dt.mergedTokens.filter(t => t.length >= 2);
      const b = c.tok.mergedTokens.filter(t => t.length >= 2);
      if (a.length < 2 || b.length < 2 || a.length === b.length) return false;
      const small = a.length < b.length ? a : b;
      const large = a.length < b.length ? b : a;
      const largePh = new Set(large.map(phoneticFuelWord));
      return small.every(t => largePh.has(phoneticFuelWord(t)));
    });
    if (subsetCands.length === 1) return { rider: subsetCands[0].rider, matchSource: "middle_subset", driverKey: dKey };
    if (subsetCands.length > 1) {
      const bikeHit = subsetCands.find(hasBikeMatch);
      if (bikeHit) return { rider: bikeHit.rider, matchSource: "middle_subset", driverKey: dKey };
    }

    // 4. Edit-distance <= 1 fuzzy token matching (e.g. minor typos)
    const fuzzyScored = [];
    const dToks = dt.mergedTokens.filter(t => t.length >= 2);
    if (dToks.length >= 2) {
      matchPool.forEach(c => {
        const cToks = c.tok.mergedTokens.filter(t => t.length >= 2);
        if (cToks.length < 2) return;
        const used = new Set();
        let matched = 0;
        let totalDist = 0;
        for (const t1 of dToks) {
          let bestJ = -1;
          let bestD = 99;
          const p1 = phoneticFuelWord(t1);
          for (let j = 0; j < cToks.length; j++) {
            if (used.has(j)) continue;
            const p2 = phoneticFuelWord(cToks[j]);
            const d = p1 === p2 ? 0 : levenshteinDist(p1, p2);
            const maxAllow = Math.min(p1.length, p2.length) >= 4 ? 1 : 0;
            if (d <= maxAllow && d < bestD) {
              bestD = d;
              bestJ = j;
            }
          }
          if (bestJ >= 0) {
            used.add(bestJ);
            matched++;
            totalDist += bestD;
          }
        }
        if (matched === Math.min(dToks.length, cToks.length) && matched >= 2) {
          fuzzyScored.push({ cand: c, totalDist, bikeHit: hasBikeMatch(c) });
        }
      });
    }
    if (fuzzyScored.length === 1) return { rider: fuzzyScored[0].cand.rider, matchSource: "fuzzy", driverKey: dKey };
    if (fuzzyScored.length > 1) {
      fuzzyScored.sort((a, b) => (b.bikeHit - a.bikeHit) || (a.totalDist - b.totalDist));
      if (fuzzyScored[0].bikeHit && !fuzzyScored[1].bikeHit) {
        return { rider: fuzzyScored[0].cand.rider, matchSource: "fuzzy", driverKey: dKey };
      }
    }

    return { rider: null, matchSource: "unmatched", driverKey: dKey };
  }

  function getSelectedRevenue(r) {
    if (!r) return 0;
    return (state.costPrefs.includeCash ? (r.cash || 0) : 0)
      + (state.costPrefs.includeBonus ? (r.bonus || 0) : 0);
  }

  function getCostRevenueFormulaLabel() {
    const parts = [];
    if (state.costPrefs.includeCash) parts.push("Cash");
    if (state.costPrefs.includeBonus) parts.push("Bonus");
    const revStr = parts.length === 2 ? "(Cash + Bonus)" : (parts[0] || "NPR 0");
    return `Net Revenue = ${revStr} − Petrol Cost`;
  }

  function computeCostRevenueAnalysis(ridersInScope) {
    const allEntries = state.fuelLogs.entries || [];
    const sDate = state.metadata.startDate || "";
    const eDate = state.metadata.endDate || "";
    const hasCsvDates = Boolean(sDate && eDate);
    const useDateFilter = state.costPrefs.dateScope === "match" && hasCsvDates;

    const scopedEntries = useDateFilter
      ? allEntries.filter(e => e.dateAd && e.dateAd >= sDate && e.dateAd <= eDate)
      : allEntries;

    // Match against full active roster so global filters accurately split "in view" vs "filtered out"
    const matchPool = buildRiderMatchPool(state.allRiders);
    const scopeRiderSet = new Set(ridersInScope.map(r => r.id));

    // Group drivers first so vehicle tie-breaking sees all bikes used by a driver
    const driverBuckets = new Map();
    scopedEntries.forEach(e => {
      const dk = e.driverKey || normalizeSearch(e.driverRaw);
      if (!driverBuckets.has(dk)) {
        driverBuckets.set(dk, { driverKey: dk, driverRaw: e.driverRaw, vehicles: new Set(), entries: [] });
      }
      const b = driverBuckets.get(dk);
      if (e.vehicleDigits) b.vehicles.add(e.vehicleDigits);
      b.entries.push(e);
    });

    const driverRows = [];
    const riderFuelMap = new Map();
    const unmatchedEntries = [];
    const filteredOutEntries = [];

    driverBuckets.forEach(b => {
      const mRes = matchFuelDriverToRider(b.driverRaw, b.vehicles, matchPool);
      const fills = b.entries.length;
      const litres = sum(b.entries.map(x => x.petrolL));
      const amount = sum(b.entries.map(x => x.amount));
      const inView = mRes.rider ? scopeRiderSet.has(mRes.rider.id) : false;

      driverRows.push({
        driverKey: b.driverKey,
        driverRaw: b.driverRaw,
        vehicles: Array.from(b.vehicles).sort(),
        fills,
        litres,
        amount,
        matchedRider: mRes.rider,
        matchSource: mRes.matchSource,
        inView,
        entries: b.entries
      });

      if (mRes.rider) {
        if (!inView) {
          filteredOutEntries.push(...b.entries);
        } else {
          if (!riderFuelMap.has(mRes.rider.id)) riderFuelMap.set(mRes.rider.id, []);
          riderFuelMap.get(mRes.rider.id).push(...b.entries);
        }
      } else {
        unmatchedEntries.push(...b.entries);
      }
    });

    driverRows.sort((a, b) => {
      const aUn = a.matchSource === "unmatched" || a.matchSource === "manual_missing" ? 0 : 1;
      const bUn = b.matchSource === "unmatched" || b.matchSource === "manual_missing" ? 0 : 1;
      if (aUn !== bUn) return aUn - bUn;
      return b.amount - a.amount || a.driverRaw.localeCompare(b.driverRaw);
    });

    const bsDates = scopedEntries.map(x => x.dateBs).filter(Boolean).sort();
    const adDates = scopedEntries.map(x => x.dateAd).filter(Boolean).sort();

    const riderCostRows = ridersInScope.map(r => {
      const fEntries = (riderFuelMap.get(r.id) || []).sort((a, b) =>
        (a.dateBs || "").localeCompare(b.dateBs || "") || (a.ticketNum || 0) - (b.ticketNum || 0)
      );
      const fills = fEntries.length;
      const litres = sum(fEntries.map(x => x.petrolL));
      const fuelCost = sum(fEntries.map(x => x.amount));
      const selectedRevenue = getSelectedRevenue(r);
      const netProfit = selectedRevenue - fuelCost;
      const riderActiveDays = r.activeDays || 0;
      const revPerDay = riderActiveDays > 0 ? selectedRevenue / riderActiveDays : null;
      const costPerDay = riderActiveDays > 0 ? fuelCost / riderActiveDays : null;
      const netPerDay = riderActiveDays > 0 ? netProfit / riderActiveDays : null;
      const marginPct = selectedRevenue > 0 ? (netProfit / selectedRevenue) * 100 : (fuelCost > 0 ? -100 : 0);
      const fuelRatioPct = selectedRevenue > 0 ? (fuelCost / selectedRevenue) * 100 : (fuelCost > 0 ? 100 : 0);
      const revPerKm = r.kilometers > 0 ? selectedRevenue / r.kilometers : null;
      const fuelCostPerKm = r.kilometers > 0 && fuelCost > 0 ? fuelCost / r.kilometers : null;
      const yangoKmPerL = r.kilometers > 0 && litres > 0 ? r.kilometers / litres : null;
      const revPerFuelRupee = fuelCost > 0 ? selectedRevenue / fuelCost : null;
      const vehiclesUsed = Array.from(new Set(fEntries.map(x => x.vehicleDigits).filter(Boolean))).sort();
      const mappedNames = Array.from(new Set(fEntries.map(x => x.driverRaw).filter(Boolean)));
      const zeroRideBurn = fuelCost > 0 && r.rides === 0;

      return {
        riderObj: r,
        rider: r.rider,
        workStatus: r.workStatus,
        workStatusLabel: r.workStatusLabel,
        workStatusPillCls: r.workStatusPillCls,
        cashTierObj: r.cashTierObj,
        mappedNames,
        fills,
        litres,
        fuelCost,
        cash: r.cash,
        bonus: r.bonus,
        selectedRevenue,
        netProfit,
        revPerDay,
        costPerDay,
        netPerDay,
        marginPct,
        fuelRatioPct,
        kilometers: r.kilometers,
        rides: r.rides,
        activeDays: r.activeDays,
        revPerKm,
        fuelCostPerKm,
        yangoKmPerL,
        revPerFuelRupee,
        vehiclesUsed,
        zeroRideBurn,
        entries: fEntries
      };
    });

    // Per-Bike Cost-Revenue & KM Aggregation
    const bikeAggMap = new Map();
    const ensureBikeBucket = (bikeKey, fullPlate = "") => {
      if (!bikeAggMap.has(bikeKey)) {
        bikeAggMap.set(bikeKey, {
          bikeKey,
          fullPlates: new Set(),
          revenue: 0,
          cash: 0,
          bonus: 0,
          kilometers: 0,
          rides: 0,
          fills: 0,
          litres: 0,
          fuelCost: 0,
          yangoRiders: new Set(),
          fuelDrivers: new Set(),
          seenKmClusters: new Set(),
          activeDates: new Set(),
          riderActiveDays: 0
        });
      }
      const bk = bikeAggMap.get(bikeKey);
      if (fullPlate) bk.fullPlates.add(fullPlate);
      return bk;
    };

    const scopeMatchKeys = new Set(ridersInScope.map(r => r.phoneKey || r.nameKey));
    const isCombinedDailyView = (
      state.primarySnapshotId === DAILY_ARCHIVE_ID
      || (state.customDate.active && (state.customDate.matchType === "daily" || state.customDate.matchType === "partial_daily"))
    );
    const dailySnapsInScope = isCombinedDailyView
      ? getDailySnapshots().filter(s => !hasCsvDates || (s.metadata.startDate >= sDate && s.metadata.endDate <= eDate))
      : [];

    if (dailySnapsInScope.length >= 1) {
      dailySnapsInScope.forEach(snap => {
        const snapDate = snap.metadata.startDate || snap.id;
        snap.riders.forEach(dr => {
          const mk = dr.phoneKey || dr.nameKey;
          if (!scopeMatchKeys.has(mk)) return;
          const bKey = getBikeSuffix4(dr.bike) || "Unlisted";
          const bk = ensureBikeBucket(bKey, dr.bike);
          bk.revenue += getSelectedRevenue(dr);
          bk.cash += dr.cash || 0;
          bk.bonus += dr.bonus || 0;
          bk.rides += dr.rides || 0;
          bk.yangoRiders.add(dr.rider);
          if ((dr.activeDays || 0) > 0) {
            bk.activeDates.add(snapDate);
            bk.riderActiveDays += dr.activeDays;
          }
          if (dr.kilometers > 0) {
            const cKey = `${snapDate}|${dr.kilometers.toFixed(1)}|${(dr.utilization || 0).toFixed(1)}`;
            if (!bk.seenKmClusters.has(cKey)) {
              bk.seenKmClusters.add(cKey);
              bk.kilometers += dr.kilometers;
            }
          }
        });
      });
    } else {
      ridersInScope.forEach(r => {
        const bKey = getBikeSuffix4(r.bike) || "Unlisted";
        const bk = ensureBikeBucket(bKey, r.bike);
        bk.revenue += getSelectedRevenue(r);
        bk.cash += r.cash || 0;
        bk.bonus += r.bonus || 0;
        bk.rides += r.rides || 0;
        bk.yangoRiders.add(r.rider);
        bk.riderActiveDays += (r.activeDays || 0);
        if (r.kilometers > 0) {
          const cKey = `snap|${r.kilometers.toFixed(1)}|${(r.utilization || 0).toFixed(1)}`;
          if (!bk.seenKmClusters.has(cKey)) {
            bk.seenKmClusters.add(cKey);
            bk.kilometers += r.kilometers;
          }
        }
      });
    }

    scopedEntries.forEach(e => {
      const bKey = e.vehicleDigits || "Unknown";
      const bk = ensureBikeBucket(bKey, "");
      bk.fills++;
      bk.litres += e.petrolL;
      bk.fuelCost += e.amount;
      if (e.driverRaw) bk.fuelDrivers.add(e.driverRaw);
    });

    const bikeRows = Array.from(bikeAggMap.values()).map(bk => {
      const netProfit = bk.revenue - bk.fuelCost;
      const bikeActiveDays = dailySnapsInScope.length >= 1
        ? bk.activeDates.size
        : (state.metadata.windowDays > 0 && bk.riderActiveDays > 0
          ? Math.min(state.metadata.windowDays, bk.riderActiveDays)
          : bk.riderActiveDays);
      const revPerDay = bikeActiveDays > 0 ? bk.revenue / bikeActiveDays : null;
      const costPerDay = bikeActiveDays > 0 ? bk.fuelCost / bikeActiveDays : null;
      const netPerDay = bikeActiveDays > 0 ? netProfit / bikeActiveDays : null;
      const fuelRatioPct = bk.revenue > 0 ? (bk.fuelCost / bk.revenue) * 100 : (bk.fuelCost > 0 ? 100 : 0);
      const revPerKm = bk.kilometers > 0 ? bk.revenue / bk.kilometers : null;
      const costPerKm = bk.kilometers > 0 && bk.fuelCost > 0 ? bk.fuelCost / bk.kilometers : null;
      const allPeople = Array.from(new Set([...bk.yangoRiders, ...bk.fuelDrivers]));
      return {
        bike: bk.bikeKey,
        fullPlates: Array.from(bk.fullPlates),
        activeDays: bikeActiveDays,
        revenue: bk.revenue,
        revPerDay,
        fuelCost: bk.fuelCost,
        costPerDay,
        netProfit,
        netPerDay,
        fills: bk.fills,
        litres: bk.litres,
        kilometers: bk.kilometers,
        rides: bk.rides,
        revPerKm,
        costPerKm,
        fuelRatioPct,
        people: allPeople,
        yangoCount: bk.yangoRiders.size,
        fuelDriverCount: bk.fuelDrivers.size
      };
    }).sort((a, b) => b.netProfit - a.netProfit || b.revenue - a.revenue);

    // Daily Fuel vs Revenue series
    const dailySnapsByAd = new Map(getDailySnapshots().map(s => [s.metadata.startDate, s]));
    const dailyMap = new Map();
    scopedEntries.forEach(e => {
      const key = e.dateAd || e.dateBs || "Unknown";
      if (!dailyMap.has(key)) {
        dailyMap.set(key, {
          dateKey: key,
          dateAd: e.dateAd,
          dateBs: e.dateBs,
          fills: 0,
          litres: 0,
          fuelCost: 0,
          revenue: null,
          netProfit: null
        });
      }
      const d = dailyMap.get(key);
      d.fills++;
      d.litres += e.petrolL;
      d.fuelCost += e.amount;
      if (!d.dateBs && e.dateBs) d.dateBs = e.dateBs;
    });
    dailyMap.forEach(d => {
      const snap = d.dateAd ? dailySnapsByAd.get(d.dateAd) : null;
      if (snap) {
        const rev = sum(snap.riders.filter(r => scopeMatchKeys.has(r.phoneKey || r.nameKey) || state.filters.workforce === "all").map(getSelectedRevenue));
        d.revenue = rev;
        d.netProfit = rev - d.fuelCost;
      }
    });
    const dailySeries = Array.from(dailyMap.values()).sort((a, b) => (a.dateKey || "").localeCompare(b.dateKey || ""));

    // Fleet Totals (with per-day and per-km metrics)
    const fleetSummaryScope = computeFleetSummary(ridersInScope);
    const totalSelectedRevenue = sum(riderCostRows.map(x => x.selectedRevenue));
    const totalCashScope = sum(riderCostRows.map(x => x.cash));
    const totalBonusScope = sum(riderCostRows.map(x => x.bonus));
    const fleetKmScope = fleetSummaryScope.dedupKm || sum(riderCostRows.map(x => x.kilometers));
    const matchedFuelCost = sum(riderCostRows.map(x => x.fuelCost));
    const matchedFuelLitres = sum(riderCostRows.map(x => x.litres));
    const unmatchedFuelCost = sum(unmatchedEntries.map(x => x.amount));
    const filteredOutFuelCost = sum(filteredOutEntries.map(x => x.amount));
    const totalFuelCost = matchedFuelCost + unmatchedFuelCost;
    const totalFuelLitres = sum(scopedEntries.map(x => x.petrolL)) - sum(filteredOutEntries.map(x => x.petrolL));
    const totalFills = scopedEntries.length - filteredOutEntries.length;
    const fleetNetProfit = totalSelectedRevenue - totalFuelCost;
    const fleetActiveDays = fleetSummaryScope.totalActiveDays || sum(riderCostRows.map(x => x.activeDays));
    const fleetRevPerDay = fleetActiveDays > 0 ? totalSelectedRevenue / fleetActiveDays : null;
    const fleetCostPerDay = fleetActiveDays > 0 ? totalFuelCost / fleetActiveDays : null;
    const fleetNetPerDay = fleetActiveDays > 0 ? fleetNetProfit / fleetActiveDays : null;
    const fleetMarginPct = totalSelectedRevenue > 0 ? (fleetNetProfit / totalSelectedRevenue) * 100 : (totalFuelCost > 0 ? -100 : 0);
    const fleetFuelRatioPct = totalSelectedRevenue > 0 ? (totalFuelCost / totalSelectedRevenue) * 100 : (totalFuelCost > 0 ? 100 : 0);
    const fleetRevPerRupee = totalFuelCost > 0 ? totalSelectedRevenue / totalFuelCost : null;
    const fleetYangoKmPerL = matchedFuelLitres > 0 && fleetKmScope > 0 ? fleetKmScope / matchedFuelLitres : null;
    const fleetRevPerKm = fleetKmScope > 0 ? totalSelectedRevenue / fleetKmScope : null;
    const fleetCostPerKm = fleetKmScope > 0 && totalFuelCost > 0 ? totalFuelCost / fleetKmScope : null;
    const unmatchedDriverCount = driverRows.filter(d => d.matchSource === "unmatched" || d.matchSource === "manual_missing").length;

    return {
      allEntriesCount: allEntries.length,
      scopedEntriesCount: scopedEntries.length,
      useDateFilter,
      hasCsvDates,
      fleetActiveDays,
      bsSpan: bsDates.length ? `${bsDates[0]} to ${bsDates[bsDates.length - 1]} BS` : "",
      adSpan: adDates.length ? `${adDates[0]} to ${adDates[adDates.length - 1]} AD` : "",
      totalSelectedRevenue,
      totalCashScope,
      totalBonusScope,
      totalFuelCost,
      matchedFuelCost,
      unmatchedFuelCost,
      filteredOutFuelCost,
      totalFuelLitres,
      totalFills,
      fleetNetProfit,
      fleetRevPerDay,
      fleetCostPerDay,
      fleetNetPerDay,
      fleetMarginPct,
      fleetFuelRatioPct,
      fleetRevPerRupee,
      fleetYangoKmPerL,
      fleetKmScope,
      fleetRevPerKm,
      fleetCostPerKm,
      unmatchedDriverCount,
      riderCostRows,
      bikeRows,
      driverRows,
      dailySeries
    };
  }

  function buildCostDailyChartSVG(data) {
    const series = data.dailySeries;
    if (!series.length) {
      return `<p class="muted-note">No daily fuel entries in current date scope.</p>`;
    }
    const width = 920, height = 285, padL = 64, padR = 24, padT = 30, padB = 52;
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const hasRev = series.some(d => d.revenue !== null);
    const maxVal = Math.max(...series.map(d => Math.max(d.fuelCost, d.revenue || 0)), 1000) * 1.15;
    const stepW = plotW / series.length;
    const yPos = v => padT + plotH - (v / maxVal) * plotH;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const y = yPos(val);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", padL); gl.setAttribute("x2", padL + plotW);
      gl.setAttribute("y1", y); gl.setAttribute("y2", y);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);
      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", padL - 8); tl.setAttribute("y", y + 4);
      tl.setAttribute("text-anchor", "end"); tl.setAttribute("font-size", "10.5"); tl.setAttribute("fill", "#64748b");
      tl.textContent = fmtNum(val, 0);
      svg.appendChild(tl);
    }

    const netPts = [];
    series.forEach((d, idx) => {
      const cx = padL + idx * stepW + stepW / 2;
      const g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "svg-interactive");

      const barW = hasRev ? Math.min(18, Math.max(6, stepW * 0.32)) : Math.min(28, Math.max(8, stepW * 0.56));
      if (hasRev && d.revenue !== null) {
        const revH = Math.max(2, (d.revenue / maxVal) * plotH);
        const rBar = document.createElementNS(svgNS, "rect");
        rBar.setAttribute("x", cx - barW - 1);
        rBar.setAttribute("y", yPos(d.revenue));
        rBar.setAttribute("width", barW);
        rBar.setAttribute("height", revH);
        rBar.setAttribute("rx", 3);
        rBar.setAttribute("fill", "#2563eb");
        g.appendChild(rBar);
        if (d.netProfit !== null && d.netProfit >= 0) {
          netPts.push(`${cx.toFixed(1)},${yPos(d.netProfit).toFixed(1)}`);
        }
      }

      const fH = Math.max(2, (d.fuelCost / maxVal) * plotH);
      const fBar = document.createElementNS(svgNS, "rect");
      fBar.setAttribute("x", hasRev ? (cx + 1) : (cx - barW / 2));
      fBar.setAttribute("y", yPos(d.fuelCost));
      fBar.setAttribute("width", barW);
      fBar.setAttribute("height", fH);
      fBar.setAttribute("rx", 3);
      fBar.setAttribute("fill", "#ef4444");
      g.appendChild(fBar);

      if (series.length <= 18 || idx % Math.ceil(series.length / 15) === 0) {
        const lbl = document.createElementNS(svgNS, "text");
        lbl.setAttribute("x", cx); lbl.setAttribute("y", height - 26);
        lbl.setAttribute("text-anchor", "middle"); lbl.setAttribute("font-size", "10"); lbl.setAttribute("font-weight", "700"); lbl.setAttribute("fill", "#334155");
        lbl.textContent = d.dateAd ? formatShortDateName(d.dateAd) : (d.dateBs ? d.dateBs.slice(5) : "");
        svg.appendChild(lbl);

        const sub = document.createElementNS(svgNS, "text");
        sub.setAttribute("x", cx); sub.setAttribute("y", height - 13);
        sub.setAttribute("text-anchor", "middle"); sub.setAttribute("font-size", "9"); sub.setAttribute("fill", "#64748b");
        sub.textContent = d.dateBs ? d.dateBs.slice(5) : "";
        svg.appendChild(sub);
      }

      bindTooltip(g, () => `
        <div class="tt-title">${escHtml(d.dateAd || d.dateBs)} ${d.dateBs && d.dateAd ? `(BS ${escHtml(d.dateBs)})` : ""}</div>
        <div class="tt-row"><span>Fuel Fills:</span><strong>${d.fills} fills (${fmtNum(d.litres, 1)} L)</strong></div>
        <div class="tt-row"><span>Petrol Cost:</span><strong style="color:#fca5a5">${fmtNPR(d.fuelCost, 0)}</strong></div>
        ${d.revenue !== null ? `<div class="tt-row"><span>Selected Revenue:</span><strong style="color:#93c5fd">${fmtNPR(d.revenue, 0)}</strong></div>` : ""}
        ${d.netProfit !== null ? `<div class="tt-row"><span>Net Revenue:</span><strong style="color:${d.netProfit >= 0 ? "#6ee7b7" : "#fca5a5"}">${fmtNPR(d.netProfit, 0)}</strong></div>` : ""}
      `);
      svg.appendChild(g);
    });

    if (netPts.length >= 2) {
      const poly = document.createElementNS(svgNS, "polyline");
      poly.setAttribute("points", netPts.join(" "));
      poly.setAttribute("fill", "none");
      poly.setAttribute("stroke", "#059669");
      poly.setAttribute("stroke-width", "2.2");
      svg.appendChild(poly);
    }

    svg.insertAdjacentHTML("beforeend", `
      <rect x="${padL}" y="6" width="12" height="10" rx="2" fill="#ef4444"></rect>
      <text x="${padL + 17}" y="15" font-size="10.5" font-weight="700" fill="#b91c1c">Petrol Cost (Rs)</text>
      ${hasRev ? `
        <rect x="${padL + 135}" y="6" width="12" height="10" rx="2" fill="#2563eb"></rect>
        <text x="${padL + 152}" y="15" font-size="10.5" font-weight="700" fill="#1d4ed8">Selected Revenue</text>
        <line x1="${padL + 280}" y1="11" x2="${padL + 298}" y2="11" stroke="#059669" stroke-width="2.4"></line>
        <text x="${padL + 303}" y="15" font-size="10.5" font-weight="700" fill="#059669">Daily Net Revenue</text>
      ` : `<text x="${padL + 140}" y="15" font-size="10.5" fill="#64748b">Upload daily scorecard CSVs to overlay daily revenue bars</text>`}
    `);
    return svg;
  }

  function buildCostRiderChartSVG(data) {
    const mode = state.costPrefs.chartMode || "marginAsc";
    let pool = data.riderCostRows.filter(x => x.fuelCost > 0 || x.selectedRevenue > 0);
    if (!pool.length) return `<p class="muted-note">No rider cost/revenue rows to chart.</p>`;

    if (mode === "marginAsc") {
      pool = [...pool].filter(x => x.fuelCost > 0).sort((a, b) => a.netProfit - b.netProfit || b.fuelCost - a.fuelCost);
      if (!pool.length) pool = [...data.riderCostRows].sort((a, b) => a.netProfit - b.netProfit);
    } else if (mode === "fuelDesc") {
      pool = [...pool].filter(x => x.fuelCost > 0).sort((a, b) => b.fuelCost - a.fuelCost || a.netProfit - b.netProfit);
    } else {
      pool = [...pool].sort((a, b) => b.netProfit - a.netProfit);
    }
    const items = pool.slice(0, 16);
    if (!items.length) return `<p class="muted-note">No matched riders with fuel cost in this view.</p>`;

    const rowH = 29, padL = 175, padR = 130, padT = 26, padB = 22;
    const width = 920, height = padT + padB + items.length * rowH;
    const plotW = width - padL - padR;
    const maxAbs = Math.max(...items.map(x => Math.max(Math.abs(x.netProfit), x.selectedRevenue, x.fuelCost)), 1000);
    const hasNeg = items.some(x => x.netProfit < 0);
    const zeroX = hasNeg ? padL + plotW * 0.25 : padL;
    const posW = padL + plotW - zeroX;
    const negW = zeroX - padL;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const zLine = document.createElementNS(svgNS, "line");
    zLine.setAttribute("x1", zeroX); zLine.setAttribute("x2", zeroX);
    zLine.setAttribute("y1", padT - 4); zLine.setAttribute("y2", height - padB);
    zLine.setAttribute("stroke", "#94a3b8"); zLine.setAttribute("stroke-dasharray", "3,3");
    svg.appendChild(zLine);

    items.forEach((item, i) => {
      const y = padT + i * rowH;
      const g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "svg-interactive");
      g.addEventListener("click", () => openRiderProfile(item.riderObj.id));

      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", padL - 10); lbl.setAttribute("y", y + 17);
      lbl.setAttribute("text-anchor", "end"); lbl.setAttribute("font-size", "11.5"); lbl.setAttribute("font-weight", "600");
      lbl.setAttribute("fill", "#0f172a");
      lbl.textContent = item.rider.length > 22 ? item.rider.slice(0, 21) + "…" : item.rider;
      g.appendChild(lbl);

      const val = item.netProfit;
      const barColor = val >= 0 ? "#059669" : "#dc2626";
      let barX = zeroX;
      let barW = 0;
      if (val >= 0) {
        barW = Math.max(2, (val / maxAbs) * posW);
      } else {
        barW = Math.max(2, (Math.abs(val) / maxAbs) * negW);
        barX = zeroX - barW;
      }

      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", barX); rect.setAttribute("y", y + 5);
      rect.setAttribute("width", barW); rect.setAttribute("height", 17);
      rect.setAttribute("rx", 4); rect.setAttribute("fill", barColor);
      g.appendChild(rect);

      const vLbl = document.createElementNS(svgNS, "text");
      vLbl.setAttribute("x", val >= 0 ? (barX + barW + 6) : (zeroX + 6));
      vLbl.setAttribute("y", y + 17);
      vLbl.setAttribute("font-size", "11"); vLbl.setAttribute("font-weight", "700");
      vLbl.setAttribute("fill", barColor);
      vLbl.textContent = `${fmtNPR(val, 0)} (Fuel ${fmtNum(item.fuelCost, 0)})`;
      g.appendChild(vLbl);

      bindTooltip(g, () => `
        <div class="tt-title">${escHtml(item.rider)}</div>
        <div class="tt-sub">${item.fills} fuel fill(s) · ${fmtNum(item.litres, 1)} L</div>
        <div class="tt-row"><span>Selected Revenue:</span><strong>${fmtNPR(item.selectedRevenue, 0)}</strong></div>
        <div class="tt-row"><span>Petrol Cost:</span><strong style="color:#fca5a5">${fmtNPR(item.fuelCost, 0)}</strong></div>
        <div class="tt-row"><span>Net Revenue:</span><strong style="color:${val >= 0 ? "#6ee7b7" : "#fca5a5"}">${fmtNPR(val, 0)} (${item.marginPct.toFixed(1)}%)</strong></div>
        <div style="margin-top:4px;color:#93c5fd;font-size:11px">Click to open 1-on-1 Scorecard →</div>
      `);
      svg.appendChild(g);
    });

    return svg;
  }

  function exportCostRevenueCSV(data) {
    const headers = [
      "Rider", "Workforce Status", "Cash Tier", "Mapped Fuel Driver", "Fuel Fills",
      "Petrol (L)", "Total Cost (NPR)", "Cost / Active Day (NPR)", "Cash (NPR)", "Bonus (NPR)",
      "Total Revenue (NPR)", "Rev / Active Day (NPR)", "Net Revenue (NPR)", "Net Rev / Active Day (NPR)",
      "Net Margin (%)", "Fuel % of Revenue", "Active Days", "Rides", "KM",
      "Rev / KM (NPR)", "Cost / KM (NPR)", "Vehicles Used"
    ];
    const lines = [headers.map(h => `"${h}"`).join(",")];
    data.riderCostRows.forEach(r => {
      const vals = [
        r.rider, r.workStatusLabel, r.cashTierObj.label, r.mappedNames.join(" / "),
        r.fills, r.litres.toFixed(1), r.fuelCost.toFixed(0),
        r.costPerDay !== null ? r.costPerDay.toFixed(2) : "",
        r.cash.toFixed(2), r.bonus.toFixed(2), r.selectedRevenue.toFixed(2),
        r.revPerDay !== null ? r.revPerDay.toFixed(2) : "",
        r.netProfit.toFixed(2),
        r.netPerDay !== null ? r.netPerDay.toFixed(2) : "",
        r.marginPct.toFixed(1),
        r.fuelRatioPct.toFixed(1), r.activeDays, r.rides, r.kilometers.toFixed(1),
        r.revPerKm !== null ? r.revPerKm.toFixed(2) : "",
        r.fuelCostPerKm !== null ? r.fuelCostPerKm.toFixed(2) : "",
        r.vehiclesUsed.join(" ")
      ];
      lines.push(vals.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cost-revenue-${state.metadata.startDate || "report"}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function buildRiderFuelCardHtml(r, scope = null) {
    const allEntries = state.fuelLogs.entries || [];
    if (!allEntries.length) return "";
    const sDate = scope?.startDate || state.metadata.startDate || "";
    const eDate = scope?.endDate || state.metadata.endDate || "";
    const useDateFilter = state.costPrefs.dateScope === "match" && Boolean(sDate && eDate);
    const scopedEntries = useDateFilter
      ? allEntries.filter(e => e.dateAd && e.dateAd >= sDate && e.dateAd <= eDate)
      : allEntries;

    const matchPool = buildRiderMatchPool(scope?.riders || state.allRiders);
    const driverMap = new Map();
    scopedEntries.forEach(e => {
      if (!driverMap.has(e.driverKey)) driverMap.set(e.driverKey, { driverRaw: e.driverRaw, vehicles: new Set(), entries: [] });
      const b = driverMap.get(e.driverKey);
      if (e.vehicleDigits) b.vehicles.add(e.vehicleDigits);
      b.entries.push(e);
    });

    const rTargetKey = r.phoneKey || r.nameKey;
    const matchedEntries = [];
    driverMap.forEach(b => {
      const m = matchFuelDriverToRider(b.driverRaw, b.vehicles, matchPool);
      if (m.rider && (m.rider.id === r.id || (rTargetKey && (m.rider.phoneKey || m.rider.nameKey) === rTargetKey))) {
        matchedEntries.push(...b.entries);
      }
    });
    matchedEntries.sort((a, b) => (a.dateBs || "").localeCompare(b.dateBs || "") || (a.ticketNum || 0) - (b.ticketNum || 0));

    const fills = matchedEntries.length;
    const litres = sum(matchedEntries.map(x => x.petrolL));
    const fuelCost = sum(matchedEntries.map(x => x.amount));
    const selectedRev = getSelectedRevenue(r);
    const netProfit = selectedRev - fuelCost;
    const activeDays = r.activeDays || 0;
    const revPerDay = activeDays > 0 ? selectedRev / activeDays : null;
    const costPerDay = activeDays > 0 ? fuelCost / activeDays : null;
    const netPerDay = activeDays > 0 ? netProfit / activeDays : null;
    const fuelPct = selectedRev > 0 ? (fuelCost / selectedRev) * 100 : (fuelCost > 0 ? 100 : 0);
    const revPerKm = r.kilometers > 0 ? selectedRev / r.kilometers : null;
    const costPerKm = r.kilometers > 0 && fuelCost > 0 ? fuelCost / r.kilometers : null;
    const vehicles = Array.from(new Set(matchedEntries.map(x => x.vehicleDigits).filter(Boolean))).join(", ") || "—";

    return `
      <section class="card panel cost-rider-card" style="margin-top:16px">
        <div class="panel-header">
          <div>
            <h3>Petrol Cost &amp; Net Revenue Breakdown</h3>
            <p class="panel-sub">${escHtml(getCostRevenueFormulaLabel())} · Active days: ${activeDays}d${activeDays > 0 ? ` (avg ÷${activeDays}d)` : ""} · ${useDateFilter ? `Matched ${escHtml(sDate)} – ${escHtml(eDate)}` : "All Loaded Fuel Dates"}</p>
          </div>
          <div class="cost-control-group no-print">
            <label class="toggle-check cost-rev-toggle">
              <input type="checkbox" data-rider-cost-toggle="cash" ${state.costPrefs.includeCash ? "checked" : ""} />
              <span>Cash</span>
            </label>
            <label class="toggle-check cost-rev-toggle">
              <input type="checkbox" data-rider-cost-toggle="bonus" ${state.costPrefs.includeBonus ? "checked" : ""} />
              <span>Bonus</span>
            </label>
          </div>
        </div>
        <div class="cost-rider-kpis">
          <div class="cost-mini-stat">
            <div class="cms-lbl">Revenue (Total &amp; /Active d)</div>
            <div class="cms-val">${fmtNPR(selectedRev, 0)}</div>
            <div class="cms-sub">${revPerDay !== null ? `${fmtNPR(revPerDay, 0)}/active d` : "0 active days"} · Cash ${fmtNPR(r.cash, 0)} · Bonus ${fmtNPR(r.bonus, 0)}</div>
          </div>
          <div class="cost-mini-stat">
            <div class="cms-lbl">Petrol Cost (Total &amp; /Active d)</div>
            <div class="cms-val" style="color:#dc2626">${fmtNPR(fuelCost, 0)}</div>
            <div class="cms-sub">${costPerDay !== null ? `${fmtNPR(costPerDay, 0)}/active d` : "0 active days"} · ${fills} fills (${fmtNum(litres, 1)} L) · ${escHtml(vehicles)}</div>
          </div>
          <div class="cost-mini-stat">
            <div class="cms-lbl">Net Revenue (Total &amp; /Active d)</div>
            <div class="cms-val" style="color:${netProfit >= 0 ? "#059669" : "#dc2626"}">${fmtNPR(netProfit, 0)}</div>
            <div class="cms-sub">${netPerDay !== null ? `${fmtNPR(netPerDay, 0)}/active d` : "—"} · Margin: ${selectedRev > 0 ? `${((netProfit / selectedRev) * 100).toFixed(1)}%` : "0.0%"} · Fuel ${fuelPct.toFixed(1)}%</div>
          </div>
          <div class="cost-mini-stat">
            <div class="cms-lbl">Rev / KM &amp; Cost / KM</div>
            <div class="cms-val">${revPerKm !== null ? `${fmtNPR(revPerKm, 2)}/km` : "—"}</div>
            <div class="cms-sub">Cost: ${costPerKm !== null ? `${fmtNPR(costPerKm, 2)}/km` : "—"} · ${fmtNum(r.kilometers, 1)} km</div>
          </div>
        </div>
        ${matchedEntries.length ? `
          <div class="mini-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date (BS / AD)</th>
                  <th>Ticket #</th>
                  <th>Vehicle</th>
                  <th class="num">Current KM</th>
                  <th class="num">Petrol (L)</th>
                  <th class="num">Amount (Rs)</th>
                  <th>Signatures</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                ${matchedEntries.map(e => `
                  <tr>
                    <td><strong>${escHtml(e.dateBs || "—")}</strong>${e.dateAd ? ` <span style="color:#64748b">(${escHtml(e.dateAd.slice(5))})</span>` : ""}</td>
                    <td><code>${escHtml(e.ticketNo || "—")}</code></td>
                    <td><code>${escHtml(e.vehicleDigits || e.vehicleRaw || "—")}</code></td>
                    <td class="num">${e.currentKm !== null ? fmtNum(e.currentKm, 1) : "—"}</td>
                    <td class="num">${fmtNum(e.petrolL, 1)}</td>
                    <td class="num"><strong>${fmtNPR(e.amount, 0)}</strong></td>
                    <td>R: ${escHtml(e.riderSigned || "—")} · A: ${escHtml(e.attendantSigned || "—")}</td>
                    <td style="font-size:11.5px;color:#475569">${escHtml(e.notes || e.kmAnomaly || "—")}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        ` : `<p class="muted-note" style="margin:0">No fuel tickets matched to ${escHtml(r.rider)} in the selected date scope.</p>`}
      </section>
    `;
  }

  function renderCostTab(riders) {
    const bodyEl = document.getElementById("cost-content-body");
    const badgeEl = document.getElementById("tab-badge-cost");
    const metaPill = document.getElementById("cost-meta-pill");
    const formulaPill = document.getElementById("cost-formula-pill");
    const bannerEl = document.getElementById("cost-date-banner");
    const clearBtn = document.getElementById("btn-clear-fuel-log");
    const exportBtn = document.getElementById("btn-export-cost-csv");

    const incCashChk = document.getElementById("cost-include-cash");
    const incBonusChk = document.getElementById("cost-include-bonus");
    if (incCashChk) incCashChk.checked = Boolean(state.costPrefs.includeCash);
    if (incBonusChk) incBonusChk.checked = Boolean(state.costPrefs.includeBonus);
    if (formulaPill) formulaPill.textContent = getCostRevenueFormulaLabel();

    document.querySelectorAll("[data-cost-scope]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.costScope === state.costPrefs.dateScope);
    });

    if (!bodyEl) return;
    const allCount = (state.fuelLogs.entries || []).length;
    if (clearBtn) clearBtn.classList.toggle("hidden", allCount === 0);
    if (exportBtn) exportBtn.classList.toggle("hidden", allCount === 0);

    if (!allCount) {
      if (metaPill) {
        metaPill.textContent = "No Fuel Log Loaded";
        metaPill.className = "pill pill-neutral";
      }
      if (badgeEl) badgeEl.textContent = "0";
      if (bannerEl) {
        bannerEl.textContent = "Upload your Fuel Log workbook (.xlsx) or CSV export to analyze petrol expenses, per-rider net revenue, vehicle mileage, and name matching.";
      }
      bodyEl.innerHTML = `
        <section class="card panel cost-empty-state">
          <h3>Attach Your Petrol Ticket Workbook (.xlsx or .csv)</h3>
          <p>
            Upload your <strong>Fuel Log</strong> spreadsheet directly to match rider names (automatically reconciling
            <code>First [Middle] Last</code> in the fuel sheet with <code>Last First [Middle]</code> in your Yango CSVs),
            convert Nepali <strong>BS dates</strong> to Gregorian <strong>AD dates</strong>, and calculate net revenue per rider and across the fleet.
          </p>
          <label class="btn btn-primary" for="fuel-file-input">Upload Fuel Log (.xlsx / .csv)</label>
        </section>
      `;
      return;
    }

    const data = computeCostRevenueAnalysis(riders);
    if (badgeEl) badgeEl.textContent = String(data.unmatchedDriverCount || data.scopedEntriesCount);
    if (metaPill) {
      metaPill.textContent = `${data.scopedEntriesCount} / ${data.allEntriesCount} fills${data.bsSpan ? ` · ${data.bsSpan}` : ""}`;
      metaPill.className = data.scopedEntriesCount > 0 ? "pill pill-ok" : "pill pill-warn";
    }
    if (bannerEl) {
      bannerEl.textContent = data.scopedEntriesCount
        ? `Showing ${data.scopedEntriesCount} fuel fills (${data.bsSpan || "No BS date"}${data.adSpan ? ` · ${data.adSpan}` : ""}) across ${riders.length} riders in view.`
        : `Loaded ${data.allEntriesCount} fuel fills, but 0 fall inside ${state.metadata.startDate} to ${state.metadata.endDate}.`;
    }

    if (data.scopedEntriesCount === 0 && data.useDateFilter) {
      bodyEl.innerHTML = `
        <section class="card panel cost-empty-state">
          <h3>No Fuel Entries Inside ${escHtml(state.metadata.startDate)} – ${escHtml(state.metadata.endDate)}</h3>
          <p>
            You have <strong>${data.allEntriesCount} fuel fills</strong> loaded, but none fall inside the currently selected CSV date window.
            Switch to <strong>All Fuel Dates</strong> to analyze the loaded fuel log against the current report, or select a matching Yango CSV date range.
          </p>
          <button id="btn-cost-switch-all-dates" class="btn btn-primary" type="button">Show All Loaded Fuel Dates (${data.allEntriesCount} fills)</button>
        </section>
      `;
      document.getElementById("btn-cost-switch-all-dates")?.addEventListener("click", () => {
        state.costPrefs.dateScope = "all";
        saveFuelPrefs();
        renderAll();
      });
      return;
    }

    // Brief banner
    const withFuelRows = data.riderCostRows.filter(x => x.fuelCost > 0);
    const topNetRider = [...data.riderCostRows].sort((a, b) => b.netProfit - a.netProfit)[0];
    const lowestNetRider = [...withFuelRows].sort((a, b) => a.netProfit - b.netProfit)[0];

    const revBasisTxt = state.costPrefs.includeCash && state.costPrefs.includeBonus
      ? "Cash + Bonus"
      : state.costPrefs.includeCash
        ? "Cash"
        : state.costPrefs.includeBonus
          ? "Bonus"
          : "NPR 0";

    const briefHtml = `
      <article class="brief-banner">
        <div>
          <h3>Fleet Petrol Cost &amp; Net Revenue Brief · ${escHtml(data.useDateFilter ? state.metadata.period : (data.bsSpan || "All Fuel Dates"))}</h3>
          <p>
            Selected revenue (<strong>${escHtml(revBasisTxt)}</strong>) totals
            <strong>${fmtNPR(data.totalSelectedRevenue, 0)}</strong> (<strong>${data.fleetRevPerDay !== null ? `${fmtNPR(data.fleetRevPerDay, 0)}/active d` : "—"}</strong> across ${data.fleetActiveDays} active rider-d) against
            <strong>${fmtNPR(data.totalFuelCost, 0)}</strong> in company petrol expenses (<strong>${data.fleetCostPerDay !== null ? `${fmtNPR(data.fleetCostPerDay, 0)}/active d` : "—"}</strong> · ${data.totalFills} fills),
            yielding a fleet net revenue of <strong>${fmtNPR(data.fleetNetProfit, 0)}</strong> (<strong>${data.fleetNetPerDay !== null ? `${fmtNPR(data.fleetNetPerDay, 0)}/active d` : "—"}</strong> · <strong>${data.fleetMarginPct.toFixed(1)}% margin</strong>).
            Fleet unit economics: <strong>${data.fleetRevPerKm !== null ? `${fmtNPR(data.fleetRevPerKm, 2)}/km` : "—"} rev</strong> vs.
            <strong>${data.fleetCostPerKm !== null ? `${fmtNPR(data.fleetCostPerKm, 2)}/km` : "—"} fuel</strong>.
            ${topNetRider ? `Highest net rider: <strong>${escHtml(topNetRider.rider)}</strong> (${fmtNPR(topNetRider.netProfit, 0)}).` : ""}
            ${lowestNetRider && lowestNetRider.netProfit < 0 ? ` Watch-out: <strong>${escHtml(lowestNetRider.rider)}</strong> is net negative at <strong>${fmtNPR(lowestNetRider.netProfit, 0)}</strong>.` : ""}
            ${data.unmatchedDriverCount ? ` <strong>${data.unmatchedDriverCount} fuel driver(s)</strong> (${fmtNPR(data.unmatchedFuelCost, 0)}) need name mapping below.` : ""}
          </p>
        </div>
        <div class="brief-stats">
          <div class="brief-stat-item">
            <div class="brief-stat-label">Rev / Active Day (÷${data.fleetActiveDays}d)</div>
            <div class="brief-stat-val">${data.fleetRevPerDay !== null ? fmtNPR(data.fleetRevPerDay, 0) : "—"}</div>
          </div>
          <div class="brief-stat-item">
            <div class="brief-stat-label">Cost / Active Day (÷${data.fleetActiveDays}d)</div>
            <div class="brief-stat-val">${data.fleetCostPerDay !== null ? fmtNPR(data.fleetCostPerDay, 0) : "—"}</div>
          </div>
          <div class="brief-stat-item">
            <div class="brief-stat-label">Rev / Cost per KM</div>
            <div class="brief-stat-val">${data.fleetRevPerKm !== null ? `Rs ${data.fleetRevPerKm.toFixed(1)}` : "—"} / ${data.fleetCostPerKm !== null ? `Rs ${data.fleetCostPerKm.toFixed(1)}` : "—"}</div>
          </div>
        </div>
      </article>
    `;

    // Hero KPIs
    const heroHtml = `
      <div class="hero-kpi-grid cost-hero-grid">
        <div class="hero-kpi kpi-blue">
          <div class="kpi-label">Revenue (Total &amp; /Active Day)</div>
          <div class="kpi-value">${fmtNPR(data.totalSelectedRevenue, 0)}</div>
          <div class="kpi-sub">${data.fleetRevPerDay !== null ? `${fmtNPR(data.fleetRevPerDay, 0)}/active d (÷${data.fleetActiveDays}d)` : "0 active days"} · Cash ${fmtNPR(data.totalCashScope, 0)} + Bonus ${fmtNPR(data.totalBonusScope, 0)}</div>
        </div>
        <div class="hero-kpi kpi-coral">
          <div class="kpi-label">Petrol Cost (Total &amp; /Active Day)</div>
          <div class="kpi-value">${fmtNPR(data.totalFuelCost, 0)}</div>
          <div class="kpi-sub">${data.fleetCostPerDay !== null ? `${fmtNPR(data.fleetCostPerDay, 0)}/active d (÷${data.fleetActiveDays}d)` : "0 active days"} · ${data.totalFills} fills (${fmtNum(data.totalFuelLitres, 1)} L)</div>
        </div>
        <div class="hero-kpi ${data.fleetNetProfit >= 0 ? "kpi-emerald" : "kpi-coral"}">
          <div class="kpi-label">Net Revenue (Total &amp; /Active Day)</div>
          <div class="kpi-value">${fmtNPR(data.fleetNetProfit, 0)}</div>
          <div class="kpi-sub">${data.fleetNetPerDay !== null ? `${fmtNPR(data.fleetNetPerDay, 0)}/active d` : "—"} · Margin: ${data.fleetMarginPct.toFixed(1)}%</div>
        </div>
        <div class="hero-kpi kpi-blue">
          <div class="kpi-label">Fleet Revenue / KM</div>
          <div class="kpi-value">${data.fleetRevPerKm !== null ? `${fmtNPR(data.fleetRevPerKm, 2)}/km` : "—"}</div>
          <div class="kpi-sub">${fmtNum(data.fleetKmScope, 1)} dedup km across ${data.bikeRows.length} bike(s)</div>
        </div>
        <div class="hero-kpi kpi-amber">
          <div class="kpi-label">Fleet Petrol Cost / KM</div>
          <div class="kpi-value">${data.fleetCostPerKm !== null ? `${fmtNPR(data.fleetCostPerKm, 2)}/km` : "—"}</div>
          <div class="kpi-sub">Fuel ${data.fleetFuelRatioPct.toFixed(1)}% of rev · ${data.fleetYangoKmPerL !== null ? `${data.fleetYangoKmPerL.toFixed(1)} km/L` : "—"}</div>
        </div>
        <div class="hero-kpi ${data.unmatchedDriverCount ? "kpi-amber" : "kpi-navy"}">
          <div class="kpi-label">Return &amp; Name Mapping</div>
          <div class="kpi-value">${data.fleetRevPerRupee !== null ? `Rs ${data.fleetRevPerRupee.toFixed(2)}` : "—"} <small style="font-size:12px;font-weight:600;color:#64748b">/ Rs 1 fuel</small></div>
          <div class="kpi-sub">${data.unmatchedDriverCount} unmapped driver(s) · Unmatched: ${fmtNPR(data.unmatchedFuelCost, 0)}</div>
        </div>
      </div>
    `;

    // Filtered & Sorted Per-Rider Table
    let rRows = [...data.riderCostRows];
    if (state.costPrefs.riderFilter === "withFuel") rRows = rRows.filter(x => x.fills > 0);
    else if (state.costPrefs.riderFilter === "negativeNet") rRows = rRows.filter(x => x.netProfit < 0);
    else if (state.costPrefs.riderFilter === "highRatio") rRows = rRows.filter(x => x.fuelRatioPct > 35 && x.fills > 0);

    const sk = state.costPrefs.sortKey || "netProfit";
    const sd = state.costPrefs.sortDir === "asc" ? 1 : -1;
    rRows.sort((a, b) => {
      const av = a[sk], bv = b[sk];
      if (typeof av === "string" && typeof bv === "string") return sd * av.localeCompare(bv);
      return sd * ((av ?? -Infinity) - (bv ?? -Infinity));
    });

    const costCols = [
      { key: "rider", label: "Rider", num: false },
      { key: "activeDays", label: "Active d", num: true },
      { key: "selectedRevenue", label: "Total Rev", num: true },
      { key: "revPerDay", label: "Rev / Day", num: true },
      { key: "fuelCost", label: "Total Cost", num: true },
      { key: "costPerDay", label: "Cost / Day", num: true },
      { key: "netProfit", label: "Net Revenue", num: true },
      { key: "netPerDay", label: "Net / Day", num: true },
      { key: "kilometers", label: "KM", num: true },
      { key: "revPerKm", label: "Rev / km", num: true },
      { key: "fuelCostPerKm", label: "Cost / km", num: true },
      { key: "fuelRatioPct", label: "Fuel %", num: true }
    ];

    // Filtered & Sorted Per-Bike Table
    const withFuelBikes = data.bikeRows.filter(x => x.fills > 0);
    let bRows = [...data.bikeRows];
    if (state.costPrefs.bikeFilter === "withFuel") bRows = bRows.filter(x => x.fills > 0);
    else if (state.costPrefs.bikeFilter === "negativeNet") bRows = bRows.filter(x => x.netProfit < 0);
    else if (state.costPrefs.bikeFilter === "highRatio") bRows = bRows.filter(x => x.fuelRatioPct > 35 && x.fills > 0);

    const bsk = state.costPrefs.bikeSortKey || "netProfit";
    const bsd = state.costPrefs.bikeSortDir === "asc" ? 1 : -1;
    bRows.sort((a, b) => {
      const av = a[bsk], bv = b[bsk];
      if (typeof av === "string" && typeof bv === "string") return bsd * av.localeCompare(bv);
      return bsd * ((av ?? -Infinity) - (bv ?? -Infinity));
    });

    const bikeCols = [
      { key: "bike", label: "Bike", num: false },
      { key: "activeDays", label: "Active d", num: true },
      { key: "revenue", label: "Total Rev", num: true },
      { key: "revPerDay", label: "Rev / Day", num: true },
      { key: "fuelCost", label: "Total Cost", num: true },
      { key: "costPerDay", label: "Cost / Day", num: true },
      { key: "netProfit", label: "Net Revenue", num: true },
      { key: "netPerDay", label: "Net / Day", num: true },
      { key: "kilometers", label: "KM", num: true },
      { key: "revPerKm", label: "Rev / km", num: true },
      { key: "costPerKm", label: "Cost / km", num: true },
      { key: "fuelRatioPct", label: "Fuel %", num: true }
    ];

    // Driver mapping table rows
    const riderSelectOpts = [...state.allRiders]
      .sort((a, b) => a.rider.localeCompare(b.rider))
      .map(r => ({ key: r.phoneKey || r.nameKey, label: `${r.rider}${r.bike ? ` (${r.bike})` : ""}` }));
    const shownDrivers = state.costPrefs.mapFilter === "unmatched"
      ? data.driverRows.filter(d => d.matchSource === "unmatched" || d.matchSource === "manual_missing")
      : data.driverRows;

    bodyEl.innerHTML = `
      ${briefHtml}
      ${heroHtml}

      <div class="charts-grid">
        <section class="card panel chart-card chart-wide">
          <div class="panel-header">
            <div>
              <h3>Daily Revenue vs. Petrol Cost &amp; Net Revenue</h3>
              <p class="panel-sub">Compares daily petrol spend (BS converted to AD) against daily rider revenue when daily CSVs are loaded.</p>
            </div>
          </div>
          <div id="chart-cost-daily" class="chart-container"></div>
        </section>

        <section class="card panel chart-card chart-wide">
          <div class="panel-header">
            <div>
              <h3>Per-Rider Net Revenue &amp; Petrol Burn Leaderboard</h3>
              <p class="panel-sub">Click any rider bar to open their 1-on-1 Scorecard with full fuel ticket history.</p>
            </div>
            <div class="chart-controls no-print">
              <select id="cost-chart-mode">
                <option value="marginAsc" ${state.costPrefs.chartMode === "marginAsc" ? "selected" : ""}>Lowest Net / Highest Burn</option>
                <option value="netDesc" ${state.costPrefs.chartMode === "netDesc" ? "selected" : ""}>Top Net Revenue</option>
                <option value="fuelDesc" ${state.costPrefs.chartMode === "fuelDesc" ? "selected" : ""}>Highest Petrol Cost</option>
              </select>
            </div>
          </div>
          <div id="chart-cost-riders" class="chart-container"></div>
        </section>
      </div>

      <section class="card panel">
        <div class="panel-header">
          <div>
            <h3>Per-Rider Cost–Revenue Analysis (${rRows.length} riders)</h3>
            <p class="panel-sub">Daily averages divide both Total Revenue and Petrol Cost by each rider's Active Days · Click any column to sort · Click row for 1-on-1 Scorecard.</p>
          </div>
          <div class="chip-tabs no-print">
            <button class="chip ${state.costPrefs.riderFilter === "all" ? "active" : ""}" data-cost-rfilter="all" type="button">All (${data.riderCostRows.length})</button>
            <button class="chip ${state.costPrefs.riderFilter === "withFuel" ? "active" : ""}" data-cost-rfilter="withFuel" type="button">With Fuel (${withFuelRows.length})</button>
            <button class="chip ${state.costPrefs.riderFilter === "negativeNet" ? "active" : ""}" data-cost-rfilter="negativeNet" type="button">Negative Net (${data.riderCostRows.filter(x => x.netProfit < 0).length})</button>
            <button class="chip ${state.costPrefs.riderFilter === "highRatio" ? "active" : ""}" data-cost-rfilter="highRatio" type="button">Fuel &gt; 35% (${data.riderCostRows.filter(x => x.fuelRatioPct > 35 && x.fills > 0).length})</button>
          </div>
        </div>
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                ${costCols.map(c => `
                  <th class="${c.num ? "num" : ""} ${sk === c.key ? (state.costPrefs.sortDir === "asc" ? "sorted-asc" : "sorted-desc") : ""}" data-cost-sort="${c.key}">
                    ${escHtml(c.label)}
                  </th>
                `).join("")}
                <th>Vehicles</th>
              </tr>
            </thead>
            <tbody>
              ${rRows.length ? rRows.map((row, idx) => `
                <tr class="clickable-row" data-cost-open-rider="${escHtml(row.riderObj.id)}">
                  <td style="color:#64748b">${idx + 1}</td>
                  <td>
                    <strong>${escHtml(row.rider)}</strong>
                    ${row.workStatus !== "working" ? ` <span class="pill ${row.workStatusPillCls}" style="padding:1px 6px;font-size:10px">${escHtml(row.workStatusLabel)}</span>` : ""}
                    ${row.zeroRideBurn ? ` <span class="pill pill-bad" style="padding:1px 6px;font-size:10px">0 Rides</span>` : ""}
                  </td>
                  <td class="num">${row.activeDays}d</td>
                  <td class="num"><strong>${fmtNPR(row.selectedRevenue, 0)}</strong></td>
                  <td class="num">${row.revPerDay !== null ? fmtNPR(row.revPerDay, 0) : "—"}</td>
                  <td class="num" style="color:${row.fuelCost > 0 ? "#dc2626" : "#64748b"}" title="${row.fills} fills · ${fmtNum(row.litres, 1)} L"><strong>${fmtNPR(row.fuelCost, 0)}</strong></td>
                  <td class="num" style="color:${row.fuelCost > 0 && row.costPerDay !== null ? "#dc2626" : "#64748b"}">${row.costPerDay !== null ? fmtNPR(row.costPerDay, 0) : "—"}</td>
                  <td class="num" style="color:${row.netProfit >= 0 ? "#059669" : "#dc2626"}"><strong>${fmtNPR(row.netProfit, 0)}</strong></td>
                  <td class="num" style="color:${row.netPerDay === null ? "#64748b" : (row.netPerDay >= 0 ? "#059669" : "#dc2626")}">${row.netPerDay !== null ? fmtNPR(row.netPerDay, 0) : "—"}</td>
                  <td class="num">${fmtNum(row.kilometers, 1)}</td>
                  <td class="num">${row.revPerKm !== null ? fmtNPR(row.revPerKm, 2) : "—"}</td>
                  <td class="num">${row.fuelCostPerKm !== null ? fmtNPR(row.fuelCostPerKm, 2) : "—"}</td>
                  <td class="num">${row.fills > 0 ? `${row.fuelRatioPct.toFixed(1)}%` : "—"}</td>
                  <td><code>${escHtml(row.vehiclesUsed.join(", ") || getBikeSuffix4(row.riderObj.bike) || "—")}</code></td>
                </tr>
              `).join("") : `<tr><td colspan="14" style="text-align:center;padding:20px;color:#64748b">No riders match this filter.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card panel">
        <div class="panel-header">
          <div>
            <h3>Per-Bike Cost–Revenue &amp; KM Efficiency (${bRows.length} bikes)</h3>
            <p class="panel-sub">Total &amp; per-active-day revenue, petrol cost, net revenue, and Rev/km vs Cost/km grouped by bike across rider switches.</p>
          </div>
          <div class="chip-tabs no-print">
            <button class="chip ${state.costPrefs.bikeFilter === "all" ? "active" : ""}" data-bike-filter="all" type="button">All (${data.bikeRows.length})</button>
            <button class="chip ${state.costPrefs.bikeFilter === "withFuel" ? "active" : ""}" data-bike-filter="withFuel" type="button">With Fuel (${withFuelBikes.length})</button>
            <button class="chip ${state.costPrefs.bikeFilter === "negativeNet" ? "active" : ""}" data-bike-filter="negativeNet" type="button">Negative Net (${data.bikeRows.filter(x => x.netProfit < 0).length})</button>
            <button class="chip ${state.costPrefs.bikeFilter === "highRatio" ? "active" : ""}" data-bike-filter="highRatio" type="button">Fuel &gt; 35% (${data.bikeRows.filter(x => x.fuelRatioPct > 35 && x.fills > 0).length})</button>
          </div>
        </div>
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                ${bikeCols.map(c => `
                  <th class="${c.num ? "num" : ""} ${bsk === c.key ? (state.costPrefs.bikeSortDir === "asc" ? "sorted-asc" : "sorted-desc") : ""}" data-bike-sort="${c.key}">
                    ${escHtml(c.label)}
                  </th>
                `).join("")}
                <th>Riders / Drivers</th>
              </tr>
            </thead>
            <tbody>
              ${bRows.length ? bRows.map((b, idx) => `
                <tr>
                  <td style="color:#64748b">${idx + 1}</td>
                  <td title="${escHtml(b.fullPlates.join(", ") || b.bike)}"><code>${escHtml(b.bike)}</code></td>
                  <td class="num">${b.activeDays}d</td>
                  <td class="num"><strong>${fmtNPR(b.revenue, 0)}</strong></td>
                  <td class="num">${b.revPerDay !== null ? fmtNPR(b.revPerDay, 0) : "—"}</td>
                  <td class="num" style="color:${b.fuelCost > 0 ? "#dc2626" : "#64748b"}" title="${b.fills} fills · ${fmtNum(b.litres, 1)} L"><strong>${fmtNPR(b.fuelCost, 0)}</strong></td>
                  <td class="num" style="color:${b.fuelCost > 0 && b.costPerDay !== null ? "#dc2626" : "#64748b"}">${b.costPerDay !== null ? fmtNPR(b.costPerDay, 0) : "—"}</td>
                  <td class="num" style="color:${b.netProfit >= 0 ? "#059669" : "#dc2626"}"><strong>${fmtNPR(b.netProfit, 0)}</strong></td>
                  <td class="num" style="color:${b.netPerDay === null ? "#64748b" : (b.netPerDay >= 0 ? "#059669" : "#dc2626")}">${b.netPerDay !== null ? fmtNPR(b.netPerDay, 0) : "—"}</td>
                  <td class="num">${fmtNum(b.kilometers, 1)}</td>
                  <td class="num">${b.revPerKm !== null ? fmtNPR(b.revPerKm, 2) : "—"}</td>
                  <td class="num">${b.costPerKm !== null ? fmtNPR(b.costPerKm, 2) : "—"}</td>
                  <td class="num">${b.fills > 0 ? `${b.fuelRatioPct.toFixed(1)}%` : "—"}</td>
                  <td style="font-size:12px;color:#475569">${escHtml(b.people.join(", ") || "—")}</td>
                </tr>
              `).join("") : `<tr><td colspan="14" style="text-align:center;padding:20px;color:#64748b">No bikes match this filter.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card panel" id="cost-mapping-panel">
        <div class="panel-header">
          <div>
            <h3>Rider Name Matching (<code>First Last</code> &harr; <code>Last First</code>) &amp; Manual Overrides</h3>
            <p class="panel-sub">Automatically links Fuel Log driver names (with middle names &amp; spelling variants) to Yango CSV riders. Override any mismatch below.</p>
          </div>
          <div class="chip-tabs no-print">
            <button class="chip ${state.costPrefs.mapFilter === "unmatched" ? "active" : ""}" data-cost-mfilter="unmatched" type="button">Unmatched Only (${data.unmatchedDriverCount})</button>
            <button class="chip ${state.costPrefs.mapFilter === "all" ? "active" : ""}" data-cost-mfilter="all" type="button">All Fuel Drivers (${data.driverRows.length})</button>
          </div>
        </div>
        <div class="mini-table-wrap">
          ${shownDrivers.length ? `
            <table>
              <thead>
                <tr>
                  <th>Fuel Driver (Sheet)</th>
                  <th>Vehicles</th>
                  <th class="num">Fills</th>
                  <th class="num">Petrol (Rs)</th>
                  <th>Match Method</th>
                  <th>Linked Yango Rider</th>
                </tr>
              </thead>
              <tbody>
                ${shownDrivers.map(d => {
                  const badgeCls = d.matchSource === "exact" || d.matchSource === "manual"
                    ? "pill-ok"
                    : (d.matchSource === "fuzzy" || d.matchSource === "middle_subset")
                      ? "pill-info"
                      : d.matchSource === "non_fleet"
                        ? "pill-neutral"
                        : "pill-bad";
                  const badgeTxt = {
                    exact: "Auto Exact",
                    middle_subset: "Middle-Name Match",
                    fuzzy: "Fuzzy / Variant",
                    manual: "Manual Override",
                    non_fleet: "Non-App / Spare",
                    manual_missing: "Not in Active CSV",
                    unmatched: "Unmatched"
                  }[d.matchSource] || d.matchSource;
                  const curManualVal = state.fuelMappings[d.driverKey]?.riderKey || "";
                  const curAutoVal = d.matchedRider ? (d.matchedRider.phoneKey || d.matchedRider.nameKey) : "";
                  const selVal = curManualVal || curAutoVal;
                  return `
                    <tr>
                      <td><strong>${escHtml(d.driverRaw)}</strong></td>
                      <td><code>${escHtml(d.vehicles.join(", ") || "—")}</code></td>
                      <td class="num">${d.fills}</td>
                      <td class="num"><strong>${fmtNPR(d.amount, 0)}</strong></td>
                      <td><span class="pill ${badgeCls}">${escHtml(badgeTxt)}</span></td>
                      <td>
                        <select class="cost-map-select" data-fuel-map-driver="${escHtml(d.driverKey)}" data-fuel-map-raw="${escHtml(d.driverRaw)}">
                          <option value="">Auto Match (${d.matchedRider ? escHtml(d.matchedRider.rider) : "Unmatched"})</option>
                          <option value="__NON_FLEET__" ${curManualVal === "__NON_FLEET__" ? "selected" : ""}>Mark Non-App / Spare Driver</option>
                          ${riderSelectOpts.map(opt => `<option value="${escHtml(opt.key)}" ${selVal === opt.key ? "selected" : ""}>${escHtml(opt.label)}</option>`).join("")}
                        </select>
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          ` : `<p class="muted-note" style="margin:6px 0">All ${data.driverRows.length} fuel log driver(s) matched cleanly to your active rider roster!</p>`}
        </div>
      </section>
    `;

    // Render SVG Charts
    const dailyChartWrap = document.getElementById("chart-cost-daily");
    if (dailyChartWrap) {
      const svg = buildCostDailyChartSVG(data);
      if (typeof svg === "string") dailyChartWrap.innerHTML = svg;
      else dailyChartWrap.appendChild(svg);
    }
    const riderChartWrap = document.getElementById("chart-cost-riders");
    if (riderChartWrap) {
      const svg = buildCostRiderChartSVG(data);
      if (typeof svg === "string") riderChartWrap.innerHTML = svg;
      else riderChartWrap.appendChild(svg);
    }

    // Bind dynamic Cost & Revenue controls
    document.getElementById("cost-chart-mode")?.addEventListener("change", e => {
      state.costPrefs.chartMode = e.target.value;
      renderCostTab(state.filteredRiders);
    });
    bodyEl.querySelectorAll("[data-cost-rfilter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.costPrefs.riderFilter = btn.dataset.costRfilter;
        renderCostTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-cost-mfilter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.costPrefs.mapFilter = btn.dataset.costMfilter;
        renderCostTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-bike-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.costPrefs.bikeFilter = btn.dataset.bikeFilter;
        renderCostTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-bike-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const k = th.dataset.bikeSort;
        if (state.costPrefs.bikeSortKey === k) state.costPrefs.bikeSortDir = state.costPrefs.bikeSortDir === "asc" ? "desc" : "asc";
        else { state.costPrefs.bikeSortKey = k; state.costPrefs.bikeSortDir = k === "bike" ? "asc" : "desc"; }
        renderCostTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-cost-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const k = th.dataset.costSort;
        if (state.costPrefs.sortKey === k) state.costPrefs.sortDir = state.costPrefs.sortDir === "asc" ? "desc" : "asc";
        else { state.costPrefs.sortKey = k; state.costPrefs.sortDir = k === "rider" ? "asc" : "desc"; }
        renderCostTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-cost-open-rider]").forEach(tr => {
      tr.addEventListener("click", () => openRiderProfile(tr.dataset.costOpenRider));
    });
    bodyEl.querySelectorAll("[data-fuel-map-driver]").forEach(sel => {
      sel.addEventListener("change", () => {
        const dKey = sel.dataset.fuelMapDriver;
        const dRaw = sel.dataset.fuelMapRaw;
        const val = sel.value;
        if (!val) {
          delete state.fuelMappings[dKey];
        } else {
          state.fuelMappings[dKey] = {
            driverKey: dKey,
            driverRaw: dRaw,
            riderKey: val,
            updatedAt: new Date().toISOString()
          };
        }
        saveFuelMappingsToStorage();
        renderCostTab(state.filteredRiders);
        renderRiderScorecard();
      });
    });
    state._lastCostAnalysisData = data;
  }

  async function handleFuelFileObjects(files) {
    let totalLoaded = 0;
    let totalPlaceholders = 0;
    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
        const buf = await file.arrayBuffer();
        let parsedSheet = null;
        if (state.hasFuelApi && window.location.protocol.startsWith("http")) {
          try {
            const bytes = new Uint8Array(buf);
            let bin = "";
            for (let i = 0; i < bytes.length; i += 0x8000) {
              bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            }
            const resp = await fetch("/api/fuel-parse-xlsx", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ fileName: file.name, contentBase64: btoa(bin) })
            });
            if (resp.ok) {
              const json = await resp.json();
              if (json?.ok && Array.isArray(json.rows)) parsedSheet = json;
            }
          } catch {
            // Fallback to pure-JS parser
          }
        }
        if (!parsedSheet) {
          parsedSheet = await parseXlsxBufferJS(buf);
        }
        const { entries, skippedPlaceholders } = parseFuelLogMatrix(parsedSheet.rows, file.name, parsedSheet.sheetName);
        upsertFuelEntries(entries, file.name, parsedSheet.sheetName);
        totalLoaded += entries.length;
        totalPlaceholders += skippedPlaceholders;
      } else if (lower.endsWith(".csv")) {
        const text = await file.text();
        const matrix = parseCSVRows(text);
        const { entries, skippedPlaceholders } = parseFuelLogMatrix(matrix, file.name, "CSV");
        upsertFuelEntries(entries, file.name, "CSV");
        totalLoaded += entries.length;
        totalPlaceholders += skippedPlaceholders;
      }
    }
    if (totalLoaded > 0) {
      renderAll();
      if (state.activeTab !== "cost") switchTab("cost");
    }
    return { totalLoaded, totalPlaceholders };
  }

  // =========================================================================
  // 11C. GATE & TIME ANALYSIS TAB (EXIT/ENTRY, HRS OUTSIDE VS WORKING HRS)
  // =========================================================================
  function getRiderGateNoteKey(r) {
    return r ? (r.phoneKey || r.nameKey || r.id) : "";
  }

  function findSavedGateNoteRecord(r) {
    if (!r) return null;
    const rec = findRecordByRider(state.gateNotes, r);
    if (rec) return rec;
    const k = getRiderGateNoteKey(r);
    return k && state.gateNotes[k] ? state.gateNotes[k] : null;
  }

  function normalizeGateNoteRecord(rec, fallbackKey = "") {
    if (!rec || typeof rec !== "object") return null;
    const key = String(rec.key || fallbackKey || rec.phoneKey || rec.nameKey || "").trim();
    if (!key) return null;
    const dates = {};
    if (rec.dates && typeof rec.dates === "object") {
      Object.entries(rec.dates).forEach(([dk, ev]) => {
        if (!ev || typeof ev !== "object") return;
        const dKey = String(ev.date || dk || "").trim();
        const noteTxt = String(ev.note || "").trim();
        if (!dKey || !noteTxt) return;
        dates[dKey] = {
          date: dKey,
          note: noteTxt,
          updatedAt: ev.updatedAt || rec.updatedAt || ""
        };
      });
    }
    if (!Object.keys(dates).length) return null;
    return {
      key,
      phoneKey: rec.phoneKey || "",
      nameKey: rec.nameKey || "",
      rider: rec.rider || "",
      dates
    };
  }

  function loadGateNotesFromStorage() {
    try {
      const raw = localStorage.getItem(GATE_NOTES_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      const normalized = {};
      Object.entries(parsed).forEach(([k, rec]) => {
        const norm = normalizeGateNoteRecord(rec, k);
        if (norm) normalized[k] = norm;
      });
      state.gateNotes = normalized;
    } catch {
      // Ignore storage error
    }
  }

  function saveGateNotesToStorage() {
    try {
      localStorage.setItem(GATE_NOTES_STORAGE_KEY, JSON.stringify(state.gateNotes));
    } catch {
      // Ignore storage error
    }
    if (state.hasGateNotesApi && window.location.protocol.startsWith("http")) {
      fetch("/api/gate-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gateNotes: state.gateNotes })
      }).catch(() => {});
    }
  }

  async function syncGateNotesWithServer() {
    if (!window.location.protocol.startsWith("http")) return;
    try {
      const hResp = await fetch("/api/health", { cache: "no-store" });
      if (!hResp.ok) return;
      const health = await hResp.json();
      state.hasGateNotesApi = Boolean(health?.hasGateNotesApi);
      if (!state.hasGateNotesApi) return;

      const resp = await fetch("/api/gate-notes", { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      const srv = data?.gateNotes;
      if (!srv || typeof srv !== "object") return;

      const merged = {};
      let changedServer = false;
      Object.entries(srv).forEach(([k, rec]) => {
        const norm = normalizeGateNoteRecord(rec, k);
        if (norm) merged[k] = norm;
      });
      Object.entries(state.gateNotes).forEach(([k, locRec]) => {
        const locNorm = normalizeGateNoteRecord(locRec, k);
        if (!locNorm) return;
        const srvNorm = merged[k];
        if (!srvNorm) {
          merged[k] = locNorm;
          changedServer = true;
        } else {
          const combinedDates = { ...srvNorm.dates };
          Object.entries(locNorm.dates).forEach(([dKey, locEv]) => {
            const sEv = combinedDates[dKey];
            if (!sEv || (locEv.updatedAt || "") > (sEv.updatedAt || "")) {
              combinedDates[dKey] = locEv;
              changedServer = true;
            }
          });
          merged[k] = normalizeGateNoteRecord({
            ...srvNorm,
            ...locNorm,
            dates: combinedDates
          }, k);
        }
      });
      state.gateNotes = merged;
      try {
        localStorage.setItem(GATE_NOTES_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Ignore storage error
      }
      if (changedServer) saveGateNotesToStorage();
    } catch {
      // Offline / older server fallback
    }
  }

  function getRiderGateAuditNotes(riderObj, fromIso = "", toIso = "") {
    const rec = findSavedGateNoteRecord(riderObj);
    const allGate = rec && rec.dates
      ? Object.values(rec.dates)
          .filter(ev => ev && ev.date && String(ev.note || "").trim())
          .sort((a, b) => b.date.localeCompare(a.date))
      : [];
    const hasScope = Boolean(fromIso && toIso);
    const inRangeGate = hasScope ? allGate.filter(ev => ev.date >= fromIso && ev.date <= toIso) : allGate;
    const outsideGate = hasScope ? allGate.filter(ev => ev.date < fromIso || ev.date > toIso) : [];
    const displayGate = inRangeGate.length ? inRangeGate : outsideGate.slice(0, 1);

    const wfRec = findSavedStatusRecord(riderObj);
    const allWf = getSavedStatusHistory(wfRec)
      .filter(ev => String(ev.note || "").trim())
      .sort((a, b) => (b.effectiveDate || "").localeCompare(a.effectiveDate || ""));
    const inRangeWf = hasScope
      ? allWf.filter(ev => ev.effectiveDate && ev.effectiveDate >= fromIso && ev.effectiveDate <= toIso)
      : allWf;
    const outsideWf = hasScope
      ? allWf.filter(ev => !ev.effectiveDate || ev.effectiveDate < fromIso || ev.effectiveDate > toIso)
      : [];
    const displayWf = inRangeWf.length ? inRangeWf : outsideWf.slice(0, 1);

    return {
      record: rec,
      allGate,
      inRangeGate,
      outsideGate,
      displayGate,
      isOutsideGate: !inRangeGate.length && outsideGate.length > 0,
      allWf,
      inRangeWf,
      displayWf,
      hasAnyNote: allGate.length > 0 || allWf.length > 0
    };
  }

  function setRiderGateNote(riderObj, dateIso, noteText) {
    if (!riderObj) return;
    const key = getRiderGateNoteKey(riderObj);
    const prev = findSavedGateNoteRecord(riderObj);
    const finalDate = (dateIso && String(dateIso).trim()) || getLocalTodayIso();
    const trimmed = String(noteText ?? "").trim();

    if (prev && prev.key && prev.key !== key) {
      delete state.gateNotes[prev.key];
    }
    const dates = { ...(prev?.dates || {}) };
    if (!trimmed) {
      delete dates[finalDate];
    } else {
      dates[finalDate] = {
        date: finalDate,
        note: trimmed,
        updatedAt: new Date().toISOString()
      };
    }

    if (!Object.keys(dates).length) {
      delete state.gateNotes[key];
    } else {
      state.gateNotes[key] = {
        key,
        phoneKey: riderObj.phoneKey || prev?.phoneKey || "",
        nameKey: riderObj.nameKey || prev?.nameKey || "",
        rider: riderObj.rider || prev?.rider || "",
        dates
      };
    }
    saveGateNotesToStorage();
  }

  function deleteRiderGateNote(riderObj, dateIso) {
    if (!riderObj || !dateIso) return;
    setRiderGateNote(riderObj, dateIso, "");
  }

  const TIME_AUDIT_COLUMN_DEFS = [
    {
      id: "rider", sortKey: "rider", label: "Rider", num: false, locked: true, compact: true,
      renderCell: row => `<strong>${escHtml(row.rider)}</strong> ${workStatusBadgeHtml(row)}`
    },
    {
      id: "vehicleType", sortKey: "vehicleType", label: "Type / Bike", num: false, compact: false,
      renderCell: row => `${row.vehicleType ? `<span class="pill pill-neutral" style="text-transform:capitalize;padding:1px 6px;font-size:10px">${escHtml(row.vehicleType)}</span> ` : ""}<code>${escHtml(getBikeSuffix4(row.bike) || "—")}</code>`
    },
    {
      id: "exitMinutes", sortKey: "exitMinutes", label: "Exit", num: false, compact: true,
      renderCell: row => escHtml(row.exitTime || "—")
    },
    {
      id: "entryMinutes", sortKey: "entryMinutes", label: "Entry", num: false, compact: true,
      renderCell: row => escHtml(row.entryTime || "—")
    },
    {
      id: "gateDays", sortKey: "gateDays", label: "Act / Gate d", num: true, compact: false,
      renderCell: row => `${row.activeDays}d / ${row.gateDays}d`
    },
    {
      id: "hrsOutside", sortKey: "hrsOutside", label: "Hrs Outside", num: true, compact: true,
      renderCell: row => (row.hrsOutside !== null ? fmtNum(row.hrsOutside, 1) + "h" : "—")
    },
    {
      id: "onlineHours", sortKey: "onlineHours", label: "Working Hrs", num: true, compact: true,
      renderCell: row => `${fmtNum(row.onlineHours, 1)}h`
    },
    {
      id: "outsideDiff", sortKey: "outsideDiff", label: "Diff (Out − Work)", num: true, compact: true,
      renderCell: row => {
        if (row.outsideDiff === null) return "—";
        const diffCls = row.isOutsideFlagged ? "pill-bad" : (row.outsideDiff > 0 ? "pill-warn" : "pill-ok");
        return `<span class="pill ${diffCls}">${row.outsideDiff >= 0 ? "+" : ""}${fmtNum(row.outsideDiff, 1)}h</span>`;
      }
    },
    {
      id: "avgOutsideDiffPerDay", sortKey: "avgOutsideDiffPerDay", label: "Diff / Day", num: true, compact: false,
      renderCell: row => (row.avgOutsideDiffPerDay !== null ? `${row.avgOutsideDiffPerDay >= 0 ? "+" : ""}${fmtNum(row.avgOutsideDiffPerDay, 1)}h` : "—")
    },
    {
      id: "cash", sortKey: "cash", label: "Cash", num: true, compact: false,
      renderCell: row => `<strong>${fmtNPR(row.cash, 0)}</strong>`
    },
    {
      id: "avgCashGate", sortKey: "avgCashGate", label: "Avg Cash / d", num: true, compact: true,
      renderCell: (row, ctx) => (ctx.avgCashGate !== null ? fmtNPR(ctx.avgCashGate, 0) : "—")
    },
    {
      id: "cashPerHour", sortKey: "cashPerHour", label: "NPR / Work Hr", num: true, compact: false,
      renderCell: row => (row.cashPerHour > 0 ? fmtNPR(row.cashPerHour, 0) : "—")
    },
    {
      id: "outsideCashPerHour", sortKey: "outsideCashPerHour", label: "NPR / Out Hr", num: true, compact: false,
      renderCell: row => (row.outsideCashPerHour !== null ? fmtNPR(row.outsideCashPerHour, 0) : "—")
    },
    {
      id: "flag", sortKey: null, label: "Flag", num: false, compact: true,
      renderCell: row => (row.isOutsideFlagged
        ? `<span class="pill pill-bad">Flagged (&gt; +2h)</span>`
        : `<span class="pill pill-ok">Clean</span>`)
    },
    {
      id: "note", sortKey: null, label: "Gate & Audit Note", num: false, cellClass: "gate-note-cell", compact: true,
      renderCell: (row, ctx) => ctx.noteCellHtml
    }
  ];

  function getDefaultTimeColumnIds() {
    return TIME_AUDIT_COLUMN_DEFS.map(c => c.id);
  }

  function loadTimeColumnPrefs() {
    const validIds = new Set(getDefaultTimeColumnIds());
    const lockedIds = TIME_AUDIT_COLUMN_DEFS.filter(c => c.locked).map(c => c.id);
    try {
      const raw = localStorage.getItem(TIME_COLS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const orderBase = Array.isArray(parsed.orderIds)
            ? parsed.orderIds.filter(id => validIds.has(id))
            : [];
          const orderSet = new Set(orderBase);
          getDefaultTimeColumnIds().forEach(id => {
            if (!orderSet.has(id)) orderBase.push(id);
          });
          const ordered = [
            ...lockedIds,
            ...orderBase.filter(id => !lockedIds.includes(id))
          ];
          const visRaw = Array.isArray(parsed.visibleColIds)
            ? parsed.visibleColIds.filter(id => validIds.has(id))
            : getDefaultTimeColumnIds();
          const visSet = new Set([...lockedIds, ...visRaw]);
          state.timePrefs.colOrderIds = ordered;
          state.timePrefs.visibleColIds = Array.from(visSet);
          return;
        }
      }
    } catch {
      // Ignore storage error
    }
    state.timePrefs.colOrderIds = getDefaultTimeColumnIds();
    state.timePrefs.visibleColIds = getDefaultTimeColumnIds();
  }

  function saveTimeColumnPrefs() {
    try {
      localStorage.setItem(TIME_COLS_STORAGE_KEY, JSON.stringify({
        orderIds: state.timePrefs.colOrderIds,
        visibleColIds: state.timePrefs.visibleColIds
      }));
    } catch {
      // Ignore storage error
    }
  }

  function getOrderedTimeAuditColumns() {
    if (!Array.isArray(state.timePrefs.colOrderIds) || !Array.isArray(state.timePrefs.visibleColIds)) {
      loadTimeColumnPrefs();
    }
    const defById = new Map(TIME_AUDIT_COLUMN_DEFS.map(c => [c.id, c]));
    return state.timePrefs.colOrderIds.map(id => defById.get(id)).filter(Boolean);
  }

  function computeTimeGateAnalysis(riders) {
    const telemetryPool = (riders || []).filter(r => r.hasTimeTelemetry);
    if (!telemetryPool.length) return null;

    const gateRiders = telemetryPool
      .map(r => {
        if (Object.prototype.hasOwnProperty.call(r, "timeTabGate")) return r.timeTabGate;
        return (r.onlineHours || 0) > 0 ? r : null;
      })
      .filter(Boolean);
    const ignoredZeroWorkCount = telemetryPool.length - gateRiders.length;
    if (!gateRiders.length) {
      return {
        emptyDueToZeroWork: true,
        ignoredZeroWorkCount,
        gateRiders: []
      };
    }

    const activeOrOut = gateRiders;
    const totalHrsOutside = sum(gateRiders.map(r => r.hrsOutside || 0));
    const totalWorkingHours = sum(gateRiders.map(r => r.onlineHours || 0));
    const totalDiffHours = Math.round((totalHrsOutside - totalWorkingHours) * 100) / 100;
    const totalGateDays = sum(gateRiders.map(r => r.gateDays || 0));
    const totalActiveDays = sum(gateRiders.map(r => r.activeDays || 0));
    const totalCash = sum(gateRiders.map(r => r.cash || 0));

    const flaggedRiders = gateRiders.filter(r => r.isOutsideFlagged);
    const totalFlaggedDays = sum(gateRiders.map(r => r.flaggedOutsideDays || (r.isOutsideFlagged ? 1 : 0)));

    const denomDays = totalGateDays > 0 ? totalGateDays : Math.max(1, totalActiveDays);
    const avgOutsidePerDay = totalHrsOutside / denomDays;
    const avgWorkingPerDay = totalWorkingHours / denomDays;
    const avgDiffPerDay = totalDiffHours / denomDays;
    const cashPerWorkingHr = totalWorkingHours > 0 ? totalCash / totalWorkingHours : null;
    const cashPerOutsideHr = totalHrsOutside > 0 ? totalCash / totalHrsOutside : null;
    const hrEfficiencyPct = cashPerWorkingHr && cashPerOutsideHr ? (cashPerOutsideHr / cashPerWorkingHr) * 100 : null;

    const exitMins = gateRiders.map(r => r.exitMinutes).filter(m => m !== null && m !== undefined);
    const entryMins = gateRiders.map(r => r.entryMinutes).filter(m => m !== null && m !== undefined);
    const avgExitTime = exitMins.length ? formatMinutesToTime12h(mean(exitMins)) : "—";
    const avgEntryTime = entryMins.length ? formatMinutesToTime12h(computeAverageEntryMinutes(exitMins, entryMins)) : "—";

    const exitBandDefs = [
      { id: "before8", label: "Before 8:00 AM", match: r => r.exitMinutes !== null && r.exitMinutes < 480, color: "#059669" },
      { id: "8to10", label: "8:00 – 10:00 AM", match: r => r.exitMinutes !== null && r.exitMinutes >= 480 && r.exitMinutes < 600, color: "#2563eb" },
      { id: "10to12", label: "10:00 AM – 12:00 PM", match: r => r.exitMinutes !== null && r.exitMinutes >= 600 && r.exitMinutes < 720, color: "#d97706" },
      { id: "after12", label: "12:00 PM & Later", match: r => r.exitMinutes !== null && r.exitMinutes >= 720, color: "#dc2626" },
      { id: "noneOut", label: "No Exit Time (Out)", match: r => r.exitMinutes === null && ((r.hrsOutside || 0) > 0 || r.activeDays > 0), color: "#64748b" }
    ];

    const exitBands = exitBandDefs.map(def => {
      const grp = gateRiders.filter(def.match);
      const grpCash = sum(grp.map(x => x.cash || 0));
      const grpOut = sum(grp.map(x => x.hrsOutside || 0));
      const grpWork = sum(grp.map(x => x.onlineHours || 0));
      const grpDailyCash = grp.map(x => (x.gateDays > 0 ? x.cash / x.gateDays : (x.activeDays > 0 ? x.cash / x.activeDays : x.cash)));
      const grpDailyWork = grp.map(x => (x.gateDays > 0 ? x.onlineHours / x.gateDays : (x.activeDays > 0 ? x.onlineHours / x.activeDays : x.onlineHours)));
      const grpDailyOut = grp.map(x => x.avgHrsOutsidePerDay !== null ? x.avgHrsOutsidePerDay : (x.hrsOutside || 0));
      const grpDailyDiff = grp.map(x => x.avgOutsideDiffPerDay !== null ? x.avgOutsideDiffPerDay : (x.outsideDiff || 0));
      return {
        id: def.id,
        label: def.label,
        color: def.color,
        count: grp.length,
        avgCashPerDay: grp.length ? mean(grpDailyCash) : 0,
        avgWorkingPerDay: grp.length ? mean(grpDailyWork) : 0,
        avgOutsidePerDay: grp.length ? mean(grpDailyOut) : 0,
        avgDiffPerDay: grp.length ? mean(grpDailyDiff) : 0,
        cashPerWorkHr: grpWork > 0 ? grpCash / grpWork : 0,
        cashPerOutHr: grpOut > 0 ? grpCash / grpOut : 0,
        flaggedCount: grp.filter(x => x.isOutsideFlagged).length
      };
    }).filter(b => b.count > 0);

    const outDurationPool = gateRiders.filter(r => (r.avgHrsOutsidePerDay ?? r.hrsOutside ?? 0) > 0);
    const outBandDefs = [
      { id: "0_4", label: "0 – 4 hrs Outside", match: h => h > 0 && h < 4, color: "#64748b" },
      { id: "4_8", label: "4 – 8 hrs Outside", match: h => h >= 4 && h < 8, color: "#d97706" },
      { id: "8_11", label: "8 – 11 hrs Outside", match: h => h >= 8 && h < 11, color: "#2563eb" },
      { id: "11plus", label: "11+ hrs Outside", match: h => h >= 11, color: "#059669" }
    ];
    const outsideBands = outBandDefs.map(def => {
      const grp = outDurationPool.filter(r => def.match(r.avgHrsOutsidePerDay ?? r.hrsOutside ?? 0));
      const grpDailyCash = grp.map(x => (x.gateDays > 0 ? x.cash / x.gateDays : (x.activeDays > 0 ? x.cash / x.activeDays : x.cash)));
      const grpDailyWork = grp.map(x => (x.gateDays > 0 ? x.onlineHours / x.gateDays : (x.activeDays > 0 ? x.onlineHours / x.activeDays : x.onlineHours)));
      const grpDailyOut = grp.map(x => x.avgHrsOutsidePerDay !== null ? x.avgHrsOutsidePerDay : (x.hrsOutside || 0));
      const grpDailyDiff = grp.map(x => x.avgOutsideDiffPerDay !== null ? x.avgOutsideDiffPerDay : (x.outsideDiff || 0));
      return {
        id: def.id,
        label: def.label,
        color: def.color,
        count: grp.length,
        avgCashPerDay: grp.length ? mean(grpDailyCash) : 0,
        avgWorkingPerDay: grp.length ? mean(grpDailyWork) : 0,
        avgOutsidePerDay: grp.length ? mean(grpDailyOut) : 0,
        avgDiffPerDay: grp.length ? mean(grpDailyDiff) : 0,
        flaggedCount: grp.filter(x => x.isOutsideFlagged).length
      };
    });

    const before8Band = exitBands.find(b => b.id === "before8") || null;
    const after12Band = exitBands.find(b => b.id === "after12") || null;
    const lateRidersPool = gateRiders.filter(r => r.exitMinutes !== null && r.exitMinutes >= 600);
    const lateAvgCash = lateRidersPool.length
      ? mean(lateRidersPool.map(x => (x.gateDays > 0 ? x.cash / x.gateDays : (x.activeDays > 0 ? x.cash / x.activeDays : x.cash))))
      : null;

    const hasVehicleTypes = gateRiders.some(r => r.vehicleType);

    return {
      emptyDueToZeroWork: false,
      ignoredZeroWorkCount,
      gateRiders,
      activeOrOut,
      totalHrsOutside,
      totalWorkingHours,
      totalDiffHours,
      totalGateDays,
      totalActiveDays,
      totalCash,
      avgOutsidePerDay,
      avgWorkingPerDay,
      avgDiffPerDay,
      cashPerWorkingHr,
      cashPerOutsideHr,
      hrEfficiencyPct,
      avgExitTime,
      avgEntryTime,
      flaggedRiders,
      totalFlaggedDays,
      exitBands,
      outsideBands,
      before8Band,
      after12Band,
      lateAvgCash,
      hasVehicleTypes
    };
  }

  function buildExitTimeChartSVG(data) {
    const bands = data.exitBands;
    if (!bands.length) return `<p class="muted-note">No riders with Exit Time or Gate Hours in current filter.</p>`;

    const width = 900, height = 300, padL = 72, padR = 24, padT = 32, padB = 64;
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const maxCash = Math.max(...bands.map(b => b.avgCashPerDay), 1000) * 1.18;
    const stepW = plotW / bands.length;
    const barW = Math.min(68, stepW * 0.48);
    const yPos = v => padT + plotH - (Math.max(0, v) / maxCash) * plotH;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    for (let i = 0; i <= 4; i++) {
      const val = (maxCash / 4) * i;
      const y = yPos(val);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", padL); gl.setAttribute("x2", padL + plotW);
      gl.setAttribute("y1", y); gl.setAttribute("y2", y);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);
      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", padL - 8); tl.setAttribute("y", y + 4);
      tl.setAttribute("text-anchor", "end"); tl.setAttribute("font-size", "10.5"); tl.setAttribute("fill", "#64748b");
      tl.textContent = fmtNum(val, 0);
      svg.appendChild(tl);
    }

    bands.forEach((b, idx) => {
      const cx = padL + idx * stepW + stepW / 2;
      const g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "svg-interactive");

      const h = Math.max(3, (b.avgCashPerDay / maxCash) * plotH);
      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", cx - barW / 2);
      rect.setAttribute("y", yPos(b.avgCashPerDay));
      rect.setAttribute("width", barW);
      rect.setAttribute("height", h);
      rect.setAttribute("rx", 5);
      rect.setAttribute("fill", b.color);
      g.appendChild(rect);

      const vTxt = document.createElementNS(svgNS, "text");
      vTxt.setAttribute("x", cx);
      vTxt.setAttribute("y", Math.max(padT + 10, yPos(b.avgCashPerDay) - 6));
      vTxt.setAttribute("text-anchor", "middle");
      vTxt.setAttribute("font-size", "11.5");
      vTxt.setAttribute("font-weight", "800");
      vTxt.setAttribute("fill", "#0f172a");
      vTxt.textContent = fmtNPR(b.avgCashPerDay, 0);
      g.appendChild(vTxt);

      const xTxt = document.createElementNS(svgNS, "text");
      xTxt.setAttribute("x", cx); xTxt.setAttribute("y", height - 36);
      xTxt.setAttribute("text-anchor", "middle"); xTxt.setAttribute("font-size", "10.5"); xTxt.setAttribute("font-weight", "700"); xTxt.setAttribute("fill", "#0f172a");
      xTxt.textContent = b.label;
      g.appendChild(xTxt);

      const subTxt = document.createElementNS(svgNS, "text");
      subTxt.setAttribute("x", cx); subTxt.setAttribute("y", height - 18);
      subTxt.setAttribute("text-anchor", "middle"); subTxt.setAttribute("font-size", "9.5"); subTxt.setAttribute("fill", "#475569");
      subTxt.textContent = `${b.count}r · Out ${b.avgOutsidePerDay.toFixed(1)}h / Work ${b.avgWorkingPerDay.toFixed(1)}h`;
      g.appendChild(subTxt);

      bindTooltip(g, () => `
        <div class="tt-title">${escHtml(b.label)} (${b.count} riders)</div>
        <div class="tt-row"><span>Avg Cash / Day:</span><strong style="color:#6ee7b7">${fmtNPR(b.avgCashPerDay, 0)}</strong></div>
        <div class="tt-row"><span>Avg Hrs Outside / d:</span><strong>${b.avgOutsidePerDay.toFixed(1)}h</strong></div>
        <div class="tt-row"><span>Avg Working Hrs / d:</span><strong>${b.avgWorkingPerDay.toFixed(1)}h</strong></div>
        <div class="tt-row"><span>Avg Gap (Out − Work):</span><strong style="color:${b.avgDiffPerDay > 2 ? "#fca5a5" : "#6ee7b7"}">${b.avgDiffPerDay >= 0 ? "+" : ""}${b.avgDiffPerDay.toFixed(1)}h</strong></div>
        <div class="tt-row"><span>Flagged (&gt;+2h):</span><strong>${b.flaggedCount} / ${b.count}</strong></div>
      `);
      svg.appendChild(g);
    });

    svg.insertAdjacentHTML("beforeend", `
      <text x="${padL}" y="16" font-size="11" font-weight="700" fill="#475569">Average Daily Cash (NPR) by Exit Time Window</text>
    `);
    return svg;
  }

  function buildOutsideVsCashScatterSVG(data) {
    const pts = data.gateRiders.filter(r => (r.avgHrsOutsidePerDay ?? r.hrsOutside ?? 0) > 0 || r.onlineHours > 0);
    if (!pts.length) return `<p class="muted-note">No riders with positive hours outside or online hours.</p>`;

    const width = 900, height = 285, padL = 70, padR = 26, padT = 28, padB = 46;
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const xVal = r => r.avgHrsOutsidePerDay !== null ? r.avgHrsOutsidePerDay : (r.hrsOutside || 0);
    const yVal = r => r.gateDays > 0 ? (r.cash / r.gateDays) : (r.activeDays > 0 ? r.cash / r.activeDays : r.cash);
    const maxX = Math.max(12, ...pts.map(xVal)) * 1.08;
    const maxY = Math.max(2600, ...pts.map(yVal)) * 1.1;

    const xPos = x => padL + (Math.max(0, x) / maxX) * plotW;
    const yPos = y => padT + plotH - (Math.max(0, y) / maxY) * plotH;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    for (let i = 0; i <= 4; i++) {
      const val = (maxY / 4) * i;
      const y = yPos(val);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", padL); gl.setAttribute("x2", padL + plotW);
      gl.setAttribute("y1", y); gl.setAttribute("y2", y);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);
      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", padL - 8); tl.setAttribute("y", y + 4);
      tl.setAttribute("text-anchor", "end"); tl.setAttribute("font-size", "10.5"); tl.setAttribute("fill", "#64748b");
      tl.textContent = `${fmtNum(val / 1000, 1)}k`;
      svg.appendChild(tl);
    }
    for (let i = 0; i <= 5; i++) {
      const val = (maxX / 5) * i;
      const x = xPos(val);
      const gl = document.createElementNS(svgNS, "line");
      gl.setAttribute("x1", x); gl.setAttribute("x2", x);
      gl.setAttribute("y1", padT); gl.setAttribute("y2", padT + plotH);
      gl.setAttribute("stroke", "#e2e8f0");
      svg.appendChild(gl);
      const tl = document.createElementNS(svgNS, "text");
      tl.setAttribute("x", x); tl.setAttribute("y", height - 22);
      tl.setAttribute("text-anchor", "middle"); tl.setAttribute("font-size", "10.5"); tl.setAttribute("fill", "#64748b");
      tl.textContent = `${val.toFixed(0)}h`;
      svg.appendChild(tl);
    }

    const xLbl = document.createElementNS(svgNS, "text");
    xLbl.setAttribute("x", padL + plotW / 2); xLbl.setAttribute("y", height - 6);
    xLbl.setAttribute("text-anchor", "middle"); xLbl.setAttribute("font-size", "10.5"); xLbl.setAttribute("font-weight", "600"); xLbl.setAttribute("fill", "#475569");
    xLbl.textContent = "Avg Hours Outside / Day";
    svg.appendChild(xLbl);

    pts.forEach(r => {
      const gx = xVal(r);
      const gy = yVal(r);
      const g = document.createElementNS(svgNS, "g");
      g.setAttribute("class", "svg-interactive");
      g.addEventListener("click", () => openRiderProfile(r.id));

      const dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("cx", xPos(gx));
      dot.setAttribute("cy", yPos(gy));
      dot.setAttribute("r", r.isOutsideFlagged ? 6.5 : 5.5);
      dot.setAttribute("fill", r.isOutsideFlagged ? "#dc2626" : "#059669");
      dot.setAttribute("fill-opacity", "0.82");
      dot.setAttribute("stroke", "#ffffff");
      dot.setAttribute("stroke-width", "1.5");
      g.appendChild(dot);

      bindTooltip(g, () => `
        <div class="tt-title">${escHtml(r.rider)}</div>
        <div class="tt-sub">${r.exitTime ? `${escHtml(r.exitTime)} → ${escHtml(r.entryTime || "—")}` : "No exit timestamp"}</div>
        <div class="tt-row"><span>Hrs Outside:</span><strong>${r.hrsOutside !== null ? fmtNum(r.hrsOutside, 1) + "h" : "—"}</strong></div>
        <div class="tt-row"><span>Working Hrs:</span><strong>${fmtNum(r.onlineHours, 1)}h</strong></div>
        <div class="tt-row"><span>Diff (Out − Work):</span><strong style="color:${r.isOutsideFlagged ? "#fca5a5" : "#6ee7b7"}">${r.outsideDiff !== null ? `${r.outsideDiff >= 0 ? "+" : ""}${fmtNum(r.outsideDiff, 1)}h` : "—"}</strong></div>
        <div class="tt-row"><span>Avg Cash / Day:</span><strong>${fmtNPR(gy, 0)}</strong></div>
      `);
      svg.appendChild(g);
    });

    svg.insertAdjacentHTML("beforeend", `
      <circle cx="${padL + 6}" cy="12" r="5" fill="#059669"></circle>
      <text x="${padL + 16}" y="16" font-size="10.5" font-weight="700" fill="#059669">Clean (&le; +2h Gap)</text>
      <circle cx="${padL + 150}" cy="12" r="5" fill="#dc2626"></circle>
      <text x="${padL + 160}" y="16" font-size="10.5" font-weight="700" fill="#dc2626">Flagged (&gt; +2h Outside vs Working)</text>
    `);
    return svg;
  }

  function exportTimeGateCSV(rows) {
    const scope = state._lastTimeScope || { startDate: "", endDate: "" };
    const headers = [
      "Rider", "Vehicle Type", "Bike", "Active Days", "Gate Days",
      "Exit Time", "Entry Time", "Hrs Outside", "Working Hrs (Online)",
      "Diff (Outside - Working)", "Avg Hrs Outside/d", "Avg Diff/d",
      "Flagged Days", "Status Flag", "Cash (NPR)", "Avg Cash/Gate Day",
      "Cash / Working Hr", "Cash / Outside Hr", "Gate Note(s)", "Workforce Note(s)"
    ];
    const lines = [headers.map(h => `"${h}"`).join(",")];
    rows.forEach(r => {
      const denom = r.gateDays > 0 ? r.gateDays : (r.activeDays > 0 ? r.activeDays : 0);
      const cashPerGateD = denom > 0 ? r.cash / denom : null;
      const flagTxt = r.isOutsideFlagged ? (r.onlineHours === 0 ? "Bike Out 0h Working" : "Flagged > +2h") : "Within 2h";
      const notes = getRiderGateAuditNotes(r, scope.startDate, scope.endDate);
      const gateNotesTxt = notes.displayGate.map(ev => `${ev.date}: ${ev.note}`).join(" | ");
      const wfNotesTxt = notes.displayWf.map(ev => `${ev.effectiveDate || ""}: ${ev.note}`).join(" | ");
      const vals = [
        r.rider, r.vehicleType || "", r.bikeDisplay, r.activeDays, r.gateDays,
        r.exitTime || "", r.entryTime || "",
        r.hrsOutside !== null ? r.hrsOutside.toFixed(1) : "",
        r.onlineHours.toFixed(1),
        r.outsideDiff !== null ? r.outsideDiff.toFixed(1) : "",
        r.avgHrsOutsidePerDay !== null ? r.avgHrsOutsidePerDay.toFixed(1) : "",
        r.avgOutsideDiffPerDay !== null ? r.avgOutsideDiffPerDay.toFixed(1) : "",
        r.flaggedOutsideDays || 0, flagTxt, r.cash.toFixed(0),
        cashPerGateD !== null ? cashPerGateD.toFixed(0) : "",
        r.cashPerHour > 0 ? r.cashPerHour.toFixed(1) : "",
        r.outsideCashPerHour !== null ? r.outsideCashPerHour.toFixed(1) : "",
        gateNotesTxt,
        wfNotesTxt
      ];
      lines.push(vals.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safePeriod = (state._lastTimePeriodLabel || state.metadata.startDate || "report").replace(/[^a-z0-9_-]+/gi, "-");
    a.download = `gate-time-analysis-${safePeriod}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function resolveTimeTabScope(reportRiders) {
    const fromEl = document.getElementById("time-date-from");
    const toEl = document.getElementById("time-date-to");
    const resetBtn = document.getElementById("btn-reset-time-date");
    const pillEl = document.getElementById("time-date-scope-pill");
    const dailySnaps = getDailySnapshots();

    const syncPresetChips = activeVal => {
      document.querySelectorAll("[data-time-range]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.timeRange === activeVal);
      });
    };

    if (state.timePrefs.dateMode !== "custom" || (!state.timePrefs.dateFrom && !state.timePrefs.dateTo)) {
      const defFrom = state.metadata.startDate || (dailySnaps[0]?.metadata.startDate || "");
      const defTo = state.metadata.endDate || (dailySnaps[dailySnaps.length - 1]?.metadata.endDate || "");
      if (fromEl && document.activeElement !== fromEl) fromEl.value = defFrom;
      if (toEl && document.activeElement !== toEl) toEl.value = defTo;
      if (resetBtn) resetBtn.classList.add("hidden");
      syncPresetChips("report");
      if (pillEl) {
        pillEl.textContent = `Report Period (${state.metadata.period || "Loaded"})`;
        pillEl.className = "pill pill-info";
      }
      return {
        riders: reportRiders,
        periodLabel: state.metadata.period || "Loaded Period",
        startDate: defFrom,
        endDate: defTo,
        isCustom: false,
        noDataForRange: false
      };
    }

    let from = state.timePrefs.dateFrom || state.timePrefs.dateTo;
    let to = state.timePrefs.dateTo || from;
    if (to < from) [from, to] = [to, from];
    state.timePrefs.dateFrom = from;
    state.timePrefs.dateTo = to;

    if (fromEl && document.activeElement !== fromEl) fromEl.value = from;
    if (toEl && document.activeElement !== toEl) toEl.value = to;
    if (resetBtn) resetBtn.classList.remove("hidden");

    let matchedPreset = "";
    if (dailySnaps.length) {
      for (const n of [1, 3, 7, 10]) {
        const sl = dailySnaps.slice(-n);
        if (sl.length && sl[0].metadata.startDate === from && sl[sl.length - 1].metadata.endDate === to) {
          matchedPreset = String(n);
          break;
        }
      }
    }
    syncPresetChips(matchedPreset);

    const periodText = from === to ? from : `${from} to ${to}`;
    const dailyInRange = dailySnaps.filter(s =>
      s.metadata.startDate && s.metadata.endDate
      && s.metadata.startDate >= from && s.metadata.endDate <= to
    );

    if (dailyInRange.length >= 1) {
      const rawRiders = (dailyInRange.length === 1 && from === to)
        ? dailyInRange[0].riders
        : synthesizeCombinedRiders(dailyInRange, from, to, dailyInRange.length);
      const filtered = rawRiders.filter(riderMatchesGlobalFilters);
      const spanInfo = `${dailyInRange.length} daily CSV${dailyInRange.length === 1 ? "" : "s"}`;
      if (pillEl) {
        pillEl.textContent = `Custom: ${periodText} (${spanInfo})`;
        pillEl.className = "pill pill-ok";
      }
      return {
        riders: filtered,
        periodLabel: `${periodText} · ${spanInfo}`,
        startDate: from,
        endDate: to,
        isCustom: true,
        noDataForRange: false
      };
    }

    const exactSnap = state.snapshots.find(s => s.metadata.startDate === from && s.metadata.endDate === to);
    if (exactSnap) {
      const filtered = exactSnap.riders.filter(riderMatchesGlobalFilters);
      if (pillEl) {
        pillEl.textContent = `Custom: ${periodText} (Snapshot)`;
        pillEl.className = "pill pill-ok";
      }
      return {
        riders: filtered,
        periodLabel: exactSnap.metadata.period || periodText,
        startDate: from,
        endDate: to,
        isCustom: true,
        noDataForRange: false
      };
    }

    const partition = findNonOverlappingPartition(from, to);
    if (partition) {
      const combined = synthesizeCombinedRiders(partition, from, to);
      const filtered = combined.filter(riderMatchesGlobalFilters);
      if (pillEl) {
        pillEl.textContent = `Custom: ${periodText} (Combined)`;
        pillEl.className = "pill pill-ok";
      }
      return {
        riders: filtered,
        periodLabel: periodText,
        startDate: from,
        endDate: to,
        isCustom: true,
        noDataForRange: false
      };
    }

    if (pillEl) {
      pillEl.textContent = `No CSV for ${periodText}`;
      pillEl.className = "pill pill-warn";
    }
    return {
      riders: [],
      periodLabel: periodText,
      startDate: from,
      endDate: to,
      isCustom: true,
      noDataForRange: true
    };
  }

  function renderTimeTab(riders) {
    const bodyEl = document.getElementById("time-content-body");
    const badgeEl = document.getElementById("tab-badge-time");
    const exportBtn = document.getElementById("btn-export-time-csv");
    const bannerEl = document.getElementById("time-date-banner");

    const timeScope = resolveTimeTabScope(riders);
    state._lastTimePeriodLabel = timeScope.periodLabel;
    state._lastTimeScope = { startDate: timeScope.startDate || "", endDate: timeScope.endDate || "" };

    if (timeScope.noDataForRange) {
      if (badgeEl) badgeEl.textContent = "0";
      if (exportBtn) exportBtn.classList.add("hidden");
      const dailySnaps = getDailySnapshots();
      const availTxt = dailySnaps.length
        ? `${dailySnaps[0].metadata.startDate} to ${dailySnaps[dailySnaps.length - 1].metadata.endDate} (${dailySnaps.length} daily CSVs)`
        : (state.metadata.period || "Loaded report");
      if (bannerEl) bannerEl.textContent = `No uploaded scorecard CSV covers ${timeScope.periodLabel}. Available loaded range: ${availTxt}.`;
      if (bodyEl) {
        bodyEl.innerHTML = `
          <section class="card panel cost-empty-state">
            <h3>No Loaded CSV Data for ${escHtml(timeScope.periodLabel)}</h3>
            <p>Available loaded dates: <strong>${escHtml(availTxt)}</strong>. Pick dates inside your loaded CSVs or switch back to the report period.</p>
            <button id="btn-time-empty-reset" class="btn btn-primary" type="button">Reset to Report Period</button>
          </section>
        `;
        document.getElementById("btn-time-empty-reset")?.addEventListener("click", () => {
          state.timePrefs.dateMode = "report";
          renderTimeTab(state.filteredRiders);
        });
      }
      return;
    }

    const data = computeTimeGateAnalysis(timeScope.riders);
    if (!data) {
      if (badgeEl) badgeEl.textContent = "0";
      if (exportBtn) exportBtn.classList.add("hidden");
      if (bannerEl) bannerEl.textContent = "Upload a scorecard CSV containing Exit time, Entry time, and Hrs outside columns (such as your daily gate CSV export) to run this analysis.";
      if (bodyEl) {
        bodyEl.innerHTML = `
          <section class="card panel cost-empty-state">
            <h3>No Gate Time Columns in Loaded CSV</h3>
            <p>
              The selected date range (<strong>${escHtml(timeScope.periodLabel)}</strong>) does not contain <code>Exit time</code>, <code>Entry time</code>, or <code>Hrs outside</code> columns.
              Upload a CSV that includes gate exit/entry columns to flag <strong>Hrs Outside &gt; Working Hours + 2 hrs</strong> and analyze cash collection vs. exit time.
            </p>
          </section>
        `;
      }
      return;
    }

    if (data.emptyDueToZeroWork) {
      if (badgeEl) badgeEl.textContent = "0";
      if (exportBtn) exportBtn.classList.add("hidden");
      if (bannerEl) bannerEl.textContent = `0 working riders in Gate & Time for ${timeScope.periodLabel} (${data.ignoredZeroWorkCount} riders with 0 working hours excluded).`;
      if (bodyEl) {
        bodyEl.innerHTML = `
          <section class="card panel cost-empty-state">
            <h3>No Riders With Working Hours &gt; 0</h3>
            <p>
              All <strong>${data.ignoredZeroWorkCount}</strong> rider record(s) in <strong>${escHtml(timeScope.periodLabel)}</strong> have <strong>0 working hours</strong> and are ignored in the Gate &amp; Time tab.
            </p>
          </section>
        `;
      }
      return;
    }

    if (badgeEl) badgeEl.textContent = String(data.flaggedRiders.length);
    if (exportBtn) exportBtn.classList.remove("hidden");
    if (bannerEl) {
      const ignNote = data.ignoredZeroWorkCount > 0 ? ` · ${data.ignoredZeroWorkCount} w/ 0 working hrs excluded` : "";
      bannerEl.textContent = `Showing ${data.gateRiders.length} riders with working hours > 0 for ${timeScope.periodLabel}${ignNote} · ${data.flaggedRiders.length} flagged (> +2.0 hrs outside vs. working hours).`;
    }

    const scopeFrom = timeScope.startDate || "";
    const scopeTo = timeScope.endDate || "";
    const defaultNoteDate = scopeTo || scopeFrom || getLocalTodayIso();
    const notedRidersCount = data.gateRiders.filter(r => getRiderGateAuditNotes(r, scopeFrom, scopeTo).hasAnyNote).length;

    if (state.timePrefs.filter === "zeroOnline") state.timePrefs.filter = "all";
    let tablePool = [...data.gateRiders];
    if (state.timePrefs.vehicleFilter !== "all") {
      tablePool = tablePool.filter(r => r.vehicleType === state.timePrefs.vehicleFilter);
    }
    if (state.timePrefs.filter === "flagged") tablePool = tablePool.filter(r => r.isOutsideFlagged);
    else if (state.timePrefs.filter === "clean") tablePool = tablePool.filter(r => !r.isOutsideFlagged);
    else if (state.timePrefs.filter === "early") tablePool = tablePool.filter(r => r.exitMinutes !== null && r.exitMinutes < 480);
    else if (state.timePrefs.filter === "late") tablePool = tablePool.filter(r => r.exitMinutes !== null && r.exitMinutes >= 600);
    else if (state.timePrefs.filter === "noted") tablePool = tablePool.filter(r => getRiderGateAuditNotes(r, scopeFrom, scopeTo).hasAnyNote);

    const getAvgCashPerGate = r => {
      const d = r.gateDays > 0 ? r.gateDays : (r.activeDays > 0 ? r.activeDays : 0);
      return d > 0 ? r.cash / d : null;
    };
    const sk = state.timePrefs.sortKey || "outsideDiff";
    const sd = state.timePrefs.sortDir === "asc" ? 1 : -1;
    tablePool.sort((a, b) => {
      let av, bv;
      if (sk === "avgCashGate") { av = getAvgCashPerGate(a); bv = getAvgCashPerGate(b); }
      else { av = a[sk]; bv = b[sk]; }
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "string" && typeof bv === "string") return sd * av.localeCompare(bv);
      return sd * (av - bv);
    });
    state._lastTimeGateRows = tablePool;

    const exitSpreadTxt = (data.before8Band && data.lateAvgCash !== null)
      ? `<strong style="color:#059669">${fmtNPR(data.before8Band.avgCashPerDay, 0)}/d</strong> (&lt;8 AM) vs. <strong style="color:#dc2626">${fmtNPR(data.lateAvgCash, 0)}/d</strong> (&ge;10 AM)`
      : `Avg exit <strong>${escHtml(data.avgExitTime)}</strong> · Avg entry <strong>${escHtml(data.avgEntryTime)}</strong>`;

    const briefHtml = `
      <article class="brief-banner">
        <div>
          <h3>Gate Hours vs. Working Hours Brief · ${escHtml(timeScope.periodLabel)}</h3>
          <p>
            Fleet logged <strong>${fmtNum(data.totalHrsOutside, 1)} hrs outside</strong> (<strong>${fmtNum(data.avgOutsidePerDay, 1)}h/gate day</strong>) vs.
            <strong>${fmtNum(data.totalWorkingHours, 1)} working hours</strong> (<strong>${fmtNum(data.avgWorkingPerDay, 1)}h/d</strong>) — a total unworked outside gap of
            <strong>${data.totalDiffHours >= 0 ? "+" : ""}${fmtNum(data.totalDiffHours, 1)} hrs</strong> (<strong>${data.avgDiffPerDay >= 0 ? "+" : ""}${fmtNum(data.avgDiffPerDay, 1)}h/d</strong>).
            <strong>${data.flaggedRiders.length} of ${data.gateRiders.length} working riders</strong> exceeded working hours by <strong>&gt; 2.0 hrs</strong>
            (${((data.flaggedRiders.length / Math.max(1, data.gateRiders.length)) * 100).toFixed(0)}% of working gate roster${data.ignoredZeroWorkCount ? ` · ${data.ignoredZeroWorkCount} zero-working-hr rider(s) ignored` : ""}).
            Exit timing cash impact: ${exitSpreadTxt}.
          </p>
        </div>
        <div class="brief-stats">
          <div class="brief-stat-item">
            <div class="brief-stat-label">Avg Hrs Outside</div>
            <div class="brief-stat-val">${fmtNum(data.avgOutsidePerDay, 1)}h/d</div>
          </div>
          <div class="brief-stat-item">
            <div class="brief-stat-label">Avg Working Hrs</div>
            <div class="brief-stat-val">${fmtNum(data.avgWorkingPerDay, 1)}h/d</div>
          </div>
          <div class="brief-stat-item">
            <div class="brief-stat-label">Avg Gap (Out − Work)</div>
            <div class="brief-stat-val">${data.avgDiffPerDay >= 0 ? "+" : ""}${fmtNum(data.avgDiffPerDay, 1)}h/d</div>
          </div>
        </div>
      </article>
    `;

    const heroHtml = `
      <div class="hero-kpi-grid cost-hero-grid">
        <div class="hero-kpi kpi-blue">
          <div class="kpi-label">Hours Outside (Total &amp; /Day)</div>
          <div class="kpi-value">${fmtNum(data.totalHrsOutside, 1)}h</div>
          <div class="kpi-sub">Avg ${fmtNum(data.avgOutsidePerDay, 1)}h / gate day (${data.totalGateDays} gate d)</div>
        </div>
        <div class="hero-kpi kpi-emerald">
          <div class="kpi-label">Working Hours (Total &amp; /Day)</div>
          <div class="kpi-value">${fmtNum(data.totalWorkingHours, 1)}h</div>
          <div class="kpi-sub">Avg ${fmtNum(data.avgWorkingPerDay, 1)}h / gate d · ${data.totalActiveDays} active d</div>
        </div>
        <div class="hero-kpi ${data.avgDiffPerDay > 2 ? "kpi-coral" : "kpi-amber"}">
          <div class="kpi-label">Difference (Outside − Working)</div>
          <div class="kpi-value">${data.totalDiffHours >= 0 ? "+" : ""}${fmtNum(data.totalDiffHours, 1)}h</div>
          <div class="kpi-sub">Avg ${data.avgDiffPerDay >= 0 ? "+" : ""}${fmtNum(data.avgDiffPerDay, 1)}h / gate day</div>
        </div>
        <div class="hero-kpi ${data.flaggedRiders.length ? "kpi-coral" : "kpi-emerald"}">
          <div class="kpi-label">Flagged (&gt; +2.0h Gap)</div>
          <div class="kpi-value">${data.flaggedRiders.length} riders</div>
          <div class="kpi-sub">${((data.flaggedRiders.length / Math.max(1, data.gateRiders.length)) * 100).toFixed(0)}% of working · ${data.totalFlaggedDays} flagged day(s)</div>
        </div>
        <div class="hero-kpi kpi-navy">
          <div class="kpi-label">Avg Exit &amp; Entry Time</div>
          <div class="kpi-value" style="font-size:18px">${escHtml(data.avgExitTime)} &rarr; ${escHtml(data.avgEntryTime)}</div>
          <div class="kpi-sub">${data.before8Band ? `&lt;8 AM avg ${fmtNPR(data.before8Band.avgCashPerDay, 0)}/d` : "Exit window distribution"}${data.after12Band ? ` · &ge;12 PM ${fmtNPR(data.after12Band.avgCashPerDay, 0)}/d` : ""}</div>
        </div>
        <div class="hero-kpi kpi-blue">
          <div class="kpi-label">Cash / Outside Hr vs. Working</div>
          <div class="kpi-value">${data.cashPerOutsideHr !== null ? `${fmtNPR(data.cashPerOutsideHr, 0)}/h` : "—"}</div>
          <div class="kpi-sub">Working rate: ${data.cashPerWorkingHr !== null ? `${fmtNPR(data.cashPerWorkingHr, 0)}/h` : "—"}${data.hrEfficiencyPct !== null ? ` (${data.hrEfficiencyPct.toFixed(0)}% capture)` : ""}</div>
        </div>
      </div>
    `;

    const orderedTimeCols = getOrderedTimeAuditColumns();
    const visibleColSet = new Set(state.timePrefs.visibleColIds || getDefaultTimeColumnIds());
    const activeTimeCols = orderedTimeCols.filter(c => c.locked || visibleColSet.has(c.id));
    const configurableCols = orderedTimeCols.filter(c => !c.locked);
    const visibleConfigCount = configurableCols.filter(c => visibleColSet.has(c.id)).length;
    const isCustomCols = visibleConfigCount < configurableCols.length
      || JSON.stringify(state.timePrefs.colOrderIds) !== JSON.stringify(getDefaultTimeColumnIds());

    bodyEl.innerHTML = `
      ${briefHtml}
      ${heroHtml}

      <div class="charts-grid">
        <section class="card panel chart-card chart-wide">
          <div class="panel-header">
            <div>
              <h3>How Exit Time Affects Cash Collection &amp; Hours</h3>
              <p class="panel-sub">Compares daily cash averages, working hours, and hours outside across gate departure windows.</p>
            </div>
          </div>
          <div id="chart-time-exit-cash" class="chart-container"></div>
          <div class="time-band-grid" style="margin-top:12px">
            ${data.exitBands.map(b => `
              <div class="time-band-card" style="border-top-color:${b.color}">
                <div class="tb-head">
                  <span>${escHtml(b.label)}</span>
                  <span class="pill pill-neutral">${b.count}r</span>
                </div>
                <div class="tb-cash" style="color:${b.color}">${fmtNPR(b.avgCashPerDay, 0)}<small style="font-size:11px;font-weight:600;color:#64748b">/d</small></div>
                <div class="tb-meta">
                  Out: <strong>${b.avgOutsidePerDay.toFixed(1)}h/d</strong> · Work: <strong>${b.avgWorkingPerDay.toFixed(1)}h/d</strong><br/>
                  Gap: <strong style="color:${b.avgDiffPerDay > 2 ? "#dc2626" : "#059669"}">${b.avgDiffPerDay >= 0 ? "+" : ""}${b.avgDiffPerDay.toFixed(1)}h/d</strong> · Flagged: <strong>${b.flaggedCount}</strong>
                </div>
              </div>
            `).join("")}
          </div>
        </section>

        <section class="card panel chart-card chart-wide">
          <div class="panel-header">
            <div>
              <h3>Hours Outside vs. Cash Collection (&gt; +2h Gap Flagged)</h3>
              <p class="panel-sub">Hover any dot for gate hours vs. working hours; click dot to open rider scorecard.</p>
            </div>
          </div>
          <div id="chart-time-outside-cash" class="chart-container"></div>
          <div class="time-band-grid" style="margin-top:12px">
            ${data.outsideBands.filter(b => b.count > 0).map(b => `
              <div class="time-band-card" style="border-top-color:${b.color}">
                <div class="tb-head">
                  <span>${escHtml(b.label)}</span>
                  <span class="pill pill-neutral">${b.count}r</span>
                </div>
                <div class="tb-cash" style="color:${b.color}">${fmtNPR(b.avgCashPerDay, 0)}<small style="font-size:11px;font-weight:600;color:#64748b">/d</small></div>
                <div class="tb-meta">
                  Work: <strong>${b.avgWorkingPerDay.toFixed(1)}h/d</strong> · Gap: <strong style="color:${b.avgDiffPerDay > 2 ? "#dc2626" : "#059669"}">${b.avgDiffPerDay >= 0 ? "+" : ""}${b.avgDiffPerDay.toFixed(1)}h/d</strong><br/>
                  Flagged (&gt; +2h): <strong>${b.flaggedCount} / ${b.count}</strong>
                </div>
              </div>
            `).join("")}
          </div>
        </section>
      </div>

      <section class="card panel">
        <div class="panel-header">
          <div>
            <h3>Rider Gate Hours, Working Hours Diff &amp; Cash Audit (${tablePool.length} riders)</h3>
            <p class="panel-sub">Flags any rider where <strong>Hrs Outside &gt; Working Hours + 2.0 hrs</strong> · Click column to sort · Click row for 1-on-1 Scorecard.</p>
          </div>
          <div class="time-audit-controls no-print">
            <div class="chip-tabs">
              <button class="chip ${state.timePrefs.filter === "all" ? "active" : ""}" data-time-filter="all" type="button">All (${data.gateRiders.length})</button>
              <button class="chip ${state.timePrefs.filter === "flagged" ? "active" : ""}" data-time-filter="flagged" type="button">Flagged &gt; +2h (${data.flaggedRiders.length})</button>
              <button class="chip ${state.timePrefs.filter === "clean" ? "active" : ""}" data-time-filter="clean" type="button">Clean &le; +2h (${data.gateRiders.length - data.flaggedRiders.length})</button>
              <button class="chip ${state.timePrefs.filter === "early" ? "active" : ""}" data-time-filter="early" type="button">Exit &lt; 8 AM</button>
              <button class="chip ${state.timePrefs.filter === "late" ? "active" : ""}" data-time-filter="late" type="button">Exit &ge; 10 AM</button>
              <button class="chip ${state.timePrefs.filter === "noted" ? "active" : ""}" data-time-filter="noted" type="button">With Note (${notedRidersCount})</button>
            </div>
            <button id="btn-time-config-cols" class="btn ${state.timePrefs.colConfigOpen ? "btn-primary" : "btn-secondary"} btn-xs" type="button" title="Show, hide, or reorder columns in this audit table">Configure Columns (${visibleConfigCount}/${configurableCols.length})</button>
          </div>
        </div>
        ${state.timePrefs.colConfigOpen ? `
          <div id="time-col-config-panel" class="time-col-config-panel no-print">
            <div class="time-col-config-head">
              <span class="time-col-config-title">Visible Columns &amp; Order (${activeTimeCols.length} of ${orderedTimeCols.length} shown${isCustomCols ? " · Custom" : ""})</span>
              <div class="time-col-config-actions">
                <button class="btn btn-secondary btn-xs" data-time-col-preset="all" type="button">Show All (${orderedTimeCols.length})</button>
                <button class="btn btn-secondary btn-xs" data-time-col-preset="compact" type="button">Compact Audit</button>
                <button class="btn btn-ghost btn-xs" data-time-col-preset="reset" type="button">Reset Default</button>
                <button class="btn btn-primary btn-xs" data-time-col-close type="button">Done</button>
              </div>
            </div>
            <div class="time-col-config-grid">
              ${orderedTimeCols.map(c => {
                const isChecked = c.locked || visibleColSet.has(c.id);
                const cIdx = configurableCols.findIndex(x => x.id === c.id);
                const moveHtml = c.locked
                  ? `<span class="pill pill-muted" style="font-size:10px;padding:1px 6px">Locked</span>`
                  : `<span class="time-col-move-group">
                      <button type="button" class="time-col-move-btn" data-time-col-move="${escHtml(c.id)}" data-move-dir="-1" title="Move left" ${cIdx <= 0 ? "disabled" : ""}>&#9664;</button>
                      <button type="button" class="time-col-move-btn" data-time-col-move="${escHtml(c.id)}" data-move-dir="1" title="Move right" ${cIdx >= configurableCols.length - 1 ? "disabled" : ""}>&#9654;</button>
                    </span>`;
                return `
                  <div class="time-col-option ${isChecked ? "" : "is-hidden-col"}">
                    <label class="time-col-check">
                      <input type="checkbox" data-time-col-toggle="${escHtml(c.id)}" ${isChecked ? "checked" : ""} ${c.locked ? "disabled" : ""} />
                      <span>${escHtml(c.label)}</span>
                    </label>
                    ${moveHtml}
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        ` : ""}
        ${data.hasVehicleTypes ? `
          <div class="chip-tabs no-print" style="margin-bottom:10px">
            <span class="quick-label">Vehicle Type:</span>
            <button class="chip ${state.timePrefs.vehicleFilter === "all" ? "active" : ""}" data-time-vfilter="all" type="button">All Vehicles</button>
            <button class="chip ${state.timePrefs.vehicleFilter === "bike" ? "active" : ""}" data-time-vfilter="bike" type="button">Bike</button>
            <button class="chip ${state.timePrefs.vehicleFilter === "scooter" ? "active" : ""}" data-time-vfilter="scooter" type="button">Scooter</button>
          </div>
        ` : ""}
        <div class="table-scroll" id="time-audit-table-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                ${activeTimeCols.map(c => c.sortKey ? `
                  <th class="${c.num ? "num" : ""} ${sk === c.sortKey ? (state.timePrefs.sortDir === "asc" ? "sorted-asc" : "sorted-desc") : ""}" data-time-sort="${c.sortKey}">
                    ${escHtml(c.label)}
                  </th>
                ` : `<th class="${c.num ? "num" : ""}">${escHtml(c.label)}</th>`).join("")}
              </tr>
            </thead>
            <tbody>
              ${tablePool.length ? tablePool.map((row, idx) => {
                const avgCashGate = getAvgCashPerGate(row);
                const rowKey = getRiderGateNoteKey(row);
                const auditNotes = getRiderGateAuditNotes(row, scopeFrom, scopeTo);
                const isEditingNote = state.timePrefs.editingNoteKey === rowKey;
                let noteCellHtml = "";
                if (isEditingNote) {
                  const editDate = state.timePrefs.editingNoteDate || auditNotes.displayGate[0]?.date || defaultNoteDate;
                  const existingTxt = auditNotes.record?.dates?.[editDate]?.note || "";
                  noteCellHtml = `
                    <div class="gate-note-editor no-print">
                      <input type="date" data-gate-note-date value="${escHtml(editDate)}" title="Date for this Gate & Time note" />
                      <input type="text" data-gate-note-input data-initial-note="${escHtml(existingTxt)}" value="${escHtml(existingTxt)}" placeholder="Gate note (e.g. workshop, rain, errand)..." />
                      <div class="gate-note-edit-actions">
                        <button type="button" class="btn btn-primary btn-xs" data-save-gate-note="${escHtml(rowKey)}">Save</button>
                        <button type="button" class="btn btn-ghost btn-xs" data-cancel-gate-note>Cancel</button>
                      </div>
                    </div>
                  `;
                } else {
                  const gateBadgesHtml = auditNotes.displayGate.map(ev => `
                    <div class="gate-note-item ${auditNotes.isOutsideGate ? "is-outside" : ""}" title="${auditNotes.isOutsideGate ? "Saved outside selected range · " : ""}Gate Note (${escHtml(ev.date)})">
                      <span class="gate-note-date">${escHtml(ev.date.slice(5))}:</span>
                      <span class="gate-note-text">${escHtml(ev.note)}</span>
                      <button type="button" class="gate-note-del no-print" data-del-gate-note="${escHtml(rowKey)}" data-del-gate-date="${escHtml(ev.date)}" title="Delete note for ${escHtml(ev.date)}">&times;</button>
                    </div>
                  `).join("");
                  const wfBadgesHtml = auditNotes.displayWf.map(ev => `
                    <div class="gate-wf-badge" title="Workforce Status Note from Individual Scorecard (${escHtml(ev.effectiveDate || "")})">
                      <strong>WF${ev.effectiveDate ? ` ${escHtml(ev.effectiveDate.slice(5))}` : ""}:</strong> ${escHtml(ev.note)}
                    </div>
                  `).join("");
                  const hasBtnLabel = auditNotes.displayGate.length ? "Edit Note" : "+ Add Note";
                  noteCellHtml = `
                    <div class="gate-note-display">
                      ${gateBadgesHtml ? `<div class="gate-note-list">${gateBadgesHtml}</div>` : ""}
                      ${wfBadgesHtml}
                      <button type="button" class="btn btn-secondary btn-xs gate-note-btn no-print" data-edit-gate-note="${escHtml(rowKey)}" data-default-date="${escHtml(auditNotes.displayGate[0]?.date || defaultNoteDate)}">${hasBtnLabel}</button>
                    </div>
                  `;
                }
                const cellCtx = { avgCashGate, noteCellHtml };
                return `
                  <tr class="clickable-row" data-time-open-rider="${escHtml(row.id)}">
                    <td style="color:#64748b">${idx + 1}</td>
                    ${activeTimeCols.map(c => {
                      const cls = [c.num ? "num" : "", c.cellClass || ""].filter(Boolean).join(" ");
                      return `<td${cls ? ` class="${cls}"` : ""}>${c.renderCell(row, cellCtx)}</td>`;
                    }).join("")}
                  </tr>
                `;
              }).join("") : `<tr><td colspan="${activeTimeCols.length + 1}" style="text-align:center;padding:20px;color:#64748b">No riders match this filter.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    `;

    const tblScrollEl = document.getElementById("time-audit-table-scroll");
    if (tblScrollEl && state._timeTableScrollLeft) {
      tblScrollEl.scrollLeft = state._timeTableScrollLeft;
    }
    const saveScrollPos = () => {
      state._timeTableScrollLeft = tblScrollEl ? tblScrollEl.scrollLeft : 0;
    };

    const rowByKey = new Map(tablePool.map(row => [getRiderGateNoteKey(row), row]));

    const exitWrap = document.getElementById("chart-time-exit-cash");
    if (exitWrap) {
      const svg = buildExitTimeChartSVG(data);
      if (typeof svg === "string") exitWrap.innerHTML = svg;
      else exitWrap.appendChild(svg);
    }
    const outWrap = document.getElementById("chart-time-outside-cash");
    if (outWrap) {
      const svg = buildOutsideVsCashScatterSVG(data);
      if (typeof svg === "string") outWrap.innerHTML = svg;
      else outWrap.appendChild(svg);
    }

    bodyEl.querySelectorAll("[data-time-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.timePrefs.filter = btn.dataset.timeFilter;
        renderTimeTab(state.filteredRiders);
      });
    });
    document.getElementById("btn-time-config-cols")?.addEventListener("click", () => {
      saveScrollPos();
      state.timePrefs.colConfigOpen = !state.timePrefs.colConfigOpen;
      renderTimeTab(state.filteredRiders);
    });
    bodyEl.querySelector("[data-time-col-close]")?.addEventListener("click", () => {
      saveScrollPos();
      state.timePrefs.colConfigOpen = false;
      renderTimeTab(state.filteredRiders);
    });
    bodyEl.querySelectorAll("[data-time-col-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        saveScrollPos();
        const preset = btn.dataset.timeColPreset;
        if (preset === "all") {
          state.timePrefs.visibleColIds = getDefaultTimeColumnIds();
        } else if (preset === "compact") {
          state.timePrefs.visibleColIds = TIME_AUDIT_COLUMN_DEFS.filter(c => c.compact).map(c => c.id);
        } else {
          state.timePrefs.colOrderIds = getDefaultTimeColumnIds();
          state.timePrefs.visibleColIds = getDefaultTimeColumnIds();
        }
        saveTimeColumnPrefs();
        renderTimeTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-time-col-toggle]").forEach(chk => {
      chk.addEventListener("change", () => {
        saveScrollPos();
        const colId = chk.dataset.timeColToggle;
        const visSet = new Set(state.timePrefs.visibleColIds || getDefaultTimeColumnIds());
        if (chk.checked) visSet.add(colId);
        else visSet.delete(colId);
        TIME_AUDIT_COLUMN_DEFS.filter(c => c.locked).forEach(c => visSet.add(c.id));
        state.timePrefs.visibleColIds = Array.from(visSet);
        saveTimeColumnPrefs();
        renderTimeTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-time-col-move]").forEach(btn => {
      btn.addEventListener("click", () => {
        saveScrollPos();
        const colId = btn.dataset.timeColMove;
        const dir = Number(btn.dataset.moveDir);
        const lockedIds = TIME_AUDIT_COLUMN_DEFS.filter(c => c.locked).map(c => c.id);
        const unlockedOrder = (state.timePrefs.colOrderIds || getDefaultTimeColumnIds()).filter(id => !lockedIds.includes(id));
        const pos = unlockedOrder.indexOf(colId);
        const nextPos = pos + dir;
        if (pos >= 0 && nextPos >= 0 && nextPos < unlockedOrder.length) {
          [unlockedOrder[pos], unlockedOrder[nextPos]] = [unlockedOrder[nextPos], unlockedOrder[pos]];
          state.timePrefs.colOrderIds = [...lockedIds, ...unlockedOrder];
          saveTimeColumnPrefs();
          renderTimeTab(state.filteredRiders);
        }
      });
    });
    bodyEl.querySelectorAll("[data-time-vfilter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.timePrefs.vehicleFilter = btn.dataset.timeVfilter;
        renderTimeTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-time-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const k = th.dataset.timeSort;
        if (state.timePrefs.sortKey === k) state.timePrefs.sortDir = state.timePrefs.sortDir === "asc" ? "desc" : "asc";
        else { state.timePrefs.sortKey = k; state.timePrefs.sortDir = (k === "rider" || k === "vehicleType") ? "asc" : "desc"; }
        renderTimeTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-edit-gate-note]").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        saveScrollPos();
        state.timePrefs.editingNoteKey = btn.dataset.editGateNote;
        state.timePrefs.editingNoteDate = btn.dataset.defaultDate || defaultNoteDate;
        renderTimeTab(state.filteredRiders);
      });
    });
    bodyEl.querySelectorAll("[data-cancel-gate-note]").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        saveScrollPos();
        state.timePrefs.editingNoteKey = null;
        state.timePrefs.editingNoteDate = "";
        renderTimeTab(state.filteredRiders);
      });
    });
    const saveEditorNote = key => {
      const targetRow = rowByKey.get(key);
      if (!targetRow) return;
      const dateVal = bodyEl.querySelector("[data-gate-note-date]")?.value || defaultNoteDate;
      const noteVal = bodyEl.querySelector("[data-gate-note-input]")?.value || "";
      saveScrollPos();
      setRiderGateNote(targetRow, dateVal, noteVal);
      state.timePrefs.editingNoteKey = null;
      state.timePrefs.editingNoteDate = "";
      renderTimeTab(state.filteredRiders);
    };
    bodyEl.querySelectorAll("[data-save-gate-note]").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        saveEditorNote(btn.dataset.saveGateNote);
      });
    });
    const activeDateInput = bodyEl.querySelector("[data-gate-note-date]");
    const activeNoteInput = bodyEl.querySelector("[data-gate-note-input]");
    if (activeDateInput && activeNoteInput && state.timePrefs.editingNoteKey) {
      activeDateInput.addEventListener("change", () => {
        const pickedDate = activeDateInput.value || defaultNoteDate;
        state.timePrefs.editingNoteDate = pickedDate;
        const targetRow = rowByKey.get(state.timePrefs.editingNoteKey);
        const prevInit = activeNoteInput.dataset.initialNote ?? "";
        if (targetRow && activeNoteInput.value === prevInit) {
          const rec = findSavedGateNoteRecord(targetRow);
          const nextTxt = rec?.dates?.[pickedDate]?.note || "";
          activeNoteInput.value = nextTxt;
          activeNoteInput.dataset.initialNote = nextTxt;
        }
      });
    }
    if (activeNoteInput && state.timePrefs.editingNoteKey) {
      activeNoteInput.focus();
      activeNoteInput.setSelectionRange(activeNoteInput.value.length, activeNoteInput.value.length);
      activeNoteInput.addEventListener("keydown", e => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveEditorNote(state.timePrefs.editingNoteKey);
        } else if (e.key === "Escape") {
          e.preventDefault();
          saveScrollPos();
          state.timePrefs.editingNoteKey = null;
          state.timePrefs.editingNoteDate = "";
          renderTimeTab(state.filteredRiders);
        }
      });
    }
    bodyEl.querySelectorAll("[data-del-gate-note]").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        saveScrollPos();
        const targetRow = rowByKey.get(btn.dataset.delGateNote);
        if (targetRow) deleteRiderGateNote(targetRow, btn.dataset.delGateDate);
        renderTimeTab(state.filteredRiders);
      });
    });

    bodyEl.querySelectorAll("[data-time-open-rider]").forEach(tr => {
      tr.addEventListener("click", e => {
        if (e.target.closest("td.gate-note-cell, button, input, label, a")) return;
        openRiderProfile(tr.dataset.timeOpenRider);
      });
    });
  }

  // =========================================================================
  // 12. TOP-LEVEL ORCHESTRATION & EVENT BINDING
  // =========================================================================
  function renderAll() {
    const riders = state.filteredRiders;
    const summary = computeFleetSummary(riders);

    const periodSuffix = state.metadata.loadedDayCount && state.metadata.spanDays && state.metadata.loadedDayCount < state.metadata.spanDays
      ? `${state.metadata.loadedDayCount}/${state.metadata.spanDays} uploaded days`
      : `${state.metadata.windowDays} Days`;
    document.getElementById("meta-period-pill").textContent = `${state.metadata.period} · ${periodSuffix}`;
    document.getElementById("meta-file-pill").textContent = state.fileName;

    const dailyPill = document.getElementById("daily-archive-pill");
    if (dailyPill) {
      const dCount = getDailySnapshots().length;
      dailyPill.textContent = `Daily Folder: ${dCount} day${dCount === 1 ? "" : "s"}`;
      dailyPill.classList.toggle("pill-ok", dCount >= 2);
      dailyPill.classList.toggle("pill-info", dCount < 2);
    }
    const subEl = document.getElementById("meta-subtitle");
    if (subEl) {
      subEl.textContent = state.archiveMessage || "Weekly fleet & individual rider performance presentation";
    }

    document.getElementById("print-title").textContent = `FleetPulse Weekly Scorecard — ${state.metadata.period}`;
    document.getElementById("print-meta").textContent = `Source: ${state.fileName} · Showing ${riders.length} of ${state.allRiders.length} riders`;

    renderCustomDateUI();
    const ovScope = getOverviewScope();
    renderOverview(ovScope.riders, ovScope.summary, ovScope.resignedRemoved);
    renderComplianceTab(riders, summary);
    renderExplorerTable(riders);
    renderCostTab(riders);
    renderTimeTab(riders);
    populateRiderSelector(false);
    renderRiderScorecard();
  }

  function addDaysIso(iso, delta) {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + delta));
    return dt.toISOString().slice(0, 10);
  }

  function countDaysInclusive(fromIso, toIso) {
    const a = Date.parse(fromIso + "T00:00:00Z");
    const b = Date.parse(toIso + "T00:00:00Z");
    if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 1;
    return Math.round((b - a) / 86400000) + 1;
  }

  function findNonOverlappingPartition(fromIso, toIso) {
    const inside = state.snapshots
      .filter(s => s.metadata.startDate && s.metadata.endDate && s.metadata.startDate >= fromIso && s.metadata.endDate <= toIso)
      .sort((a, b) => a.metadata.startDate.localeCompare(b.metadata.startDate) || b.metadata.windowDays - a.metadata.windowDays);
    if (!inside.length) return null;

    const chosen = [];
    let cursor = fromIso;
    while (cursor <= toIso) {
      const cand = inside.find(s => s.metadata.startDate === cursor);
      if (!cand) return null;
      chosen.push(cand);
      cursor = addDaysIso(cand.metadata.endDate, 1);
    }
    return chosen.length > 1 ? chosen : null;
  }

  function synthesizeCombinedRiders(snaps, fromIso, toIso, overrideWindowDays = null) {
    const orderedSnaps = [...snaps].sort((a, b) => (a.metadata.startDate || "").localeCompare(b.metadata.startDate || ""));
    const windowDays = overrideWindowDays || countDaysInclusive(fromIso, toIso);
    const mergedMap = new Map();

    orderedSnaps.forEach(snap => {
      snap.riders.forEach(r => {
        const key = r.phoneKey || r.nameKey;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, { base: r, parts: [] });
        }
        mergedMap.get(key).parts.push(r);
      });
    });

    const weightedPct = (parts, key) => {
      const valid = parts.filter(p => p[key] !== null && p[key] !== undefined && !Number.isNaN(p[key]));
      if (!valid.length) return null;
      const wSum = valid.reduce((acc, p) => acc + p[key] * (p.rides > 0 ? p.rides : 1), 0);
      const wTot = valid.reduce((acc, p) => acc + (p.rides > 0 ? p.rides : 1), 0);
      return wTot > 0 ? wSum / wTot : null;
    };

    const latestNonEmpty = arr => {
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i] && String(arr[i]).trim()) return String(arr[i]).trim();
      }
      return "";
    };

    const combined = Array.from(mergedMap.values()).map(({ base, parts }, idx) => {
      const activeDays = sum(parts.map(p => p.activeDays));
      const rides = sum(parts.map(p => p.rides));
      const cash = sum(parts.map(p => p.cash));
      const bonus = sum(parts.map(p => p.bonus));
      const totalCash = sum(parts.map(p => p.totalCash));
      const onlineHours = sum(parts.map(p => p.onlineHours));
      const kilometers = sum(parts.map(p => p.kilometers));
      const fares = sum(parts.map(p => p.fares));
      const target2600 = sum(parts.map(p => p.target2600));
      const target20Rides = sum(parts.map(p => p.target20Rides));
      const target8h = sum(parts.map(p => p.target8h));
      const confirmedMisuse = sum(parts.map(p => p.confirmedMisuse));
      const mappingIssues = sum(parts.map(p => p.mappingIssues));

      const latestPart = parts[parts.length - 1];
      const findingsWaiting = latestPart.findingsWaiting || 0;
      const expiredDocs = latestPart.expiredDocs || 0;
      const missingDocs = latestPart.missingDocs || 0;
      const missingPapersList = latestPart.missingPapersList || [];
      const needsAttention = latestPart.needsAttention || "";
      const hasAttention = needsAttention.length > 0;

      const phone = latestNonEmpty(parts.map(p => p.phone));
      const phoneKey = phone ? phone.replace(/\D/g, "").slice(-10) : base.nameKey;
      const bikesUsed = [...new Set(parts.map(p => p.bike).filter(Boolean))];
      const bike = latestNonEmpty(parts.map(p => p.bike));
      const bikeDisplay = bike
        ? (bikesUsed.length > 1 ? `${bike} (+${bikesUsed.length - 1} swapped)` : bike)
        : "Unlisted (No Bike)";

      const activeParts = parts.filter(p => p.activeDays > 0);
      const utilSource = activeParts.length ? activeParts : parts;
      const utilization = utilSource.reduce((acc, p) => acc + (p.utilization || 0), 0) / Math.max(1, utilSource.length);
      const acceptanceRate = weightedPct(parts, "acceptanceRate");
      const completedRate = weightedPct(parts, "completedRate");
      const onlineOrdersPct = weightedPct(parts, "onlineOrdersPct");

      const avgRidesPerDay = activeDays > 0 ? rides / activeDays : 0;
      const avgDailyCash = activeDays > 0 ? cash / activeDays : 0;
      const avgDailyBonus = activeDays > 0 ? bonus / activeDays : 0;
      const avgDailyTotalCash = activeDays > 0 ? totalCash / activeDays : 0;
      const avgDailyOnlineHours = activeDays > 0 ? onlineHours / activeDays : 0;
      const avgDailyKm = activeDays > 0 ? kilometers / activeDays : 0;
      const avgFare = rides > 0 ? fares / rides : 0;
      const faresPerWindowDay = windowDays > 0 ? fares / windowDays : 0;
      const cashPerHour = onlineHours > 0 ? cash / onlineHours : 0;
      const totalCashPerHour = onlineHours > 0 ? totalCash / onlineHours : 0;
      const ridesPerHour = onlineHours > 0 ? rides / onlineHours : 0;
      const cashPerKm = kilometers > 0 ? cash / kilometers : 0;
      const kmPerRide = rides > 0 ? kilometers / rides : 0;
      const tierObj = getCashTier(avgDailyCash);

      const vehicleType = latestNonEmpty(parts.map(p => p.vehicleType)) || "";
      const hasTimeTelemetry = parts.some(p => p.hasTimeTelemetry);
      const timeOutsideVals = parts.map(p => p.hrsOutside).filter(v => v !== null && v !== undefined);
      const hrsOutside = timeOutsideVals.length ? Math.round(sum(timeOutsideVals) * 100) / 100 : null;
      const gateDays = parts.reduce((acc, p) => {
        if ((p.gateDays || 0) > 0) return acc + p.gateDays;
        return acc + (((p.hrsOutside !== null && p.hrsOutside > 0) || p.exitMinutes !== null || p.entryMinutes !== null) ? (p.windowDays > 1 ? p.activeDays : 1) : 0);
      }, 0);
      const exitMinsList = parts.map(p => p.exitMinutes).filter(v => v !== null && v !== undefined);
      const entryMinsList = parts.map(p => p.entryMinutes).filter(v => v !== null && v !== undefined);
      const exitMinutes = exitMinsList.length ? Math.round(mean(exitMinsList)) : null;
      const entryMinutes = entryMinsList.length ? computeAverageEntryMinutes(exitMinsList, entryMinsList) : null;
      const exitTime = exitMinutes !== null ? formatMinutesToTime12h(exitMinutes) : "";
      const entryTime = entryMinutes !== null ? formatMinutesToTime12h(entryMinutes) : "";
      const outsideDiff = hrsOutside !== null ? Math.round((hrsOutside - onlineHours) * 100) / 100 : null;
      const flaggedOutsideDays = parts.filter(p => p.isOutsideFlagged).length;
      const outsideDenom = gateDays > 0 ? gateDays : (activeDays > 0 ? activeDays : 0);
      const avgHrsOutsidePerDay = hrsOutside !== null && outsideDenom > 0 ? hrsOutside / outsideDenom : null;
      const avgOutsideDiffPerDay = outsideDiff !== null && outsideDenom > 0 ? outsideDiff / outsideDenom : null;
      const isOutsideFlagged = flaggedOutsideDays > 0 || (outsideDenom > 0 ? (avgOutsideDiffPerDay !== null && avgOutsideDiffPerDay > 2) : (outsideDiff !== null && outsideDiff > 2));
      const outsideCashPerHour = hrsOutside !== null && hrsOutside > 0 ? cash / hrsOutside : null;

      // Dedicated Gate & Time view slice: strictly ignore days where working (online) hours == 0
      const workGateParts = parts.filter(p => p.hasTimeTelemetry && (p.onlineHours || 0) > 0);
      let timeTabGate = null;
      if (workGateParts.length) {
        const wgOutVals = workGateParts.map(p => p.hrsOutside).filter(v => v !== null && v !== undefined);
        const wgHrsOutside = wgOutVals.length ? Math.round(sum(wgOutVals) * 100) / 100 : null;
        const wgOnlineHours = sum(workGateParts.map(p => p.onlineHours));
        const wgCash = sum(workGateParts.map(p => p.cash));
        const wgActiveDays = sum(workGateParts.map(p => p.activeDays));
        const wgGateDays = workGateParts.reduce((acc, p) => {
          if ((p.gateDays || 0) > 0) return acc + p.gateDays;
          return acc + (((p.hrsOutside !== null && p.hrsOutside > 0) || p.exitMinutes !== null || p.entryMinutes !== null) ? (p.windowDays > 1 ? p.activeDays : 1) : 0);
        }, 0);
        const wgExitMins = workGateParts.map(p => p.exitMinutes).filter(v => v !== null && v !== undefined);
        const wgEntryMins = workGateParts.map(p => p.entryMinutes).filter(v => v !== null && v !== undefined);
        const wgExitMinutes = wgExitMins.length ? Math.round(mean(wgExitMins)) : null;
        const wgEntryMinutes = wgEntryMins.length ? computeAverageEntryMinutes(wgExitMins, wgEntryMins) : null;
        const wgOutsideDiff = wgHrsOutside !== null ? Math.round((wgHrsOutside - wgOnlineHours) * 100) / 100 : null;
        const wgFlaggedDays = workGateParts.filter(p => p.isOutsideFlagged).length;
        const wgDenom = wgGateDays > 0 ? wgGateDays : Math.max(1, wgActiveDays);
        const wgAvgHrsOutside = wgHrsOutside !== null && wgDenom > 0 ? wgHrsOutside / wgDenom : null;
        const wgAvgDiff = wgOutsideDiff !== null && wgDenom > 0 ? wgOutsideDiff / wgDenom : null;
        timeTabGate = {
          id: `comb_${idx}_${latestPart.rider}`,
          rider: latestPart.rider,
          phone,
          phoneKey,
          nameKey: base.nameKey,
          bike,
          vehicleType,
          bikeDisplay,
          workStatus: latestPart.workStatus,
          workStatusLabel: latestPart.workStatusLabel,
          workStatusPillCls: latestPart.workStatusPillCls,
          activeDays: wgActiveDays,
          gateDays: wgGateDays,
          exitMinutes: wgExitMinutes,
          entryMinutes: wgEntryMinutes,
          exitTime: wgExitMinutes !== null ? formatMinutesToTime12h(wgExitMinutes) : "",
          entryTime: wgEntryMinutes !== null ? formatMinutesToTime12h(wgEntryMinutes) : "",
          hrsOutside: wgHrsOutside,
          onlineHours: wgOnlineHours,
          outsideDiff: wgOutsideDiff,
          avgHrsOutsidePerDay: wgAvgHrsOutside,
          avgOutsideDiffPerDay: wgAvgDiff,
          flaggedOutsideDays: wgFlaggedDays,
          isOutsideFlagged: wgFlaggedDays > 0 || (wgAvgDiff !== null && wgAvgDiff > 2),
          cash: wgCash,
          cashPerHour: wgOnlineHours > 0 ? wgCash / wgOnlineHours : 0,
          outsideCashPerHour: wgHrsOutside !== null && wgHrsOutside > 0 ? wgCash / wgHrsOutside : null,
          hasTimeTelemetry: true
        };
      }

      return {
        ...latestPart,
        id: `comb_${idx}_${latestPart.rider}`,
        phone,
        phoneKey,
        bike,
        vehicleType,
        bikeDisplay,
        bikeGroup: bike ? "listed" : "unlisted",
        isUnlisted: !bike,
        isActive: activeDays > 0,
        searchBlob: normalizeSearch(`${latestPart.rider} ${phone} ${bikesUsed.join(" ")} ${needsAttention} ${tierObj.short}`),
        exitTime,
        entryTime,
        exitMinutes,
        entryMinutes,
        hrsOutside,
        outsideDiff,
        flaggedOutsideDays,
        gateDays,
        avgHrsOutsidePerDay,
        avgOutsideDiffPerDay,
        isOutsideFlagged,
        outsideCashPerHour,
        hasTimeTelemetry,
        timeTabGate,
        activeDays,
        windowDays,
        rides,
        avgRidesPerDay,
        cash,
        avgDailyCash,
        bonus,
        avgDailyBonus,
        totalCash,
        avgDailyTotalCash,
        onlineHours,
        avgDailyOnlineHours,
        kilometers,
        avgDailyKm,
        avgFare,
        fares,
        faresPerWindowDay,
        utilization,
        acceptanceRate,
        completedRate,
        onlineOrdersPct,
        target2600,
        target20Rides,
        target8h,
        totalTargetHits: target2600 + target20Rides + target8h,
        confirmedMisuse,
        findingsWaiting,
        mappingIssues,
        expiredDocs,
        missingDocs,
        missingPapersList,
        needsAttention,
        hasAttention,
        cashTier: tierObj.id,
        cashTierLabel: tierObj.short,
        cashTierObj: tierObj,
        cashPerHour,
        totalCashPerHour,
        ridesPerHour,
        cashPerKm,
        kmPerRide
      };
    });

    applySavedStatusesToRiders(combined);
    annotatePeersAndRanks(combined);
    return combined;
  }

  function applyCustomDateScope(fromIso, toIso, mode = null) {
    if (!fromIso) return;
    const effectiveMode = mode || state.customDate.mode;
    let from = fromIso;
    let to = effectiveMode === "single" ? fromIso : (toIso || fromIso);
    if (to < from) [from, to] = [to, from];

    if (!state.customDate.active) {
      state.customDate.preCustomSnapshotId = state.primarySnapshotId;
    }
    state.customDate.active = true;
    state.customDate.mode = effectiveMode;
    state.customDate.from = from;
    state.customDate.to = to;
    state.customDate.missingDates = [];
    state.customDate.matchedDayCount = 0;

    const fromEl = document.getElementById("custom-date-from");
    const toEl = document.getElementById("custom-date-to");
    if (fromEl) fromEl.value = from;
    if (toEl) toEl.value = to;

    const prevSelected = state.allRiders.find(r => r.id === state.selectedRiderId);

    // 1. Prioritize Daily CSV Archive inside [from, to]
    const dailyInRange = getDailySnapshots().filter(s =>
      s.metadata.startDate >= from && s.metadata.endDate <= to
    );

    if (dailyInRange.length === 1 && from === to) {
      state.customDate.matchType = "daily";
      state.customDate.matchedDayCount = 1;
      selectPrimarySnapshot(dailyInRange[0].id, true);
      return;
    }

    if (dailyInRange.length >= 1) {
      const allDates = computeAllDatesInRange(from, to);
      const presentSet = new Set(dailyInRange.map(s => s.metadata.startDate));
      const missing = allDates.filter(d => !presentSet.has(d));

      state.customDate.matchType = missing.length === 0 ? "daily" : "partial_daily";
      state.customDate.missingDates = missing;
      state.customDate.matchedDayCount = dailyInRange.length;

      state.metadata = {
        rawComment: `Aggregated ${dailyInRange.length} daily CSV(s) for ${from === to ? from : `${from} to ${to}`}`,
        period: from === to ? from : `${from} to ${to}`,
        startDate: from,
        endDate: to,
        windowDays: dailyInRange.length,
        loadedDayCount: dailyInRange.length,
        spanDays: allDates.length,
        note: ""
      };
      state.fileName = `Daily Folder (${dailyInRange.length} CSV${dailyInRange.length === 1 ? "" : "s"})`;
      state.allRiders = synthesizeCombinedRiders(dailyInRange, from, to, dailyInRange.length);
      if (prevSelected) {
        const matched = state.allRiders.find(x => (prevSelected.phoneKey && x.phoneKey === prevSelected.phoneKey) || x.nameKey === prevSelected.nameKey);
        if (matched) state.selectedRiderId = matched.id;
      }
      populateRiderSelector(false);
      applyFilters();
      return;
    }

    // 2. Fallback to exact range CSV export
    const exactSnap = state.snapshots.find(s => s.metadata.startDate === from && s.metadata.endDate === to);
    if (exactSnap) {
      state.customDate.matchType = "exact";
      selectPrimarySnapshot(exactSnap.id, true);
      return;
    }

    // 3. Fallback to non-overlapping partition of multi-day snapshots
    const partition = findNonOverlappingPartition(from, to);
    if (partition) {
      state.customDate.matchType = "partition";
      const days = countDaysInclusive(from, to);
      state.metadata = {
        rawComment: `Combined ${partition.length} non-overlapping CSV snapshots for ${from} to ${to} (${days} days)`,
        period: from === to ? from : `${from} to ${to}`,
        startDate: from,
        endDate: to,
        windowDays: days,
        note: ""
      };
      state.fileName = `Combined (${partition.map(p => p.shortLabel).join(" + ")})`;
      state.allRiders = synthesizeCombinedRiders(partition, from, to);
      if (prevSelected) {
        const matched = state.allRiders.find(x => (prevSelected.phoneKey && x.phoneKey === prevSelected.phoneKey) || x.nameKey === prevSelected.nameKey);
        if (matched) state.selectedRiderId = matched.id;
      }
      populateRiderSelector(false);
      applyFilters();
      return;
    }

    // 4. No daily or exact CSV uploaded yet for this scope
    state.customDate.matchType = "none";
    const days = countDaysInclusive(from, to);
    state.metadata = {
      rawComment: `No daily or range CSV uploaded for ${from === to ? from : `${from} to ${to}`}`,
      period: from === to ? from : `${from} to ${to}`,
      startDate: from,
      endDate: to,
      windowDays: days,
      note: ""
    };
    state.fileName = "No CSV for selected date";
    state.allRiders = [];
    state.selectedRiderId = null;
    populateRiderSelector(false);
    applyFilters();
  }

  function clearCustomDateScope(keepPanelOpen = false) {
    const restoreId = state.customDate.preCustomSnapshotId || state.primarySnapshotId;
    state.customDate.active = false;
    state.customDate.matchType = "none";
    state.customDate.missingDates = [];
    state.customDate.matchedDayCount = 0;
    state.customDate.showFullTrend = false;
    state.customDate.preCustomSnapshotId = null;
    if (!keepPanelOpen) state.customDate.open = false;

    const dailySnaps = getDailySnapshots();
    if (restoreId === DAILY_ARCHIVE_ID && dailySnaps.length) {
      selectPrimarySnapshot(DAILY_ARCHIVE_ID, false);
      return;
    }
    const snap = state.snapshots.find(s => s.id === restoreId) || getPrimarySnapshot() || state.snapshots[state.snapshots.length - 1];
    if (snap) selectPrimarySnapshot(snap.id, false);
    else if (dailySnaps.length) selectPrimarySnapshot(DAILY_ARCHIVE_ID, false);
    else renderCustomDateUI();
  }

  function renderCustomDateUI() {
    const bar = document.getElementById("custom-date-bar");
    const btn = document.getElementById("btn-custom-date");
    const btnLabel = document.getElementById("btn-custom-date-label");
    const clearBtn = document.getElementById("btn-clear-custom-date");
    const toWrap = document.getElementById("custom-date-to-wrap");
    const fromLbl = document.getElementById("custom-date-from-label");
    const chipsEl = document.getElementById("custom-date-available-chips");
    const bannerEl = document.getElementById("custom-date-notice-banner");

    if (bar) bar.classList.toggle("hidden", !state.customDate.open);
    if (toWrap) toWrap.classList.toggle("hidden", state.customDate.mode !== "range");
    if (fromLbl) fromLbl.textContent = state.customDate.mode === "range" ? "From" : "Date";
    if (clearBtn) clearBtn.classList.toggle("hidden", !state.customDate.active);

    document.querySelectorAll("[data-cdate-mode]").forEach(b => {
      b.classList.toggle("active", b.dataset.cdateMode === state.customDate.mode);
    });

    if (btn && btnLabel) {
      btn.classList.toggle("btn-custom-active", state.customDate.active);
      btnLabel.textContent = state.customDate.active
        ? (state.customDate.from === state.customDate.to ? state.customDate.from : `${state.customDate.from} → ${state.customDate.to}`)
        : "Custom Date";
    }

    const dailySnaps = getDailySnapshots();
    if (chipsEl) {
      const allDailyChip = dailySnaps.length >= 2
        ? (() => {
            const dFrom = dailySnaps[0].metadata.startDate;
            const dTo = dailySnaps[dailySnaps.length - 1].metadata.endDate;
            const isSel = state.customDate.active && state.customDate.from === dFrom && state.customDate.to === dTo;
            return `<button class="chip ${isSel ? "active" : ""}" data-preset-daily-all="1" type="button">All Daily (${dailySnaps.length}d)</button>`;
          })()
        : "";

      chipsEl.innerHTML = allDailyChip + state.snapshots.map(s => {
        const isCurrentCustom = state.customDate.active && s.metadata.startDate === state.customDate.from && s.metadata.endDate === state.customDate.to;
        return `<button class="chip ${isCurrentCustom ? "active" : ""}" data-preset-snap-date="${escHtml(s.id)}" type="button">${escHtml(s.shortLabel)}</button>`;
      }).join("");

      const allDailyBtn = chipsEl.querySelector("[data-preset-daily-all]");
      if (allDailyBtn && dailySnaps.length >= 2) {
        allDailyBtn.addEventListener("click", () => {
          applyCustomDateScope(dailySnaps[0].metadata.startDate, dailySnaps[dailySnaps.length - 1].metadata.endDate, "range");
        });
      }

      chipsEl.querySelectorAll("[data-preset-snap-date]").forEach(c => {
        c.addEventListener("click", () => {
          const s = state.snapshots.find(x => x.id === c.dataset.presetSnapDate);
          if (!s) return;
          const m = s.metadata.startDate === s.metadata.endDate ? "single" : "range";
          applyCustomDateScope(s.metadata.startDate, s.metadata.endDate, m);
        });
      });
    }

    if (!bannerEl) return;
    if (!state.customDate.active) {
      bannerEl.classList.add("hidden");
      bannerEl.innerHTML = "";
      return;
    }

    const rangeText = state.customDate.from === state.customDate.to
      ? state.customDate.from
      : `${state.customDate.from} to ${state.customDate.to}`;

    if (state.customDate.matchType === "daily") {
      bannerEl.classList.remove("hidden");
      bannerEl.classList.add("is-exact");
      bannerEl.innerHTML = `
        <div>
          <strong>Custom Date Active: ${escHtml(rangeText)}</strong> — Showing data aggregated strictly from
          <strong>${state.customDate.matchedDayCount} daily CSV(s)</strong> saved in your Daily Folder Archive.
        </div>
        <div class="cdb-actions no-print">
          <button id="banner-clear-cdate" class="btn btn-secondary btn-xs" type="button">Clear Custom Date</button>
        </div>
      `;
    } else if (state.customDate.matchType === "partial_daily") {
      const miss = state.customDate.missingDates || [];
      const missPreview = miss.length > 5 ? `${miss.slice(0, 5).join(", ")} (+${miss.length - 5} more)` : miss.join(", ");
      bannerEl.classList.remove("hidden");
      bannerEl.classList.add("is-exact");
      bannerEl.innerHTML = `
        <div style="max-width:820px">
          <strong>Custom Range Active: ${escHtml(rangeText)}</strong> — Aggregated from <strong>${state.customDate.matchedDayCount} uploaded daily CSV(s)</strong>.
          <span style="color:#b45309">Missing ${miss.length} day(s) not uploaded yet: <code>${escHtml(missPreview)}</code></span>
        </div>
        <div class="cdb-actions no-print">
          <label class="btn btn-primary btn-xs" for="csv-folder-input">+ Upload Folder</label>
          <button id="banner-upload-for-date" class="btn btn-secondary btn-xs" type="button">+ Upload CSV</button>
          <button id="banner-clear-cdate" class="btn btn-ghost btn-xs" type="button">Clear</button>
        </div>
      `;
    } else if (state.customDate.matchType === "exact" || state.customDate.matchType === "partition") {
      bannerEl.classList.remove("hidden");
      bannerEl.classList.add("is-exact");
      bannerEl.innerHTML = `
        <div>
          <strong>Custom Date Active: ${escHtml(rangeText)}</strong> — Showing only data for the selected date scope across all tabs
          (${state.customDate.matchType === "partition" ? "combined from non-overlapping window CSVs" : `exact CSV: ${escHtml(state.fileName)}`}).
        </div>
        <div class="cdb-actions no-print">
          <button id="banner-clear-cdate" class="btn btn-secondary btn-xs" type="button">Clear Custom Date</button>
        </div>
      `;
    } else {
      const overlapping = state.snapshots.filter(s =>
        s.metadata.startDate && s.metadata.endDate
        && s.metadata.startDate <= state.customDate.to
        && s.metadata.endDate >= state.customDate.from
      );
      bannerEl.classList.remove("hidden", "is-exact");
      bannerEl.innerHTML = `
        <div style="max-width:780px">
          <strong>No daily or range CSV uploaded for ${escHtml(rangeText)}</strong>
          <div style="font-size:12.5px;color:#475569;margin-top:3px">
            Upload daily CSV file(s) or your daily folder containing ${escHtml(rangeText)} to append it into your archive (${dailySnaps.length} day(s) currently archived).
            ${overlapping.length ? ` Loaded aggregate file(s) covering this window: ${overlapping.map(o => `<strong>${escHtml(o.shortLabel)}</strong>`).join(", ")}.` : ""}
          </div>
        </div>
        <div class="cdb-actions no-print">
          <button id="banner-upload-for-date" class="btn btn-primary btn-xs" type="button">+ Upload CSV for ${escHtml(rangeText)}</button>
          <label class="btn btn-secondary btn-xs" for="csv-folder-input">+ Upload Folder</label>
          ${overlapping.map(o => `<button class="btn btn-secondary btn-xs" data-open-overlap="${escHtml(o.id)}" type="button">Open ${escHtml(o.shortLabel)}</button>`).join("")}
          <button id="banner-clear-cdate" class="btn btn-ghost btn-xs" type="button">Clear</button>
        </div>
      `;
    }

    const clr = document.getElementById("banner-clear-cdate");
    if (clr) clr.addEventListener("click", () => clearCustomDateScope(false));

    const upBtn = document.getElementById("banner-upload-for-date");
    if (upBtn) {
      upBtn.addEventListener("click", () => {
        state.customDate.pendingUploadForCustomDate = true;
        document.getElementById("csv-file-input").click();
      });
    }

    bannerEl.querySelectorAll("[data-open-overlap]").forEach(b => {
      b.addEventListener("click", () => {
        state.customDate.active = false;
        state.customDate.open = false;
        selectPrimarySnapshot(b.dataset.openOverlap, false);
      });
    });
  }

  function makeShortPeriodLabel(metadata) {
    if (metadata.startDate && metadata.endDate) {
      const fmtD = iso => {
        const [, m, d] = iso.split("-");
        const mos = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        return `${mos[Number(m)] || m} ${Number(d)}`;
      };
      const s = fmtD(metadata.startDate);
      const e = fmtD(metadata.endDate);
      return metadata.startDate === metadata.endDate
        ? `${s} (${metadata.windowDays}d)`
        : `${s}–${e} (${metadata.windowDays}d)`;
    }
    return `${metadata.period} (${metadata.windowDays}d)`;
  }

  function registerSnapshot(csvText, fileName, customLabel = null, isCustom = false, archiveInfo = null) {
    const parsed = parseScorecardCSV(csvText);
    applySavedStatusesToRiders(parsed.riders);
    const summary = computeFleetSummary(parsed.riders);
    const riderMapByPhone = new Map();
    const riderMapByName = new Map();
    parsed.riders.forEach(r => {
      if (r.phoneKey) riderMapByPhone.set(r.phoneKey, r);
      if (r.nameKey) riderMapByName.set(r.nameKey, r);
    });

    const isDaily = isDailyMeta(parsed.metadata);
    const safeBaseName = (String(fileName || "upload.csv").replace(/[^A-Za-z0-9._-]/g, "_") || "upload.csv");
    const id = isDaily
      ? `daily__${parsed.metadata.startDate}`
      : (parsed.metadata.startDate && parsed.metadata.endDate
          ? `range__${parsed.metadata.startDate}__${parsed.metadata.endDate}`
          : `${safeBaseName}__${parsed.metadata.period || ""}`);

    const snap = {
      id,
      fileName,
      diskFileName: archiveInfo?.diskFileName || (isDaily && parsed.metadata.startDate ? `${parsed.metadata.startDate}.csv` : null),
      diskFolder: archiveInfo?.diskFolder || (isDaily ? "daily_csvs" : "range_csvs"),
      onDisk: Boolean(archiveInfo?.diskFileName),
      isDaily,
      label: customLabel || (isDaily ? `Daily (${parsed.metadata.startDate})` : makeShortPeriodLabel(parsed.metadata)),
      shortLabel: makeShortPeriodLabel(parsed.metadata),
      isCustom,
      rawCsv: csvText,
      metadata: parsed.metadata,
      headers: parsed.headers,
      riders: parsed.riders,
      summary,
      riderMapByPhone,
      riderMapByName
    };

    const existingIdx = state.snapshots.findIndex(s => s.id === id);
    if (existingIdx >= 0) {
      const prev = state.snapshots[existingIdx];
      if (!snap.onDisk && prev.onDisk) {
        snap.onDisk = true;
        snap.diskFileName = prev.diskFileName;
        snap.diskFolder = prev.diskFolder;
      }
      state.snapshots[existingIdx] = snap;
    } else {
      state.snapshots.push(snap);
    }

    state.snapshots.sort((a, b) => {
      const ka = `${a.metadata.endDate || ""}_${String(a.metadata.windowDays).padStart(2, "0")}`;
      const kb = `${b.metadata.endDate || ""}_${String(b.metadata.windowDays).padStart(2, "0")}`;
      return ka.localeCompare(kb);
    });
    return snap;
  }

  function updatePrimarySnapshotDropdown() {
    const sel = document.getElementById("primary-snapshot-select");
    if (!sel) return;
    const dailySnaps = getDailySnapshots();
    if (!dailySnaps.length && !state.snapshots.length) {
      sel.innerHTML = `<option value="">Upload CSV(s) or Folder...</option>`;
      return;
    }
    const archiveOpt = dailySnaps.length >= 1
      ? `<option value="${DAILY_ARCHIVE_ID}" ${state.primarySnapshotId === DAILY_ARCHIVE_ID ? "selected" : ""}>All Daily CSVs (${dailySnaps.length}d: ${escHtml(dailySnaps[0].metadata.startDate.slice(5))} → ${escHtml(dailySnaps[dailySnaps.length - 1].metadata.endDate.slice(5))})</option>`
      : "";
    sel.innerHTML = archiveOpt + state.snapshots.map(s => `
      <option value="${escHtml(s.id)}" ${s.id === state.primarySnapshotId ? "selected" : ""}>
        ${escHtml(s.label)} · ${escHtml(s.shortLabel)}
      </option>
    `).join("");
  }

  function selectPrimarySnapshot(snapId, fromCustomDate = false) {
    const prevSelected = state.allRiders.find(r => r.id === state.selectedRiderId);

    if (snapId === DAILY_ARCHIVE_ID) {
      const dailySnaps = getDailySnapshots();
      if (!dailySnaps.length) {
        const fb = state.snapshots[state.snapshots.length - 1];
        if (fb) selectPrimarySnapshot(fb.id, fromCustomDate);
        return;
      }
      if (!fromCustomDate && state.customDate.active) {
        state.customDate.active = false;
        state.customDate.matchType = "none";
        state.customDate.missingDates = [];
        state.customDate.matchedDayCount = 0;
        state.customDate.showFullTrend = false;
      }
      const fromIso = dailySnaps[0].metadata.startDate;
      const toIso = dailySnaps[dailySnaps.length - 1].metadata.endDate;
      const allDates = computeAllDatesInRange(fromIso, toIso);

      state.primarySnapshotId = DAILY_ARCHIVE_ID;
      if (!state.compareSnapshotId || state.compareSnapshotId === DAILY_ARCHIVE_ID) {
        const prevDaily = dailySnaps.length >= 2 ? dailySnaps[dailySnaps.length - 2] : state.snapshots.find(s => !s.isDaily);
        state.compareSnapshotId = prevDaily ? prevDaily.id : dailySnaps[0].id;
      }

      state.rawCsv = dailySnaps[dailySnaps.length - 1].rawCsv;
      state.fileName = `Daily Folder (${dailySnaps.length} CSV${dailySnaps.length === 1 ? "" : "s"})`;
      state.isCustomFile = state.snapshots.some(s => s.isCustom);
      state.metadata = {
        rawComment: `Aggregated ${dailySnaps.length} daily CSV(s) from archive`,
        period: fromIso === toIso ? fromIso : `${fromIso} to ${toIso}`,
        startDate: fromIso,
        endDate: toIso,
        windowDays: dailySnaps.length,
        loadedDayCount: dailySnaps.length,
        spanDays: allDates.length,
        note: ""
      };
      state.headers = dailySnaps[dailySnaps.length - 1].headers;
      state.allRiders = synthesizeCombinedRiders(dailySnaps, fromIso, toIso, dailySnaps.length);

      if (!state.customDate.active) {
        const fromEl = document.getElementById("custom-date-from");
        const toEl = document.getElementById("custom-date-to");
        if (fromEl) fromEl.value = fromIso;
        if (toEl) toEl.value = toIso;
      }

      if (prevSelected) {
        const matched = state.allRiders.find(x => (prevSelected.phoneKey && x.phoneKey === prevSelected.phoneKey) || x.nameKey === prevSelected.nameKey);
        if (matched) state.selectedRiderId = matched.id;
      }

      document.getElementById("btn-reset-default").classList.toggle("hidden", !state.isCustomFile);
      updatePrimarySnapshotDropdown();
      populateRiderSelector(false);
      applyFilters();
      return;
    }

    const snap = state.snapshots.find(s => s.id === snapId) || state.snapshots[state.snapshots.length - 1];
    if (!snap) return;
    if (!fromCustomDate && state.customDate.active) {
      state.customDate.active = false;
      state.customDate.matchType = "none";
      state.customDate.missingDates = [];
      state.customDate.matchedDayCount = 0;
      state.customDate.showFullTrend = false;
    }
    state.primarySnapshotId = snap.id;
    if (!state.compareSnapshotId || state.compareSnapshotId === snap.id) {
      const fallback = [...state.snapshots].reverse().find(s => s.id !== snap.id && s.metadata.windowDays >= 7)
        || [...state.snapshots].reverse().find(s => s.id !== snap.id);
      state.compareSnapshotId = fallback ? fallback.id : null;
    }

    state.rawCsv = snap.rawCsv;
    state.fileName = snap.fileName;
    state.isCustomFile = state.snapshots.some(s => s.isCustom);
    state.metadata = snap.metadata;
    state.headers = snap.headers;
    state.allRiders = snap.riders;
    applySavedStatusesToRiders(state.allRiders);

    if (!state.customDate.active && snap.metadata.startDate) {
      const fromEl = document.getElementById("custom-date-from");
      const toEl = document.getElementById("custom-date-to");
      if (fromEl) fromEl.value = snap.metadata.endDate || snap.metadata.startDate;
      if (toEl) toEl.value = snap.metadata.endDate || snap.metadata.startDate;
    }

    if (prevSelected) {
      const matched = findRiderInSnapshot(snap, prevSelected);
      if (matched) state.selectedRiderId = matched.id;
    }

    document.getElementById("btn-reset-default").classList.toggle("hidden", !state.isCustomFile);
    updatePrimarySnapshotDropdown();
    populateRiderSelector(false);
    applyFilters();
  }

  function loadDefaultSnapshots() {
    state.snapshots = [];
    if (Array.isArray(window.DEFAULT_SCORECARD_SNAPSHOTS) && window.DEFAULT_SCORECARD_SNAPSHOTS.length) {
      window.DEFAULT_SCORECARD_SNAPSHOTS.forEach(item => {
        registerSnapshot(item.csv, item.fileName, item.label, false);
      });
      const primary = state.snapshots.find(s => s.fileName === window.DEFAULT_SCORECARD_FILENAME) || state.snapshots[state.snapshots.length - 1];
      const prevWeek = state.snapshots.find(s => s.fileName === "rider-scorecard (2).csv")
        || [...state.snapshots].reverse().find(s => s.id !== primary.id);
      state.compareSnapshotId = prevWeek ? prevWeek.id : null;
      selectPrimarySnapshot(primary.id);
    } else if (window.DEFAULT_SCORECARD_CSV) {
      const snap = registerSnapshot(window.DEFAULT_SCORECARD_CSV, window.DEFAULT_SCORECARD_FILENAME, null, false);
      selectPrimarySnapshot(snap.id);
    } else {
      updatePrimarySnapshotDropdown();
      populateRiderSelector(false);
      applyFilters();
    }
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll(".tab-btn").forEach(btn => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".view-section").forEach(sec => {
      sec.classList.toggle("active", sec.id === `view-${tabId}`);
    });
    document.getElementById("global-filters").classList.toggle("hidden", tabId === "rider");
    if (tabId === "rider") {
      populateRiderSelector(false);
      renderRiderScorecard();
    }
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Primary snapshot selector & Custom Date Picker
    const priSel = document.getElementById("primary-snapshot-select");
    if (priSel) {
      priSel.addEventListener("change", e => selectPrimarySnapshot(e.target.value, false));
    }

    const cDateBtn = document.getElementById("btn-custom-date");
    if (cDateBtn) {
      cDateBtn.addEventListener("click", () => {
        state.customDate.open = !state.customDate.open;
        if (state.customDate.open && !document.getElementById("custom-date-from").value && state.metadata.endDate) {
          document.getElementById("custom-date-from").value = state.metadata.endDate;
          document.getElementById("custom-date-to").value = state.metadata.endDate;
        }
        renderCustomDateUI();
      });
    }

    document.querySelectorAll("[data-cdate-mode]").forEach(b => {
      b.addEventListener("click", () => {
        state.customDate.mode = b.dataset.cdateMode;
        const fromVal = document.getElementById("custom-date-from")?.value || state.metadata.startDate;
        const toEl = document.getElementById("custom-date-to");
        if (state.customDate.mode === "range" && toEl && !toEl.value) {
          toEl.value = state.metadata.endDate || fromVal;
        }
        renderCustomDateUI();
      });
    });

    const applyCDateBtn = document.getElementById("btn-apply-custom-date");
    if (applyCDateBtn) {
      applyCDateBtn.addEventListener("click", () => {
        const fromVal = document.getElementById("custom-date-from")?.value;
        const toVal = document.getElementById("custom-date-to")?.value || fromVal;
        if (fromVal) applyCustomDateScope(fromVal, toVal, state.customDate.mode);
      });
    }

    const clearCDateBtn = document.getElementById("btn-clear-custom-date");
    if (clearCDateBtn) {
      clearCDateBtn.addEventListener("click", () => clearCustomDateScope(true));
    }

    // Global filters
    document.getElementById("filter-workforce").addEventListener("change", e => { state.filters.workforce = e.target.value; applyFilters(); });
    document.getElementById("filter-tier").addEventListener("change", e => { state.filters.tier = e.target.value; applyFilters(); });
    document.getElementById("filter-activity").addEventListener("change", e => { state.filters.activity = e.target.value; applyFilters(); });
    document.getElementById("filter-bike").addEventListener("change", e => { state.filters.bike = e.target.value; applyFilters(); });
    document.getElementById("filter-attention").addEventListener("change", e => { state.filters.attention = e.target.value; applyFilters(); });
    document.getElementById("filter-search").addEventListener("input", e => { state.filters.search = e.target.value; applyFilters(); });
    document.getElementById("btn-clear-filters").addEventListener("click", () => {
      state.filters = { workforce: "all", tier: "all", activity: "all", bike: "all", attention: "all", search: "" };
      document.getElementById("filter-workforce").value = "all";
      document.getElementById("filter-tier").value = "all";
      document.getElementById("filter-activity").value = "all";
      document.getElementById("filter-bike").value = "all";
      document.getElementById("filter-attention").value = "all";
      document.getElementById("filter-search").value = "";
      applyFilters();
    });

    // Average mode toggle
    document.querySelectorAll("[data-avg-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.avgMode = btn.dataset.avgMode;
        document.querySelectorAll("[data-avg-mode]").forEach(b => b.classList.toggle("active", b === btn));
        const ov = getOverviewScope();
        renderOverview(ov.riders, ov.summary, ov.resignedRemoved);
      });
    });

    // All-Metrics category filter
    document.querySelectorAll("#kpi-category-tabs .chip").forEach(chip => {
      chip.addEventListener("click", () => {
        state.kpiCategory = chip.dataset.kpiCat;
        document.querySelectorAll("#kpi-category-tabs .chip").forEach(c => c.classList.toggle("active", c === chip));
        renderAllMetricsMatrix(getOverviewScope().summary);
      });
    });

    // Insights category filter
    document.querySelectorAll("#insight-filter-tabs .chip").forEach(chip => {
      chip.addEventListener("click", () => {
        state.insightCategory = chip.dataset.insightCat;
        document.querySelectorAll("#insight-filter-tabs .chip").forEach(c => c.classList.toggle("active", c === chip));
        const ov = getOverviewScope();
        renderInsightsFeed(ov.riders, ov.summary);
      });
    });

    // Leaderboard controls
    document.getElementById("leaderboard-metric").addEventListener("change", e => {
      state.leaderboardMetric = e.target.value;
      const ov = getOverviewScope();
      renderLeaderboardChart(ov.riders, ov.summary);
    });
    document.getElementById("leaderboard-limit").addEventListener("change", e => {
      state.leaderboardLimit = e.target.value;
      const ov = getOverviewScope();
      renderLeaderboardChart(ov.riders, ov.summary);
    });

    // Rider N-day average controls ("Take average of")
    document.querySelectorAll("[data-rider-avg-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.riderAvgPreset;
        applyRiderAvgDays(val === "all" ? null : Number(val));
      });
    });
    const avgInput = document.getElementById("rider-avg-days-input");
    const applyAvgBtn = document.getElementById("btn-apply-rider-avg");
    if (applyAvgBtn && avgInput) {
      applyAvgBtn.addEventListener("click", () => {
        const raw = avgInput.value.trim();
        applyRiderAvgDays(raw === "" ? null : Number(raw));
      });
      avgInput.addEventListener("keydown", e => {
        if (e.key === "Enter") {
          e.preventDefault();
          applyAvgBtn.click();
        }
      });
    }

    // Rider sort, exclude-zero toggle, resigned toggle, selector & Prev/Next
    const exclZeroChk = document.getElementById("rider-exclude-zero-cash");
    if (exclZeroChk) {
      exclZeroChk.addEventListener("change", e => {
        state.riderExcludeZeroCash = e.target.checked;
        populateRiderSelector(true);
        renderRiderScorecard();
      });
    }
    const incResChk = document.getElementById("rider-include-resigned");
    if (incResChk) {
      incResChk.addEventListener("change", e => {
        state.riderIncludeResigned = e.target.checked;
        populateRiderSelector(true);
        renderRiderScorecard();
      });
    }
    document.getElementById("rider-sort-select").addEventListener("change", e => {
      state.riderSort = e.target.value;
      const firstSorted = getSortedFilteredRidersForProfile()[0];
      if (firstSorted) state.selectedRiderId = firstSorted.id;
      populateRiderSelector(false);
      renderRiderScorecard();
    });
    document.getElementById("rider-select").addEventListener("change", e => {
      state.selectedRiderId = e.target.value;
      renderRiderScorecard();
    });
    const stepRider = dir => {
      const sel = document.getElementById("rider-select");
      if (!sel.options.length) return;
      const nextIdx = (sel.selectedIndex + dir + sel.options.length) % sel.options.length;
      sel.selectedIndex = nextIdx;
      state.selectedRiderId = sel.value;
      renderRiderScorecard();
    };
    document.getElementById("btn-prev-rider").addEventListener("click", () => stepRider(-1));
    document.getElementById("btn-next-rider").addEventListener("click", () => stepRider(1));

    // WhatsApp Click-to-Chat toolbar & outreach panel controls
    const activeWaBtn = document.getElementById("btn-wa-active-rider");
    if (activeWaBtn) {
      activeWaBtn.addEventListener("click", e => {
        const cur = findRiderInList(getRiderScorecardScope().riders, state.selectedRiderId);
        if (!cur || !formatWhatsAppDigits(getEffectiveWhatsAppPhone(cur))) {
          e.preventDefault();
          return;
        }
        markWaSent(cur);
        setTimeout(() => refreshAfterWaSentChange(cur.id), 60);
      });
    }
    const waExclChk = document.getElementById("wa-exclude-inactive");
    if (waExclChk) {
      waExclChk.addEventListener("change", e => {
        state.waOutreach.excludeInactive = e.target.checked;
        renderWhatsAppOutreach();
      });
    }
    const waHideZeroChk = document.getElementById("wa-hide-zero");
    if (waHideZeroChk) {
      waHideZeroChk.addEventListener("change", e => {
        state.waOutreach.hideZero = e.target.checked;
        renderWhatsAppOutreach();
      });
    }
    const waToggleBtn = document.getElementById("btn-toggle-wa-panel");
    if (waToggleBtn) {
      waToggleBtn.addEventListener("click", () => {
        state.waOutreach.collapsed = !state.waOutreach.collapsed;
        renderWhatsAppOutreach();
      });
    }
    const waPhoneEditorToggle = document.getElementById("btn-toggle-wa-phone-editor");
    if (waPhoneEditorToggle) {
      waPhoneEditorToggle.addEventListener("click", () => {
        state.waOutreach.phoneEditorOpen = !state.waOutreach.phoneEditorOpen;
        if (state.waOutreach.collapsed && state.waOutreach.phoneEditorOpen) {
          state.waOutreach.collapsed = false;
        }
        renderWhatsAppOutreach();
      });
    }
    const waClearSentBtn = document.getElementById("btn-clear-wa-sent");
    if (waClearSentBtn) {
      waClearSentBtn.addEventListener("click", () => {
        clearTodayWaSent();
        refreshAfterWaSentChange();
      });
    }

    // Copy Follow-Up Brief
    document.getElementById("btn-copy-brief").addEventListener("click", async () => {
      const text = state._lastFollowUpBrief || "";
      if (!text) return;
      const btn = document.getElementById("btn-copy-brief");
      try {
        await navigator.clipboard.writeText(text);
        const old = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = old; }, 1600);
      } catch {
        prompt("Copy follow-up brief:", text);
      }
    });

    // Export & Import Status Backup JSON
    const expBtn = document.getElementById("btn-export-statuses");
    if (expBtn) expBtn.addEventListener("click", exportStatusesBackup);
    const impInput = document.getElementById("status-backup-input");
    if (impInput) {
      impInput.addEventListener("change", async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          const incoming = parsed?.statuses || parsed;
          if (!incoming || typeof incoming !== "object") throw new Error("Invalid backup JSON format");
          state.riderStatuses = { ...state.riderStatuses, ...incoming };
          saveStatusesToStorage();
          applySavedStatusesToAllSnapshots();
          populateRiderSelector(false);
          applyFilters();
        } catch (err) {
          alert("Could not import status backup: " + err.message);
        }
        e.target.value = "";
      });
    }

    // Explorer column presets & CSV export
    document.querySelectorAll("#column-preset-tabs .chip").forEach(chip => {
      chip.addEventListener("click", () => {
        state.columnPreset = chip.dataset.preset;
        document.querySelectorAll("#column-preset-tabs .chip").forEach(c => c.classList.toggle("active", c === chip));
        renderExplorerTable(state.filteredRiders);
      });
    });
    document.getElementById("btn-export-csv").addEventListener("click", exportFilteredCSV);

    // Cost & Revenue tab controls
    const fuelInput = document.getElementById("fuel-file-input");
    if (fuelInput) {
      fuelInput.addEventListener("change", async e => {
        const files = Array.from(e.target.files || []);
        e.target.value = "";
        if (!files.length) return;
        try {
          await handleFuelFileObjects(files);
        } catch (err) {
          alert(`Could not parse fuel file: ${err.message}`);
        }
      });
    }
    document.getElementById("cost-include-cash")?.addEventListener("change", e => {
      state.costPrefs.includeCash = e.target.checked;
      saveFuelPrefs();
      renderCostTab(state.filteredRiders);
      renderRiderScorecard();
    });
    document.getElementById("cost-include-bonus")?.addEventListener("change", e => {
      state.costPrefs.includeBonus = e.target.checked;
      saveFuelPrefs();
      renderCostTab(state.filteredRiders);
      renderRiderScorecard();
    });
    document.querySelectorAll("[data-cost-scope]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.costPrefs.dateScope = btn.dataset.costScope;
        saveFuelPrefs();
        renderCostTab(state.filteredRiders);
        renderRiderScorecard();
      });
    });
    document.getElementById("btn-export-cost-csv")?.addEventListener("click", () => {
      if (state._lastCostAnalysisData) exportCostRevenueCSV(state._lastCostAnalysisData);
    });
    document.getElementById("btn-clear-fuel-log")?.addEventListener("click", async () => {
      state.fuelLogs = { files: [], entries: [], updatedAt: "" };
      try { localStorage.removeItem(FUEL_LOGS_STORAGE_KEY); } catch {}
      if (state.hasFuelApi && window.location.protocol.startsWith("http")) {
        fetch("/api/fuel-log", { method: "DELETE" }).catch(() => {});
      }
      renderAll();
    });
    document.getElementById("btn-export-time-csv")?.addEventListener("click", () => {
      if (state._lastTimeGateRows?.length) exportTimeGateCSV(state._lastTimeGateRows);
    });

    // Gate & Time dedicated date range picker controls
    document.querySelectorAll("[data-time-range]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.timePrefs.editingNoteKey = null;
        state.timePrefs.editingNoteDate = "";
        const val = btn.dataset.timeRange;
        if (val === "report") {
          state.timePrefs.dateMode = "report";
          renderTimeTab(state.filteredRiders);
          return;
        }
        const n = Number(val);
        const dailySnaps = getDailySnapshots();
        if (dailySnaps.length && n >= 1) {
          const slice = dailySnaps.slice(-n);
          state.timePrefs.dateMode = "custom";
          state.timePrefs.dateFrom = slice[0].metadata.startDate || "";
          state.timePrefs.dateTo = slice[slice.length - 1].metadata.endDate || "";
        } else {
          state.timePrefs.dateMode = "report";
        }
        renderTimeTab(state.filteredRiders);
      });
    });
    const applyTimeRange = () => {
      state.timePrefs.editingNoteKey = null;
      state.timePrefs.editingNoteDate = "";
      const fromVal = document.getElementById("time-date-from")?.value || "";
      const toVal = document.getElementById("time-date-to")?.value || fromVal;
      if (!fromVal && !toVal) {
        state.timePrefs.dateMode = "report";
      } else {
        state.timePrefs.dateMode = "custom";
        state.timePrefs.dateFrom = fromVal || toVal;
        state.timePrefs.dateTo = toVal || fromVal;
      }
      renderTimeTab(state.filteredRiders);
    };
    document.getElementById("btn-apply-time-date")?.addEventListener("click", applyTimeRange);
    document.getElementById("time-date-from")?.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); applyTimeRange(); }
    });
    document.getElementById("time-date-to")?.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); applyTimeRange(); }
    });
    document.getElementById("btn-reset-time-date")?.addEventListener("click", () => {
      state.timePrefs.editingNoteKey = null;
      state.timePrefs.editingNoteDate = "";
      state.timePrefs.dateMode = "report";
      renderTimeTab(state.filteredRiders);
    });

    // Print buttons
    document.getElementById("btn-print").addEventListener("click", () => window.print());
    document.getElementById("btn-print-rider").addEventListener("click", () => {
      switchTab("rider");
      setTimeout(() => window.print(), 60);
    });

    const archivePill = document.getElementById("daily-archive-pill");
    if (archivePill) {
      archivePill.addEventListener("click", () => {
        switchTab("compliance");
        setTimeout(() => document.getElementById("daily-archive-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      });
    }

    // Multi-CSV & Folder File Input + Drag & Drop
    const collectFilesFromEntry = async entry => {
      if (!entry) return [];
      if (entry.isFile) {
        const f = await new Promise(res => entry.file(res, () => res(null)));
        const fn = f ? f.name.toLowerCase() : "";
        return (fn.endsWith(".csv") || fn.endsWith(".xlsx") || fn.endsWith(".xlsm")) ? [f] : [];
      }
      if (entry.isDirectory) {
        const reader = entry.createReader();
        const all = [];
        let batch;
        do {
          batch = await new Promise(res => reader.readEntries(res, () => res([])));
          for (const child of batch) {
            all.push(...(await collectFilesFromEntry(child)));
          }
        } while (batch.length > 0);
        return all;
      }
      return [];
    };

    const handleFiles = async fileList => {
      const allIncoming = Array.from(fileList || []).filter(Boolean);
      const fuelFiles = [];
      const csvScorecardFiles = [];
      for (const f of allIncoming) {
        const fn = f.name.toLowerCase();
        if (fn.endsWith(".xlsx") || fn.endsWith(".xlsm")) {
          fuelFiles.push(f);
        } else if (fn.endsWith(".csv") || f.type.includes("csv")) {
          const headText = await f.slice(0, 1200).text();
          const lowHead = headText.toLowerCase();
          if ((lowHead.includes("driver name") || lowHead.includes("petrol (l)")) && !lowHead.includes("cash collection")) {
            fuelFiles.push(f);
          } else {
            csvScorecardFiles.push(f);
          }
        }
      }
      if (fuelFiles.length) {
        try {
          await handleFuelFileObjects(fuelFiles);
        } catch (err) {
          alert(`Could not parse fuel file: ${err.message}`);
        }
      }
      const files = csvScorecardFiles;
      if (!files.length) return;
      const prevPrimaryId = state.primarySnapshotId;
      let lastSnap = null;
      let uploadedDailyCount = 0;
      const archivePayload = [];
      const taggedCustomRange = state.customDate.pendingUploadForCustomDate && state.customDate.from
        ? { from: state.customDate.from, to: state.customDate.to || state.customDate.from }
        : null;
      state.customDate.pendingUploadForCustomDate = false;

      for (const file of files) {
        try {
          let text = await file.text();
          if (taggedCustomRange && !text.trimStart().startsWith("#")) {
            const dCnt = countDaysInclusive(taggedCustomRange.from, taggedCustomRange.to);
            text = `# Rider scorecard; ${taggedCustomRange.from} to ${taggedCustomRange.to} (${dCnt} days)\n` + text;
          }
          lastSnap = registerSnapshot(text, file.name, null, true);
          archivePayload.push({ fileName: file.name, csv: text });
          if (lastSnap?.isDaily) uploadedDailyCount++;
        } catch (err) {
          alert(`Could not parse ${file.name}: ${err.message}`);
        }
      }

      if (archivePayload.length) {
        await persistFilesToArchive(archivePayload);
        if (lastSnap) {
          lastSnap = state.snapshots.find(s => s.id === lastSnap.id) || lastSnap;
        }
      }

      if (lastSnap) {
        const dailySnaps = getDailySnapshots();
        if (state.customDate.active && state.customDate.from) {
          const anyInCustom = dailySnaps.some(s => s.metadata.startDate >= state.customDate.from && s.metadata.endDate <= (state.customDate.to || state.customDate.from));
          if (anyInCustom || (lastSnap.metadata.startDate === state.customDate.from && lastSnap.metadata.endDate === state.customDate.to)) {
            applyCustomDateScope(state.customDate.from, state.customDate.to, state.customDate.mode);
          } else if (lastSnap.metadata.startDate && lastSnap.metadata.endDate) {
            const m = lastSnap.metadata.startDate === lastSnap.metadata.endDate ? "single" : "range";
            applyCustomDateScope(lastSnap.metadata.startDate, lastSnap.metadata.endDate, m);
          } else {
            selectPrimarySnapshot(lastSnap.id, false);
          }
        } else if (uploadedDailyCount > 0) {
          if (uploadedDailyCount === 1 && prevPrimaryId === lastSnap.id) {
            selectPrimarySnapshot(lastSnap.id, false);
          } else if (dailySnaps.length >= 2) {
            selectPrimarySnapshot(DAILY_ARCHIVE_ID, false);
          } else {
            selectPrimarySnapshot(lastSnap.id, false);
          }
        } else {
          const sortedSnaps = [...state.snapshots].sort((a, b) => (a.metadata.endDate || "").localeCompare(b.metadata.endDate || ""));
          const newest = sortedSnaps[sortedSnaps.length - 1] || lastSnap;
          selectPrimarySnapshot(files.length === 1 ? lastSnap.id : newest.id, false);
        }
      }
    };

    document.getElementById("csv-file-input").addEventListener("change", e => {
      handleFiles(e.target.files);
      e.target.value = "";
    });

    const folderInput = document.getElementById("csv-folder-input");
    if (folderInput) {
      folderInput.addEventListener("change", e => {
        handleFiles(e.target.files);
        e.target.value = "";
      });
    }

    document.getElementById("btn-reset-default").addEventListener("click", async () => {
      state.customDate.active = false;
      state.customDate.open = false;
      state.archiveMessage = "";
      loadDefaultSnapshots();
      await loadArchiveFromServer();
      const dailySnaps = getDailySnapshots();
      if (dailySnaps.length >= 2) {
        selectPrimarySnapshot(DAILY_ARCHIVE_ID, false);
      } else {
        renderAll();
      }
    });

    const overlay = document.getElementById("drop-overlay");
    let dragCounter = 0;
    window.addEventListener("dragenter", e => {
      e.preventDefault();
      dragCounter++;
      overlay.classList.remove("hidden");
    });
    window.addEventListener("dragover", e => e.preventDefault());
    window.addEventListener("dragleave", () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) overlay.classList.add("hidden");
    });
    window.addEventListener("drop", async e => {
      e.preventDefault();
      dragCounter = 0;
      overlay.classList.add("hidden");
      const items = e.dataTransfer?.items ? Array.from(e.dataTransfer.items) : [];
      const entries = items.map(it => it.webkitGetAsEntry ? it.webkitGetAsEntry() : null).filter(Boolean);
      if (entries.length) {
        const collected = [];
        for (const ent of entries) collected.push(...(await collectFilesFromEntry(ent)));
        if (collected.length) {
          await handleFiles(collected);
          return;
        }
      }
      if (e.dataTransfer?.files?.length) await handleFiles(e.dataTransfer.files);
    });
  }

  // =========================================================================
  // 13. BOOT
  // =========================================================================
  document.addEventListener("DOMContentLoaded", async () => {
    loadSavedStatuses();
    loadSavedWaPhones();
    loadWaSentLog();
    loadFuelDataFromStorage();
    loadGateNotesFromStorage();
    loadTimeColumnPrefs();
    bindEvents();
    loadDefaultSnapshots();
    await Promise.all([syncStatusesWithServer(), syncWaPhonesWithServer(), syncWaSentWithServer(), syncFuelWithServer(), syncGateNotesWithServer(), loadArchiveFromServer()]);
    const dailySnaps = getDailySnapshots();
    if (dailySnaps.length >= 2) {
      selectPrimarySnapshot(DAILY_ARCHIVE_ID, false);
    } else {
      updatePrimarySnapshotDropdown();
      populateRiderSelector(false);
      applyFilters();
    }
  });
})();
