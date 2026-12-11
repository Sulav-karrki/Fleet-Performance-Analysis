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
    serverConnected: false,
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
    riderTierFilter: "all",
    riderSort: "dailyCashAsc",
    riderExcludeZeroCash: true,
    riderIncludeResigned: true,
    trendMetric: "avgDailyCash",
    columnPreset: "essentials",
    sortKey: "cash",
    sortDir: "desc",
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
    essentials: ["rider", "bikeDisplay", "workStatusLabel", "cashTierLabel", "activeDays", "rides", "cash", "bonus", "totalCash", "avgDailyCash", "onlineHours", "cashPerHour", "avgFare", "utilization", "needsAttention"],
    revenue: ["rider", "bikeDisplay", "cashTierLabel", "activeDays", "rides", "avgRidesPerDay", "cash", "avgDailyCash", "bonus", "avgDailyBonus", "totalCash", "avgDailyTotalCash", "avgFare", "faresPerWindowDay", "target2600", "target20Rides", "target8h"],
    telemetry: ["rider", "bikeDisplay", "activeDays", "onlineHours", "avgDailyOnlineHours", "kilometers", "avgDailyKm", "utilization", "cashPerHour", "ridesPerHour", "cashPerKm", "kmPerRide", "mappingIssues"],
    compliance: ["rider", "phone", "bikeDisplay", "workStatusLabel", "activeDays", "acceptanceRate", "completedRate", "onlineOrdersPct", "confirmedMisuse", "findingsWaiting", "mappingIssues", "expiredDocs", "missingDocs", "needsAttention"],
    all: [
      "rider", "phone", "bikeDisplay", "workStatusLabel", "cashTierLabel", "activeDays", "windowDays", "rides", "avgRidesPerDay",
      "cash", "avgDailyCash", "bonus", "avgDailyBonus", "totalCash", "avgDailyTotalCash",
      "onlineHours", "avgDailyOnlineHours", "kilometers", "avgDailyKm", "avgFare", "fares", "faresPerWindowDay",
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
      windowDays: daysMatch ? Number(daysMatch[1]) : 7,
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
        bikeDisplay: bike || "Unlisted (No Bike)",
        bikeGroup,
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
            registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "daily_csvs" });
          });
          (data.rangeFiles || []).forEach(item => {
            registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "range_csvs" });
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
          (data.dailyFiles || []).forEach(item => {
            registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "daily_csvs" });
          });
          (data.rangeFiles || []).forEach(item => {
            registerSnapshot(item.csv, item.fileName, null, true, { diskFileName: item.fileName, diskFolder: item.folder || "range_csvs" });
          });
          const dCount = (data.savedDaily || []).length;
          const rCount = (data.savedRange || []).length;
          const skCount = (data.skipped || []).length;
          if (dCount > 0 || rCount > 0) {
            state.archiveMessage = `Saved ${dCount} daily CSV(s) (${(data.savedDaily || []).map(x => x.fileName).join(", ")}) to daily_csvs/${rCount ? ` & ${rCount} multi-day CSV(s) to range_csvs/` : ""}`;
          } else if (skCount > 0) {
            state.archiveMessage = `Skipped ${skCount} file(s): ${data.skipped.map(s => `${s.fileName} (${s.reason})`).join("; ")}`;
          }
          return data;
        } else {
          state.archiveMessage = `Server save failed (HTTP ${resp.status}). Start server via start_dashboard.bat.`;
        }
      } catch {
        // Fall through to IndexedDB fallback
      }
    }

    // Fallback: store parsed daily CSVs in IndexedDB so reload works under file://
    const idbItems = [];
    const savedDaily = [];
    fileObjs.forEach(f => {
      try {
        const meta = parseScorecardCSV(f.csv).metadata;
        if (isDailyMeta(meta)) {
          const dateKey = meta.startDate;
          idbItems.push({ dateKey, fileName: `${dateKey}.csv`, csv: f.csv, updatedAt: new Date().toISOString() });
          savedDaily.push({ date: dateKey, fileName: `${dateKey}.csv`, originalName: f.fileName });
        }
      } catch {
        // Ignore invalid CSV
      }
    });
    if (idbItems.length) {
      await idbSaveDailyList(idbItems);
      state.archiveMessage = `Saved ${idbItems.length} daily CSV(s) in browser archive (run start_dashboard.bat to also save files in daily_csvs/).`;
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

  function findSavedStatusRecord(r) {
    if (!r) return null;
    if (r.phoneKey && state.riderStatuses[r.phoneKey]) return state.riderStatuses[r.phoneKey];
    const byName = Object.values(state.riderStatuses).find(rec => rec.nameKey && rec.nameKey === r.nameKey);
    return byName || null;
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

  function applyFilters() {
    const f = state.filters;
    const q = normalizeSearch(f.search.trim());
    const totalResigned = state.allRiders.filter(r => r.workStatus === "resigned").length;

    state.filteredRiders = state.allRiders.filter(r => {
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
    });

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
  function renderOverview(riders, summary) {
    // Metadata banners
    document.getElementById("csv-note-banner").textContent = summary.totalRiders
      ? `Showing ${riders.length} riders (${summary.activeCount} active, ${summary.inactiveCount} inactive) · ${state.metadata.rawComment || "Weekly Scorecard"}`
      : "No riders match current filters.";

    const briefEl = document.getElementById("executive-brief-card");
    if (!riders.length) {
      briefEl.innerHTML = !state.snapshots.length
        ? `<div><h3>Welcome to FleetPulse Scorecard</h3><p>No rider CSV data is stored in this repository. Click <strong>Upload CSV(s)</strong> or <strong>Upload Folder</strong> above (or drag and drop your scorecard CSV files anywhere on this page) to generate your fleet overview, rider scorecards, daily trends, and WhatsApp outreach messages.</p></div>`
        : `<div><h3>No Matching Riders</h3><p>Adjust your global filters above to view fleet analytics.</p></div>`;
    } else {
      const topRider = [...riders].sort((a, b) => b.totalCash - a.totalCash)[0];
      const topYield = [...riders].filter(r => r.onlineHours >= 20).sort((a, b) => b.cashPerHour - a.cashPerHour)[0];
      briefEl.innerHTML = `
        <div>
          <h3>Manager Weekly Presentation Brief · ${escHtml(state.metadata.period)}</h3>
          <p>
            <strong>${summary.activeCount} active riders</strong> (${riders.length} in view) completed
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

  function openRiderProfile(riderId) {
    const target = state.allRiders.find(r => r.id === riderId);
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
    state.selectedRiderId = riderId;
    populateRiderSelector(false);
    const sel = document.getElementById("rider-select");
    if (sel) sel.value = riderId;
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
  function getSortedFilteredRidersForProfile() {
    const compSnap = getCompareSnapshot();
    let list = state.riderIncludeResigned
      ? [...state.allRiders]
      : state.allRiders.filter(r => r.workStatus !== "resigned");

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
    const resignedPool = state.riderIncludeResigned
      ? state.allRiders
      : state.allRiders.filter(r => r.workStatus !== "resigned");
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

    const sorted = getSortedFilteredRidersForProfile();
    const sel = document.getElementById("rider-select");
    const countSpan = document.getElementById("rider-filtered-count");
    if (countSpan) countSpan.textContent = sorted.length;

    sel.innerHTML = sorted.length
      ? sorted.map(r => `<option value="${escHtml(r.id)}">#${r.rankDailyCash} · ${r.workStatus !== "working" ? `[${escHtml(r.workStatusLabel)}] ` : ""}${escHtml(r.rider)} · ${escHtml(r.cashTierLabel)} (${fmtNPR(r.avgDailyCash, 0)}/d · ${r.activeDays}d)</option>`).join("")
      : `<option value="">No riders in this tier</option>`;

    if (selectFirstIfMissing || !state.selectedRiderId || !sorted.some(r => r.id === state.selectedRiderId)) {
      if (!sorted.some(r => r.id === state.selectedRiderId)) {
        state.selectedRiderId = sorted[0]?.id || null;
      }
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

    // Quick-jump chips across full roster
    const byTotal = [...state.allRiders].sort((a, b) => b.totalCash - a.totalCash);
    const byDailyAsc = [...state.allRiders].filter(r => r.activeDays > 0).sort((a, b) => a.avgDailyCash - b.avgDailyCash);
    const mostRides = [...state.allRiders].sort((a, b) => b.rides - a.rides)[0];
    const bestYield = [...state.allRiders].filter(r => r.onlineHours >= 20).sort((a, b) => b.cashPerHour - a.cashPerHour)[0];
    const mostFindings = [...state.allRiders].sort((a, b) => b.findingsWaiting - a.findingsWaiting)[0];
    const biggestDrop = [...state.allRiders]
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
      if (r.avgDailyOnlineHours < 7) actionPlan.push(`Increase shift duration from ${r.avgDailyOnlineHours}h/d toward 8h+/d.`);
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
      avgDailyCash: { label: "Avg Daily Cash (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 },
      avgRidesPerDay: { label: "Avg Rides / Active Day", fmt: v => fmtNum(v, 1), decimals: 1 },
      avgDailyOnlineHours: { label: "Avg Daily Online Hours", fmt: v => fmtNum(v, 1) + "h", decimals: 1 },
      cashPerHour: { label: "Hourly Yield (NPR/hr)", fmt: v => fmtNPR(v, 0) + "/hr", decimals: 0 },
      avgFare: { label: "Average Fare (NPR)", fmt: v => fmtNPR(v, 1), decimals: 1 }
    }[metricKey] || { label: "Avg Daily Cash (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 };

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
    { id: "2100_2599", label: "2. 2,100–2,599", match: r => r.avgDailyCash >= 2100 && r.avgDailyCash < 2600 },
    { id: "above2600", label: "3. > 2,600", match: r => r.avgDailyCash >= 2600 }
  ];

  function loadWaSentLog() {
    try {
      const raw = localStorage.getItem(WA_SENT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") state.waOutreach.sentLog = parsed;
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
  }

  function getRiderWaKey(r) {
    return r ? (r.phoneKey || r.nameKey || r.id) : "";
  }

  function markWaSent(r) {
    const k = getRiderWaKey(r);
    if (!k) return;
    state.waOutreach.sentLog[k] = { date: getLocalTodayIso(), at: new Date().toISOString() };
    saveWaSentLog();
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
    const curActive = state.allRiders.find(x => x.id === state.selectedRiderId);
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
    const curActive = state.allRiders.find(x => x.id === state.selectedRiderId);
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

  function getLast4DailyCashBreakdown(riderObj) {
    let dailySnaps = getDailySnapshots();
    if (state.customDate.active && state.customDate.to) {
      const scoped = dailySnaps.filter(s => s.metadata.startDate <= state.customDate.to);
      if (scoped.length) dailySnaps = scoped;
    }
    const last4Asc = dailySnaps.slice(-4);
    const desc = [...last4Asc].reverse();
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
    const fourDayAvg = entries.length
      ? (nonZeroEntries.length ? Math.round(sum(nonZeroEntries.map(e => e.cash)) / nonZeroEntries.length) : 0)
      : Math.round(riderObj?.avgDailyCash || 0);
    const windowRange = entries.length
      ? `${entries[entries.length - 1].shortDate} – ${entries[0].shortDate}`
      : (state.metadata.period || "Current Period");

    return { entries, yesterdayCash, fourDayAvg, windowRange };
  }

  function buildDefaultWhatsAppMessage(riderObj, sectionId = "below1800") {
    if (!riderObj || sectionId !== "below1800") return "";
    const { entries, yesterdayCash, fourDayAvg } = getLast4DailyCashBreakdown(riderObj);
    const lineForSlot = idx => {
      const ent = entries[idx];
      if (ent) return `- ${ent.lineLabel}: NPR ${fmtNum(ent.cash, 0)}`;
      const fbLabel = idx === 0 ? "Hijo" : idx === 1 ? "Day Before Yesterday" : `Day -${idx}`;
      return `- ${fbLabel}: NPR 0`;
    };
    const breakdownLines = [0, 1, 2, 3].map(lineForSlot).join("\n");

    return [
      `Hello ${riderObj.rider} ji,`,
      ``,
      `Hijo tapai ko cash collection NPR ${fmtNum(yesterdayCash, 0)} matra bhayeko dekhincha. Kehi karan le cash collection kam bhayeko ho?`,
      ``,
      `Sathai, pachhillo 4 din ko tapai ko cash collection:`,
      breakdownLines,
      ``,
      `Yasari pachhillo 4 din ko average cash collection NPR ${fmtNum(fourDayAvg, 0)} matra huncha. Kripaya yeslai ali improve garna focus garnuhola hai.`,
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
    if (avgCash < 1800) return "below1800";
    if (avgCash >= 2100 && avgCash < 2600) return "2100_2599";
    if (avgCash >= 2600) return "above2600";
    return "2100_2599";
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
    const secId = riderObj.avgDailyCash < 1800 ? "below1800" : getWhatsAppSectionForValue(riderObj.avgDailyCash);
    const msg = getWhatsAppMessageForRider(riderObj, secId);
    btn.setAttribute("href", buildWhatsAppUrl(effectivePhone, msg));
    btn.classList.remove("is-disabled");
    btn.title = `Open WhatsApp Click-to-Chat for ${riderObj.rider} (${effectivePhone}${isCustomWaPhone(riderObj) ? " · Custom WA" : ""})`;
  }

  function getWhatsAppSectionRiders(sectionId) {
    const cfg = WA_SECTIONS.find(s => s.id === sectionId) || WA_SECTIONS[0];
    let pool = state.allRiders.filter(cfg.match);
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
    const hasSentToday = Object.values(state.waOutreach.sentLog).some(x => x?.date === todayIso);
    if (clearSentBtn) clearSentBtn.classList.toggle("hidden", !hasSentToday);

    const dailySnaps = getDailySnapshots();
    const last4 = dailySnaps.slice(-4);
    const spanTxt = last4.length
      ? `${formatShortDateName(last4[0].metadata.startDate)} – ${formatShortDateName(last4[last4.length - 1].metadata.startDate)} (${last4.length}d)`
      : state.metadata.period;
    if (subEl) {
      subEl.textContent = `Lowest positive earners sorted first (NPR 0 at bottom) · 4-day cash window: ${spanTxt}`;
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
      const sentInfo = state.waOutreach.sentLog[getRiderWaKey(item)];
      const sentToday = sentInfo?.date === todayIso;
      const b4d = state.waOutreach.section === "below1800" ? getLast4DailyCashBreakdown(item) : null;

      let statusBadge = "";
      if (item.workStatus !== "working") {
        statusBadge = `<span class="pill ${item.workStatusPillCls}">${escHtml(item.workStatusLabel)}</span>`;
      } else if (item.avgDailyCash < 1800) {
        statusBadge = `<span class="pill pill-bad">${item.hasAttention ? "Needs attention" : "Critical"}</span>`;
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
              ${sentToday ? `<span class="pill pill-ok" style="padding:1px 6px;font-size:10px">Sent Today</span>` : ""}
            </div>
            <div class="wa-row-sub">
              ${escHtml(phoneDisp)}${customPhoneUsed && csvPhoneDisp !== phoneDisp ? ` <span style="color:#64748b">(CSV: ${escHtml(csvPhoneDisp)})</span>` : ""} · NPR ${fmtNum(item.avgDailyCash, 0)} average
              ${b4d ? ` · <span style="color:#64748b">Hijo: NPR ${fmtNum(b4d.yesterdayCash, 0)} · 4d avg: NPR ${fmtNum(b4d.fourDayAvg, 0)}</span>` : ""}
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
    const draftKey = `${state.waOutreach.section}::${pKey}`;
    const isCustomEdited = Object.prototype.hasOwnProperty.call(state.waOutreach.drafts, draftKey);
    const noDraftSection = state.waOutreach.section !== "below1800";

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
        markWaSent(target);
        state.waOutreach.previewRiderId = rid;
        setTimeout(() => renderWhatsAppOutreach(), 60);
      });
    });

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
        markWaSent(previewRider);
        setTimeout(() => renderWhatsAppOutreach(), 60);
      });
    }

    if (resetDraftBtn) {
      resetDraftBtn.addEventListener("click", () => {
        delete state.waOutreach.drafts[draftKey];
        const curActive = state.allRiders.find(x => x.id === state.selectedRiderId);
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
        renderRiderScorecard();
        document.getElementById("rider-scorecard-content")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  function renderRiderScorecard() {
    const container = document.getElementById("rider-scorecard-content");
    const r = state.allRiders.find(x => x.id === state.selectedRiderId);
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

    const fleetSummary = computeFleetSummary(state.allRiders);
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

    const radarSvg = buildRiderRadarSVG(r, fleetSummary);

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
            <strong>#${r.rankDailyCash} <small style="font-size:11px;font-weight:500;color:#64748b">/ ${state.allRiders.length}</small></strong>
          </div>
          <div class="rank-box">
            <span>Total Cash Rank</span>
            <strong>#${r.rankTotalCash} <small style="font-size:11px;font-weight:500;color:#64748b">/ ${state.allRiders.length}</small></strong>
          </div>
        </div>
      </div>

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
              Comparing <strong>${escHtml(state.metadata.period)} (${state.metadata.windowDays}d)</strong>
              vs. <strong>${compareSnap ? `${escHtml(compareSnap.label)} (${escHtml(compareSnap.metadata.period)})` : "None"}</strong>
              ${compareRider ? ` · Tier Shift: <strong>${escHtml(compareRider.cashTierLabel)} &rarr; ${escHtml(r.cashTierLabel)}</strong>` : ""}
            </p>
          </div>
          <div class="compare-panel-controls no-print">
            ${state.customDate.active ? `
              <button id="btn-toggle-full-trend" class="chip ${state.customDate.showFullTrend ? "active" : ""}" type="button" title="Toggle between selected date(s) only and full multi-week trend">
                ${state.customDate.showFullTrend ? "Showing Full Trend" : "Selected Date Only"}
              </button>
            ` : ""}
            <select id="compare-snapshot-select" title="Choose comparison snapshot period">
              ${otherSnaps.length
                ? otherSnaps.map(s => `<option value="${escHtml(s.id)}" ${compareSnap && s.id === compareSnap.id ? "selected" : ""}>vs ${escHtml(s.label)} (${escHtml(s.metadata.period)})</option>`).join("")
                : `<option value="">Upload a 1d/3d/prev-week CSV to compare</option>`}
            </select>
            <select id="trend-metric-select" title="Select metric for trend line chart">
              <option value="avgDailyCash" ${state.trendMetric === "avgDailyCash" ? "selected" : ""}>Trend: Avg Daily Cash</option>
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
    `;

    // Render SVG Trend Line Chart with live DOM tooltip bindings
    const trendWrap = document.getElementById("rider-trend-chart-wrap");
    const trendNotesEl = document.getElementById("rider-trend-notes-strip");
    if (trendWrap) {
      trendWrap.innerHTML = "";
      const svgEl = buildTrendLineSVGElement(r, state.trendMetric);
      if (typeof svgEl === "string") trendWrap.innerHTML = svgEl;
      else trendWrap.appendChild(svgEl);
    }
    if (trendNotesEl) {
      const hist = r.workStatusHistory || [];
      if (!hist.length) {
        trendNotesEl.innerHTML = "";
      } else {
        const plottedRanges = (() => {
          const dailySnaps = getDailySnapshots();
          const useDaily = dailySnaps.length >= 2 && (state.primarySnapshotId === DAILY_ARCHIVE_ID || state.customDate.matchType === "daily" || state.customDate.matchType === "partial_daily" || getPrimarySnapshot()?.isDaily);
          const list = useDaily ? dailySnaps : state.snapshots;
          return list.map(s => ({ s: s.metadata.startDate, e: s.metadata.endDate }));
        })();
        trendNotesEl.innerHTML = hist.map(ev => {
          const stMeta = WORK_STATUS_META[ev.status] || WORK_STATUS_META.working;
          const onChart = plottedRanges.some(rng => rng.s && rng.e && ev.effectiveDate >= rng.s && ev.effectiveDate <= rng.e);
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
      }
    }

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
    const fullTrendBtn = document.getElementById("btn-toggle-full-trend");
    if (fullTrendBtn) {
      fullTrendBtn.addEventListener("click", () => {
        state.customDate.showFullTrend = !state.customDate.showFullTrend;
        renderRiderScorecard();
      });
    }
    const cmpUpload = document.getElementById("compare-csv-input");
    if (cmpUpload) {
      cmpUpload.addEventListener("change", async e => {
        const files = Array.from(e.target.files || []).filter(f => f.name.toLowerCase().endsWith(".csv"));
        if (!files.length) return;
        const archivePayload = [];
        for (const f of files) {
          const text = await f.text();
          archivePayload.push({ fileName: f.name, csv: text });
          const snap = registerSnapshot(text, f.name, null, true);
          state.compareSnapshotId = snap.id;
        }
        e.target.value = "";
        await persistFilesToArchive(archivePayload);
        updatePrimarySnapshotDropdown();
        populateRiderSelector(false);
        renderRiderScorecard();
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

  function buildTrendLineSVGElement(r, metricKey) {
    const dailySnaps = getDailySnapshots();
    const activePrimary = getPrimarySnapshot();
    const useDailySeries = dailySnaps.length >= 2 && (
      state.primarySnapshotId === DAILY_ARCHIVE_ID
      || state.customDate.matchType === "daily"
      || state.customDate.matchType === "partial_daily"
      || activePrimary?.isDaily
    );

    let snaps = useDailySeries
      ? [...dailySnaps]
      : [...state.snapshots].sort((a, b) => {
          const ka = `${a.metadata.endDate || ""}_${String(a.metadata.windowDays).padStart(2, "0")}`;
          const kb = `${b.metadata.endDate || ""}_${String(b.metadata.windowDays).padStart(2, "0")}`;
          return ka.localeCompare(kb);
        });
    if (state.customDate.active && !state.customDate.showFullTrend && state.customDate.from && state.customDate.to) {
      const scoped = snaps.filter(s =>
        s.metadata.startDate && s.metadata.endDate
        && s.metadata.startDate >= state.customDate.from
        && s.metadata.endDate <= state.customDate.to
      );
      if (scoped.length) snaps = scoped;
    }

    const metricCfg = {
      avgDailyCash: { label: "Avg Daily Cash (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 },
      avgRidesPerDay: { label: "Avg Rides / Active Day", fmt: v => fmtNum(v, 1), decimals: 1 },
      avgDailyOnlineHours: { label: "Avg Daily Online Hours", fmt: v => fmtNum(v, 1) + "h", decimals: 1 },
      cashPerHour: { label: "Hourly Yield (NPR/hr)", fmt: v => fmtNPR(v, 0) + "/hr", decimals: 0 },
      avgFare: { label: "Average Fare (NPR)", fmt: v => fmtNPR(v, 1), decimals: 1 }
    }[metricKey] || { label: "Avg Daily Cash (NPR/d)", fmt: v => fmtNPR(v, 0), decimals: 0 };

    const historyList = r.workStatusHistory || [];
    const points = snaps.map(snap => {
      const match = findRiderInSnapshot(snap, r);
      const fleetVal = metricKey === "cashPerHour"
        ? snap.summary.fleetCashPerHour
        : metricKey === "avgFare"
          ? snap.summary.fleetAvgFare
          : (snap.summary.activeMeans[metricKey] ?? 0);
      const sDate = snap.metadata.startDate || "";
      const eDate = snap.metadata.endDate || "";
      const annotations = (sDate && eDate)
        ? historyList.filter(ev => ev.effectiveDate >= sDate && ev.effectiveDate <= eDate)
        : [];
      return { snap, match, riderVal: match ? (match[metricKey] ?? 0) : null, fleetVal, annotations };
    });

    const validRiderVals = points.map(p => p.riderVal).filter(v => v !== null);
    if (!points.length || !validRiderVals.length) {
      return `<p class="muted-note">No historical points available for this rider.</p>`;
    }

    const hasAnnotations = points.some(p => p.annotations.length > 0);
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
      working: { stroke: "#6d28d9", bg: "#f5f3ff", border: "#c4b5fd", short: "Note" }
    };
    const placedBoxes = [];
    const annotationTargets = [];

    points.forEach((p, i) => {
      const x = xPos(i);
      const isPrimary = p.snap.id === state.primarySnapshotId;
      const isComp = p.snap.id === state.compareSnapshotId;
      const primaryEv = p.annotations.length ? p.annotations[p.annotations.length - 1] : null;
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
      subLbl.textContent = primaryEv
        ? (primaryEv.status === "working" ? "Note" : evStyle.short)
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

      if (primaryEv) {
        annotationTargets.push({ p, i, x, dotY, primaryEv, evStyle });
      }
    });

    // Place non-overlapping in-chart callout pills for annotated dates (rendered above chart lines/dots)
    const boxesOverlap = (a, b, pad = 4) => !(
      a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x
      || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y
    );

    annotationTargets.forEach(({ p, x, dotY, primaryEv, evStyle }) => {
      const prefix = primaryEv.status === "working" ? (primaryEv.note ? "" : "Working") : (primaryEv.note ? `${evStyle.short}: ` : evStyle.short);
      const rawText = `${prefix}${primaryEv.note || ""}${p.annotations.length > 1 ? ` (+${p.annotations.length - 1})` : ""}`;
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

      if (p.riderVal === null) {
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
        <div class="tt-title">Manual Status / Note · ${escHtml(p.snap.metadata.period)}</div>
        ${p.annotations.map(ev => {
          const evMeta = WORK_STATUS_META[ev.status] || WORK_STATUS_META.working;
          return `<div class="tt-row"><span>${escHtml(ev.effectiveDate)} (${escHtml(evMeta.label)}):</span><strong>${escHtml(ev.note || "No note text")}</strong></div>`;
        }).join("")}
      `);

      svg.appendChild(cg);
    });

    const legendAnnoHtml = hasAnnotations
      ? `<rect x="${padL + 298}" y="5" width="12" height="12" rx="3" fill="#f5f3ff" stroke="#6d28d9" stroke-width="1.2"></rect>
         <text x="${padL + 315}" y="15" font-size="10.5" font-weight="700" fill="#6d28d9">Saved Status / Note on Date</text>`
      : "";

    svg.insertAdjacentHTML("beforeend", `
      <line x1="${padL}" y1="12" x2="${padL + 18}" y2="12" stroke="#0f172a" stroke-width="2.5"></line>
      <text x="${padL + 23}" y="15" font-size="10.5" font-weight="700" fill="#0f172a">${escHtml(r.rider)}</text>
      <line x1="${padL + 165}" y1="12" x2="${padL + 183}" y2="12" stroke="#64748b" stroke-width="1.8" stroke-dasharray="5,4"></line>
      <text x="${padL + 188}" y="15" font-size="10.5" font-weight="600" fill="#64748b">Fleet Active Avg</text>
      ${legendAnnoHtml}
    `);

    return svg;
  }

  function buildRiderRadarSVG(r, summary) {
    const axes = [
      { label: "Daily Cash", val: r.avgDailyCash, avg: summary.activeMeans.avgDailyCash, max: summary.maxs.avgDailyCash },
      { label: "Rides/Day", val: r.avgRidesPerDay, avg: summary.activeMeans.avgRidesPerDay, max: summary.maxs.avgRidesPerDay },
      { label: "Online Hrs", val: r.onlineHours, avg: summary.activeMeans.onlineHours, max: summary.maxs.onlineHours },
      { label: "NPR / Hr", val: r.cashPerHour, avg: summary.fleetCashPerHour, max: summary.maxs.cashPerHour },
      { label: "Avg Fare", val: r.avgFare, avg: summary.fleetAvgFare, max: summary.maxs.avgFare },
      { label: "Targets Hit", val: r.totalTargetHits, avg: summary.activeMeans.totalTargetHits || 2.3, max: Math.max(10, ...state.allRiders.map(x => x.totalTargetHits)) }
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
      if (key === "bikeDisplay") return r.isUnlisted ? `<span class="pill pill-warn">Unlisted</span>` : `<code>${escHtml(v)}</code>`;
      if (key === "cashTierLabel") return `<span class="pill ${r.cashTierObj.pillCls}">${escHtml(v)}</span>`;
      if (key === "needsAttention") return v ? `<span style="color:#b91c1c">${escHtml(v)}</span>` : `<span class="pill pill-ok">Clean</span>`;
      if (["cash", "bonus", "totalCash", "avgDailyCash", "avgDailyBonus", "avgDailyTotalCash", "avgFare", "fares", "faresPerWindowDay", "cashPerHour", "cashPerKm"].includes(key)) {
        return fmtNum(v, key === "cash" || key === "fares" ? 0 : 2);
      }
      if (["acceptanceRate", "completedRate", "onlineOrdersPct", "utilization"].includes(key)) return fmtNum(v, 1) + "%";
      if (["avgRidesPerDay", "onlineHours", "avgDailyOnlineHours", "kilometers", "avgDailyKm", "ridesPerHour", "kmPerRide"].includes(key)) return fmtNum(v, 1);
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
    renderOverview(riders, summary);
    renderComplianceTab(riders, summary);
    renderExplorerTable(riders);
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

      return {
        ...latestPart,
        id: `comb_${idx}_${latestPart.rider}`,
        phone,
        phoneKey,
        bike,
        bikeDisplay,
        bikeGroup: bike ? "listed" : "unlisted",
        isUnlisted: !bike,
        isActive: activeDays > 0,
        searchBlob: normalizeSearch(`${latestPart.rider} ${phone} ${bikesUsed.join(" ")} ${needsAttention} ${tierObj.short}`),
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
    const id = isDaily
      ? `daily__${parsed.metadata.startDate}`
      : (parsed.metadata.startDate && parsed.metadata.endDate
          ? `range__${parsed.metadata.startDate}__${parsed.metadata.endDate}__${parsed.metadata.windowDays}`
          : `${fileName}__${parsed.metadata.period}`);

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
        renderOverview(state.filteredRiders, computeFleetSummary(state.filteredRiders));
      });
    });

    // All-Metrics category filter
    document.querySelectorAll("#kpi-category-tabs .chip").forEach(chip => {
      chip.addEventListener("click", () => {
        state.kpiCategory = chip.dataset.kpiCat;
        document.querySelectorAll("#kpi-category-tabs .chip").forEach(c => c.classList.toggle("active", c === chip));
        renderAllMetricsMatrix(computeFleetSummary(state.filteredRiders));
      });
    });

    // Insights category filter
    document.querySelectorAll("#insight-filter-tabs .chip").forEach(chip => {
      chip.addEventListener("click", () => {
        state.insightCategory = chip.dataset.insightCat;
        document.querySelectorAll("#insight-filter-tabs .chip").forEach(c => c.classList.toggle("active", c === chip));
        renderInsightsFeed(state.filteredRiders, computeFleetSummary(state.filteredRiders));
      });
    });

    // Leaderboard controls
    document.getElementById("leaderboard-metric").addEventListener("change", e => {
      state.leaderboardMetric = e.target.value;
      renderLeaderboardChart(state.filteredRiders, computeFleetSummary(state.filteredRiders));
    });
    document.getElementById("leaderboard-limit").addEventListener("change", e => {
      state.leaderboardLimit = e.target.value;
      renderLeaderboardChart(state.filteredRiders, computeFleetSummary(state.filteredRiders));
    });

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
        const cur = state.allRiders.find(x => x.id === state.selectedRiderId);
        if (!cur || !formatWhatsAppDigits(getEffectiveWhatsAppPhone(cur))) {
          e.preventDefault();
          return;
        }
        markWaSent(cur);
        setTimeout(() => renderWhatsAppOutreach(), 60);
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
        state.waOutreach.sentLog = {};
        saveWaSentLog();
        renderWhatsAppOutreach();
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
        return f && f.name.toLowerCase().endsWith(".csv") ? [f] : [];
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
      const files = Array.from(fileList || []).filter(f => f && (f.name.toLowerCase().endsWith(".csv") || f.type.includes("csv")));
      if (!files.length) return;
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
          archivePayload.push({ fileName: file.name, csv: text });
          lastSnap = registerSnapshot(text, file.name, null, true);
          if (lastSnap?.isDaily) uploadedDailyCount++;
        } catch (err) {
          alert(`Could not parse ${file.name}: ${err.message}`);
        }
      }

      if (archivePayload.length) {
        await persistFilesToArchive(archivePayload);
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
          if (dailySnaps.length >= 2) {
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
    bindEvents();
    loadDefaultSnapshots();
    await Promise.all([syncStatusesWithServer(), syncWaPhonesWithServer(), loadArchiveFromServer()]);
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
