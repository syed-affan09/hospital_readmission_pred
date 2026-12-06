/**
 * ==============================================================================
 * CAVA+ — APPLICATION JAVASCRIPT
 * Pure Vanilla JavaScript (ES6) — No External Frameworks
 *
 * Modules:
 * 0. CavaLogger: Centralized, configurable debug & activity logging utility
 * 1. CONFIG: Automatic API URL detection (Local vs Deployed)
 * 2. ApiService: Native fetch() client for FastAPI (/health, /predict, /audit-trail)
 * 3. UI: Shared visualization, risk gauge, toast, and strict status indicator
 * 4. CavaApp: Master Three-Tab Application Controller
 * ==============================================================================
 */

/* ------------------------------------------------------------------------------
   0. CENTRALIZED DEBUG & ACTIVITY LOGGER
   Format: [CAVA+][CATEGORY] Message
   ------------------------------------------------------------------------------ */
const CavaLogger = {
  LEVELS: {
    debug: 0,
    log: 1,
    info: 2,
    warn: 3,
    error: 4,
    silent: 5
  },
  _level: "log",
  _handlersAttached: false,
  _recentErrors: new Map(),
  _debounceTimers: {},

  _resolveConfiguredLevel() {
    try {
      const globalLvl = typeof window !== "undefined" ? window.CAVA_LOG_LEVEL : null;
      const storedLvl = typeof localStorage !== "undefined" ? localStorage.getItem("cava_log_level") : null;
      const candidate = String(globalLvl || storedLvl || "log").toLowerCase().trim();
      if (Object.prototype.hasOwnProperty.call(this.LEVELS, candidate)) {
        this._level = candidate;
      }
    } catch (_) {}
    return this._level;
  },

  setLevel(level) {
    try {
      const normalized = String(level || "").toLowerCase().trim();
      if (!Object.prototype.hasOwnProperty.call(this.LEVELS, normalized)) {
        this.warn("APP", `Invalid log level "${level}". Valid levels: debug, log, info, warn, error, silent`);
        return this._level;
      }
      this._level = normalized;
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("cava_log_level", normalized);
        }
      } catch (_) {}
      this._emit("info", "APP", `Log level set to "${normalized}"`);
      return this._level;
    } catch (_) {
      return this._level;
    }
  },

  getLevel() {
    return this._level;
  },

  maskId(id) {
    try {
      if (id === null || id === undefined || id === "") return "N/A";
      const str = String(id).trim();
      if (str.length <= 2) return `**${str}`;
      if (str.length <= 4) return `***${str.slice(-2)}`;
      return `***${str.slice(-4)}`;
    } catch (_) {
      return "***";
    }
  },

  formatDuration(startMs) {
    try {
      const elapsed = Math.max(0, Math.round(performance.now() - startMs));
      return `${elapsed}ms`;
    } catch (_) {
      return "0ms";
    }
  },

  _shouldLog(methodLevel) {
    const threshold = this.LEVELS[this._level] ?? this.LEVELS.log;
    const msgLevel = this.LEVELS[methodLevel] ?? this.LEVELS.log;
    return msgLevel >= threshold;
  },

  _emit(method, category, message, detail = null) {
    try {
      if (!this._shouldLog(method)) return;
      const cat = String(category || "APP").toUpperCase();
      const prefix = `[CAVA+][${cat}] ${message}`;
      const fn =
        method === "error"
          ? console.error
          : method === "warn"
            ? console.warn
            : method === "info"
              ? console.info
              : method === "debug"
                ? (console.debug || console.log)
                : console.log;

      if (detail !== null && detail !== undefined) {
        fn.call(console, prefix, detail);
      } else {
        fn.call(console, prefix);
      }
    } catch (_) {}
  },

  debug(category, message, detail = null) {
    this._emit("debug", category, message, detail);
  },

  log(category, message, detail = null) {
    this._emit("log", category, message, detail);
  },

  info(category, message, detail = null) {
    this._emit("info", category, message, detail);
  },

  warn(category, message, detail = null) {
    this._emit("warn", category, message, detail);
  },

  error(category, message, detail = null) {
    try {
      const sig = `${category}:${message}`;
      const now = Date.now();
      const last = this._recentErrors.get(sig);
      if (last && now - last < 1500) return;
      this._recentErrors.set(sig, now);
      if (this._recentErrors.size > 50) {
        const oldestKey = this._recentErrors.keys().next().value;
        this._recentErrors.delete(oldestKey);
      }
    } catch (_) {}
    this._emit("error", category, message, detail);
  },

  debounce(key, fn, delayMs = 220) {
    try {
      if (this._debounceTimers[key]) {
        clearTimeout(this._debounceTimers[key]);
      }
      this._debounceTimers[key] = setTimeout(() => {
        delete this._debounceTimers[key];
        try {
          fn();
        } catch (_) {}
      }, delayMs);
    } catch (_) {}
  },

  _describeClickedControl(el) {
    if (!el) return null;

    const scenarioCard = el.classList?.contains("scenario-card")
      ? el
      : el.closest?.(".scenario-card");
    if (scenarioCard) {
      const title = scenarioCard.querySelector(".scenario-title")?.textContent?.trim() || "Scenario";
      return { label: title, action: "apply simulator scenario" };
    }

    if (el.tagName === "g" || el.tagName === "G") {
      return { label: "Risk Trend Data Point", action: "load patient from trend chart" };
    }

    if (el.classList && el.classList.contains("patient-id-link")) {
      return { label: "Audit Patient ID Link", action: "inspect patient prediction" };
    }

    const idActionMap = {
      "landing-enter-cta": { label: "Enter Clinical Dashboard", action: "open dashboard" },
      "btn-open-add-patient": { label: "New Patient", action: "open register patient modal" },
      "btn-open-add-visit": { label: "New Visit", action: "open register visit modal" },
      "search-submit-btn": { label: "Evaluate Risk", action: "submit patient search & ML prediction" },
      "btn-view-visit-history": { label: "View Visit History", action: "load patient visit history" },
      "btn-visit-history-add-new": { label: "Register New Visit", action: "open new visit modal for active patient" },
      "audit-refresh-btn": { label: "Refresh Table", action: "reload audit trail" },
      "audit-reset-filter-btn": { label: "Clear Filters", action: "reset audit trail filters" },
      "btn-save-patient-only": { label: "Save to Database", action: "save new patient record" },
      "btn-save-and-predict": { label: "Save & Evaluate Risk", action: "save new patient and run prediction" },
      "btn-load-existing-patient": { label: "Load Patient", action: "lookup existing patient for new visit" },
      "btn-save-visit-only": { label: "Save New Visit", action: "save new visit record" },
      "btn-save-visit-and-predict": { label: "Save & Evaluate Risk", action: "save new visit and run prediction" },
      "btn-send-recommendation": { label: "Send Recommendation", action: "submit clinical recommendation" }
    };

    if (el.id && idActionMap[el.id]) {
      return idActionMap[el.id];
    }

    if (el.classList.contains("nav-tab-btn")) {
      const tab = el.dataset?.tab || "unknown";
      const label = el.querySelector(".nav-tab-label")?.textContent?.trim() || tab;
      return { label: `Tab: ${label}`, action: `switch to ${tab} tab` };
    }

    if (el.classList.contains("sample-chip")) {
      const chipId = el.querySelector(".chip-id")?.textContent?.trim() || "";
      const masked = chipId ? CavaLogger.maskId(chipId.replace("#", "")) : "sample";
      return {
        label: el.classList.contains("saved-patient-chip")
          ? `Saved Patient Chip (${masked})`
          : `Sample Patient Chip (${masked})`,
        action: "load patient & evaluate risk"
      };
    }

    if (el.classList.contains("toast-close")) {
      return { label: "Dismiss Toast", action: "close notification" };
    }

    const rawText = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim();
    const label = rawText.slice(0, 60) || el.id || "Unnamed Button";
    const onclickAttr = el.getAttribute("onclick") || "";
    let action = "UI action";
    if (onclickAttr.includes("exportAuditCSV")) action = "export audit CSV";
    else if (onclickAttr.includes("resetSimulator")) action = "reset simulator";
    else if (onclickAttr.includes("refreshSavedPatients")) action = "refresh saved patients";
    else if (onclickAttr.includes("openAddPatientModal")) action = "open register patient modal";
    else if (onclickAttr.includes("openAddVisitModal")) action = "open register visit modal";
    else if (onclickAttr.includes("closeAddPatientModal")) action = "close register patient modal";
    else if (onclickAttr.includes("closeAddVisitModal")) action = "close register visit modal";
    else if (onclickAttr.includes("toggleSidebar(true)")) action = "open sidebar menu";
    else if (onclickAttr.includes("toggleSidebar(false)")) action = "close sidebar menu";
    else if (onclickAttr.includes("enterDashboard")) action = "open dashboard";
    else if (onclickAttr.includes("switchTab")) action = "switch tab";
    else if (onclickAttr.includes("viewPatientEncounter")) action = "view encounter details";
    else if (onclickAttr.includes("loadPatient")) action = "evaluate patient risk";
    else if (onclickAttr.includes("goToAuditPage")) action = "paginate audit table";

    return { label, action };
  },

  attachGlobalHandlers() {
    this._resolveConfiguredLevel();
    if (this._handlersAttached) return;
    this._handlersAttached = true;

    // Single delegated click logger across all static and dynamic interactive controls
    document.addEventListener("click", (e) => {
      try {
        const target = e.target?.closest?.(
          ".scenario-card, button, .patient-id-link, g[onclick*='loadPatient']"
        );
        if (!target || target.disabled) return;
        const info = this._describeClickedControl(target);
        if (info) {
          this.log("BUTTON", `${info.label} clicked -> ${info.action}`);
        }
      } catch (_) {}
    });

    window.addEventListener("error", (event) => {
      try {
        const msg = event?.message || "Unhandled JavaScript error";
        const loc = event?.filename ? ` (${event.filename.split("/").pop()}:${event.lineno || 0})` : "";
        this.error("ERROR", `Runtime error: ${msg}${loc}`);
      } catch (_) {}
    });

    window.addEventListener("unhandledrejection", (event) => {
      try {
        const reason = event?.reason;
        const msg = reason?.message || (typeof reason === "string" ? reason : "Unhandled promise rejection");
        if (reason?._apiLogged) return;
        this.error("ERROR", `Unhandled promise rejection: ${msg}`);
      } catch (_) {}
    });
  }
};

window.CavaLogger = CavaLogger;

/* ------------------------------------------------------------------------------
   1. CONFIGURATION MODULE
   ------------------------------------------------------------------------------ */
const CONFIG = {
  /**
   * Automatically select the correct API Base URL:
   * - Localhost or 127.0.0.1: uses http://127.0.0.1:8000
   * - Deployed environment fallback: https://hospital-readmission-pred.onrender.com
   */
  getApiBaseUrl() {
    const hostname = window.location.hostname;
    const port = window.location.port;
    const protocol = window.location.protocol;

    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "") {
      return "http://127.0.0.1:8000";
    }
    if (port === "3000" || port === "5500") {
      return `${protocol}//${hostname}:8000`;
    }
    if (hostname.endsWith(".onrender.com") && hostname !== "hospital-readmission-pred.onrender.com") {
      return "https://hospital-readmission-pred.onrender.com";
    }
    return window.location.origin;
  }
};

/* ------------------------------------------------------------------------------
   2. CENTRALIZED API SERVICE (FastAPI Client)
   ------------------------------------------------------------------------------ */
const ApiService = {
  getBaseUrl() {
    return CONFIG.getApiBaseUrl();
  },

  async request(endpoint, options = {}) {
    const baseUrl = this.getBaseUrl();
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const url = `${baseUrl}${cleanEndpoint}`;
    const { _logMeta, ...fetchOptions } = options;
    const quiet = Boolean(_logMeta && _logMeta.quiet);

    const headers = {
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...(fetchOptions.headers || {})
    };

    const method = (fetchOptions.method || "GET").toUpperCase();
    const config = {
      method,
      ...fetchOptions,
      headers
    };

    const startedAt = performance.now();
    if (!quiet) {
      CavaLogger.log("API", `Request: ${method} ${cleanEndpoint}`);
    }

    try {
      const response = await fetch(url, config);
      const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
      let data = null;
      const contentType = response.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        data = await response.json();
      } else {
        const text = await response.text();
        data = { message: text };
      }

      if (!response.ok) {
        const errorDetail = data?.detail || data?.message || `HTTP ${response.status} (${response.statusText})`;
        const error = new Error(typeof errorDetail === "object" ? JSON.stringify(errorDetail) : errorDetail);
        error.status = response.status;
        error.data = data;
        error._apiLogged = true;
        const statusLabel = `${response.status} ${response.statusText || ""}`.trim();
        if (response.status === 404 || response.status === 409 || response.status === 422) {
          CavaLogger.warn("API", `${method} ${cleanEndpoint} -> ${statusLabel} (${durationMs}ms): ${error.message}`);
        } else {
          CavaLogger.error("API", `${method} ${cleanEndpoint} -> ${statusLabel} (${durationMs}ms): ${error.message}`);
        }
        throw error;
      }

      if (!quiet) {
        const statusLabel = `${response.status} ${response.statusText || "OK"}`.trim();
        CavaLogger.log("API", `${method} ${cleanEndpoint} -> ${statusLabel} (${durationMs}ms)`);
      }

      return data;
    } catch (err) {
      if (!err.status) {
        const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
        err.isNetworkError = true;
        err.message = `Cannot connect to backend server at ${baseUrl}. Ensure backend is running.`;
        err._apiLogged = true;
        CavaLogger.error("API", `${method} ${cleanEndpoint} -> Network Error (${durationMs}ms): Backend unreachable`);
      }
      throw err;
    }
  },

  /**
   * GET /health — Checks backend status and model readiness
   */
  async checkHealth(quiet = false) {
    return this.request("/health", { method: "GET", _logMeta: { quiet } });
  },

  /**
   * POST /predict — Executes readmission risk evaluation using real dataset and trained pipeline
   */
  async predictReadmission(patientId, encounterId = null) {
    const payload = { patient_id: parseInt(patientId, 10) };
    if (encounterId) payload.encounter_id = parseInt(encounterId, 10);
    return this.request("/predict", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },

  /**
   * GET /audit-trail — Retrieves TiDB Cloud prediction history records
   */
  async getAuditTrail(patientId = null, limit = 150) {
    let endpoint = `/audit-trail?limit=${limit}`;
    if (patientId) endpoint += `&patient_id=${patientId}`;
    return this.request(endpoint, { method: "GET" });
  },

  /**
   * POST /recommendations — Saves a doctor's clinical follow-up recommendation into TiDB Cloud
   */
  async saveRecommendation(patientId, primaryRecommendation, additionalRecommendation = "") {
    return this.request("/recommendations", {
      method: "POST",
      body: JSON.stringify({
        patient_id: parseInt(patientId, 10),
        primary_recommendation: primaryRecommendation,
        additional_recommendation: additionalRecommendation || null
      })
    });
  },

  /**
   * GET /recommendations/{patientId} — Retrieves previous follow-up recommendations for patient
   */
  async getRecommendations(patientId) {
    return this.request(`/recommendations/${parseInt(patientId, 10)}`, {
      method: "GET"
    });
  },

  /**
   * POST /patients — Registers a new patient record in TiDB Cloud for cross-device retrieval & prediction
   */
  async createPatient(payload) {
    return this.request("/patients", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },

  /**
   * GET /patients — Retrieves newly registered patients stored in TiDB Cloud
   */
  async getSavedPatients(limit = 50) {
    return this.request(`/patients?limit=${limit}`, { method: "GET" });
  },

  /**
   * GET /patients/{patientId} — Retrieves a patient's latest or specific encounter without running prediction
   */
  async getPatient(patientId, encounterId = null) {
    const pid = parseInt(patientId, 10);
    let endpoint = `/patients/${pid}`;
    if (encounterId) {
      endpoint += `?encounter_id=${parseInt(encounterId, 10)}`;
    }
    return this.request(endpoint, { method: "GET" });
  },

  /**
   * GET /patients/{patientId}/visits — Retrieves all saved visits for a patient, newest first
   */
  async getPatientVisits(patientId, limit = 100) {
    return this.request(`/patients/${parseInt(patientId, 10)}/visits?limit=${limit}`, {
      method: "GET"
    });
  },

  /**
   * POST /patients/{patientId}/visits — Registers a new encounter snapshot for an existing patient
   */
  async createPatientVisit(patientId, payload) {
    return this.request(`/patients/${parseInt(patientId, 10)}/visits`, {
      method: "POST",
      body: JSON.stringify(payload)
    });
  }
};

/* ------------------------------------------------------------------------------
   3. UI UTILITIES & STRICT STATUS INDICATOR
   ------------------------------------------------------------------------------ */
const UI = {
  escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  },

  initToastContainer() {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      document.body.appendChild(container);
    }
    return container;
  },

  toast(title, message, type = "info", durationMs = 4000) {
    const container = this.initToastContainer();
    const toastEl = document.createElement("div");
    toastEl.className = `toast toast-${type}`;
    toastEl.innerHTML = `
      <div class="toast-content">
        <div class="toast-title">${this.escapeHtml(title)}</div>
        <div class="toast-message">${this.escapeHtml(message)}</div>
      </div>
      <button class="toast-close" title="Dismiss">&times;</button>
    `;

    const closeBtn = toastEl.querySelector(".toast-close");
    const removeToast = () => {
      toastEl.style.opacity = "0";
      toastEl.style.transform = "translateX(20px)";
      setTimeout(() => toastEl.remove(), 250);
    };

    closeBtn.addEventListener("click", removeToast);
    container.appendChild(toastEl);
    if (durationMs > 0) setTimeout(removeToast, durationMs);
  },

  /**
   * Renders circular SVG risk gauge
   */
  renderRiskGauge(container, probability, threshold = 0.46, risk = null) {
    if (!container) return;
    const pct = Math.round(probability * 100);
    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (pct / 100) * circumference;
    const isHighRisk = (risk && risk.toLowerCase() === "high") || probability >= threshold;
    const strokeColor = isHighRisk ? "#e11d48" : "#0891b2";

    container.innerHTML = `
      <div class="circular-gauge">
        <svg viewBox="0 0 130 130" width="130" height="130">
          <circle class="gauge-bg" cx="65" cy="65" r="${radius}" stroke="#e0f2fe" stroke-width="10" fill="none" />
          <circle class="gauge-progress" cx="65" cy="65" r="${radius}"
                  stroke="${strokeColor}" stroke-width="10" fill="none" stroke-linecap="round"
                  style="stroke-dasharray: ${circumference}; stroke-dashoffset: ${offset}; transform: rotate(-90deg); transform-origin: 65px 65px; transition: stroke-dashoffset 0.6s cubic-bezier(0.4, 0, 0.2, 1);" />
        </svg>
        <div class="gauge-text">
          <div class="gauge-value" style="color: ${strokeColor};">${pct}%</div>
          <div class="gauge-label">30-Day Risk</div>
        </div>
      </div>
    `;
  },

  /**
   * Strict Backend Status Indicator:
   * Displays ONLY:
   * - "Backend: Online"
   * - "Backend: Offline"
   */
  _lastBackendState: null,
  _lastDbState: null,

  async checkBackendStatus(isBackgroundPoll = false) {
    const statusDot = document.getElementById("api-status-dot");
    const statusText = document.getElementById("api-status-text");
    if (!statusDot || !statusText) return;

    const quietPoll = isBackgroundPoll && this._lastBackendState !== null;

    try {
      const data = await ApiService.checkHealth(quietPoll);
      if (data && data.status === "running") {
        statusDot.className = "status-dot online";
        statusText.textContent = "Backend: Online";

        if (this._lastBackendState !== "online") {
          this._lastBackendState = "online";
          CavaLogger.info(
            "APP",
            `Backend online (model_loaded=${Boolean(data.model_loaded)}, dataset_loaded=${Boolean(data.dataset_loaded)}, threshold=${data.optimal_threshold ?? 0.46})`
          );
        }

        const dbOnline = String(data.database_status || "").toLowerCase() === "online";
        const nextDbState = dbOnline ? "online" : "offline";
        if (this._lastDbState !== nextDbState) {
          this._lastDbState = nextDbState;
          if (dbOnline) {
            CavaLogger.info("DB", "Database connection online (TiDB Cloud)");
          } else {
            CavaLogger.warn("DB", `Database status: ${data.database_status || "offline"}`);
          }
        }

        // Dynamically update model name and database label from backend reflection
        if (data.model_name) {
          const footerModelEl = document.getElementById("footer-model-name");
          if (footerModelEl) footerModelEl.textContent = `Model: ${data.model_name}`;
          const specModelEl = document.getElementById("audit-spec-model-name");
          if (specModelEl) specModelEl.textContent = data.model_name;
        }
        if (data.database) {
          const footerDbEl = document.getElementById("footer-db-name");
          if (footerDbEl) footerDbEl.textContent = `Relational Storage: ${data.database}`;
        }
      } else {
        statusDot.className = "status-dot offline";
        statusText.textContent = "Backend: Offline";
        if (this._lastBackendState !== "offline") {
          this._lastBackendState = "offline";
          this._lastDbState = "offline";
          CavaLogger.warn("APP", "Backend status offline or unexpected /health payload");
        }
      }
    } catch (err) {
      statusDot.className = "status-dot offline";
      statusText.textContent = "Backend: Offline";
      if (this._lastBackendState !== "offline") {
        this._lastBackendState = "offline";
        this._lastDbState = "offline";
        CavaLogger.warn("DB", "Database connectivity check failed (backend offline)");
      }
    }
  }
};

/* ------------------------------------------------------------------------------
   4. CAVA+ MASTER APPLICATION CONTROLLER
   ------------------------------------------------------------------------------ */
const CavaApp = {
  _activeTab: null,
  healthCheckIntervalId: null,
  dashboardBootstrapped: false,
  activePatientData: null,
  loadedVisitPatient: null,
  auditRecords: [],

  async init() {
    const initStart = performance.now();
    CavaLogger.attachGlobalHandlers();
    CavaLogger.info("APP", `Application initializing (logLevel=${CavaLogger.getLevel()})`);

    // 1. Setup listeners & simulator
    this.setupDoctorListeners();
    this.updateSimulator("init");

    // Handle browser back/forward navigation cleanly
    window.addEventListener("popstate", () => {
      CavaLogger.log("NAV", `Browser navigation state changed (${window.location.pathname}${window.location.search})`);
      this.resolveInitialRoute();
    });

    // 2. Resolve initial route directly without authentication
    this.resolveInitialRoute();

    const initDuration = CavaLogger.formatDuration(initStart);
    CavaLogger.info("APP", `Application initialized`);
    CavaLogger.log("PERF", `Application initialization completed in ${initDuration}`);
  },

  resolveInitialRoute() {
    const path = (window.location.pathname || "/").toLowerCase();
    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab");
    const patientParam = urlParams.get("patient_id");

    const requestedDashboard =
      path.endsWith("/dashboard") ||
      (tabParam && ["doctor", "model", "audit"].includes(tabParam)) ||
      Boolean(patientParam);

    if (requestedDashboard) {
      CavaLogger.log("NAV", `Initial route resolved to dashboard (tab=${tabParam || "doctor"})`);
      this.enterDashboard({
        tab: (tabParam && ["doctor", "model", "audit"].includes(tabParam)) ? tabParam : "doctor",
        patientId: patientParam,
        updateHistory: false
      });
      return;
    }

    // Default root URL: display the Landing Page
    CavaLogger.log("NAV", "Initial route resolved to landing page");
    this.navigateTo("landing", { replace: false });
  },

  navigateTo(view, options = {}) {
    const landingEl = document.getElementById("landing-view");
    const dashboardEl = document.getElementById("dashboard-view");

    const targetView = view === "dashboard" ? "dashboard" : "landing";

    if (landingEl) landingEl.classList.toggle("hidden", targetView !== "landing");
    if (dashboardEl) dashboardEl.classList.toggle("hidden", targetView !== "dashboard");

    if (options.updateHistory !== false) {
      try {
        const targetPath = targetView === "dashboard" ? "/dashboard" : "/";
        if (window.location.pathname !== targetPath) {
          const fn = options.replace ? "replaceState" : "pushState";
          window.history[fn]({ view: targetView }, "", targetPath);
        }
      } catch (_) {}
    }

    if (targetView === "landing") {
      CavaLogger.info("NAV", "Landing page loaded");
    } else {
      CavaLogger.info("NAV", "Dashboard opened");
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  },

  enterDashboard(options = {}) {
    this.navigateTo("dashboard", {
      updateHistory: options.updateHistory !== false,
      replace: options.replace
    });

    UI.checkBackendStatus(false);
    if (!this.healthCheckIntervalId) {
      this.healthCheckIntervalId = setInterval(() => UI.checkBackendStatus(true), 15000);
    }

    if (!this.dashboardBootstrapped) {
      this.dashboardBootstrapped = true;
      this.refreshAuditTrail(false);
      this.refreshSavedPatients(false);
    }
    this.renderOverviewAnalytics(false);

    const targetTab = options.tab && ["doctor", "model", "audit"].includes(options.tab) ? options.tab : "doctor";
    this.switchTab(targetTab);

    if (options.patientId) {
      this.switchTab("doctor");
      this.loadPatient(options.patientId);
    }
  },

  toggleSidebar(forceOpen = null) {
    const sidebar = document.getElementById("app-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    if (!sidebar) return;

    const wasOpen = sidebar.classList.contains("open");
    const shouldOpen = forceOpen !== null ? Boolean(forceOpen) : !wasOpen;
    sidebar.classList.toggle("open", shouldOpen);
    if (backdrop) {
      backdrop.classList.toggle("hidden", !shouldOpen);
    }
    if (wasOpen !== shouldOpen) {
      CavaLogger.log("NAV", `Sidebar drawer ${shouldOpen ? "opened" : "closed"}`);
    }
  },

  handleTopbarSearch(event) {
    if (event) event.preventDefault();
    const topInput = document.getElementById("topbar-patient-search-input");
    const id = topInput ? topInput.value.trim() : "";
    if (!id || isNaN(parseInt(id, 10)) || parseInt(id, 10) <= 0) {
      CavaLogger.warn("VALIDATION", "Topbar patient search failed: invalid or empty Patient ID");
      UI.toast("Input Required", "Enter a Patient ID to evaluate.", "warning");
      if (topInput) topInput.focus();
      return;
    }
    CavaLogger.log("VALIDATION", "Topbar patient search input validated");
    this.loadPatient(id);
  },

  /* --------------------------------------------------------------------------
     A. THREE-TAB SWITCHING (Sidebar Navigation, Smooth & No Page Reloads)
     -------------------------------------------------------------------------- */
  switchTab(tabId) {
    if (!["doctor", "model", "audit"].includes(tabId)) return;

    this.toggleSidebar(false);

    // Update Topbar Dynamic Heading
    const pageMeta = {
      doctor: {
        title: "Dashboard",
        subtitle: "Clinical Readmission Risk & Patient Telemetry"
      },
      model: {
        title: "AI Model & Insights",
        subtitle: "Interactive Clinical Simulator, Tournament Benchmarks & Feature Drivers"
      },
      audit: {
        title: "SQL Audit Trail",
        subtitle: "Immutable Prediction Registry & Risk Distribution History"
      }
    };
    const titleEl = document.getElementById("workspace-page-title");
    const subtitleEl = document.getElementById("workspace-page-subtitle");
    if (titleEl && pageMeta[tabId]) titleEl.textContent = pageMeta[tabId].title;
    if (subtitleEl && pageMeta[tabId]) subtitleEl.textContent = pageMeta[tabId].subtitle;

    // Update Nav Buttons
    const navButtons = document.querySelectorAll(".nav-tab-btn");
    navButtons.forEach(btn => {
      if (btn.dataset.tab === tabId) {
        btn.classList.add("active");
      } else {
        btn.classList.remove("active");
      }
    });

    // Update Tab Views
    const tabViews = {
      doctor: document.getElementById("tab-doctor"),
      model: document.getElementById("tab-model"),
      audit: document.getElementById("tab-audit")
    };

    Object.keys(tabViews).forEach(key => {
      const viewEl = tabViews[key];
      if (viewEl) {
        if (key === tabId) {
          viewEl.classList.add("active");
          viewEl.classList.remove("hidden");
        } else {
          viewEl.classList.remove("active");
          viewEl.classList.add("hidden");
        }
      }
    });

    const tabChanged = this._activeTab !== tabId;
    this._activeTab = tabId;

    if (tabChanged) {
      CavaLogger.info("NAV", `Active tab: ${pageMeta[tabId]?.title || tabId} (${tabId})`);
      if (tabId === "model") {
        CavaLogger.log("SIMULATOR", "Model Insights & Clinical Simulator opened");
      }
    }

    // Specific on-switch triggers
    if (tabId === "audit") {
      this.refreshAuditTrail(false);
    } else if (tabId === "doctor" && tabChanged) {
      this.refreshSavedPatients(false);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  },

  /* --------------------------------------------------------------------------
     B. TAB 1: DOCTOR PORTAL LOGIC
     -------------------------------------------------------------------------- */
  setupDoctorListeners() {
    const searchForm = document.getElementById("doctor-search-form");
    const searchInput = document.getElementById("search-patient-id");

    if (searchForm && searchInput) {
      searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const id = searchInput.value.trim();
        if (!id || isNaN(parseInt(id, 10)) || parseInt(id, 10) <= 0) {
          CavaLogger.warn("VALIDATION", "Patient search form failed: valid positive Patient ID required");
          UI.toast("Input Required", "Please enter a valid Patient ID.", "warning");
          return;
        }
        CavaLogger.log("VALIDATION", "Patient search form validated");
        this.loadPatient(id);
      });
    }

    // Add Patient Modal backdrop & Escape key close
    const addModal = document.getElementById("add-patient-modal");
    if (addModal) {
      addModal.addEventListener("click", (e) => {
        if (e.target === addModal) this.closeAddPatientModal();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !addModal.classList.contains("hidden")) {
          this.closeAddPatientModal();
        }
      });
    }

    // Register New Visit Modal backdrop, Escape key, and Patient ID input listeners
    const visitModal = document.getElementById("add-visit-modal");
    if (visitModal) {
      visitModal.addEventListener("click", (e) => {
        if (e.target === visitModal) this.closeAddVisitModal();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !visitModal.classList.contains("hidden")) {
          this.closeAddVisitModal();
        }
      });
    }

    const nvPatientIdInput = document.getElementById("nv-patient-id");
    if (nvPatientIdInput) {
      nvPatientIdInput.addEventListener("input", () => {
        if (
          this.loadedVisitPatient &&
          String(this.loadedVisitPatient.patient_id) !== nvPatientIdInput.value.trim()
        ) {
          this.resetAddVisitStep2();
        }
      });
      nvPatientIdInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          this.loadExistingPatientForVisit();
        }
      });
    }
  },

  async loadPatient(patientId, encounterId = null) {
    const opStart = performance.now();
    const maskedPid = CavaLogger.maskId(patientId);
    const encSuffixLog = encounterId ? ` (encounter=${CavaLogger.maskId(encounterId)})` : "";

    this.switchTab("doctor");

    const searchInput = document.getElementById("search-patient-id");
    if (searchInput) searchInput.value = patientId;
    const topSearchInput = document.getElementById("topbar-patient-search-input");
    if (topSearchInput) topSearchInput.value = patientId;

    const loadingEl = document.getElementById("patient-loading");
    const errorEl = document.getElementById("patient-error");
    const contentEl = document.getElementById("patient-content");

    if (loadingEl) loadingEl.classList.remove("hidden");
    if (errorEl) errorEl.classList.add("hidden");
    if (contentEl) contentEl.classList.add("hidden");

    CavaLogger.log("SEARCH", `Patient search started (Patient ${maskedPid}${encSuffixLog})`);
    CavaLogger.log("ML", `Prediction started for Patient ${maskedPid}`);

    try {
      const predResponse = await ApiService.predictReadmission(patientId, encounterId);
      const selectedEncId = predResponse.patient_information?.encounter_id || encounterId || null;
      this.activePatientData = predResponse;

      const prob = predResponse.readmission_prediction?.readmission_probability ?? 0;
      const threshold = predResponse.readmission_prediction?.threshold ?? 0.46;
      const risk = predResponse.readmission_prediction?.risk || "Unknown";
      const probPct = Math.round(prob * 100);
      const thresholdPct = Math.round(threshold * 100);
      const source = predResponse.patient_source || "dataset";
      const topFactor = predResponse.risk_explanation?.top_factor_column || "N/A";
      const factorCount = Array.isArray(predResponse.risk_explanation?.factors)
        ? predResponse.risk_explanation.factors.length
        : 0;

      CavaLogger.log("SEARCH", `Patient ${maskedPid} found (source=${source})`);
      CavaLogger.info("ML", `Prediction completed for Patient ${maskedPid}`);
      CavaLogger.info("ML", `Risk Probability: ${probPct}%`);
      CavaLogger.info("ML", `Risk Category: ${String(risk).toUpperCase()}`);
      CavaLogger.info("ML", `Threshold: ${thresholdPct}% (primary_factor=${topFactor}, explanation_factors=${factorCount})`);

      // 1. Render Prediction Result Card
      this.renderPredictionResult(predResponse);

      // 2. Load Any Prior Recommendations for this Patient
      this.loadPatientRecommendations(predResponse.patient_id);

      // 3. Load and Render Visit History (for TiDB database patients)
      await this.loadAndRenderVisitHistory(
        predResponse.patient_id,
        predResponse.patient_source,
        selectedEncId
      );

      // 4. Render Patient Demographic & Admission Cards
      this.renderPatientDossier(predResponse);

      if (loadingEl) loadingEl.classList.add("hidden");
      if (contentEl) {
        contentEl.classList.remove("hidden");
        const predCard = document.getElementById("patient-prediction-card");
        if (predCard) {
          predCard.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }

      const encSuffix = selectedEncId ? ` (Encounter #${selectedEncId})` : "";
      UI.toast("Patient File Loaded", `Successfully evaluated Patient #${patientId}${encSuffix}`, "success");
      CavaLogger.log("PERF", `Patient evaluation workflow completed in ${CavaLogger.formatDuration(opStart)}`);

      // Immediately refresh audit trail in background so new prediction appears with accurate IST timestamp
      this.refreshAuditTrail(false);
    } catch (err) {
      if (loadingEl) loadingEl.classList.add("hidden");
      if (errorEl) {
        errorEl.classList.remove("hidden");
        errorEl.innerHTML = `
          <strong>Notice:</strong> Unable to retrieve record: ${UI.escapeHtml(err.message)}
          <div class="mt-2 text-xs">
            Verify that Patient ID exists in <code>diabetic_data.csv</code> (e.g. <code>8222157</code>, <code>85504905</code>, <code>55629189</code>, <code>86047875</code>) or in the Saved Database Patients list.
          </div>
        `;
      }
      if (err.status === 404) {
        CavaLogger.warn("SEARCH", `Patient ${maskedPid} not found`);
      } else if (!err._apiLogged) {
        CavaLogger.error("ERROR", `Patient search/prediction failed for ${maskedPid}: ${err.message}`);
      }
      CavaLogger.warn("ML", `Prediction aborted for Patient ${maskedPid}`);
      UI.toast("Patient Query Error", err.message, "error");
    }
  },

  async viewPatientHistoryFromSearch() {
    const searchInput = document.getElementById("search-patient-id");
    const id = searchInput ? searchInput.value.trim() : "";
    if (!id || isNaN(parseInt(id, 10)) || parseInt(id, 10) <= 0) {
      CavaLogger.warn("VALIDATION", "View Visit History failed: valid positive Patient ID required");
      UI.toast("Input Required", "Please enter a valid Patient ID.", "warning");
      if (searchInput) searchInput.focus();
      return;
    }
    CavaLogger.log("VALIDATION", "View Visit History input validated");
    await this.viewPatientEncounter(id, null, false, "history");
  },

  async viewPatientEncounter(patientId, encounterId = null, isNewlyCreatedVisit = false, scrollToTarget = "dossier") {
    const opStart = performance.now();
    const maskedPid = CavaLogger.maskId(patientId);
    this.switchTab("doctor");

    const searchInput = document.getElementById("search-patient-id");
    if (searchInput) searchInput.value = patientId;
    const topSearchInput = document.getElementById("topbar-patient-search-input");
    if (topSearchInput) topSearchInput.value = patientId;

    const loadingEl = document.getElementById("patient-loading");
    const errorEl = document.getElementById("patient-error");
    const contentEl = document.getElementById("patient-content");

    if (loadingEl) loadingEl.classList.remove("hidden");
    if (errorEl) errorEl.classList.add("hidden");
    if (contentEl) contentEl.classList.add("hidden");

    CavaLogger.log("SEARCH", `Encounter lookup started (Patient ${maskedPid})`);

    try {
      const res = await ApiService.getPatient(patientId, encounterId);
      const patient = res.patient;
      if (!patient) {
        throw new Error(`Patient ID ${patientId} could not be retrieved.`);
      }

      const clin = patient.clinical_data || {};
      const selectedEncId = patient.encounter_id || encounterId;
      const viewData = {
        patient_id: patient.patient_id,
        patient_name: patient.patient_name,
        patient_source: patient.source,
        patient_information: {
          encounter_id: selectedEncId,
          gender: clin.gender || "Unknown",
          age: clin.age || "Unknown",
          race: clin.race || "Unknown",
          time_in_hospital: clin.time_in_hospital ?? 0
        },
        clinical_data: clin
      };

      this.activePatientData = viewData;
      CavaLogger.log("SEARCH", `Encounter loaded for Patient ${maskedPid} (source=${patient.source})`);

      this.renderEncounterPreviewCard(viewData, isNewlyCreatedVisit);
      await this.loadAndRenderVisitHistory(patient.patient_id, patient.source, selectedEncId);
      this.renderPatientDossier(viewData);

      if (loadingEl) loadingEl.classList.add("hidden");
      if (contentEl) {
        contentEl.classList.remove("hidden");
        const targetId =
          scrollToTarget === "history" && patient.source === "database"
            ? "patient-visit-history-card"
            : "patient-prediction-card";
        const targetEl = document.getElementById(targetId);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }

      if (!isNewlyCreatedVisit) {
        UI.toast(
          "Encounter Loaded",
          `Viewing Patient #${patient.patient_id} — Encounter #${selectedEncId}`,
          "info"
        );
      }
      CavaLogger.log("PERF", `Encounter view loaded in ${CavaLogger.formatDuration(opStart)}`);
    } catch (err) {
      if (loadingEl) loadingEl.classList.add("hidden");
      if (errorEl) {
        errorEl.classList.remove("hidden");
        errorEl.innerHTML = `
          <strong>Notice:</strong> Unable to retrieve patient history: ${UI.escapeHtml(err.message)}
        `;
      }
      if (err.status === 404) {
        CavaLogger.warn("SEARCH", `Patient ${maskedPid} encounter not found`);
      } else if (!err._apiLogged) {
        CavaLogger.error("ERROR", `Encounter lookup failed for ${maskedPid}: ${err.message}`);
      }
      UI.toast("Patient Query Error", err.message, "error");
    }
  },

  renderEncounterPreviewCard(viewData, isNewlyCreatedVisit = false) {
    const container = document.getElementById("patient-prediction-card");
    if (!container) return;

    const info = viewData.patient_information || {};
    const bannerHtml = isNewlyCreatedVisit
      ? `
        <div class="alert alert-success mb-4">
          <strong>New Visit Registered:</strong> Encounter <strong>#${info.encounter_id}</strong> has been saved for Patient <strong>#${viewData.patient_id}</strong>${viewData.patient_name ? ` (${UI.escapeHtml(viewData.patient_name)})` : ""}. Previous encounters remain intact.
        </div>
      `
      : "";

    container.innerHTML = `
      <div class="card mb-6 encounter-preview-card">
        <div class="card-header">
          <div>
            <h3 class="card-title">
              Selected Encounter Overview &bull; Patient #${viewData.patient_id}${viewData.patient_name ? ` (${UI.escapeHtml(viewData.patient_name)})` : ""}
            </h3>
            <div class="text-xs text-muted">
              Viewing Encounter #${info.encounter_id} &bull; Stay: ${info.time_in_hospital} Day(s)
              ${viewData.patient_source === "database" ? ' &bull; <span class="text-teal font-semibold">Saved Database Record</span>' : ""}
            </div>
          </div>
          <span class="badge badge-neutral">Not Evaluated Yet</span>
        </div>
        <div class="card-body">
          ${bannerHtml}
          <div class="flex items-center justify-between flex-wrap gap-3">
            <p class="text-sm text-secondary mb-0">
              Clinical details below reflect <strong>Encounter #${info.encounter_id}</strong>. Run the 47-feature ML pipeline to evaluate readmission risk for this specific encounter.
            </p>
            <button type="button" class="btn btn-teal btn-sm" onclick="CavaApp.loadPatient(${viewData.patient_id}, ${info.encounter_id})">
              Evaluate Risk for Encounter #${info.encounter_id} &rarr;
            </button>
          </div>
        </div>
      </div>
    `;
  },

  async loadAndRenderVisitHistory(patientId, patientSource, selectedEncounterId = null) {
    const historyCard = document.getElementById("patient-visit-history-card");
    const tbody = document.getElementById("visit-history-table-body");
    const pidSpan = document.getElementById("visit-history-patient-id");
    const countBadge = document.getElementById("visit-history-count-badge");

    if (!historyCard || !tbody) return;

    if (patientSource !== "database") {
      historyCard.classList.add("hidden");
      tbody.innerHTML = "";
      return;
    }

    try {
      const data = await ApiService.getPatientVisits(patientId, 100);
      const visits = data.visits || [];
      CavaLogger.log("DB", `Visit history retrieved: ${visits.length} visit(s) for Patient ${CavaLogger.maskId(patientId)}`);

      if (visits.length === 0) {
        historyCard.classList.add("hidden");
        tbody.innerHTML = "";
        return;
      }

      if (pidSpan) pidSpan.textContent = patientId;
      if (countBadge) {
        countBadge.textContent = `${visits.length} ${visits.length === 1 ? "Visit" : "Visits"}`;
      }

      tbody.innerHTML = visits.map((v, idx) => {
        const clin = v.clinical_data || {};
        const isLatest = idx === 0;
        const isSelected =
          selectedEncounterId !== null &&
          Number(v.encounter_id) === Number(selectedEncounterId);
        const stayDays = clin.time_in_hospital ?? "-";
        const diag1 = clin.diag_1 || "-";
        const recordedIst = v.created_at_ist || v.created_at || "-";

        return `
          <tr class="${isSelected ? "visit-row-selected" : ""}" onclick="CavaApp.viewPatientEncounter(${v.patient_id}, ${v.encounter_id})" title="Click to inspect Encounter #${v.encounter_id}">
            <td>
              <strong class="pred-id-mono">#${v.encounter_id}</strong>
              ${isSelected ? '<span class="badge badge-teal text-xs ml-1">Viewing</span>' : ""}
            </td>
            <td><strong>${UI.escapeHtml(stayDays)} ${Number(stayDays) === 1 ? "day" : "days"}</strong></td>
            <td><code>ICD-9: ${UI.escapeHtml(diag1)}</code></td>
            <td><span class="audit-timestamp-text">${UI.escapeHtml(recordedIst)}</span></td>
            <td>
              <span class="badge ${isLatest ? "badge-low-subtle" : "badge-neutral"}">
                ${isLatest ? "Latest Visit" : "Previous Visit"}
              </span>
            </td>
            <td>
              <div class="flex items-center justify-end gap-2">
                <button type="button" class="btn btn-secondary btn-xs" onclick="event.stopPropagation(); CavaApp.viewPatientEncounter(${v.patient_id}, ${v.encounter_id})">
                  View Details
                </button>
                <button type="button" class="btn btn-teal btn-xs" onclick="event.stopPropagation(); CavaApp.loadPatient(${v.patient_id}, ${v.encounter_id})">
                  Evaluate Risk &rarr;
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join("");

      historyCard.classList.remove("hidden");
    } catch (err) {
      CavaLogger.warn("DB", `Failed to retrieve visit history for Patient ${CavaLogger.maskId(patientId)}`);
      historyCard.classList.add("hidden");
    }
  },

  async refreshSavedPatients(showToast = false) {
    const chipsContainer = document.getElementById("saved-patients-chips");
    const countBadge = document.getElementById("saved-patients-count");
    if (!chipsContainer) return;

    const loadStart = performance.now();
    try {
      const data = await ApiService.getSavedPatients(50);
      const patients = data.patients || [];
      CavaLogger.log("DB", `Saved patients loaded: ${patients.length} record(s) (${CavaLogger.formatDuration(loadStart)})`);

      if (countBadge) {
        countBadge.textContent = `${patients.length} Saved`;
      }
      const heroSavedEl = document.getElementById("hero-kpi-saved");
      if (heroSavedEl) {
        heroSavedEl.textContent = patients.length;
      }

      if (patients.length === 0) {
        chipsContainer.innerHTML = `<span class="text-xs text-muted">No custom patients saved yet. Click &ldquo;+ Register New Patient&rdquo; to register one.</span>`;
      } else {
        chipsContainer.innerHTML = patients.map(p => {
          const nameLabel = p.patient_name ? `${UI.escapeHtml(p.patient_name)} &bull; ` : "";
          const encLabel = p.encounter_id ? ` &bull; Enc #${p.encounter_id}` : "";
          return `
            <button type="button" class="sample-chip saved-patient-chip" onclick="CavaApp.loadPatient(${p.patient_id})" title="Retrieve latest visit from database &amp; predict readmission risk">
              <span class="chip-id">#${p.patient_id}</span>
              <span class="chip-meta">${nameLabel}${UI.escapeHtml(p.gender || "-")} &bull; Stay ${p.time_in_hospital}d &bull; Age ${UI.escapeHtml(p.age || "-")}${encLabel}</span>
            </button>
          `;
        }).join("");
      }

      if (showToast) {
        UI.toast("Patients Synced", `Loaded ${patients.length} saved patient(s) from database.`, "info");
      }
    } catch (err) {
      CavaLogger.warn("DB", `Failed to load saved patients: ${err.message}`);
      if (showToast) {
        UI.toast("Sync Failed", err.message || "Could not load saved patients from database.", "error");
      }
    }
  },

  openAddPatientModal() {
    const modal = document.getElementById("add-patient-modal");
    const errorBox = document.getElementById("add-patient-error");
    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }
    if (modal) {
      modal.classList.remove("hidden");
      CavaLogger.log("APP", "Register New Patient modal opened");
      const firstInput = document.getElementById("np-patient-name");
      if (firstInput) firstInput.focus();
    }
  },

  closeAddPatientModal() {
    const modal = document.getElementById("add-patient-modal");
    if (modal) {
      modal.classList.add("hidden");
      CavaLogger.log("APP", "Register New Patient modal closed");
    }
  },

  openAddVisitModal(prefillPatientId = null) {
    const modal = document.getElementById("add-visit-modal");
    const form = document.getElementById("add-visit-form");
    const errorBox = document.getElementById("add-visit-error");

    if (form) form.reset();
    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }

    this.resetAddVisitStep2();

    if (modal) {
      modal.classList.remove("hidden");
      CavaLogger.log("APP", "Register New Visit modal opened");
      const pidInput = document.getElementById("nv-patient-id");
      if (prefillPatientId && pidInput) {
        pidInput.value = prefillPatientId;
        this.loadExistingPatientForVisit();
      } else if (pidInput) {
        pidInput.focus();
      }
    }
  },

  openAddVisitModalForActivePatient() {
    const pid =
      this.activePatientData?.patient_source === "database"
        ? this.activePatientData.patient_id
        : null;
    this.openAddVisitModal(pid);
  },

  closeAddVisitModal() {
    const modal = document.getElementById("add-visit-modal");
    if (modal) {
      modal.classList.add("hidden");
      CavaLogger.log("APP", "Register New Visit modal closed");
    }
  },

  resetAddVisitStep2() {
    this.loadedVisitPatient = null;
    const demoPanel = document.getElementById("nv-patient-demographics");
    const encounterStep = document.getElementById("nv-encounter-step");
    const btnSaveOnly = document.getElementById("btn-save-visit-only");
    const btnSavePredict = document.getElementById("btn-save-visit-and-predict");

    if (demoPanel) demoPanel.classList.add("hidden");
    if (encounterStep) encounterStep.classList.add("hidden");
    if (btnSaveOnly) btnSaveOnly.disabled = true;
    if (btnSavePredict) btnSavePredict.disabled = true;
  },

  async loadExistingPatientForVisit() {
    const pidInput = document.getElementById("nv-patient-id");
    const errorBox = document.getElementById("add-visit-error");
    const loadBtn = document.getElementById("btn-load-existing-patient");
    const demoPanel = document.getElementById("nv-patient-demographics");
    const encounterStep = document.getElementById("nv-encounter-step");
    const btnSaveOnly = document.getElementById("btn-save-visit-only");
    const btnSavePredict = document.getElementById("btn-save-visit-and-predict");

    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }

    const rawPid = pidInput ? pidInput.value.trim() : "";
    const pid = parseInt(rawPid, 10);

    if (!rawPid || isNaN(pid) || pid <= 0) {
      CavaLogger.warn("VALIDATION", "Visit patient lookup failed: invalid Patient ID");
      this.resetAddVisitStep2();
      if (errorBox) {
        errorBox.textContent = "Please enter a valid positive Patient ID.";
        errorBox.classList.remove("hidden");
      }
      if (pidInput) pidInput.focus();
      return;
    }

    CavaLogger.log("SEARCH", `Looking up existing DB patient (${CavaLogger.maskId(pid)}) for new visit`);
    if (loadBtn) {
      loadBtn.disabled = true;
      loadBtn.textContent = "Loading...";
    }

    try {
      const patientRes = await ApiService.getPatient(pid);
      const patient = patientRes.patient;

      if (!patient || patient.source !== "database") {
        CavaLogger.warn("SEARCH", `Patient ${CavaLogger.maskId(pid)} is not registered in TiDB Cloud`);
        this.resetAddVisitStep2();
        const msg =
          patient && patient.source === "dataset"
            ? `Patient ID #${pid} is a historical CSV dataset record and is not registered in TiDB Cloud. Register the patient first using "Register New Patient".`
            : `Patient ID #${pid} was not found in TiDB Cloud. Register the patient first using "Register New Patient".`;
        if (errorBox) {
          errorBox.textContent = msg;
          errorBox.classList.remove("hidden");
        }
        return;
      }

      let visits = [];
      try {
        const visitsRes = await ApiService.getPatientVisits(pid, 100);
        visits = visitsRes.visits || [];
      } catch (_) {
        visits = [];
      }

      const clin = patient.clinical_data || {};
      const maxEncounter = visits.reduce(
        (maxVal, v) => Math.max(maxVal, Number(v.encounter_id) || 0),
        Number(patient.encounter_id) || 0
      );
      const nextEncounterPreview = maxEncounter > 0 ? maxEncounter + 1 : pid * 10 + 1;

      this.loadedVisitPatient = patient;

      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
      };

      setVal("nv-patient-name", patient.patient_name || "Not Specified");
      setVal("nv-gender", clin.gender || "Unknown");
      setVal("nv-age", clin.age || "Unknown");
      setVal("nv-race", clin.race || "Caucasian");
      setVal("nv-weight", clin.weight || "Not Recorded");
      setVal("nv-next-encounter-id", `#${nextEncounterPreview} (Auto-generated)`);

      const visitsBadge = document.getElementById("nv-existing-visits-badge");
      if (visitsBadge) {
        const count = visits.length || 1;
        const latestEnc = visits[0]?.encounter_id || patient.encounter_id;
        visitsBadge.textContent = `${count} ${count === 1 ? "Visit" : "Visits"} on File (Latest: #${latestEnc})`;
      }

      if (demoPanel) demoPanel.classList.remove("hidden");
      if (encounterStep) encounterStep.classList.remove("hidden");
      if (btnSaveOnly) btnSaveOnly.disabled = false;
      if (btnSavePredict) btnSavePredict.disabled = false;

      CavaLogger.info("SEARCH", `Existing DB patient ${CavaLogger.maskId(pid)} loaded for new visit`);
      UI.toast(
        "Patient Loaded",
        `Loaded Patient #${pid}${patient.patient_name ? ` (${patient.patient_name})` : ""}. Ready to record Encounter #${nextEncounterPreview}.`,
        "success"
      );
    } catch (err) {
      CavaLogger.warn("SEARCH", `Existing patient lookup failed for ${CavaLogger.maskId(pid)}`);
      this.resetAddVisitStep2();
      if (errorBox) {
        errorBox.textContent =
          err.status === 404
            ? `Patient ID #${pid} does not exist in TiDB Cloud. Please register the patient first.`
            : err.message || "Failed to retrieve patient record from database.";
        errorBox.classList.remove("hidden");
      }
      UI.toast("Load Patient Failed", err.message || "Could not load patient.", "error");
    } finally {
      if (loadBtn) {
        loadBtn.disabled = false;
        loadBtn.textContent = "Load Patient";
      }
    }
  },

  async handleSaveNewVisit(event, predictImmediately = false) {
    if (event) event.preventDefault();

    const errorBox = document.getElementById("add-visit-error");
    const btnSaveOnly = document.getElementById("btn-save-visit-only");
    const btnSavePredict = document.getElementById("btn-save-visit-and-predict");

    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }

    const rawPid = document.getElementById("nv-patient-id")?.value.trim();
    const pid = parseInt(rawPid || "", 10);

    if (
      !this.loadedVisitPatient ||
      isNaN(pid) ||
      Number(this.loadedVisitPatient.patient_id) !== pid
    ) {
      CavaLogger.warn("VALIDATION", "New visit submission failed: existing patient not loaded");
      if (errorBox) {
        errorBox.textContent = "Please enter an existing Patient ID and click 'Load Patient' first.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    const stayVal = parseInt(document.getElementById("nv-time-in-hospital")?.value, 10);
    if (isNaN(stayVal) || stayVal < 1 || stayVal > 14) {
      CavaLogger.warn("VALIDATION", "New visit submission failed: Length of Stay must be 1–14 days");
      if (errorBox) {
        errorBox.textContent = "Length of Stay must be between 1 and 14 days.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    CavaLogger.log("VALIDATION", `New visit form validated for Patient ${CavaLogger.maskId(pid)}`);

    const loadedClin = this.loadedVisitPatient.clinical_data || {};
    const extraMedOverrides = {};
    document.querySelectorAll("#add-visit-modal .nv-extra-med").forEach((sel) => {
      const medName = sel.dataset.med;
      if (medName && sel.value) {
        extraMedOverrides[medName] = sel.value;
      }
    });

    const payload = {
      patient_id: pid,
      encounter_id: null,
      patient_name: this.loadedVisitPatient.patient_name || null,
      gender: loadedClin.gender || "Female",
      age: loadedClin.age || "[50-60)",
      race: loadedClin.race || "Caucasian",
      weight: loadedClin.weight || "?",
      time_in_hospital: stayVal,
      admission_type_id: document.getElementById("nv-admission-type")?.value || "1",
      discharge_disposition_id: document.getElementById("nv-discharge-disp")?.value || "1",
      admission_source_id: document.getElementById("nv-admission-source")?.value || "7",
      medical_specialty: document.getElementById("nv-medical-specialty")?.value || "InternalMedicine",
      payer_code: document.getElementById("nv-payer-code")?.value.trim() || "?",
      number_inpatient: parseInt(document.getElementById("nv-inpatient")?.value || "0", 10),
      number_emergency: parseInt(document.getElementById("nv-emergency")?.value || "0", 10),
      number_outpatient: parseInt(document.getElementById("nv-outpatient")?.value || "0", 10),
      number_diagnoses: parseInt(document.getElementById("nv-num-diagnoses")?.value || "6", 10),
      num_lab_procedures: parseInt(document.getElementById("nv-num-labs")?.value || "42", 10),
      num_procedures: parseInt(document.getElementById("nv-num-procedures")?.value || "1", 10),
      num_medications: parseInt(document.getElementById("nv-num-meds")?.value || "14", 10),
      diag_1: document.getElementById("nv-diag-1")?.value.trim() || "250",
      diag_2: document.getElementById("nv-diag-2")?.value.trim() || "?",
      diag_3: document.getElementById("nv-diag-3")?.value.trim() || "?",
      max_glu_serum: document.getElementById("nv-max-glu")?.value || "None",
      A1Cresult: document.getElementById("nv-a1c")?.value || "None",
      diabetesMed: document.getElementById("nv-diabetes-med")?.value || "Yes",
      change: document.getElementById("nv-change")?.value || "No",
      insulin: document.getElementById("nv-insulin")?.value || "No",
      metformin: document.getElementById("nv-metformin")?.value || "No",
      glipizide: document.getElementById("nv-glipizide")?.value || "No",
      glyburide: document.getElementById("nv-glyburide")?.value || "No",
      glimepiride: document.getElementById("nv-glimepiride")?.value || "No",
      pioglitazone: document.getElementById("nv-pioglitazone")?.value || "No",
      rosiglitazone: document.getElementById("nv-rosiglitazone")?.value || "No",
      medications: extraMedOverrides
    };

    if (btnSaveOnly) btnSaveOnly.disabled = true;
    if (btnSavePredict) btnSavePredict.disabled = true;

    try {
      const res = await ApiService.createPatientVisit(pid, payload);
      const savedVisit = res.visit || {};
      const savedPid = savedVisit.patient_id || pid;
      const savedEncId = savedVisit.encounter_id;

      CavaLogger.info("DB", `New visit saved for Patient ${CavaLogger.maskId(savedPid)}`);
      UI.toast(
        "New Visit Saved",
        `Patient #${savedPid} — Encounter #${savedEncId} created in TiDB Cloud.`,
        "success",
        5500
      );

      document.getElementById("add-visit-form")?.reset();
      this.resetAddVisitStep2();
      this.closeAddVisitModal();
      await this.refreshSavedPatients(false);

      if (predictImmediately && savedPid && savedEncId) {
        await this.loadPatient(savedPid, savedEncId);
      } else if (savedPid && savedEncId) {
        await this.viewPatientEncounter(savedPid, savedEncId, true, "prediction");
      }
    } catch (err) {
      if (!err._apiLogged) {
        CavaLogger.error("DB", `Failed to save new visit for Patient ${CavaLogger.maskId(pid)}: ${err.message}`);
      }
      if (errorBox) {
        errorBox.textContent = err.message || "Failed to save new visit in database.";
        errorBox.classList.remove("hidden");
      }
      UI.toast("Save Visit Failed", err.message || "Error saving new visit.", "error");
    } finally {
      if (btnSaveOnly) btnSaveOnly.disabled = !this.loadedVisitPatient;
      if (btnSavePredict) btnSavePredict.disabled = !this.loadedVisitPatient;
    }
  },

  async handleSaveNewPatient(event, predictImmediately = true) {
    if (event) event.preventDefault();

    const errorBox = document.getElementById("add-patient-error");
    const btnSaveOnly = document.getElementById("btn-save-patient-only");
    const btnSavePredict = document.getElementById("btn-save-and-predict");

    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }

    const rawId = document.getElementById("np-patient-id")?.value.trim();
    const rawName = document.getElementById("np-patient-name")?.value.trim();
    const stayVal = parseInt(document.getElementById("np-time-in-hospital")?.value, 10);

    if (isNaN(stayVal) || stayVal < 1 || stayVal > 14) {
      CavaLogger.warn("VALIDATION", "New patient submission failed: Length of Stay must be 1–14 days");
      if (errorBox) {
        errorBox.textContent = "Length of Stay must be between 1 and 14 days.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    CavaLogger.log("VALIDATION", "New patient form validated");

    const payload = {
      patient_id: rawId ? parseInt(rawId, 10) : null,
      patient_name: rawName || null,
      gender: document.getElementById("np-gender")?.value || "Female",
      age: document.getElementById("np-age")?.value || "[50-60)",
      race: document.getElementById("np-race")?.value || "Caucasian",
      weight: document.getElementById("np-weight")?.value || "?",
      time_in_hospital: stayVal,
      admission_type_id: document.getElementById("np-admission-type")?.value || "1",
      discharge_disposition_id: document.getElementById("np-discharge-disp")?.value || "1",
      admission_source_id: document.getElementById("np-admission-source")?.value || "7",
      medical_specialty: document.getElementById("np-medical-specialty")?.value || "InternalMedicine",
      payer_code: document.getElementById("np-payer-code")?.value.trim() || "?",
      number_inpatient: parseInt(document.getElementById("np-inpatient")?.value || "0", 10),
      number_emergency: parseInt(document.getElementById("np-emergency")?.value || "0", 10),
      number_outpatient: parseInt(document.getElementById("np-outpatient")?.value || "0", 10),
      number_diagnoses: parseInt(document.getElementById("np-num-diagnoses")?.value || "6", 10),
      num_lab_procedures: parseInt(document.getElementById("np-num-labs")?.value || "42", 10),
      num_procedures: parseInt(document.getElementById("np-num-procedures")?.value || "1", 10),
      num_medications: parseInt(document.getElementById("np-num-meds")?.value || "14", 10),
      diag_1: document.getElementById("np-diag-1")?.value.trim() || "250",
      diag_2: document.getElementById("np-diag-2")?.value.trim() || "?",
      diag_3: document.getElementById("np-diag-3")?.value.trim() || "?",
      max_glu_serum: document.getElementById("np-max-glu")?.value || "None",
      A1Cresult: document.getElementById("np-a1c")?.value || "None",
      diabetesMed: document.getElementById("np-diabetes-med")?.value || "Yes",
      change: document.getElementById("np-change")?.value || "No",
      insulin: document.getElementById("np-insulin")?.value || "No",
      metformin: document.getElementById("np-metformin")?.value || "No",
      glipizide: document.getElementById("np-glipizide")?.value || "No",
      glyburide: document.getElementById("np-glyburide")?.value || "No",
      glimepiride: document.getElementById("np-glimepiride")?.value || "No",
      pioglitazone: document.getElementById("np-pioglitazone")?.value || "No",
      rosiglitazone: document.getElementById("np-rosiglitazone")?.value || "No"
    };

    if (btnSaveOnly) btnSaveOnly.disabled = true;
    if (btnSavePredict) btnSavePredict.disabled = true;

    try {
      const res = await ApiService.createPatient(payload);
      const savedPid = res.patient?.patient_id;

      CavaLogger.info("DB", `New patient registered (${CavaLogger.maskId(savedPid)})`);
      UI.toast(
        "Patient Saved to Database",
        `Patient #${savedPid} is now saved in TiDB Cloud and accessible across devices.`,
        "success"
      );

      document.getElementById("add-patient-form")?.reset();
      this.closeAddPatientModal();
      await this.refreshSavedPatients(false);

      if (predictImmediately && savedPid) {
        await this.loadPatient(savedPid);
      }
    } catch (err) {
      if (!err._apiLogged) {
        CavaLogger.error("DB", `Failed to register patient: ${err.message}`);
      }
      if (errorBox) {
        errorBox.textContent = err.message || "Failed to save patient in database.";
        errorBox.classList.remove("hidden");
      }
      UI.toast("Save Patient Failed", err.message || "Error saving patient.", "error");
    } finally {
      if (btnSaveOnly) btnSaveOnly.disabled = false;
      if (btnSavePredict) btnSavePredict.disabled = false;
    }
  },

  renderPredictionResult(predData) {
    const container = document.getElementById("patient-prediction-card");
    if (!container) return;

    const prob = predData.readmission_prediction.readmission_probability;
    const threshold = predData.readmission_prediction.threshold;
    const risk = predData.readmission_prediction.risk;
    const isHigh = risk.toLowerCase() === "high";
    const info = predData.patient_information;
    const explanation = predData.risk_explanation || {};
    const topFactorCol = explanation.top_factor_column || "-";
    const factors = Array.isArray(explanation.factors) ? explanation.factors : [];

    const explanationHtml = isHigh && factors.length > 0
      ? `
        <div class="risk-explanation-box" id="high-risk-explanation-box">
          <div class="risk-explanation-header">
            <h4 class="risk-explanation-title">Why is this patient at high risk?</h4>
            <span class="badge badge-high-subtle">Top ${factors.length} Patient-Specific Factor${factors.length > 1 ? "s" : ""}</span>
          </div>
          <ol class="risk-explanation-list">
            ${factors.map(f => {
              const dirClass = f.direction === "decreases" ? "decreases" : "increases";
              const dirLabel = f.direction_text || (f.direction === "decreases" ? "Decreased risk contribution" : "Increased risk contribution");
              return `
                <li class="risk-explanation-item">
                  <span class="risk-factor-desc">${UI.escapeHtml(f.label)}</span>
                  &mdash;
                  <span class="risk-factor-dir ${dirClass}">${UI.escapeHtml(dirLabel)}.</span>
                </li>
              `;
            }).join("")}
          </ol>
          <p class="risk-explanation-note">
            These factors indicate model-based associations and do not establish medical causation.
          </p>
        </div>
      `
      : "";

    container.innerHTML = `
      <div class="card mb-6 prediction-result-card ${isHigh ? 'risk-card-high' : 'risk-card-low'}">
        <div class="card-header">
          <div class="flex items-center gap-2">
            <span class="prediction-status-icon ${isHigh ? 'text-danger' : 'text-teal'}">
              ${isHigh 
                ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>' 
                : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>'}
            </span>
            <div>
              <h3 class="card-title">Readmission Risk Assessment &bull; Patient #${predData.patient_id}${predData.patient_name ? ` (${UI.escapeHtml(predData.patient_name)})` : ''}</h3>
              <div class="text-xs text-muted">
                Evaluated Inpatient Encounter #${info.encounter_id}
                ${predData.patient_source === "database" ? ' &bull; <span class="text-teal font-semibold">Saved Database Record</span>' : ''}
              </div>
            </div>
          </div>
          <span class="badge ${isHigh ? 'badge-high-subtle' : 'badge-low-subtle'}">
            <span class="status-dot-indicator ${isHigh ? 'dot-high' : 'dot-low'}"></span>
            ${isHigh ? 'High Risk Assessment' : 'Low Risk Assessment'}
          </span>
        </div>
        <div class="card-body">
          <div class="prediction-summary-grid">
            <div class="prediction-gauge-box" id="doctor-risk-gauge"></div>
            <div class="prediction-details-box">
              <div class="risk-stat-row">
                <span class="risk-stat-label">30-Day Readmission Probability:</span>
                <span class="risk-stat-value font-bold">${Math.round(prob * 100)}% (${prob.toFixed(2)})</span>
              </div>
              <div class="risk-stat-row">
                <span class="risk-stat-label">Decision Threshold:</span>
                <span class="risk-stat-value">${threshold.toFixed(2)} (46% Clinical Cutoff)</span>
              </div>
              <div class="risk-stat-row">
                <span class="risk-stat-label">Clinical Risk Classification:</span>
                <span class="risk-stat-value ${isHigh ? 'text-danger' : 'text-teal'} font-bold">
                  ${risk} Risk (${prob >= threshold ? 'Exceeds threshold \u2265 0.46' : 'Below threshold < 0.46'})
                </span>
              </div>
              <div class="risk-stat-row">
                <span class="risk-stat-label">Primary Contributing Factor:</span>
                <span class="risk-stat-value"><code class="top-factor-col">${UI.escapeHtml(topFactorCol)}</code></span>
              </div>
            </div>
          </div>
          ${explanationHtml}
          <div class="alert ${isHigh ? 'alert-danger' : 'alert-success'} mt-4">
            <div class="flex items-start gap-2">
              <span class="alert-icon-inline mt-0.5">
                ${isHigh 
                  ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>' 
                  : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>'}
              </span>
              <div>
                <strong>Clinical Decision Guidance:</strong>
                <p class="text-xs mt-1">
                  ${isHigh
                    ? 'Patient is categorized as High Risk for 30-day hospital readmission. Recommend scheduling early post-discharge physician follow-up within 7 days, conducting discharge medication reconciliation, and providing structured diabetic self-management education.'
                    : 'Patient is categorized as Low Risk for 30-day hospital readmission. Standard outpatient follow-up instructions and routine primary care check-ups recommended.'}
                </p>
              </div>
            </div>
          </div>

          <!-- ================================================================
               PATIENT FOLLOW-UP RECOMMENDATIONS (Doctor Action Section)
               ================================================================ -->
          <div class="patient-recommendations-section mt-5 pt-4 border-t border-slate-200">
            <div class="recommendations-header flex items-center justify-between mb-3">
              <div class="flex items-center gap-2">
                <span class="rec-header-icon text-teal">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                    <polyline points="14 2 14 8 20 8"/>
                    <line x1="16" y1="13" x2="8" y2="13"/>
                    <line x1="16" y1="17" x2="8" y2="17"/>
                    <polyline points="10 9 9 9 8 9"/>
                  </svg>
                </span>
                <h4 class="rec-section-title font-bold text-navy text-base">Patient Follow-up Recommendations</h4>
              </div>
              <span class="badge badge-teal">Clinical Protocol</span>
            </div>

            <!-- Recommendation Form -->
            <form id="doctor-recommendation-form" class="recommendations-form" onsubmit="CavaApp.handleSendRecommendation(event, ${predData.patient_id})">
              <!-- Primary Recommendation (Required Dropdown) -->
              <div class="form-group mb-3">
                <label for="rec-primary-select" class="form-label font-medium text-sm flex items-center justify-between mb-1">
                  <span>Primary Recommendation <span class="text-danger">*</span></span>
                  <span class="text-xs text-muted font-normal">Required</span>
                </label>
                <select id="rec-primary-select" class="form-control rec-select-input" required onchange="CavaApp.handlePrimaryRecChange(this)">
                  <option value="" disabled selected>-- Select a primary recommendation --</option>
                  <option value="Schedule physician follow-up within 7 days.">Schedule physician follow-up within 7 days.</option>
                  <option value="Conduct discharge medication reconciliation.">Conduct discharge medication reconciliation.</option>
                  <option value="Provide diabetic self-management education.">Provide diabetic self-management education.</option>
                  <option value="Monitor blood glucose regularly.">Monitor blood glucose regularly.</option>
                  <option value="Arrange a post-discharge clinical assessment.">Arrange a post-discharge clinical assessment.</option>
                  <option value="Review medication adherence.">Review medication adherence.</option>
                  <option value="Other (specify)">Other (specify)...</option>
                </select>
                <!-- Custom text input displayed only if 'Other (specify)' is selected -->
                <div id="rec-other-container" class="hidden mt-2">
                  <input type="text" id="rec-other-input" class="form-control" placeholder="Specify custom primary recommendation..." maxlength="255">
                </div>
              </div>

              <!-- Additional Recommendation (Optional Textarea) -->
              <div class="form-group mb-3">
                <label for="rec-additional-text" class="form-label font-medium text-sm flex items-center justify-between mb-1">
                  <span>Additional Recommendation</span>
                  <span class="text-xs text-muted font-normal">Optional</span>
                </label>
                <textarea id="rec-additional-text" class="form-control rec-textarea-input" rows="3" placeholder="Enter any additional instructions or recommendations for this patient..."></textarea>
              </div>

              <!-- Submit Button & Loading State -->
              <div class="rec-actions-row flex items-center gap-3">
                <button type="submit" id="btn-send-recommendation" class="btn btn-teal font-semibold flex items-center gap-2">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13"/>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"/>
                  </svg>
                  <span>Send Recommendation</span>
                </button>
                <div id="rec-loading-spinner" class="hidden text-sm text-muted flex items-center gap-2">
                  <span class="circular-spinner-small"></span>
                  <span>Sending recommendation to patient file...</span>
                </div>
              </div>
            </form>

            <!-- Success Notification (Dynamically shown) -->
            <div id="rec-success-notification" class="rec-success-notification hidden mt-4"></div>

            <!-- Error Notification Alert (Dynamically shown) -->
            <div id="rec-error-notification" class="alert alert-danger hidden mt-4"></div>

            <!-- Previous Stored Recommendations (History for this patient) -->
            <div id="rec-history-container" class="rec-history-container hidden mt-4 pt-3 border-t border-slate-100">
              <h5 class="text-xs font-semibold text-muted uppercase tracking-wider mb-2">Previous Recommendations on File:</h5>
              <div id="rec-history-list" class="rec-history-list"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    const gaugeBox = document.getElementById("doctor-risk-gauge");
    if (gaugeBox) UI.renderRiskGauge(gaugeBox, prob, threshold, risk);
  },

  handlePrimaryRecChange(selectEl) {
    const otherContainer = document.getElementById("rec-other-container");
    const otherInput = document.getElementById("rec-other-input");
    if (!otherContainer) return;
    if (selectEl.value === "Other (specify)") {
      otherContainer.classList.remove("hidden");
      if (otherInput) otherInput.focus();
    } else {
      otherContainer.classList.add("hidden");
      if (otherInput) otherInput.value = "";
    }
  },

  async handleSendRecommendation(event, patientId) {
    if (event) event.preventDefault();

    const selectEl = document.getElementById("rec-primary-select");
    const otherInput = document.getElementById("rec-other-input");
    const additionalTextEl = document.getElementById("rec-additional-text");
    const btnSend = document.getElementById("btn-send-recommendation");
    const spinner = document.getElementById("rec-loading-spinner");
    const successBox = document.getElementById("rec-success-notification");
    const errorBox = document.getElementById("rec-error-notification");

    // Hide any previous notifications
    if (successBox) {
      successBox.classList.add("hidden");
      successBox.innerHTML = "";
    }
    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.innerHTML = "";
    }

    // Dynamic Patient ID verification
    const activePid = patientId || this.activePatientData?.patient_id;
    if (!activePid) {
      CavaLogger.warn("VALIDATION", "Recommendation submission failed: no active patient selected");
      if (errorBox) {
        errorBox.textContent = "Error: No active patient evaluated. Please search and evaluate a patient first.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    const maskedPid = CavaLogger.maskId(activePid);

    // Validation 1: Primary recommendation
    let primaryRec = selectEl ? selectEl.value : "";
    if (!primaryRec || primaryRec.trim() === "") {
      CavaLogger.warn("VALIDATION", `Recommendation submission failed for Patient ${maskedPid}: primary selection missing`);
      if (errorBox) {
        errorBox.textContent = "Please select a primary recommendation from the dropdown.";
        errorBox.classList.remove("hidden");
      }
      if (selectEl) selectEl.focus();
      return;
    }

    // Handle "Other (specify)"
    if (primaryRec === "Other (specify)") {
      const customVal = otherInput ? otherInput.value.trim() : "";
      if (!customVal) {
        CavaLogger.warn("VALIDATION", `Recommendation submission failed for Patient ${maskedPid}: custom recommendation empty`);
        if (errorBox) {
          errorBox.textContent = "Please specify the custom primary recommendation.";
          errorBox.classList.remove("hidden");
        }
        if (otherInput) otherInput.focus();
        return;
      }
      primaryRec = customVal;
    }

    const additionalRec = additionalTextEl ? additionalTextEl.value.trim() : "";
    CavaLogger.log("VALIDATION", `Recommendation form validated for Patient ${maskedPid}`);
    CavaLogger.log("RECOMMENDATION", `Submission initiated for Patient ${maskedPid}`);

    // Show loading state
    if (btnSend) btnSend.disabled = true;
    if (spinner) spinner.classList.remove("hidden");

    try {
      const result = await ApiService.saveRecommendation(activePid, primaryRec, additionalRec);
      const saved = result.recommendation;
      CavaLogger.info("RECOMMENDATION", `Recommendation saved for Patient ${maskedPid} (status=${saved?.status || "Sent"})`);
      CavaLogger.log("DB", `Recommendation record persisted for Patient ${maskedPid}`);

      if (successBox) {
        successBox.innerHTML = `
          <div class="rec-success-card">
            <div class="rec-success-banner">
              <div class="flex items-center gap-2">
                <span class="rec-success-check-icon">✓</span>
                <strong class="rec-success-heading">Recommendation sent successfully!</strong>
              </div>
              <span class="badge badge-teal">Sent Successfully</span>
            </div>
            <p class="rec-success-note text-xs text-muted mt-1">
              Recommendation sent and recorded for Patient #${activePid} (Inpatient Care Registry).
            </p>
            <div class="rec-card-details mt-3">
              <div class="rec-detail-row">
                <span class="rec-detail-label">Patient ID:</span>
                <span class="rec-detail-value font-bold text-navy">#${activePid}</span>
              </div>
              <div class="rec-detail-section mt-2">
                <span class="rec-detail-label">Primary Recommendation:</span>
                <div class="rec-detail-box">${UI.escapeHtml(saved.primary_recommendation)}</div>
              </div>
              <div class="rec-detail-section mt-2">
                <span class="rec-detail-label">Additional Recommendation:</span>
                <div class="rec-detail-box ${saved.additional_recommendation ? '' : 'text-muted italic'}">${saved.additional_recommendation ? UI.escapeHtml(saved.additional_recommendation) : 'None provided'}</div>
              </div>
              <div class="rec-detail-meta mt-3 pt-2 border-t border-emerald-100 flex items-center justify-between text-xs text-muted">
                <span><strong>Sent at:</strong> ${UI.escapeHtml(saved.sent_at_ist)}</span>
                <span><strong>Status:</strong> ${UI.escapeHtml(saved.status || 'Sent')}</span>
              </div>
            </div>
          </div>
        `;
        successBox.classList.remove("hidden");
        successBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }

      UI.toast("Recommendation Sent", `Recommendation sent successfully to Patient #${activePid}`, "success");

      // Reset form controls
      if (selectEl) selectEl.selectedIndex = 0;
      if (otherInput) {
        otherInput.value = "";
        const otherContainer = document.getElementById("rec-other-container");
        if (otherContainer) otherContainer.classList.add("hidden");
      }
      if (additionalTextEl) additionalTextEl.value = "";

      // Refresh history for this patient
      this.loadPatientRecommendations(activePid);
    } catch (err) {
      if (!err._apiLogged) {
        CavaLogger.error("RECOMMENDATION", `Recommendation submission failed for Patient ${maskedPid}: ${err.message}`);
      }
      if (errorBox) {
        errorBox.textContent = `Error saving recommendation: ${err.message || 'Database write error'}`;
        errorBox.classList.remove("hidden");
      }
      UI.toast("Save Failed", err.message || "Failed to record recommendation", "error");
    } finally {
      if (btnSend) btnSend.disabled = false;
      if (spinner) spinner.classList.add("hidden");
    }
  },

  async loadPatientRecommendations(patientId) {
    const historyContainer = document.getElementById("rec-history-container");
    const historyList = document.getElementById("rec-history-list");
    if (!historyContainer || !historyList) return;

    try {
      const data = await ApiService.getRecommendations(patientId);
      const recs = data.recommendations || [];
      CavaLogger.log("DB", `Prior recommendations retrieved: ${recs.length} record(s) for Patient ${CavaLogger.maskId(patientId)}`);
      if (recs.length === 0) {
        historyContainer.classList.add("hidden");
        historyList.innerHTML = "";
        return;
      }

      historyContainer.classList.remove("hidden");
      historyList.innerHTML = recs.map(r => `
        <div class="rec-history-item mb-2 p-2.5 rounded bg-slate-50 border border-slate-200 text-xs">
          <div class="flex items-center justify-between mb-1">
            <span class="font-bold text-navy">${UI.escapeHtml(r.primary_recommendation)}</span>
            <span class="text-muted text-2xs">${UI.escapeHtml(r.sent_at_ist)}</span>
          </div>
          ${r.additional_recommendation ? `<div class="text-secondary mt-1">${UI.escapeHtml(r.additional_recommendation)}</div>` : ''}
        </div>
      `).join("");
    } catch (err) {
      CavaLogger.warn("DB", `Could not load previous recommendations for Patient ${CavaLogger.maskId(patientId)}: ${err.message}`);
    }
  },

  renderPatientDossier(predData) {
    const info = predData.patient_information || {};
    const clin = predData.clinical_data || {};

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val !== null && val !== undefined && val !== "" ? val : "Not Recorded";
    };

    // Patient Information
    setText("doc-patient-id", `#${predData.patient_id}`);
    setText("doc-encounter-id", `#${info.encounter_id}`);
    setText("doc-gender", info.gender);
    setText("doc-age", info.age);
    setText("doc-race", info.race);
    setText("doc-weight", clin.weight || "Not Recorded");

    // Admission Details
    setText("doc-admission-type", clin.admission_type_id ? `Type ID: ${clin.admission_type_id}` : "Not Recorded");
    setText("doc-admission-source", clin.admission_source_id ? `Source ID: ${clin.admission_source_id}` : "Not Recorded");
    setText("doc-discharge-disp", clin.discharge_disposition_id ? `Disposition ID: ${clin.discharge_disposition_id}` : "Not Recorded");
    setText("doc-time-hospital", `${info.time_in_hospital} Day(s)`);
    setText("doc-payer-code", clin.payer_code || "Self-Pay / Not Recorded");
    setText("doc-medical-specialty", clin.medical_specialty || "General Inpatient");

    // Medical Details
    setText("doc-diag-1", clin.diag_1 ? `ICD-9: ${clin.diag_1}` : "Not Recorded");
    setText("doc-diag-2", clin.diag_2 ? `ICD-9: ${clin.diag_2}` : "Not Recorded");
    setText("doc-num-diagnoses", `${clin.number_diagnoses || 0} Diagnoses`);
    setText("doc-num-labs", `${clin.num_lab_procedures || 0} Procedures`);
    setText("doc-num-procedures", `${clin.num_procedures || 0} Non-Lab`);
    setText("doc-num-meds", `${clin.num_medications || 0} Distinct Meds`);
  },

  /* --------------------------------------------------------------------------
     C. TAB 2: AI MODEL SIMULATOR & SCENARIOS
     -------------------------------------------------------------------------- */
  applyScenario(type) {
    const sStay = document.getElementById("slider-stay");
    const sInpatient = document.getElementById("slider-inpatient");
    const sMeds = document.getElementById("slider-meds");
    const sDiag = document.getElementById("slider-diag");
    const badge = document.getElementById("sim-scenario-badge");

    if (type === "severe") {
      if (sStay) sStay.value = 7;
      if (sInpatient) sInpatient.value = 3;
      if (sMeds) sMeds.value = 21;
      if (sDiag) sDiag.value = 9;
      if (badge) badge.textContent = "Scenario: High Risk (#85504905)";
    } else if (type === "moderate") {
      if (sStay) sStay.value = 3;
      if (sInpatient) sInpatient.value = 1;
      if (sMeds) sMeds.value = 14;
      if (sDiag) sDiag.value = 6;
      if (badge) badge.textContent = "Scenario: Borderline (#55629189)";
    } else if (type === "optimal") {
      if (sStay) sStay.value = 1;
      if (sInpatient) sInpatient.value = 0;
      if (sMeds) sMeds.value = 7;
      if (sDiag) sDiag.value = 3;
      if (badge) badge.textContent = "Scenario: Low Risk (#8222157)";
    }

    CavaLogger.log("SIMULATOR", `Scenario selected: ${type}`);
    this.updateSimulator("scenario");
  },

  resetSimulator() {
    const sStay = document.getElementById("slider-stay");
    const sInpatient = document.getElementById("slider-inpatient");
    const sMeds = document.getElementById("slider-meds");
    const sDiag = document.getElementById("slider-diag");
    const badge = document.getElementById("sim-scenario-badge");

    if (sStay) sStay.value = 4;
    if (sInpatient) sInpatient.value = 1;
    if (sMeds) sMeds.value = 15;
    if (sDiag) sDiag.value = 6;
    if (badge) badge.textContent = "Active Case: Standard";

    CavaLogger.log("SIMULATOR", "Simulator reset to default parameters");
    this.updateSimulator("reset");
  },

  updateSimulator(source = "slider") {
    const stay = parseInt(document.getElementById("slider-stay")?.value || 4, 10);
    const inpatient = parseInt(document.getElementById("slider-inpatient")?.value || 1, 10);
    const meds = parseInt(document.getElementById("slider-meds")?.value || 15, 10);
    const diag = parseInt(document.getElementById("slider-diag")?.value || 6, 10);

    const inputsValid =
      stay >= 1 && stay <= 14 &&
      inpatient >= 0 && inpatient <= 8 &&
      meds >= 1 && meds <= 60 &&
      diag >= 1 && diag <= 16;

    // Update labels
    const setText = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setText("val-stay", `${stay} ${stay === 1 ? 'Day' : 'Days'}`);
    setText("val-inpatient", `${inpatient} ${inpatient === 1 ? 'Admission' : 'Admissions'}`);
    setText("val-meds", `${meds} Medications`);
    setText("val-diag", `${diag} Diagnoses`);

    // Calibrated simulation aligned with the Random Forest clinical drivers
    // Inpatient (16.17% importance), Stay, Meds (3.65%), Diag (4.47%)
    let baseRisk = 18.0;
    baseRisk += inpatient * 11.5;   // Strongest utilization driver
    baseRisk += (stay - 1) * 2.8;   // Length of stay effect
    baseRisk += (meds - 5) * 0.45;  // Medication burden
    baseRisk += (diag - 3) * 1.4;   // Diagnostic complexity

    // Clamp risk between 8% and 92%
    const computedScore = Math.min(92.0, Math.max(8.0, baseRisk));
    const scoreVal = round(computedScore, 1);
    const isHigh = scoreVal >= 46.0;
    const riskCategory = isHigh ? "HIGH" : "LOW";

    // Update UI elements
    const scoreDisplay = document.getElementById("sim-score-display");
    if (scoreDisplay) scoreDisplay.innerHTML = `${scoreVal}<span class="text-sm text-muted"> / 100</span>`;

    const meterBar = document.getElementById("sim-meter-bar");
    if (meterBar) meterBar.style.width = `${scoreVal}%`;

    const statusBadge = document.getElementById("sim-status-badge");
    if (statusBadge) {
      statusBadge.className = `badge ${isHigh ? 'badge-danger' : 'badge-success'} text-sm font-bold`;
      statusBadge.textContent = isHigh ? "HIGH RISK" : "LOW RISK";
    }

    const priorityText = document.getElementById("sim-priority-text");
    const guidanceText = document.getElementById("sim-guidance-text");
    const guidanceBox = document.getElementById("sim-guidance-box");

    if (isHigh) {
      if (guidanceBox) guidanceBox.className = "alert alert-danger mt-4";
      if (priorityText) priorityText.textContent = "Priority: High (Post-Discharge Follow-up within 7 Days)";
      if (guidanceText) {
        guidanceText.textContent = `Simulated risk score (${scoreVal}%) exceeds the 0.46 decision threshold. Increased prior admissions (${inpatient}) and extended stay (${stay}d) drive clinical readmission risk. Recommend early follow-up call within 72 hours.`;
      }
    } else {
      if (guidanceBox) guidanceBox.className = "alert alert-info mt-4";
      if (priorityText) priorityText.textContent = "Priority: Standard (Routine Outpatient Review)";
      if (guidanceText) {
        guidanceText.textContent = `Simulated risk score (${scoreVal}%) is within the safe range below the 0.46 decision threshold. Standard outpatient discharge instructions and routine diabetic care recommended.`;
      }
    }

    if (source !== "init") {
      const logSimulation = () => {
        if (inputsValid) {
          CavaLogger.log("SIMULATOR", `Inputs validated (stay=${stay}d, inpatient=${inpatient}, meds=${meds}, diag=${diag})`);
        } else {
          CavaLogger.warn("VALIDATION", "Simulator inputs outside expected range; clamped to bounds");
        }
        CavaLogger.info("SIMULATOR", `Simulation result: ${scoreVal}% | Risk Category: ${riskCategory} (Threshold: 46%)`);
      };

      if (source === "slider") {
        CavaLogger.debounce("simulator-slider", logSimulation, 220);
      } else {
        logSimulation();
      }
    }
  },

  /* --------------------------------------------------------------------------
     D. TAB 3: SQL DATABASE AUDIT TRAIL LOGIC (Modern Clinical Dashboard)
     -------------------------------------------------------------------------- */
  filteredAuditRecords: [],
  auditPage: 1,
  auditPageSize: 8,

  /**
   * Formats any UTC timestamp string into formatted Indian Standard Time (IST).
   * Example: '27 Nov 2026, 10:27:21 AM IST'
   */
  formatTimestampIST(rawTs, backendIst) {
    if (backendIst && typeof backendIst === "string" && backendIst.includes("IST")) {
      return backendIst;
    }
    if (!rawTs) return "-";
    try {
      let iso = String(rawTs).trim();
      if (!iso.includes("T")) iso = iso.replace(" ", "T");
      if (!iso.endsWith("Z") && !iso.includes("+")) iso += "Z";
      const d = new Date(iso);
      if (isNaN(d.getTime())) return String(rawTs);

      const parts = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
      }).format(d);

      return `${parts} IST`;
    } catch (e) {
      return String(rawTs);
    }
  },

  async refreshAuditTrail(showToast = true) {
    const spinner = document.getElementById("refresh-spinner");
    if (spinner) spinner.classList.add("spinning");

    const loadStart = performance.now();
    try {
      const res = await ApiService.getAuditTrail();
      if (res && res.status === "success") {
        this.auditRecords = res.records || [];
        this.dashboardSummary = res.dashboard_summary || res.summary || null;
        this.auditSummary = res.audit_summary || res.summary || null;
        this.renderAuditSummary(this.auditSummary, this.dashboardSummary);

        // Update Model Metadata dynamically in specs card & footer
        if (res.model_info) {
          const modelName = res.model_info.model_name || "Random Forest Classifier (Ensemble Pipeline)";
          const specModelEl = document.getElementById("audit-spec-model-name");
          if (specModelEl) specModelEl.textContent = modelName;

          const footerModelEl = document.getElementById("footer-model-name");
          if (footerModelEl) footerModelEl.textContent = `Model: ${modelName}`;
        }

        this.filterAuditTable(false);
        CavaLogger.info("AUDIT", `Audit records loaded: ${this.auditRecords.length} record(s) (${CavaLogger.formatDuration(loadStart)})`);

        if (showToast) {
          UI.toast("Audit Trail Synchronized", `Successfully queried ${this.auditRecords.length} records from TiDB Cloud`, "info");
        }
      } else {
        CavaLogger.warn("AUDIT", "Unexpected /audit-trail response format");
      }
    } catch (err) {
      if (!err._apiLogged) {
        CavaLogger.error("AUDIT", `Audit trail load failed: ${err.message}`);
      }
      CavaLogger.warn("DB", "Audit trail synchronization failed");
      const tbody = document.getElementById("audit-table-body");
      if (tbody) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" class="text-center py-8 text-danger">
              <strong>Database Connection Notice:</strong> ${UI.escapeHtml(err.message)}
            </td>
          </tr>
        `;
      }
    } finally {
      if (spinner) {
        setTimeout(() => spinner.classList.remove("spinning"), 400);
      }
    }
  },

  renderAuditSummary(auditSummary, dashboardSummary = null) {
    const dash = dashboardSummary || this.dashboardSummary || auditSummary || {};
    const audit = auditSummary || this.auditSummary || dash || {};
    this.auditSummary = audit;
    this.dashboardSummary = dash;

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    // 1. Audit Trail Tab Cards (Full evaluation history)
    const auditTotal = Number(audit.total_evaluations ?? audit.total_records ?? 0);
    const auditHigh = Number(audit.high_risk_count || 0);
    const auditLow = Number(audit.low_risk_count || 0);
    const auditAvgRisk = Number(audit.average_risk_percentage || 0);

    setText("audit-total-count", auditTotal);
    setText("audit-high-count", auditHigh);
    setText("audit-low-count", auditLow);
    setText("audit-avg-risk", `${auditAvgRisk.toFixed(1)}%`);
    setText("sidebar-audit-badge", auditTotal);

    // 2. Dashboard KPI Cards (Latest prediction per unique patient)
    const uniquePatients = Number(dash.unique_patients ?? dash.total_records ?? 0);
    const dashHigh = Number(dash.high_risk_count || 0);
    const dashLow = Number(dash.low_risk_count || 0);
    const dashAvgRisk = Number(dash.average_risk_percentage || 0);
    const lowPct = dash.low_risk_percentage !== undefined
      ? Math.round(Number(dash.low_risk_percentage))
      : (uniquePatients > 0 ? Math.round((dashLow / uniquePatients) * 100) : 0);
    const highPct = dash.high_risk_percentage !== undefined
      ? Math.round(Number(dash.high_risk_percentage))
      : (uniquePatients > 0 ? Math.round((dashHigh / uniquePatients) * 100) : 0);

    setText("hero-kpi-total", uniquePatients.toLocaleString());
    setText("hero-kpi-low-count", dashLow.toLocaleString());
    setText("hero-kpi-low-pct", `${lowPct}%`);
    setText("hero-kpi-high-count", dashHigh.toLocaleString());
    setText("hero-kpi-high-pct", `${highPct}%`);
    setText("hero-kpi-avgrisk", `${dashAvgRisk.toFixed(1)}%`);

    this.renderOverviewAnalytics(false);
  },

  renderOverviewAnalytics(userTriggered = true) {
    const donutContainer = document.getElementById("overview-risk-donut");
    const trendContainer = document.getElementById("overview-trend-chart");
    const dash = this.dashboardSummary || {};

    if (userTriggered) {
      const filterVal = document.getElementById("overview-trend-filter")?.value || "10";
      CavaLogger.log("AUDIT", `Overview trend filter applied: ${filterVal}`);
    }

    const total = Number(dash.unique_patients ?? dash.total_records ?? 0);
    const high = Number(dash.high_risk_count ?? 0);
    const low = Number(dash.low_risk_count ?? 0);
    const lowPct = total > 0 ? Math.round((low / total) * 100) : 0;
    const highPct = total > 0 ? Math.round((high / total) * 100) : 0;

    const lowCountEl = document.getElementById("donut-low-count");
    const highCountEl = document.getElementById("donut-high-count");
    if (lowCountEl) lowCountEl.textContent = `${low} patient${low === 1 ? "" : "s"} (${lowPct}%)`;
    if (highCountEl) highCountEl.textContent = `${high} patient${high === 1 ? "" : "s"} (${highPct}%)`;

    if (donutContainer) {
      const rOuter = 54;
      const rInner = 40;
      const cOuter = 2 * Math.PI * rOuter;
      const cInner = 2 * Math.PI * rInner;
      const lowOffset = total > 0 ? cOuter - (low / total) * cOuter : cOuter;
      const highOffset = total > 0 ? cInner - (high / total) * cInner : cInner;

      donutContainer.innerHTML = `
        <div class="circular-gauge" style="width: 142px; height: 142px;">
          <svg viewBox="0 0 142 142" width="142" height="142" aria-label="Cohort risk distribution donut">
            <defs>
              <linearGradient id="auraDonutSky" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#06b6d4"/>
                <stop offset="100%" stop-color="#38bdf8"/>
              </linearGradient>
            </defs>
            <circle cx="71" cy="71" r="${rOuter}" stroke="#e0f2fe" stroke-width="10" fill="none"/>
            <circle cx="71" cy="71" r="${rOuter}" stroke="url(#auraDonutSky)" stroke-width="10" fill="none" stroke-linecap="round"
                    style="stroke-dasharray: ${cOuter}; stroke-dashoffset: ${lowOffset}; transform: rotate(-90deg); transform-origin: 71px 71px; transition: stroke-dashoffset 0.55s ease;"/>
            <circle cx="71" cy="71" r="${rInner}" stroke="#fff1f2" stroke-width="8" fill="none"/>
            <circle cx="71" cy="71" r="${rInner}" stroke="#e11d48" stroke-width="8" fill="none" stroke-linecap="round"
                    style="stroke-dasharray: ${cInner}; stroke-dashoffset: ${highOffset}; transform: rotate(-90deg); transform-origin: 71px 71px; transition: stroke-dashoffset 0.55s ease;"/>
          </svg>
          <div class="gauge-text">
            <div class="gauge-value" style="font-size: 1.45rem; color: #0f2744;">${total}</div>
            <div class="gauge-label">Patients</div>
          </div>
        </div>
      `;
    }

    if (trendContainer) {
      const filterVal = document.getElementById("overview-trend-filter")?.value || "10";
      let sourceRecords = Array.isArray(dash.latest_patient_predictions)
        ? [...dash.latest_patient_predictions]
        : [];
      if (filterVal === "high") {
        sourceRecords = sourceRecords.filter(r => (parseFloat(r.risk_percentage) || 0) >= 46.0).slice(-12);
      } else {
        const limit = parseInt(filterVal, 10) || 10;
        sourceRecords = sourceRecords.slice(-limit);
      }

      if (sourceRecords.length === 0) {
        trendContainer.innerHTML = `
          <div class="aura-trend-empty">
            No risk evaluations recorded yet. Run a patient evaluation below to populate the live risk trend chart.
          </div>
        `;
        return;
      }

      const W = 520;
      const H = 165;
      const padL = 34;
      const padR = 16;
      const padT = 22;
      const padB = 26;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;

      const pts = sourceRecords.map((rec, idx) => {
        const pct = Math.max(0, Math.min(100, parseFloat(rec.risk_percentage) || 0));
        const x = sourceRecords.length === 1
          ? padL + plotW / 2
          : padL + (idx / (sourceRecords.length - 1)) * plotW;
        const y = padT + (1 - pct / 100) * plotH;
        return {
          x,
          y,
          pct,
          pid: rec.patient_id,
          isHigh: pct >= 46
        };
      });

      const linePath = pts.reduce((acc, pt, i, arr) => {
        if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
        const prev = arr[i - 1];
        const cx = ((prev.x + pt.x) / 2).toFixed(1);
        return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      }, "");

      const areaPath = pts.length === 1
        ? `M ${pts[0].x.toFixed(1)} ${padT + plotH} L ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} Z`
        : `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${padT + plotH} L ${pts[0].x.toFixed(1)} ${padT + plotH} Z`;

      const thresholdY = padT + (1 - 0.46) * plotH;
      const latestPt = pts[pts.length - 1];
      const badgeX = Math.max(padL + 38, Math.min(W - padR - 44, latestPt.x));
      const badgeY = Math.max(14, latestPt.y - 18);

      trendContainer.innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" class="aura-trend-svg" role="img" aria-label="Recent readmission risk trend">
          <defs>
            <linearGradient id="auraAreaFill" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.45"/>
              <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02"/>
            </linearGradient>
            <linearGradient id="auraLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#0284c7"/>
              <stop offset="100%" stop-color="#06b6d4"/>
            </linearGradient>
          </defs>

          <!-- Grid lines -->
          ${[0, 50, 100].map(val => {
            const gy = padT + (1 - val / 100) * plotH;
            return `
              <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="#e0f2fe" stroke-width="1"/>
              <text x="${padL - 6}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="#64748b">${val}%</text>
            `;
          }).join("")}

          <!-- 46% Clinical Threshold Line -->
          <line x1="${padL}" y1="${thresholdY.toFixed(1)}" x2="${W - padR}" y2="${thresholdY.toFixed(1)}" stroke="#0891b2" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.65"/>
          <text x="${W - padR}" y="${(thresholdY - 4).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="700" fill="#0891b2">46% Cutoff</text>

          <!-- Area & Smooth Curve -->
          <path d="${areaPath}" fill="url(#auraAreaFill)"/>
          <path d="${linePath}" fill="none" stroke="url(#auraLineGrad)" stroke-width="2.8" stroke-linecap="round"/>

          <!-- Points -->
          ${pts.map((pt, idx) => `
            <g style="cursor:pointer;" onclick="CavaApp.loadPatient(${pt.pid})">
              <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${idx === pts.length - 1 ? 5 : 3.5}"
                      fill="${pt.isHigh ? '#e11d48' : '#0891b2'}" stroke="#ffffff" stroke-width="2">
                <title>Patient #${pt.pid}: ${pt.pct.toFixed(1)}% Risk</title>
              </circle>
              ${(pts.length <= 8 || idx === 0 || idx === pts.length - 1 || idx === Math.floor(pts.length / 2))
                ? `<text x="${pt.x.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="9.5" fill="#64748b">#${String(pt.pid).slice(-4)}</text>`
                : ""}
            </g>
          `).join("")}

          <!-- Latest Callout Pill -->
          <rect x="${(badgeX - 38).toFixed(1)}" y="${(badgeY - 11).toFixed(1)}" width="76" height="20" rx="10" fill="#0f2744"/>
          <text x="${badgeX.toFixed(1)}" y="${(badgeY + 2).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#ffffff">
            ${latestPt.pct.toFixed(1)}% (#${String(latestPt.pid).slice(-4)})
          </text>
        </svg>
      `;
    }
  },

  filterAuditTable(userTriggered = true) {
    const searchVal = document.getElementById("audit-search-input")?.value.trim().toLowerCase() || "";
    const statusVal = document.getElementById("audit-status-filter")?.value || "all";
    const sortVal = document.getElementById("audit-sort-order")?.value || "newest";

    let filtered = [...this.auditRecords];

    // Filter by Patient ID search
    if (searchVal) {
      filtered = filtered.filter(r => String(r.patient_id).includes(searchVal));
    }

    // Filter by Risk Category
    if (statusVal !== "all") {
      filtered = filtered.filter(r => r.risk_status && r.risk_status.toLowerCase() === statusVal.toLowerCase());
    }

    // Apply Sorting
    if (sortVal === "oldest") {
      filtered.sort((a, b) => a.id - b.id);
    } else if (sortVal === "risk-desc") {
      filtered.sort((a, b) => (parseFloat(b.risk_percentage) || 0) - (parseFloat(a.risk_percentage) || 0));
    } else if (sortVal === "risk-asc") {
      filtered.sort((a, b) => (parseFloat(a.risk_percentage) || 0) - (parseFloat(b.risk_percentage) || 0));
    } else {
      // Default: newest first
      filtered.sort((a, b) => b.id - a.id);
    }

    this.filteredAuditRecords = filtered;
    this.auditPage = 1; // Reset to page 1 on filter/sort change
    this.renderAuditTableCurrentPage();

    if (userTriggered) {
      const summary = `status=${statusVal}, sort=${sortVal}, query=${searchVal ? CavaLogger.maskId(searchVal) : "none"}, matches=${filtered.length}/${this.auditRecords.length}`;
      CavaLogger.debounce("audit-filter", () => {
        CavaLogger.log("AUDIT", `Filters applied (${summary})`);
      }, searchVal ? 220 : 0);
    }
  },

  resetAuditFilters() {
    const searchInput = document.getElementById("audit-search-input");
    const statusSelect = document.getElementById("audit-status-filter");
    const sortSelect = document.getElementById("audit-sort-order");

    if (searchInput) searchInput.value = "";
    if (statusSelect) statusSelect.value = "all";
    if (sortSelect) sortSelect.value = "newest";

    this.filterAuditTable(false);
    CavaLogger.info("AUDIT", `Audit filters cleared (showing ${this.filteredAuditRecords.length} records)`);
    UI.toast("Filters Cleared", "Displaying all audit records sorted by newest.", "info");
  },

  renderAuditTableCurrentPage() {
    const tbody = document.getElementById("audit-table-body");
    const countBadge = document.getElementById("audit-table-count");
    if (!tbody) return;

    const totalCount = this.filteredAuditRecords.length;
    if (countBadge) countBadge.textContent = `${totalCount} ${totalCount === 1 ? 'Record' : 'Records'}`;

    if (totalCount === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="text-center py-8 text-muted">
            <div class="empty-state-icon mb-2">
              <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                <polyline points="14 2 14 8 20 8"/>
                <line x1="16" y1="13" x2="8" y2="13"/>
                <line x1="16" y1="17" x2="8" y2="17"/>
              </svg>
            </div>
            <p class="font-bold text-sm">No Matching Audit Records Found</p>
            <p class="text-xs text-muted mt-1">Try clearing your filters or search for another Patient ID.</p>
          </td>
        </tr>
      `;
      this.renderAuditPagination(0, 0, 0);
      return;
    }

    // Pagination calculations
    const startIndex = (this.auditPage - 1) * this.auditPageSize;
    const endIndex = Math.min(startIndex + this.auditPageSize, totalCount);
    const pageRecords = this.filteredAuditRecords.slice(startIndex, endIndex);

    tbody.innerHTML = pageRecords.map(r => {
      const isHigh = r.risk_status && r.risk_status.toLowerCase() === "high";
      const predId = r.prediction_id || `PRED_${String(r.id).padStart(4, '0')}`;
      const pct = parseFloat(r.risk_percentage) || 0;
      const istTime = this.formatTimestampIST(r.searched_at, r.searched_at_ist);

      return `
        <tr>
          <td><strong class="pred-id-mono">${UI.escapeHtml(predId)}</strong></td>
          <td>
            <a href="javascript:void(0)" class="patient-id-link" onclick="CavaApp.loadPatient(${r.patient_id}, ${r.encounter_id || 'null'})" title="Click to evaluate Patient #${r.patient_id}${r.encounter_id ? ` (Encounter #${r.encounter_id})` : ''}">
              #${r.patient_id}
            </a>
            ${r.encounter_id ? `<div class="text-xs text-muted">Enc #${r.encounter_id}</div>` : ''}
          </td>
          <td>
            <div class="flex items-center gap-2">
              <span class="font-bold" style="min-width: 52px;">${pct.toFixed(2)}%</span>
              <div class="audit-risk-bar">
                <div class="audit-risk-fill ${isHigh ? 'fill-danger' : 'fill-teal'}" style="width: ${Math.min(100, pct)}%;"></div>
              </div>
            </div>
          </td>
          <td>
            <span class="badge ${isHigh ? 'badge-high-subtle' : 'badge-low-subtle'}">
              <span class="status-dot-indicator ${isHigh ? 'dot-high' : 'dot-low'}"></span>
              ${isHigh ? 'High Risk' : 'Low Risk'}
            </span>
          </td>
          <td>
            <span class="audit-timestamp-text">${UI.escapeHtml(istTime)}</span>
          </td>
          <td>
            <button class="btn btn-secondary btn-sm" onclick="CavaApp.loadPatient(${r.patient_id}, ${r.encounter_id || 'null'})" title="Inspect full clinical dossier">
              Inspect &rarr;
            </button>
          </td>
        </tr>
      `;
    }).join("");

    this.renderAuditPagination(startIndex + 1, endIndex, totalCount);
  },

  renderAuditPagination(start, end, total) {
    const infoEl = document.getElementById("audit-pagination-info");
    const btnsEl = document.getElementById("audit-pagination-btns");

    if (infoEl) {
      if (total === 0) {
        infoEl.textContent = "No records to display";
      } else {
        infoEl.textContent = `Showing ${start}–${end} of ${total} records`;
      }
    }

    if (!btnsEl) return;
    if (total === 0) {
      btnsEl.innerHTML = "";
      return;
    }

    const totalPages = Math.ceil(total / this.auditPageSize);
    let html = `
      <button type="button" class="pagination-btn" ${this.auditPage <= 1 ? 'disabled' : ''} onclick="CavaApp.goToAuditPage(${this.auditPage - 1})">
        &larr; Prev
      </button>
    `;

    for (let p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || (p >= this.auditPage - 1 && p <= this.auditPage + 1)) {
        html += `
          <button type="button" class="pagination-btn ${p === this.auditPage ? 'active' : ''}" onclick="CavaApp.goToAuditPage(${p})">
            ${p}
          </button>
        `;
      } else if (p === this.auditPage - 2 || p === this.auditPage + 2) {
        html += `<span class="text-xs text-muted">...</span>`;
      }
    }

    html += `
      <button type="button" class="pagination-btn" ${this.auditPage >= totalPages ? 'disabled' : ''} onclick="CavaApp.goToAuditPage(${this.auditPage + 1})">
        Next &rarr;
      </button>
    `;

    btnsEl.innerHTML = html;
  },

  goToAuditPage(page) {
    const totalPages = Math.ceil(this.filteredAuditRecords.length / this.auditPageSize);
    if (page < 1 || page > totalPages) return;
    this.auditPage = page;
    this.renderAuditTableCurrentPage();
  },

  exportAuditCSV() {
    CavaLogger.log("AUDIT", "CSV export initiated");
    if (!this.auditRecords || this.auditRecords.length === 0) {
      CavaLogger.warn("AUDIT", "CSV export skipped: no audit records available");
      UI.toast("Export Notice", "No audit records available in TiDB Cloud database to export.", "warning");
      return;
    }

    try {
      const headers = ["Prediction ID", "Patient ID", "Risk Percentage", "Risk Status", "Timestamp (IST)", "Timestamp (UTC)"];
      const rows = this.auditRecords.map(r => {
        const predId = r.prediction_id || `PRED_${String(r.id).padStart(4, '0')}`;
        const istTime = this.formatTimestampIST(r.searched_at, r.searched_at_ist);
        return [
          predId,
          r.patient_id,
          r.risk_percentage,
          r.risk_status,
          `"${istTime}"`,
          `"${r.searched_at}"`
        ];
      });

      const csvContent = [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `cava_plus_audit_trail_ist_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      CavaLogger.info("AUDIT", `CSV export completed (${this.auditRecords.length} records)`);
      UI.toast("CSV Exported", `Exported ${this.auditRecords.length} audit records formatted in IST.`, "success");
    } catch (err) {
      CavaLogger.error("AUDIT", `CSV export failed: ${err.message}`);
      UI.toast("Export Failed", "Unable to export audit CSV.", "error");
    }
  }
};

window.CavaApp = CavaApp;

function round(num, decimals = 2) {
  const factor = Math.pow(10, decimals);
  return Math.round(num * factor) / factor;
}

/* ------------------------------------------------------------------------------
   6. GLOBAL INITIALIZATION
   ------------------------------------------------------------------------------ */
document.addEventListener("DOMContentLoaded", () => {
  CavaApp.init();
});
