/**
 * ==============================================================================
 * CAVA+ — APPLICATION JAVASCRIPT
 * Pure Vanilla JavaScript (ES6) — No External Frameworks
 *
 * Modules:
 * 1. CONFIG: Automatic API URL detection (Local vs Deployed)
 * 2. DATASET_FIELDS: Metadata for all 50 clinical dataset features
 * 3. ApiService: Native fetch() client for FastAPI (/health, /predict, /audit-trail)
 * 4. UI: Shared visualization, risk gauge, toast, and strict status indicator
 * 5. CavaApp: Master Four-Tab Application Controller (aliased to MediApp)
 * ==============================================================================
 */

/* ------------------------------------------------------------------------------
   1. CONFIGURATION MODULE
   ------------------------------------------------------------------------------ */
const CONFIG = {
  MODEL_THRESHOLD: 0.46,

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
   2. DATASET METADATA (ALL 50 CLINICAL FIELDS FROM diabetic_data.csv)
   ------------------------------------------------------------------------------ */
const DATASET_FIELDS = [
  // 1. Demographics & Identifiers (6)
  { key: "patient_nbr", label: "Patient ID (Number)", category: "demographics", categoryLabel: "Demographics & Identifiers", description: "Unique numerical patient identifier." },
  { key: "encounter_id", label: "Encounter ID", category: "demographics", categoryLabel: "Demographics & Identifiers", description: "Hospital visit encounter identifier." },
  { key: "gender", label: "Gender", category: "demographics", categoryLabel: "Demographics & Identifiers", description: "Biological gender at admission." },
  { key: "age", label: "Age Bracket", category: "demographics", categoryLabel: "Demographics & Identifiers", description: "10-year age band (e.g. [50-60))." },
  { key: "race", label: "Race / Ethnicity", category: "demographics", categoryLabel: "Demographics & Identifiers", description: "Self-reported ethnic background." },
  { key: "weight", label: "Weight", category: "demographics", categoryLabel: "Demographics & Identifiers", description: "Weight in pounds or weight bracket." },

  // 2. Admission & Encounter Details (6)
  { key: "admission_type_id", label: "Admission Type ID", category: "admission", categoryLabel: "Admission & Encounter Details", description: "Clinical admission classification (1=Emergency, 2=Urgent, 3=Elective)." },
  { key: "discharge_disposition_id", label: "Discharge Disposition ID", category: "admission", categoryLabel: "Admission & Encounter Details", description: "Discharge destination (1=Home, 2=Hospital, 3=SNF, 6=Home Health)." },
  { key: "admission_source_id", label: "Admission Source ID", category: "admission", categoryLabel: "Admission & Encounter Details", description: "Referral source (7=Emergency Room, 1=Physician, 2=Clinic)." },
  { key: "time_in_hospital", label: "Length of Stay (Days)", category: "admission", categoryLabel: "Admission & Encounter Details", description: "Hospital duration between admission and discharge (1-14 days)." },
  { key: "payer_code", label: "Payer Code", category: "admission", categoryLabel: "Admission & Encounter Details", description: "Health insurance or coverage code." },
  { key: "medical_specialty", label: "Admitting Medical Specialty", category: "admission", categoryLabel: "Admission & Encounter Details", description: "Specialty of admitting healthcare professional." },

  // 3. Clinical Utilization & History (6)
  { key: "num_lab_procedures", label: "Lab Procedures Count", category: "utilization", categoryLabel: "Clinical Utilization & History", description: "Total number of laboratory tests performed." },
  { key: "num_procedures", label: "Non-Lab Procedures Count", category: "utilization", categoryLabel: "Clinical Utilization & History", description: "Count of non-lab medical procedures during encounter." },
  { key: "num_medications", label: "Total Distinct Medications", category: "utilization", categoryLabel: "Clinical Utilization & History", description: "Number of distinct administered medications." },
  { key: "number_outpatient", label: "Prior Outpatient Visits", category: "utilization", categoryLabel: "Clinical Utilization & History", description: "Outpatient encounters in preceding 12 months." },
  { key: "number_emergency", label: "Prior Emergency Visits", category: "utilization", categoryLabel: "Clinical Utilization & History", description: "Emergency department visits in preceding 12 months." },
  { key: "number_inpatient", label: "Prior Inpatient Admissions", category: "utilization", categoryLabel: "Clinical Utilization & History", description: "Inpatient admissions in preceding 12 months." },

  // 4. Diagnoses & Lab Results (6)
  { key: "diag_1", label: "Primary Diagnosis (ICD-9)", category: "diagnoses", categoryLabel: "Diagnoses & Lab Results", description: "Primary discharge ICD-9 diagnostic code." },
  { key: "diag_2", label: "Secondary Diagnosis (ICD-9)", category: "diagnoses", categoryLabel: "Diagnoses & Lab Results", description: "Secondary ICD-9 diagnostic code." },
  { key: "diag_3", label: "Additional Diagnosis (ICD-9)", category: "diagnoses", categoryLabel: "Diagnoses & Lab Results", description: "Additional ICD-9 diagnostic code." },
  { key: "number_diagnoses", label: "Total Diagnoses Entered", category: "diagnoses", categoryLabel: "Diagnoses & Lab Results", description: "Total number of recorded diagnoses." },
  { key: "max_glu_serum", label: "Max Glucose Serum Result", category: "diagnoses", categoryLabel: "Diagnoses & Lab Results", description: "Serum glucose test result (None, Norm, >200, >300)." },
  { key: "A1Cresult", label: "HbA1c Control Test Result", category: "diagnoses", categoryLabel: "Diagnoses & Lab Results", description: "Glycated hemoglobin 3-month test (None, Norm, >7, >8)." },

  // 5. 23 Diabetic Medications (23)
  ...[
    "metformin", "repaglinide", "nateglinide", "chlorpropamide", "glimepiride",
    "acetohexamide", "glipizide", "glyburide", "tolbutamide", "pioglitazone",
    "rosiglitazone", "acarbose", "miglitol", "troglitazone", "tolazamide",
    "examide", "citoglipton", "insulin", "glyburide-metformin", "glipizide-metformin",
    "glimepiride-pioglitazone", "metformin-rosiglitazone", "metformin-pioglitazone"
  ].map(med => ({
    key: med,
    label: med.charAt(0).toUpperCase() + med.slice(1),
    category: "medications",
    categoryLabel: "Diabetic Medications",
    description: `Dosage status for ${med} (No, Steady, Up, Down).`
  })),

  // 6. Treatment Status & Outcome (3)
  { key: "change", label: "Medication Change (Adjusted Rx)", category: "treatment", categoryLabel: "Treatment & Outcome Record", description: "Indicates whether diabetic medication dosage was adjusted." },
  { key: "diabetesMed", label: "Diabetes Med Prescribed", category: "treatment", categoryLabel: "Treatment & Outcome Record", description: "Whether any diabetic medication was prescribed." },
  { key: "readmitted", label: "Historical Readmission Record", category: "treatment", categoryLabel: "Treatment & Outcome Record", description: "Historical dataset target (<30, >30, NO) from diabetic_data.csv." }
];

/* ------------------------------------------------------------------------------
   3. CENTRALIZED API SERVICE (FastAPI Client)
   ------------------------------------------------------------------------------ */
const ApiService = {
  AUTH_TOKEN_KEY: "cava_auth_token",
  AUTH_USER_KEY: "cava_doctor_user",

  getBaseUrl() {
    return CONFIG.getApiBaseUrl();
  },

  getToken() {
    try {
      return localStorage.getItem(this.AUTH_TOKEN_KEY);
    } catch (_) {
      return null;
    }
  },

  setSession(token, doctor) {
    try {
      if (token) localStorage.setItem(this.AUTH_TOKEN_KEY, token);
      if (doctor) localStorage.setItem(this.AUTH_USER_KEY, JSON.stringify(doctor));
    } catch (_) {}
  },

  clearSession() {
    try {
      localStorage.removeItem(this.AUTH_TOKEN_KEY);
      localStorage.removeItem(this.AUTH_USER_KEY);
    } catch (_) {}
  },

  getStoredDoctor() {
    try {
      const raw = localStorage.getItem(this.AUTH_USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  },

  async request(endpoint, options = {}) {
    const baseUrl = this.getBaseUrl();
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const url = `${baseUrl}${cleanEndpoint}`;
    const token = this.getToken();

    const headers = {
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...(options.headers || {})
    };
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }

    const config = {
      method: options.method || "GET",
      ...options,
      headers
    };

    try {
      const response = await fetch(url, config);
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

        if (
          response.status === 401 &&
          !cleanEndpoint.startsWith("/auth/login") &&
          !cleanEndpoint.startsWith("/auth/signup") &&
          !cleanEndpoint.startsWith("/auth/me")
        ) {
          this.clearSession();
          if (window.CavaApp && typeof window.CavaApp.onSessionExpired === "function") {
            window.CavaApp.onSessionExpired();
          }
        }
        throw error;
      }

      return data;
    } catch (err) {
      if (!err.status) {
        err.isNetworkError = true;
        err.message = `Cannot connect to backend server at ${baseUrl}. Ensure backend is running.`;
      }
      throw err;
    }
  },

  /**
   * Authentication Endpoints
   */
  async login(identifier, password) {
    return this.request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier, password })
    });
  },

  async signup(payload) {
    return this.request("/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },

  async getMe() {
    return this.request("/auth/me", { method: "GET" });
  },

  async logout() {
    try {
      await this.request("/auth/logout", { method: "POST" });
    } catch (_) {}
    this.clearSession();
  },

  /**
   * GET /health — Checks backend status and model readiness
   */
  async checkHealth() {
    return this.request("/health", { method: "GET" });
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
   * GET /audit-trail — Retrieves SQLite prediction history records
   */
  async getAuditTrail(patientId = null, limit = 150) {
    let endpoint = `/audit-trail?limit=${limit}`;
    if (patientId) endpoint += `&patient_id=${patientId}`;
    return this.request(endpoint, { method: "GET" });
  },

  /**
   * POST /recommendations — Saves a doctor's clinical follow-up recommendation into SQLite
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
   * POST /patients — Registers a new patient record in SQLite for cross-device retrieval & prediction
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
   4. UI UTILITIES & STRICT STATUS INDICATOR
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
  async checkBackendStatus() {
    const statusDot = document.getElementById("api-status-dot");
    const statusText = document.getElementById("api-status-text");
    if (!statusDot || !statusText) return;

    try {
      const data = await ApiService.checkHealth();
      if (data && data.status === "running") {
        statusDot.className = "status-dot online";
        statusText.textContent = "Backend: Online";

        // Dynamically update model name from backend reflection
        if (data.model_name) {
          const footerModelEl = document.getElementById("footer-model-name");
          if (footerModelEl) footerModelEl.textContent = `Model: ${data.model_name}`;
          const specModelEl = document.getElementById("audit-spec-model-name");
          if (specModelEl) specModelEl.textContent = data.model_name;
        }
      } else {
        statusDot.className = "status-dot offline";
        statusText.textContent = "Backend: Offline";
      }
    } catch (err) {
      statusDot.className = "status-dot offline";
      statusText.textContent = "Backend: Offline";
    }
  }
};

/* ------------------------------------------------------------------------------
   5. CAVA+ MASTER APPLICATION CONTROLLER
   ------------------------------------------------------------------------------ */
const CavaApp = {
  currentView: "landing",
  currentTab: "doctor",
  currentDoctor: null,
  pendingTab: null,
  pendingPatientId: null,
  healthCheckIntervalId: null,
  dashboardBootstrapped: false,
  activePatientData: null,
  activePatientVisits: [],
  activeVisitEncounterId: null,
  loadedVisitPatient: null,
  activeFilterCategory: "all",
  activeSearchKeyword: "",
  auditRecords: [],

  async init() {
    // 1. Setup listeners & simulator
    this.setupDoctorListeners();
    this.updateSimulator();

    // Handle browser back/forward navigation cleanly
    window.addEventListener("popstate", () => {
      this.resolveInitialRoute(false);
    });

    // 2. Resolve route and enforce authentication on dashboard views
    await this.resolveInitialRoute(true);
  },

  async resolveInitialRoute(verifySession = true) {
    const path = (window.location.pathname || "/").toLowerCase();
    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab");
    const patientParam = urlParams.get("patient_id");

    const requestedDashboard =
      path.endsWith("/dashboard") ||
      (tabParam && ["doctor", "model", "audit"].includes(tabParam)) ||
      Boolean(patientParam);

    if (tabParam && ["doctor", "model", "audit"].includes(tabParam)) {
      this.pendingTab = tabParam;
    }
    if (patientParam) {
      this.pendingPatientId = patientParam;
    }

    const token = ApiService.getToken();
    let authenticatedDoctor = null;

    if (token) {
      if (verifySession || !this.currentDoctor) {
        try {
          const res = await ApiService.getMe();
          authenticatedDoctor = res.doctor || ApiService.getStoredDoctor();
          this.currentDoctor = authenticatedDoctor;
        } catch (_) {
          ApiService.clearSession();
          this.currentDoctor = null;
        }
      } else {
        authenticatedDoctor = this.currentDoctor;
      }
    }

    if (requestedDashboard) {
      if (!authenticatedDoctor) {
        this.showAuthNotice("Please sign in as a doctor to access the Cava+ clinical dashboard.");
        this.navigateTo("login", { replace: true });
        return;
      }
      this.enterDashboard(authenticatedDoctor, {
        tab: this.pendingTab || "doctor",
        patientId: this.pendingPatientId,
        updateHistory: false
      });
      return;
    }

    if (path.endsWith("/login")) {
      if (authenticatedDoctor) {
        this.enterDashboard(authenticatedDoctor, { tab: "doctor", updateHistory: true });
      } else {
        this.navigateTo("login", { replace: false });
      }
      return;
    }

    // Default root URL: always present the Landing Page first
    this.navigateTo("landing", { replace: false });
  },

  navigateTo(view, options = {}) {
    const landingEl = document.getElementById("landing-view");
    const loginEl = document.getElementById("login-view");
    const dashboardEl = document.getElementById("dashboard-view");

    if (view === "dashboard" && !this.currentDoctor) {
      this.showAuthNotice("Authentication required. Please log in to open the dashboard.");
      view = "login";
    }

    this.currentView = view;

    if (landingEl) landingEl.classList.toggle("hidden", view !== "landing");
    if (loginEl) loginEl.classList.toggle("hidden", view !== "login");
    if (dashboardEl) dashboardEl.classList.toggle("hidden", view !== "dashboard");

    if (view === "landing") {
      const ctaBtn = document.getElementById("landing-login-cta");
      if (ctaBtn) {
        const span = ctaBtn.querySelector("span");
        if (span) span.textContent = this.currentDoctor ? "Open Doctor Dashboard" : "Login / Sign Up";
        ctaBtn.onclick = () => {
          if (this.currentDoctor) {
            this.enterDashboard(this.currentDoctor, { tab: "doctor", updateHistory: true });
          } else {
            this.navigateTo("login");
          }
        };
      }
      const topBtn = document.querySelector(".landing-top-login-btn");
      if (topBtn) {
        topBtn.textContent = this.currentDoctor ? "Open Dashboard \u2192" : "Doctor Portal Sign In \u2192";
        topBtn.onclick = () => {
          if (this.currentDoctor) {
            this.enterDashboard(this.currentDoctor, { tab: "doctor", updateHistory: true });
          } else {
            this.navigateTo("login");
          }
        };
      }
    }

    if (options.updateHistory !== false) {
      try {
        const targetPath = view === "login" ? "/login" : view === "dashboard" ? "/dashboard" : "/";
        if (window.location.pathname !== targetPath) {
          const fn = options.replace ? "replaceState" : "pushState";
          window.history[fn]({ view }, "", targetPath);
        }
      } catch (_) {}
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  },

  showAuthNotice(message) {
    const noticeBox = document.getElementById("auth-notice-box");
    if (!noticeBox) return;
    if (message) {
      noticeBox.textContent = message;
      noticeBox.classList.remove("hidden");
    } else {
      noticeBox.textContent = "";
      noticeBox.classList.add("hidden");
    }
  },

  setAuthMode(mode) {
    const isSignup = mode === "signup";
    const loginTab = document.getElementById("auth-tab-login");
    const signupTab = document.getElementById("auth-tab-signup");
    const loginForm = document.getElementById("doctor-login-form");
    const signupForm = document.getElementById("doctor-signup-form");
    const subtitle = document.getElementById("auth-subtitle");
    const loginErr = document.getElementById("login-error");
    const signupErr = document.getElementById("signup-error");

    if (loginTab) loginTab.classList.toggle("active", !isSignup);
    if (signupTab) signupTab.classList.toggle("active", isSignup);
    if (loginForm) loginForm.classList.toggle("hidden", isSignup);
    if (signupForm) signupForm.classList.toggle("hidden", !isSignup);
    if (loginErr) loginErr.classList.add("hidden");
    if (signupErr) signupErr.classList.add("hidden");
    if (subtitle) {
      subtitle.textContent = isSignup
        ? "Register your physician credentials to access Cava+"
        : "Sign in to evaluate patient readmission risk";
    }
  },

  togglePasswordVisibility(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const isPassword = input.type === "password";
    input.type = isPassword ? "text" : "password";
    if (btnEl) {
      const openEye = btnEl.querySelector(".eye-open");
      const closedEye = btnEl.querySelector(".eye-closed");
      if (openEye) openEye.classList.toggle("hidden", isPassword);
      if (closedEye) closedEye.classList.toggle("hidden", !isPassword);
      btnEl.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
    }
  },

  async handleDoctorLogin(event) {
    if (event) event.preventDefault();

    const identifierEl = document.getElementById("login-identifier");
    const passwordEl = document.getElementById("login-password");
    const errorBox = document.getElementById("login-error");
    const submitBtn = document.getElementById("btn-login-submit");

    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }
    this.showAuthNotice("");

    const identifier = identifierEl ? identifierEl.value.trim() : "";
    const password = passwordEl ? passwordEl.value : "";

    if (!identifier) {
      if (errorBox) {
        errorBox.textContent = "Please enter your email address or username.";
        errorBox.classList.remove("hidden");
      }
      if (identifierEl) identifierEl.focus();
      return;
    }
    if (!password) {
      if (errorBox) {
        errorBox.textContent = "Please enter your password.";
        errorBox.classList.remove("hidden");
      }
      if (passwordEl) passwordEl.focus();
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Signing in...";
    }

    try {
      const res = await ApiService.login(identifier, password);
      ApiService.setSession(res.access_token, res.doctor);
      this.currentDoctor = res.doctor;
      document.getElementById("doctor-login-form")?.reset();

      const targetTab = this.pendingTab || "doctor";
      const targetPatient = this.pendingPatientId;
      this.pendingTab = null;
      this.pendingPatientId = null;

      this.enterDashboard(res.doctor, {
        tab: targetTab,
        patientId: targetPatient,
        updateHistory: true
      });
      UI.toast("Welcome Back", `Signed in as ${res.doctor.full_name}`, "success");
    } catch (err) {
      if (errorBox) {
        errorBox.textContent = err.message || "Invalid email/username or password.";
        errorBox.classList.remove("hidden");
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = "Sign In to Doctor Dashboard &rarr;";
      }
    }
  },

  async handleDoctorSignup(event) {
    if (event) event.preventDefault();

    const fullNameEl = document.getElementById("signup-fullname");
    const usernameEl = document.getElementById("signup-username");
    const specialtyEl = document.getElementById("signup-specialty");
    const emailEl = document.getElementById("signup-email");
    const passwordEl = document.getElementById("signup-password");
    const confirmEl = document.getElementById("signup-confirm-password");
    const errorBox = document.getElementById("signup-error");
    const submitBtn = document.getElementById("btn-signup-submit");

    const showErr = (msg, focusEl) => {
      if (errorBox) {
        errorBox.textContent = msg;
        errorBox.classList.remove("hidden");
      }
      if (focusEl) focusEl.focus();
    };

    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }
    this.showAuthNotice("");

    const full_name = fullNameEl ? fullNameEl.value.trim() : "";
    const username = usernameEl ? usernameEl.value.trim() : "";
    const specialty = specialtyEl ? specialtyEl.value.trim() : "";
    const email = emailEl ? emailEl.value.trim() : "";
    const password = passwordEl ? passwordEl.value : "";
    const confirmPassword = confirmEl ? confirmEl.value : "";

    if (full_name.length < 2) {
      return showErr("Please enter your full name (at least 2 characters).", fullNameEl);
    }
    if (!/^[A-Za-z0-9_.\-]{3,50}$/.test(username)) {
      return showErr("Username must be 3-50 characters using letters, numbers, '.', '_', or '-'.", usernameEl);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return showErr("Please enter a valid medical email address.", emailEl);
    }
    if (password.length < 6) {
      return showErr("Password must be at least 6 characters long.", passwordEl);
    }
    if (password !== confirmPassword) {
      return showErr("Passwords do not match. Please re-enter carefully.", confirmEl);
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Creating Account...";
    }

    try {
      const res = await ApiService.signup({
        full_name,
        username,
        email,
        password,
        specialty: specialty || null
      });
      ApiService.setSession(res.access_token, res.doctor);
      this.currentDoctor = res.doctor;
      document.getElementById("doctor-signup-form")?.reset();

      this.enterDashboard(res.doctor, { tab: "doctor", updateHistory: true });
      UI.toast("Account Created", `Welcome to Cava+, ${res.doctor.full_name}`, "success");
    } catch (err) {
      showErr(err.message || "Could not create account. Please verify your details.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = "Create Doctor Account &rarr;";
      }
    }
  },

  enterDashboard(doctor, options = {}) {
    this.currentDoctor = doctor;

    const userPill = document.getElementById("doctor-user-pill");
    const userName = document.getElementById("doctor-user-name");
    const userSpecialty = document.getElementById("doctor-user-specialty");
    const avatarEl = document.getElementById("doctor-avatar-initials");
    const heroWelcomeEl = document.getElementById("hero-welcome-doctor");

    const displayName = doctor?.full_name || doctor?.username || "Physician";
    if (userPill && userName && doctor) {
      userName.textContent = displayName;
      userPill.classList.remove("hidden");
    }
    if (userSpecialty && doctor) {
      userSpecialty.textContent = doctor.specialty || "Attending Clinician";
    }
    if (avatarEl) {
      const parts = displayName.replace(/^Dr\.?\s+/i, "").trim().split(/\s+/).filter(Boolean);
      const initials = parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`
        : displayName.slice(0, 2);
      avatarEl.textContent = initials.toUpperCase();
    }
    if (heroWelcomeEl) {
      heroWelcomeEl.textContent = `Welcome, ${displayName}`;
    }

    this.navigateTo("dashboard", {
      updateHistory: options.updateHistory !== false,
      replace: options.replace
    });

    UI.checkBackendStatus();
    if (!this.healthCheckIntervalId) {
      this.healthCheckIntervalId = setInterval(() => UI.checkBackendStatus(), 15000);
    }

    if (!this.dashboardBootstrapped) {
      this.dashboardBootstrapped = true;
      this.refreshAuditTrail(false);
      this.refreshSavedPatients(false);
    }
    this.renderOverviewAnalytics();

    const targetTab = options.tab && ["doctor", "model", "audit"].includes(options.tab) ? options.tab : "doctor";
    this.switchTab(targetTab);

    if (options.patientId) {
      this.switchTab("doctor");
      this.loadPatient(options.patientId);
    }
  },

  async handleLogout() {
    await ApiService.logout();
    this.currentDoctor = null;
    this.dashboardBootstrapped = false;
    this.activePatientData = null;
    this.activePatientVisits = [];
    this.auditRecords = [];
    this.auditSummary = null;
    this.dashboardSummary = null;

    const userPill = document.getElementById("doctor-user-pill");
    if (userPill) userPill.classList.add("hidden");
    const contentEl = document.getElementById("patient-content");
    if (contentEl) contentEl.classList.add("hidden");

    this.setAuthMode("login");
    this.showAuthNotice("");
    this.navigateTo("landing", { updateHistory: true });
    UI.toast("Signed Out", "You have been securely logged out of Cava+.", "info");
  },

  onSessionExpired() {
    this.currentDoctor = null;
    this.dashboardBootstrapped = false;
    this.auditRecords = [];
    this.auditSummary = null;
    this.dashboardSummary = null;
    this.setAuthMode("login");
    this.showAuthNotice("Your session has expired. Please sign in again.");
    this.navigateTo("login", { updateHistory: true });
  },

  toggleSidebar(forceOpen = null) {
    const sidebar = document.getElementById("app-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    if (!sidebar) return;

    const shouldOpen = forceOpen !== null ? Boolean(forceOpen) : !sidebar.classList.contains("open");
    sidebar.classList.toggle("open", shouldOpen);
    if (backdrop) {
      backdrop.classList.toggle("hidden", !shouldOpen);
    }
  },

  handleTopbarSearch(event) {
    if (event) event.preventDefault();
    const topInput = document.getElementById("topbar-patient-search-input");
    const id = topInput ? topInput.value.trim() : "";
    if (!id) {
      UI.toast("Input Required", "Enter a Patient ID to evaluate.", "warning");
      if (topInput) topInput.focus();
      return;
    }
    this.loadPatient(id);
  },

  /* --------------------------------------------------------------------------
     A. THREE-TAB SWITCHING (Sidebar Navigation, Smooth & No Page Reloads)
     -------------------------------------------------------------------------- */
  switchTab(tabId) {
    if (!["doctor", "model", "audit"].includes(tabId)) return;
    if (!this.currentDoctor) {
      this.pendingTab = tabId;
      this.showAuthNotice("Please sign in as a doctor to access the dashboard.");
      this.navigateTo("login", { updateHistory: true });
      return;
    }

    this.currentTab = tabId;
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

    // Specific on-switch triggers
    if (tabId === "audit") {
      this.refreshAuditTrail(false);
    } else if (tabId === "doctor") {
      this.refreshSavedPatients(false);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  },

  toggle50Fields(forceOpen = null) {
    const bodyEl = document.getElementById("clinical-fields-accordion-body");
    const toggleBtn = document.getElementById("btn-toggle-50-fields");
    const labelEl = document.getElementById("toggle-50-fields-label");
    if (!bodyEl || !toggleBtn) return;

    const currentlyHidden = bodyEl.classList.contains("hidden");
    const shouldOpen = forceOpen !== null ? Boolean(forceOpen) : currentlyHidden;

    bodyEl.classList.toggle("hidden", !shouldOpen);
    toggleBtn.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
    if (labelEl) {
      labelEl.textContent = shouldOpen
        ? "Hide Complete Clinical Dataset"
        : "View Complete Clinical Dataset";
    }
  },

  /* --------------------------------------------------------------------------
     B. TAB 2: DOCTOR PORTAL LOGIC
     -------------------------------------------------------------------------- */
  setupDoctorListeners() {
    const searchForm = document.getElementById("doctor-search-form");
    const searchInput = document.getElementById("search-patient-id");

    if (searchForm && searchInput) {
      searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const id = searchInput.value.trim();
        if (!id) {
          UI.toast("Input Required", "Please enter a valid Patient ID.", "warning");
          return;
        }
        this.loadPatient(id);
      });
    }

    // 50-field category filters
    const filterButtons = document.querySelectorAll(".fields-tab-btn");
    filterButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        filterButtons.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        this.activeFilterCategory = btn.dataset.category || "all";
        if (this.activePatientData) {
          this.render50Fields(this.activePatientData);
        }
      });
    });

    // 50-field search box
    const fieldSearchInput = document.getElementById("fields-search-input");
    if (fieldSearchInput) {
      fieldSearchInput.addEventListener("input", (e) => {
        this.activeSearchKeyword = e.target.value.trim();
        if (this.activePatientData) {
          this.render50Fields(this.activePatientData);
        }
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

    try {
      const predResponse = await ApiService.predictReadmission(patientId, encounterId);
      const selectedEncId = predResponse.patient_information?.encounter_id || encounterId || null;
      this.activePatientData = predResponse;
      this.activeVisitEncounterId = selectedEncId;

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

      // 5. Render 50 Clinical Dataset Fields (collapsed by default)
      this.render50Fields(predResponse);
      this.toggle50Fields(false);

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
      UI.toast("Patient Query Error", err.message, "error");
    }
  },

  async viewPatientHistoryFromSearch() {
    const searchInput = document.getElementById("search-patient-id");
    const id = searchInput ? searchInput.value.trim() : "";
    if (!id) {
      UI.toast("Input Required", "Please enter a valid Patient ID.", "warning");
      if (searchInput) searchInput.focus();
      return;
    }
    await this.viewPatientEncounter(id, null, false, "history");
  },

  async viewPatientEncounter(patientId, encounterId = null, isNewlyCreatedVisit = false, scrollToTarget = "dossier") {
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
      this.activeVisitEncounterId = selectedEncId;

      this.renderEncounterPreviewCard(viewData, isNewlyCreatedVisit);
      await this.loadAndRenderVisitHistory(patient.patient_id, patient.source, selectedEncId);
      this.renderPatientDossier(viewData);
      this.render50Fields(viewData);
      this.toggle50Fields(false);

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
    } catch (err) {
      if (loadingEl) loadingEl.classList.add("hidden");
      if (errorEl) {
        errorEl.classList.remove("hidden");
        errorEl.innerHTML = `
          <strong>Notice:</strong> Unable to retrieve patient history: ${UI.escapeHtml(err.message)}
        `;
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
              Clinical details and the 50-field dossier below reflect <strong>Encounter #${info.encounter_id}</strong>. Run the 44-feature ML pipeline to evaluate 30-day readmission risk for this specific encounter.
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
      this.activePatientVisits = [];
      historyCard.classList.add("hidden");
      tbody.innerHTML = "";
      return;
    }

    try {
      const data = await ApiService.getPatientVisits(patientId, 100);
      const visits = data.visits || [];
      this.activePatientVisits = visits;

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
      this.activePatientVisits = [];
      historyCard.classList.add("hidden");
    }
  },

  async refreshSavedPatients(showToast = false) {
    const chipsContainer = document.getElementById("saved-patients-chips");
    const countBadge = document.getElementById("saved-patients-count");
    if (!chipsContainer) return;

    try {
      const data = await ApiService.getSavedPatients(50);
      const patients = data.patients || [];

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
      const firstInput = document.getElementById("np-patient-name");
      if (firstInput) firstInput.focus();
    }
  },

  closeAddPatientModal() {
    const modal = document.getElementById("add-patient-modal");
    if (modal) modal.classList.add("hidden");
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
    if (modal) modal.classList.add("hidden");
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
      this.resetAddVisitStep2();
      if (errorBox) {
        errorBox.textContent = "Please enter a valid positive Patient ID.";
        errorBox.classList.remove("hidden");
      }
      if (pidInput) pidInput.focus();
      return;
    }

    if (loadBtn) {
      loadBtn.disabled = true;
      loadBtn.textContent = "Loading...";
    }

    try {
      const patientRes = await ApiService.getPatient(pid);
      const patient = patientRes.patient;

      if (!patient || patient.source !== "database") {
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

      UI.toast(
        "Patient Loaded",
        `Loaded Patient #${pid}${patient.patient_name ? ` (${patient.patient_name})` : ""}. Ready to record Encounter #${nextEncounterPreview}.`,
        "success"
      );
    } catch (err) {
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
      if (errorBox) {
        errorBox.textContent = "Please enter an existing Patient ID and click 'Load Patient' first.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    const stayVal = parseInt(document.getElementById("nv-time-in-hospital")?.value, 10);
    if (isNaN(stayVal) || stayVal < 1 || stayVal > 14) {
      if (errorBox) {
        errorBox.textContent = "Length of Stay must be between 1 and 14 days.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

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
      if (errorBox) {
        errorBox.textContent = "Length of Stay must be between 1 and 14 days.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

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

      UI.toast(
        "Patient Saved to Database",
        `Patient #${savedPid} is now saved in SQLite and accessible across devices.`,
        "success"
      );

      document.getElementById("add-patient-form")?.reset();
      this.closeAddPatientModal();
      await this.refreshSavedPatients(false);

      if (predictImmediately && savedPid) {
        await this.loadPatient(savedPid);
      }
    } catch (err) {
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
                <span class="risk-stat-value">${threshold.toFixed(2)} (46% F2-Tuned)</span>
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
      if (errorBox) {
        errorBox.textContent = "Error: No active patient evaluated. Please search and evaluate a patient first.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    // Validation 1: Primary recommendation
    let primaryRec = selectEl ? selectEl.value : "";
    if (!primaryRec || primaryRec.trim() === "") {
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

    // Show loading state
    if (btnSend) btnSend.disabled = true;
    if (spinner) spinner.classList.remove("hidden");

    try {
      const result = await ApiService.saveRecommendation(activePid, primaryRec, additionalRec);
      const saved = result.recommendation;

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
      console.warn("Could not load previous recommendations:", err);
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

    const fieldsPatId = document.getElementById("fields-patient-id");
    if (fieldsPatId) fieldsPatId.textContent = predData.patient_id;
  },

  render50Fields(predResponse) {
    const gridContainer = document.getElementById("clinical-fields-grid");
    const countBadge = document.getElementById("fields-count-badge");
    if (!gridContainer) return;

    const clinical = predResponse.clinical_data || {};
    const mergedData = {
      patient_nbr: predResponse.patient_id,
      encounter_id: predResponse.patient_information?.encounter_id,
      gender: predResponse.patient_information?.gender,
      age: predResponse.patient_information?.age,
      race: predResponse.patient_information?.race,
      time_in_hospital: predResponse.patient_information?.time_in_hospital,
      ...clinical
    };

    const fieldsToRender = DATASET_FIELDS.filter(field => {
      if (this.activeFilterCategory !== "all" && field.category !== this.activeFilterCategory) return false;
      if (this.activeSearchKeyword) {
        const kw = this.activeSearchKeyword.toLowerCase();
        const matchesKey = field.key.toLowerCase().includes(kw);
        const matchesLabel = field.label.toLowerCase().includes(kw);
        const matchesDesc = (field.description || "").toLowerCase().includes(kw);
        if (!matchesKey && !matchesLabel && !matchesDesc) return false;
      }
      return true;
    });

    if (countBadge) countBadge.textContent = `${fieldsToRender.length} of 50 Fields`;

    gridContainer.innerHTML = fieldsToRender.map(field => {
      const val = mergedData[field.key];
      const hasValue = val !== undefined && val !== null && val !== "" && val !== "?";
      const displayVal = hasValue ? UI.escapeHtml(val) : "Not Recorded";

      return `
        <div class="clinical-field-card ${!hasValue ? 'is-empty' : ''}">
          <div class="field-name">${UI.escapeHtml(field.key)}</div>
          <div class="field-label">${UI.escapeHtml(field.label)}</div>
          <div class="field-value ${!hasValue ? 'null-val' : ''}">${displayVal}</div>
          <div class="field-badge-group mt-2">
            <span class="badge badge-neutral text-xs">${UI.escapeHtml(field.categoryLabel)}</span>
            <span class="badge ${hasValue ? 'badge-success' : 'badge-neutral'} text-xs">${hasValue ? 'Recorded' : 'Not Recorded'}</span>
          </div>
        </div>
      `;
    }).join("");
  },

  /* --------------------------------------------------------------------------
     C. TAB 3: AI MODEL SIMULATOR & SCENARIOS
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

    this.updateSimulator();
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

    this.updateSimulator();
  },

  updateSimulator() {
    const stay = parseInt(document.getElementById("slider-stay")?.value || 4, 10);
    const inpatient = parseInt(document.getElementById("slider-inpatient")?.value || 1, 10);
    const meds = parseInt(document.getElementById("slider-meds")?.value || 15, 10);
    const diag = parseInt(document.getElementById("slider-diag")?.value || 6, 10);

    // Update labels
    const setText = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setText("val-stay", `${stay} ${stay === 1 ? 'Day' : 'Days'}`);
    setText("val-inpatient", `${inpatient} ${inpatient === 1 ? 'Admission' : 'Admissions'}`);
    setText("val-meds", `${meds} Medications`);
    setText("val-diag", `${diag} Diagnoses`);

    // Calibrated simulation aligned with the trained Random Forest feature importances
    // Inpatient (importance ~6%), Stay (~3.7%), Meds (~3.1%), Diag (~2.5%)
    let baseRisk = 18.0;
    baseRisk += inpatient * 11.5;   // Strongest utilization driver
    baseRisk += (stay - 1) * 2.8;   // Length of stay effect
    baseRisk += (meds - 5) * 0.45;  // Medication burden
    baseRisk += (diag - 3) * 1.4;   // Diagnostic complexity

    // Clamp risk between 8% and 92%
    const computedScore = Math.min(92.0, Math.max(8.0, baseRisk));
    const scoreVal = round(computedScore, 1);
    const isHigh = scoreVal >= 46.0;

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
  },

  /* --------------------------------------------------------------------------
     D. TAB 4: SQL DATABASE AUDIT TRAIL LOGIC (Modern Clinical Dashboard)
     -------------------------------------------------------------------------- */
  auditRecords: [],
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

        this.filterAuditTable();

        if (showToast) {
          UI.toast("Audit Trail Synchronized", `Successfully queried ${this.auditRecords.length} records from SQLite`, "info");
        }
      }
    } catch (err) {
      console.warn("Audit trail sync warning:", err);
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

    // 1. Audit Trail Tab Cards (Full evaluation history for the logged-in doctor)
    const auditTotal = Number(audit.total_evaluations ?? audit.total_records ?? 0);
    const auditHigh = Number(audit.high_risk_count || 0);
    const auditLow = Number(audit.low_risk_count || 0);
    const auditAvgRisk = Number(audit.average_risk_percentage || 0);

    setText("audit-total-count", auditTotal);
    setText("audit-high-count", auditHigh);
    setText("audit-low-count", auditLow);
    setText("audit-avg-risk", `${auditAvgRisk.toFixed(1)}%`);
    setText("sidebar-audit-badge", auditTotal);

    // 2. Dashboard KPI Cards (Doctor-specific, latest prediction per unique patient)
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

    this.renderOverviewAnalytics();
  },

  renderOverviewAnalytics() {
    const donutContainer = document.getElementById("overview-risk-donut");
    const trendContainer = document.getElementById("overview-trend-chart");
    const dash = this.dashboardSummary || {};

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

  filterAuditTable() {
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
  },

  resetAuditFilters() {
    const searchInput = document.getElementById("audit-search-input");
    const statusSelect = document.getElementById("audit-status-filter");
    const sortSelect = document.getElementById("audit-sort-order");

    if (searchInput) searchInput.value = "";
    if (statusSelect) statusSelect.value = "all";
    if (sortSelect) sortSelect.value = "newest";

    this.filterAuditTable();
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
    if (!this.auditRecords || this.auditRecords.length === 0) {
      UI.toast("Export Notice", "No audit records available in SQLite database to export.", "warning");
      return;
    }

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

    UI.toast("CSV Exported", `Exported ${this.auditRecords.length} audit records formatted in IST.`, "success");
  }
};

const MediApp = CavaApp;
window.CavaApp = CavaApp;
window.MediApp = MediApp;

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
