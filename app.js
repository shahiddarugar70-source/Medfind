/**
 * Smart Hospital Bed Finder - Main Application Controller
 * Supports:
 * - Multi-hospital Staff Admin Login (Hospital selected BEFORE login; Doctor/Nurse/Compounder only)
 * - Patient/Family Login (Hospital Directory shown AFTER login; Read-only empty beds only)
 * - 3 Floors x 10 Rooms (6x10-bed, 3x1-bed, 1x5-bed = 68 beds/floor, 204/hospital)
 * - 5-Tab Admin Dashboard (Beds, Billing & Revenue, Analytics, Housekeeping, Activity Log)
 * - Live Sync: Firebase Firestore (when configured) OR Instant LocalStorage + BroadcastChannel
 */

const STORAGE_KEY = "medbed_live_v2_data";
const SESSION_KEY = "medbed_live_v2_session";
const FB_LOCAL_KEY = "medbed_live_v2_firebase_cfg";

let appData = {}; // { [hospitalId]: { hospitalId, beds, invoices, logs } }
let currentSession = null; // { roleType: 'admin'|'patient', ... }
let activeAdminTab = "beds";
let activeAdminFloor = 1;
let activePatientHospitalId = null;
let activePatientFloor = 1;

// Real-time BroadcastChannel for instant multi-tab sync
const syncChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("medbed_live_sync") : null;
let firestoreDb = null;
let firestoreModules = null;
let isCloudSync = false;

// =========================================================================
// INITIALIZATION & STORAGE SYNC
// =========================================================================
async function initApp() {
  populateLoginHospitals();
  loadLocalData();
  await tryInitFirebase();

  const savedSession = sessionStorage.getItem(SESSION_KEY);
  if (savedSession) {
    try {
      currentSession = JSON.parse(savedSession);
      renderAppView();
    } catch {
      showAuthView();
    }
  } else {
    showAuthView();
  }

  if (syncChannel) {
    syncChannel.onmessage = (ev) => {
      if (ev.data && ev.data.type === "DATA_UPDATED") {
        loadLocalData();
        renderAppView();
      }
    };
  }
}

function loadLocalData() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      appData = JSON.parse(raw);
    } catch {
      appData = {};
    }
  }
  let seeded = false;
  window.HOSPITALS_META.forEach((h) => {
    if (!appData[h.id] || !Array.isArray(appData[h.id].beds) || appData[h.id].beds.length !== 204) {
      appData[h.id] = window.generateHospitalDataset(h);
      seeded = true;
    }
  });
  if (seeded) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
  }
}

async function saveHospitalData(hospitalId) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
  if (syncChannel) {
    syncChannel.postMessage({ type: "DATA_UPDATED", hospitalId });
  }
  if (isCloudSync && firestoreDb && firestoreModules) {
    try {
      const { doc, setDoc } = firestoreModules;
      await setDoc(doc(firestoreDb, "hospitals", hospitalId), appData[hospitalId]);
    } catch (err) {
      console.warn("Cloud sync write error:", err);
    }
  }
}

function getEffectiveFirebaseConfig() {
  const saved = localStorage.getItem(FB_LOCAL_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (parsed && parsed.apiKey && parsed.projectId) return parsed;
    } catch {}
  }
  if (window.MEDBED_FIREBASE_CONFIG && window.MEDBED_FIREBASE_CONFIG.apiKey && window.MEDBED_FIREBASE_CONFIG.projectId) {
    return window.MEDBED_FIREBASE_CONFIG;
  }
  return null;
}

async function tryInitFirebase() {
  const cfg = getEffectiveFirebaseConfig();
  const statusText = document.getElementById("sync-status-text");
  const statusDot = document.getElementById("sync-dot");
  if (!cfg) {
    isCloudSync = false;
    statusText.textContent = "Local Real-Time Sync";
    statusDot.classList.remove("cloud");
    return;
  }
  try {
    const appMod = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js");
    const fsMod = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");
    const fbApp = appMod.initializeApp(cfg);
    firestoreDb = fsMod.getFirestore(fbApp);
    firestoreModules = fsMod;
    isCloudSync = true;
    statusText.textContent = "Firebase Cloud Live";
    statusDot.classList.add("cloud");

    // Subscribe to all 6 hospitals in real time
    window.HOSPITALS_META.forEach((h) => {
      const ref = fsMod.doc(firestoreDb, "hospitals", h.id);
      fsMod.onSnapshot(ref, (snap) => {
        if (snap.exists()) {
          appData[h.id] = snap.data();
          localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
          renderAppView();
        } else {
          fsMod.setDoc(ref, appData[h.id]).catch(() => {});
        }
      });
    });
  } catch (err) {
    console.warn("Firebase init failed, using Local Sync:", err);
    isCloudSync = false;
    statusText.textContent = "Local Real-Time Sync";
    statusDot.classList.remove("cloud");
  }
}

// =========================================================================
// AUTHENTICATION
// =========================================================================
function populateLoginHospitals() {
  const select = document.getElementById("staff-hospital");
  select.innerHTML = `<option value="">-- Select Your Hospital --</option>` +
    window.HOSPITALS_META.map(h => `<option value="${h.id}">${h.name}</option>`).join("");
}

window.fillDemoStaff = function(staffId, role) {
  const hospSelect = document.getElementById("staff-hospital");
  if (!hospSelect.value) hospSelect.value = "bapuji";
  document.getElementById("staff-role").value = role;
  document.getElementById("staff-id").value = staffId;
  document.getElementById("staff-pass").value = "staff123";
};

window.handleStaffLogin = function(e) {
  e.preventDefault();
  const hospitalId = document.getElementById("staff-hospital").value;
  const role = document.getElementById("staff-role").value;
  const staffId = document.getElementById("staff-id").value.trim().toUpperCase();
  const pass = document.getElementById("staff-pass").value;

  if (!hospitalId) return showToast("Please select your hospital before logging in.");
  const account = window.STAFF_ACCOUNTS.find(a => a.id === staffId && a.pass === pass && a.role === role);
  if (!account) {
    return showToast("Invalid credentials or role mismatch. Try DOC101 / NUR202 / CMP303 with staff123.");
  }

  currentSession = {
    roleType: "admin",
    hospitalId,
    staffId: account.id,
    staffName: account.name,
    staffRole: account.role
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(currentSession));
  activeAdminTab = "beds";
  activeAdminFloor = 1;
  renderAppView();
  showToast(`Welcome, ${account.name} (${account.role})`);
};

window.handlePatientLogin = function(e) {
  e.preventDefault();
  const name = document.getElementById("patient-name").value.trim() || "Family Visitor";
  const phone = document.getElementById("patient-phone").value.trim() || "Guest";
  currentSession = { roleType: "patient", name, phone };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(currentSession));
  activePatientHospitalId = null;
  renderAppView();
  showToast(`Signed in as ${name}`);
};

window.quickGuestLogin = function() {
  currentSession = { roleType: "patient", name: "Guest Family Member", phone: "Quick Access" };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(currentSession));
  activePatientHospitalId = null;
  renderAppView();
};

window.logout = function() {
  currentSession = null;
  activePatientHospitalId = null;
  sessionStorage.removeItem(SESSION_KEY);
  showAuthView();
};

// =========================================================================
// VIEW ROUTING
// =========================================================================
function showAuthView() {
  document.getElementById("auth-view").classList.remove("hidden");
  document.getElementById("admin-view").classList.add("hidden");
  document.getElementById("patient-view").classList.add("hidden");
  document.getElementById("user-badge").classList.add("hidden");
  document.getElementById("logout-btn").classList.add("hidden");
}

function renderAppView() {
  if (!currentSession) return showAuthView();
  document.getElementById("auth-view").classList.add("hidden");
  document.getElementById("user-badge").classList.remove("hidden");
  document.getElementById("logout-btn").classList.remove("hidden");

  if (currentSession.roleType === "admin") {
    const h = getHospitalMeta(currentSession.hospitalId);
    document.getElementById("user-badge").textContent = `${currentSession.staffName} (${currentSession.staffRole}) • ${h.name}`;
    document.getElementById("admin-view").classList.remove("hidden");
    document.getElementById("patient-view").classList.add("hidden");
    renderAdminDashboard();
  } else {
    document.getElementById("user-badge").textContent = `Patient / Family • ${currentSession.name}`;
    document.getElementById("patient-view").classList.remove("hidden");
    document.getElementById("admin-view").classList.add("hidden");
    renderPatientPortal();
  }
}

function getHospitalMeta(id) {
  return window.HOSPITALS_META.find(h => h.id === id) || window.HOSPITALS_META[0];
}

// =========================================================================
// PATIENT / FAMILY PORTAL (PRIVACY-SAFE, EMPTY BEDS ONLY)
// =========================================================================
function renderPatientPortal() {
  if (!activePatientHospitalId) {
    document.getElementById("patient-directory-section").classList.remove("hidden");
    document.getElementById("patient-hospital-beds-section").classList.add("hidden");
    renderPatientHospitalDirectory();
  } else {
    document.getElementById("patient-directory-section").classList.add("hidden");
    document.getElementById("patient-hospital-beds-section").classList.remove("hidden");
    renderPatientHospitalBeds();
  }
}

window.renderPatientHospitalDirectory = function() {
  const search = (document.getElementById("dir-search").value || "").toLowerCase();
  const filter = document.getElementById("dir-filter").value;
  const grid = document.getElementById("hospital-directory-grid");

  const cards = window.HOSPITALS_META.map((h) => {
    const data = appData[h.id];
    const emptyBeds = data.beds.filter(b => b.status === "available");
    const emptyGeneral = emptyBeds.filter(b => b.roomType === "general").length;
    const emptyPersonal = emptyBeds.filter(b => b.roomType === "personal").length;
    const emptyIcu = emptyBeds.filter(b => b.roomType === "icu").length;
    const minRate = emptyBeds.length ? Math.min(...emptyBeds.map(b => b.dailyRate)) : h.rates.general;
    return { h, emptyTotal: emptyBeds.length, emptyGeneral, emptyPersonal, emptyIcu, minRate };
  }).filter(item => {
    if (search && !item.h.name.toLowerCase().includes(search) && !item.h.address.toLowerCase().includes(search)) return false;
    if (filter === "personal" && item.emptyPersonal === 0) return false;
    if (filter === "icu" && item.emptyIcu === 0) return false;
    if (filter === "budget" && item.minRate > 1000) return false;
    return true;
  });

  if (!cards.length) {
    grid.innerHTML = `<div class="card"><p>No hospitals match your filter criteria.</p></div>`;
    return;
  }

  grid.innerHTML = cards.map(({ h, emptyTotal, emptyGeneral, emptyPersonal, emptyIcu, minRate }) => `
    <div class="hospital-card">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <h3 style="font-size:1.05rem;">${h.name}</h3>
          <span class="badge ${emptyTotal > 0 ? 'badge-green' : 'badge-red'}">${emptyTotal} / 204 Empty</span>
        </div>
        <p style="font-size:0.8rem;color:var(--muted);margin-top:4px;">${h.type} • ${h.address}</p>
        <p style="font-size:0.8rem;color:var(--muted);margin-top:2px;">Phone: ${h.phone}</p>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;">
          <span class="badge badge-slate">10-Bed General: ${emptyGeneral}</span>
          <span class="badge badge-blue">1-Bed Personal: ${emptyPersonal}</span>
          <span class="badge badge-amber">5-Bed ICU: ${emptyIcu}</span>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:12px;">
        <div>
          <span style="font-size:0.75rem;color:var(--muted);display:block;">Starts from</span>
          <strong style="font-size:1rem;color:var(--primary);">₹${minRate.toLocaleString('en-IN')}/day</strong>
        </div>
        <button class="btn btn-primary btn-sm" onclick="selectPatientHospital('${h.id}')">View Empty Beds →</button>
      </div>
    </div>
  `).join("");
};

window.selectPatientHospital = function(hospitalId) {
  activePatientHospitalId = hospitalId;
  activePatientFloor = 1;
  renderPatientPortal();
};

window.backToHospitalDirectory = function() {
  activePatientHospitalId = null;
  renderPatientPortal();
};

window.setPatientFloor = function(floor) {
  activePatientFloor = floor;
  renderPatientHospitalBeds();
};

window.renderPatientHospitalBeds = function() {
  const h = getHospitalMeta(activePatientHospitalId);
  const data = appData[h.id];
  const maxBudget = Number(document.getElementById("patient-budget-slider").value);
  document.getElementById("patient-budget-label").textContent = `₹${maxBudget.toLocaleString('en-IN')}/day`;
  const roomTypeFilter = document.getElementById("patient-roomtype-filter").value;

  document.getElementById("patient-selected-hospital-title").textContent = h.name;
  document.getElementById("patient-selected-hospital-sub").textContent = `${h.address} • ${h.phone} • Showing ONLY empty/available beds`;

  // Floor buttons
  [1, 2, 3].forEach(f => {
    const btn = document.getElementById(`p-floor-btn-${f}`);
    if (btn) btn.classList.toggle("active", activePatientFloor === f);
  });

  // Only available beds
  const allAvailable = data.beds.filter(b => b.status === "available");
  const floorAvailable = allAvailable.filter(b =>
    b.floor === activePatientFloor &&
    b.dailyRate <= maxBudget &&
    (roomTypeFilter === "all" || b.roomType === roomTypeFilter)
  );

  // Summary KPIs
  const lowest = allAvailable.length ? Math.min(...allAvailable.map(b => b.dailyRate)) : 0;
  document.getElementById("patient-kpi-strip").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Empty Beds (Hospital)</div><div class="kpi-value" style="color:var(--green);">${allAvailable.length}</div><div class="kpi-sub">Out of 204 total beds</div></div>
    <div class="kpi-card"><div class="kpi-label">Empty on Floor ${activePatientFloor}</div><div class="kpi-value">${floorAvailable.length}</div><div class="kpi-sub">Matching your filters</div></div>
    <div class="kpi-card"><div class="kpi-label">Lowest Daily Tariff</div><div class="kpi-value" style="color:var(--primary);">₹${lowest.toLocaleString('en-IN')}</div><div class="kpi-sub">Per day starting rate</div></div>
  `;

  // Group into the 10 rooms of this floor
  const roomsContainer = document.getElementById("patient-rooms-grid");
  let html = "";
  for (let r = 1; r <= 10; r++) {
    const roomNum = `${activePatientFloor}${String(r).padStart(2, '0')}`;
    const roomBeds = floorAvailable.filter(b => b.roomNumber === roomNum);
    const roomType = r <= 6 ? "general" : (r <= 9 ? "personal" : "icu");
    if (roomTypeFilter !== "all" && roomType !== roomTypeFilter) continue;

    const label = roomType === "general" ? "10-Bed General Ward" : (roomType === "personal" ? "1-Bed Personal Private" : "5-Bed Semi-Private / ICU");
    const rate = roomBeds.length ? roomBeds[0].dailyRate : h.rates[roomType];

    html += `
      <div class="room-card type-${roomType}">
        <div class="room-header">
          <div>
            <div class="room-title">Room ${roomNum}</div>
            <div class="room-meta">Floor ${activePatientFloor} • ${label}</div>
          </div>
          <span class="badge ${roomBeds.length ? 'badge-green' : 'badge-slate'}">${roomBeds.length} Empty</span>
        </div>
        <div style="font-size:0.8rem;color:var(--primary);font-weight:700;margin-bottom:8px;">₹${rate.toLocaleString('en-IN')} / day</div>
        ${roomBeds.length ? `
          <div class="bed-tiles">
            ${roomBeds.map(b => `
              <button class="bed-tile available" onclick="openPatientBedModal('${b.id}')" title="Click for details">
                ${b.bedNumber}
              </button>
            `).join("")}
          </div>
        ` : `<p style="font-size:0.8rem;color:var(--muted);padding:8px 0;">No empty beds matching filters in this room.</p>`}
      </div>
    `;
  }
  roomsContainer.innerHTML = html || `<div class="card"><p>No empty beds found for the selected filters.</p></div>`;
};

window.openPatientBedModal = function(bedId) {
  const h = getHospitalMeta(activePatientHospitalId);
  const bed = appData[h.id].beds.find(b => b.id === bedId);
  if (!bed || bed.status !== "available") return;
  const amenities = window.AMENITIES_BY_TYPE[bed.roomType] || [];

  showModal(`Available Bed: ${bed.bedCode}`, `
    <div style="display:grid;gap:10px;font-size:0.9rem;">
      <div style="background:var(--green-bg);color:#166534;padding:10px 14px;border-radius:8px;font-weight:700;">
        ✓ Currently Empty & Ready for Admission
      </div>
      <div><strong>Hospital:</strong> ${h.name}</div>
      <div><strong>Location:</strong> Floor ${bed.floor} • ${bed.wardName} • Room ${bed.roomNumber} • Bed ${bed.bedNumber}</div>
      <div><strong>Daily Tariff:</strong> <span style="color:var(--primary);font-weight:700;">₹${bed.dailyRate.toLocaleString('en-IN')} / day</span></div>
      <div><strong>Amenities Included:</strong>
        <ul style="margin-left:18px;margin-top:4px;color:var(--muted);">
          ${amenities.map(a => `<li>${a}</li>`).join("")}
        </ul>
      </div>
      <div style="border-top:1px solid var(--border);padding-top:10px;font-size:0.82rem;color:var(--muted);">
        To reserve or admit, please contact the hospital admission desk at <strong>${h.phone}</strong> and mention <strong>Room ${bed.roomNumber}, Bed ${bed.bedNumber}</strong>.
      </div>
    </div>
  `);
};

// =========================================================================
// STAFF ADMIN DASHBOARD (5 TABS)
// =========================================================================
window.setAdminTab = function(tab) {
  activeAdminTab = tab;
  renderAdminDashboard();
};

window.setAdminFloor = function(floor) {
  activeAdminFloor = floor;
  renderAdminDashboard();
};

function renderAdminDashboard() {
  const h = getHospitalMeta(currentSession.hospitalId);
  const data = appData[h.id];
  const beds = data.beds;

  document.getElementById("admin-hospital-title").textContent = `${h.name} — Staff Control Center`;
  document.getElementById("admin-hospital-sub").textContent = `${h.address} • 3 Floors • 30 Rooms • 204 Standardized Beds`;

  const available = beds.filter(b => b.status === "available").length;
  const occupied = beds.filter(b => b.status === "occupied").length;
  const reserved = beds.filter(b => b.status === "reserved").length;
  const cleaning = beds.filter(b => b.status === "cleaning").length;
  const occPct = ((occupied / beds.length) * 100).toFixed(1);

  const activeRevenue = beds
    .filter(b => b.status === "occupied" && b.patient)
    .reduce((sum, b) => sum + calcBedTotal(b), 0);

  document.getElementById("admin-kpi-grid").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Total Beds</div><div class="kpi-value">${beds.length}</div><div class="kpi-sub">3 Floors × 68 Beds</div></div>
    <div class="kpi-card"><div class="kpi-label">Available Now</div><div class="kpi-value" style="color:var(--green);">${available}</div><div class="kpi-sub">Visible to Patients</div></div>
    <div class="kpi-card"><div class="kpi-label">Occupied</div><div class="kpi-value" style="color:var(--red);">${occupied}</div><div class="kpi-sub">${occPct}% Occupancy</div></div>
    <div class="kpi-card"><div class="kpi-label">Reserved / Cleaning</div><div class="kpi-value" style="color:var(--amber);">${reserved} / ${cleaning}</div><div class="kpi-sub">Queue & Holds</div></div>
    <div class="kpi-card"><div class="kpi-label">Active Billing</div><div class="kpi-value" style="color:var(--primary);">₹${activeRevenue.toLocaleString('en-IN')}</div><div class="kpi-sub">Running Ward Total</div></div>
  `;

  ["beds", "billing", "analytics", "housekeeping", "logs"].forEach(t => {
    document.getElementById(`tab-btn-${t}`).classList.toggle("active", activeAdminTab === t);
    document.getElementById(`admin-tab-${t}`).classList.toggle("hidden", activeAdminTab !== t);
  });

  if (activeAdminTab === "beds") renderAdminBedsTab(data);
  if (activeAdminTab === "billing") renderAdminBillingTab(data);
  if (activeAdminTab === "analytics") renderAdminAnalyticsTab(data);
  if (activeAdminTab === "housekeeping") renderAdminHousekeepingTab(data);
  if (activeAdminTab === "logs") renderAdminLogsTab(data);
}

function calcBedTotal(bed) {
  if (!bed.patient) return 0;
  const days = Math.max(1, Number(bed.patient.days || 1));
  const extra = (bed.patient.extraCharges || []).reduce((s, c) => s + Number(c.amount || 0), 0);
  return bed.dailyRate * days + extra;
}

function renderAdminBedsTab(data) {
  [1, 2, 3].forEach(f => {
    document.getElementById(`a-floor-btn-${f}`).classList.toggle("active", activeAdminFloor === f);
  });

  const statusFilter = document.getElementById("admin-status-filter").value;
  const typeFilter = document.getElementById("admin-type-filter").value;
  const search = (document.getElementById("admin-bed-search").value || "").toLowerCase();

  const floorBeds = data.beds.filter(b => b.floor === activeAdminFloor);
  const grid = document.getElementById("admin-rooms-grid");

  let html = "";
  for (let r = 1; r <= 10; r++) {
    const roomNum = `${activeAdminFloor}${String(r).padStart(2, '0')}`;
    const roomType = r <= 6 ? "general" : (r <= 9 ? "personal" : "icu");
    if (typeFilter !== "all" && roomType !== typeFilter) continue;

    let roomBeds = floorBeds.filter(b => b.roomNumber === roomNum);
    if (statusFilter !== "all") {
      roomBeds = roomBeds.filter(b => b.status === statusFilter);
    }
    if (search) {
      roomBeds = roomBeds.filter(b =>
        b.bedCode.toLowerCase().includes(search) ||
        b.roomNumber.includes(search) ||
        (b.patient && b.patient.name.toLowerCase().includes(search))
      );
    }

    const label = roomType === "general" ? "10-Bed General Ward" : (roomType === "personal" ? "1-Bed Personal Private" : "5-Bed Semi-Private / ICU");
    const availCount = floorBeds.filter(b => b.roomNumber === roomNum && b.status === "available").length;
    const totalInRoom = roomType === "general" ? 10 : (roomType === "personal" ? 1 : 5);

    html += `
      <div class="room-card type-${roomType}">
        <div class="room-header">
          <div>
            <div class="room-title">Room ${roomNum}</div>
            <div class="room-meta">${label}</div>
          </div>
          <span class="badge badge-slate">${availCount}/${totalInRoom} Free</span>
        </div>
        <div class="bed-tiles">
          ${roomBeds.map(b => `
            <button class="bed-tile ${b.status}" onclick="openAdminBedModal('${b.id}')" title="${b.bedCode} (${b.status})">
              ${b.bedNumber}
            </button>
          `).join("") || `<span style="grid-column:1/-1;font-size:0.78rem;color:var(--muted);">No beds match filter</span>`}
        </div>
      </div>
    `;
  }
  grid.innerHTML = html;
}

window.openAdminBedModal = function(bedId) {
  const data = appData[currentSession.hospitalId];
  const bed = data.beds.find(b => b.id === bedId);
  if (!bed) return;

  if (bed.status === "available") {
    showModal(`Manage Bed ${bed.bedCode} (Available)`, `
      <p style="font-size:0.84rem;color:var(--muted);margin-bottom:12px;">
        Floor ${bed.floor} • ${bed.wardName} • Room ${bed.roomNumber} • Current Rate: <strong>₹${bed.dailyRate}/day</strong>
      </p>
      <form onsubmit="admitPatient(event, '${bed.id}')">
        <div class="form-group"><label>Patient Full Name</label><input class="form-control" id="m-p-name" required placeholder="e.g., Ramesh Kumar"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div class="form-group"><label>Age</label><input type="number" class="form-control" id="m-p-age" required value="35" min="0" max="120"></div>
          <div class="form-group"><label>Phone</label><input class="form-control" id="m-p-phone" required placeholder="98XXXXXXXX"></div>
        </div>
        <div class="form-group"><label>Medical Condition / Notes</label><input class="form-control" id="m-p-cond" required placeholder="e.g., Viral Fever"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div class="form-group"><label>Daily Rate (₹)</label><input type="number" class="form-control" id="m-p-rate" required value="${bed.dailyRate}" min="0"></div>
          <div class="form-group"><label>Advance Deposit (₹)</label><input type="number" class="form-control" id="m-p-paid" required value="0" min="0"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
          <button type="submit" class="btn btn-primary">Admit Patient</button>
          <button type="button" class="btn btn-outline" onclick="quickSetStatus('${bed.id}', 'reserved')">Reserve Bed</button>
          <button type="button" class="btn btn-outline" onclick="quickSetStatus('${bed.id}', 'cleaning')">Mark Cleaning</button>
        </div>
      </form>
    `);
  } else if (bed.status === "occupied") {
    const p = bed.patient || {};
    const total = calcBedTotal(bed);
    const paid = Number(p.paidAmount || 0);
    const balance = Math.max(0, total - paid);
    const availableTargets = data.beds.filter(b => b.status === "available");

    showModal(`Occupied Bed ${bed.bedCode}`, `
      <div style="background:var(--surface-alt);padding:12px;border-radius:8px;margin-bottom:12px;font-size:0.86rem;">
        <div><strong>Patient:</strong> ${p.name} (${p.age} yrs) • ${p.phone}</div>
        <div><strong>Condition:</strong> ${p.condition}</div>
        <div><strong>Stay:</strong> ${p.days || 1} day(s) @ ₹${bed.dailyRate}/day</div>
        <div style="margin-top:6px;display:flex;gap:12px;flex-wrap:wrap;">
          <span><strong>Total:</strong> ₹${total.toLocaleString('en-IN')}</span>
          <span style="color:var(--green);"><strong>Paid:</strong> ₹${paid.toLocaleString('en-IN')}</span>
          <span style="color:var(--red);"><strong>Balance:</strong> ₹${balance.toLocaleString('en-IN')}</span>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
        <div>
          <label style="font-size:0.75rem;font-weight:600;">Add Extra Charge (₹)</label>
          <div style="display:flex;gap:6px;margin-top:4px;">
            <input type="number" id="m-extra-amt" class="form-control" placeholder="₹ Amount">
            <button class="btn btn-outline btn-sm" onclick="addExtraCharge('${bed.id}')">Add</button>
          </div>
        </div>
        <div>
          <label style="font-size:0.75rem;font-weight:600;">Record Payment (₹)</label>
          <div style="display:flex;gap:6px;margin-top:4px;">
            <input type="number" id="m-pay-amt" class="form-control" placeholder="₹ Paid">
            <button class="btn btn-outline btn-sm" onclick="recordPayment('${bed.id}')">Pay</button>
          </div>
        </div>
      </div>

      <div style="margin-bottom:14px;">
        <label style="font-size:0.75rem;font-weight:600;">Transfer Patient to Another Empty Bed</label>
        <div style="display:flex;gap:6px;margin-top:4px;">
          <select id="m-transfer-target" class="form-control">
            <option value="">-- Select Empty Bed --</option>
            ${availableTargets.slice(0, 60).map(t => `<option value="${t.id}">Floor ${t.floor} • ${t.bedCode} (₹${t.dailyRate}/d)</option>`).join("")}
          </select>
          <button class="btn btn-accent btn-sm" onclick="transferPatient('${bed.id}')">Transfer</button>
        </div>
      </div>

      <div style="display:flex;gap:8px;justify-content:space-between;border-top:1px solid var(--border);padding-top:12px;">
        <button class="btn btn-outline btn-sm" onclick="incrementStayDay('${bed.id}')">+1 Stay Day</button>
        <button class="btn btn-danger" onclick="dischargePatient('${bed.id}')">Discharge & Generate Invoice</button>
      </div>
    `);
  } else if (bed.status === "reserved") {
    showModal(`Reserved Bed ${bed.bedCode}`, `
      <p style="margin-bottom:14px;font-size:0.9rem;">This bed is currently <strong>Reserved</strong>.</p>
      <div style="display:flex;gap:10px;">
        <button class="btn btn-primary" onclick="quickSetStatus('${bed.id}', 'available')">Release Back to Available</button>
        <button class="btn btn-outline" onclick="quickSetStatus('${bed.id}', 'cleaning')">Move to Cleaning</button>
      </div>
    `);
  } else {
    showModal(`Housekeeping — Bed ${bed.bedCode}`, `
      <p style="margin-bottom:14px;font-size:0.9rem;">This bed is currently in the <strong>Housekeeping / Sanitization Queue</strong>.</p>
      <button class="btn btn-primary" onclick="quickSetStatus('${bed.id}', 'available')">✓ Mark Clean & Available</button>
    `);
  }
};

function addLog(hospitalId, action) {
  appData[hospitalId].logs.unshift({
    time: new Date().toLocaleString(),
    staff: currentSession.staffId,
    role: currentSession.staffRole,
    action
  });
  if (appData[hospitalId].logs.length > 200) appData[hospitalId].logs.pop();
}

window.admitPatient = async function(e, bedId) {
  e.preventDefault();
  const hId = currentSession.hospitalId;
  const bed = appData[hId].beds.find(b => b.id === bedId);
  bed.dailyRate = Number(document.getElementById("m-p-rate").value);
  bed.status = "occupied";
  bed.patient = {
    name: document.getElementById("m-p-name").value.trim(),
    age: Number(document.getElementById("m-p-age").value),
    phone: document.getElementById("m-p-phone").value.trim(),
    condition: document.getElementById("m-p-cond").value.trim(),
    admittedAt: new Date().toISOString(),
    days: 1,
    extraCharges: [],
    paidAmount: Number(document.getElementById("m-p-paid").value || 0),
    admittedBy: `${currentSession.staffId} (${currentSession.staffRole})`
  };
  addLog(hId, `Admitted ${bed.patient.name} to ${bed.bedCode} (₹${bed.dailyRate}/day)`);
  await saveHospitalData(hId);
  closeModal();
  renderAdminDashboard();
  showToast(`Admitted ${bed.patient.name} to ${bed.bedCode}`);
};

window.quickSetStatus = async function(bedId, status) {
  const hId = currentSession.hospitalId;
  const bed = appData[hId].beds.find(b => b.id === bedId);
  bed.status = status;
  if (status === "available" || status === "cleaning") bed.patient = null;
  addLog(hId, `Updated ${bed.bedCode} status to ${status.toUpperCase()}`);
  await saveHospitalData(hId);
  closeModal();
  renderAdminDashboard();
  showToast(`${bed.bedCode} marked as ${status}`);
};

window.addExtraCharge = async function(bedId) {
  const amt = Number(document.getElementById("m-extra-amt").value);
  if (!amt || amt <= 0) return showToast("Enter a valid charge amount.");
  const hId = currentSession.hospitalId;
  const bed = appData[hId].beds.find(b => b.id === bedId);
  bed.patient.extraCharges.push({ desc: "Clinical / Lab Charge", amount: amt, date: new Date().toLocaleDateString() });
  addLog(hId, `Added ₹${amt} extra charge to ${bed.bedCode} (${bed.patient.name})`);
  await saveHospitalData(hId);
  openAdminBedModal(bedId);
  renderAdminDashboard();
};

window.recordPayment = async function(bedId) {
  const amt = Number(document.getElementById("m-pay-amt").value);
  if (!amt || amt <= 0) return showToast("Enter a valid payment amount.");
  const hId = currentSession.hospitalId;
  const bed = appData[hId].beds.find(b => b.id === bedId);
  bed.patient.paidAmount = Number(bed.patient.paidAmount || 0) + amt;
  addLog(hId, `Recorded ₹${amt} payment for ${bed.bedCode} (${bed.patient.name})`);
  await saveHospitalData(hId);
  openAdminBedModal(bedId);
  renderAdminDashboard();
};

window.incrementStayDay = async function(bedId) {
  const hId = currentSession.hospitalId;
  const bed = appData[hId].beds.find(b => b.id === bedId);
  bed.patient.days = Number(bed.patient.days || 1) + 1;
  addLog(hId, `Extended stay for ${bed.patient.name} (${bed.bedCode}) to ${bed.patient.days} days`);
  await saveHospitalData(hId);
  openAdminBedModal(bedId);
  renderAdminDashboard();
};

window.transferPatient = async function(fromBedId) {
  const toBedId = document.getElementById("m-transfer-target").value;
  if (!toBedId) return showToast("Please select a target empty bed.");
  const hId = currentSession.hospitalId;
  const fromBed = appData[hId].beds.find(b => b.id === fromBedId);
  const toBed = appData[hId].beds.find(b => b.id === toBedId);
  if (!toBed || toBed.status !== "available") return showToast("Selected bed is no longer available.");

  toBed.patient = fromBed.patient;
  toBed.status = "occupied";
  fromBed.patient = null;
  fromBed.status = "cleaning";

  addLog(hId, `Transferred ${toBed.patient.name} from ${fromBed.bedCode} to ${toBed.bedCode}`);
  await saveHospitalData(hId);
  closeModal();
  renderAdminDashboard();
  showToast(`Transferred patient to ${toBed.bedCode}`);
};

window.dischargePatient = async function(bedId) {
  const hId = currentSession.hospitalId;
  const h = getHospitalMeta(hId);
  const bed = appData[hId].beds.find(b => b.id === bedId);
  const total = calcBedTotal(bed);
  const paid = Number(bed.patient.paidAmount || 0);

  const invoice = {
    invoiceNo: `INV-${Date.now().toString().slice(-6)}`,
    hospitalName: h.name,
    hospitalAddress: h.address,
    hospitalPhone: h.phone,
    patientName: bed.patient.name,
    bedCode: bed.bedCode,
    wardName: bed.wardName,
    days: bed.patient.days || 1,
    dailyRate: bed.dailyRate,
    extraTotal: (bed.patient.extraCharges || []).reduce((s, c) => s + Number(c.amount || 0), 0),
    totalAmount: total,
    paidAmount: paid,
    balanceDue: Math.max(0, total - paid),
    dischargedAt: new Date().toLocaleString(),
    dischargedBy: `${currentSession.staffName} (${currentSession.staffRole})`
  };

  appData[hId].invoices.unshift(invoice);
  addLog(hId, `Discharged ${invoice.patientName} from ${bed.bedCode} (Invoice ${invoice.invoiceNo}, ₹${total})`);
  bed.patient = null;
  bed.status = "cleaning";

  await saveHospitalData(hId);
  renderAdminDashboard();
  openInvoiceModal(invoice);
};

window.openInvoiceModal = function(inv) {
  showModal(`Hospital Invoice — ${inv.invoiceNo}`, `
    <div id="printable-invoice" style="border:1px solid var(--border);border-radius:10px;padding:18px;">
      <div style="border-bottom:2px solid var(--primary);padding-bottom:10px;margin-bottom:12px;">
        <h3 style="color:var(--primary);">${inv.hospitalName}</h3>
        <div style="font-size:0.78rem;color:var(--muted);">${inv.hospitalAddress} • ${inv.hospitalPhone}</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.85rem;margin-bottom:14px;">
        <div><strong>Invoice No:</strong> ${inv.invoiceNo}</div>
        <div><strong>Date:</strong> ${inv.dischargedAt}</div>
        <div><strong>Patient:</strong> ${inv.patientName}</div>
        <div><strong>Bed / Ward:</strong> ${inv.bedCode} (${inv.wardName})</div>
      </div>
      <table style="margin-bottom:12px;">
        <thead><tr><th>Description</th><th>Amount (₹)</th></tr></thead>
        <tbody>
          <tr><td>Bed Tariff (${inv.days} day × ₹${inv.dailyRate})</td><td>₹${(inv.days * inv.dailyRate).toLocaleString('en-IN')}</td></tr>
          <tr><td>Extra Clinical / Lab Charges</td><td>₹${inv.extraTotal.toLocaleString('en-IN')}</td></tr>
          <tr><td><strong>Total Bill</strong></td><td><strong>₹${inv.totalAmount.toLocaleString('en-IN')}</strong></td></tr>
          <tr><td>Amount Paid</td><td>₹${inv.paidAmount.toLocaleString('en-IN')}</td></tr>
          <tr><td><strong>Balance Due</strong></td><td><strong>₹${inv.balanceDue.toLocaleString('en-IN')}</strong></td></tr>
        </tbody>
      </table>
      <div style="font-size:0.78rem;color:var(--muted);">Authorized By: ${inv.dischargedBy}</div>
    </div>
    <div style="margin-top:14px;display:flex;justify-content:flex-end;gap:8px;">
      <button class="btn btn-primary" onclick="window.print()">Print Receipt</button>
      <button class="btn btn-outline" onclick="closeModal()">Close</button>
    </div>
  `);
};

// =========================================================================
// TAB 2: BILLING & REVENUE
// =========================================================================
function renderAdminBillingTab(data) {
  const occupied = data.beds.filter(b => b.status === "occupied" && b.patient);
  document.getElementById("running-bills-tbody").innerHTML = occupied.map(b => {
    const total = calcBedTotal(b);
    const paid = Number(b.patient.paidAmount || 0);
    const bal = Math.max(0, total - paid);
    return `
      <tr>
        <td><strong>${b.patient.name}</strong></td>
        <td>${b.bedCode} (F${b.floor})</td>
        <td>₹${b.dailyRate}/d × ${b.patient.days || 1}d</td>
        <td>₹${total.toLocaleString('en-IN')}</td>
        <td style="color:var(--green);">₹${paid.toLocaleString('en-IN')}</td>
        <td style="color:var(--red);font-weight:700;">₹${bal.toLocaleString('en-IN')}</td>
        <td><button class="btn btn-outline btn-sm" onclick="openAdminBedModal('${b.id}')">Manage</button></td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="7">No active running bills.</td></tr>`;

  document.getElementById("invoices-tbody").innerHTML = data.invoices.map((inv, idx) => `
    <tr>
      <td><strong>${inv.invoiceNo}</strong></td>
      <td>${inv.patientName}</td>
      <td>${inv.bedCode}</td>
      <td>₹${inv.totalAmount.toLocaleString('en-IN')}</td>
      <td>${inv.dischargedAt}</td>
      <td><button class="btn btn-outline btn-sm" onclick="printSavedInvoice(${idx})">Print</button></td>
    </tr>
  `).join("") || `<tr><td colspan="6">No discharged invoices yet.</td></tr>`;
}

window.printSavedInvoice = function(idx) {
  const inv = appData[currentSession.hospitalId].invoices[idx];
  if (inv) openInvoiceModal(inv);
};

window.exportBillingCSV = function() {
  const h = getHospitalMeta(currentSession.hospitalId);
  const occupied = appData[h.id].beds.filter(b => b.status === "occupied" && b.patient);
  let csv = "Hospital,Bed,Floor,Room,Patient,Days,DailyRateINR,TotalBillINR,PaidINR,BalanceINR
";
  occupied.forEach(b => {
    const total = calcBedTotal(b);
    const paid = Number(b.patient.paidAmount || 0);
    csv += `"${h.name}","${b.bedCode}",${b.floor},"${b.roomNumber}","${b.patient.name}",${b.patient.days || 1},${b.dailyRate},${total},${paid},${Math.max(0, total - paid)}
`;
  });
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${h.id}_billing_report.csv`;
  link.click();
  showToast("Billing CSV exported!");
};

// =========================================================================
// TAB 3: ANALYTICS
// =========================================================================
function renderAdminAnalyticsTab(data) {
  const types = [
    { key: "general", label: "10-Bed General Wards (18 Rooms • 180 Beds)" },
    { key: "personal", label: "1-Bed Personal Private Rooms (9 Rooms • 9 Beds)" },
    { key: "icu", label: "5-Bed Semi-Private / ICU (3 Rooms • 15 Beds)" }
  ];

  document.getElementById("analytics-roomtype-list").innerHTML = types.map(t => {
    const subset = data.beds.filter(b => b.roomType === t.key);
    const occ = subset.filter(b => b.status === "occupied").length;
    const pct = subset.length ? Math.round((occ / subset.length) * 100) : 0;
    const dailyRev = subset.filter(b => b.status === "occupied").reduce((s, b) => s + b.dailyRate, 0);
    return `
      <div class="card" style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
          <strong>${t.label}</strong>
          <span>${occ} / ${subset.length} Occupied (${pct}%) • Daily Run Rate: <strong>₹${dailyRev.toLocaleString('en-IN')}/day</strong></span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
      </div>
    `;
  }).join("");

  document.getElementById("analytics-floor-list").innerHTML = [1, 2, 3].map(f => {
    const subset = data.beds.filter(b => b.floor === f);
    const occ = subset.filter(b => b.status === "occupied").length;
    const free = subset.filter(b => b.status === "available").length;
    const pct = Math.round((occ / subset.length) * 100);
    return `
      <div class="card" style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;">
          <strong>Floor ${f} (10 Rooms • 68 Beds)</strong>
          <span>${occ} Occupied • <strong style="color:var(--green);">${free} Available</strong> (${pct}%)</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
      </div>
    `;
  }).join("");
}

// =========================================================================
// TAB 4: HOUSEKEEPING QUEUE
// =========================================================================
function renderAdminHousekeepingTab(data) {
  const cleaning = data.beds.filter(b => b.status === "cleaning");
  document.getElementById("housekeeping-tbody").innerHTML = cleaning.map(b => `
    <tr>
      <td><strong>${b.bedCode}</strong></td>
      <td>Floor ${b.floor} • Room ${b.roomNumber}</td>
      <td>${b.wardName}</td>
      <td><span class="badge badge-blue">Needs Sanitization</span></td>
      <td><button class="btn btn-primary btn-sm" onclick="quickSetStatus('${b.id}', 'available')">✓ Mark Clean & Ready</button></td>
    </tr>
  `).join("") || `<tr><td colspan="5">All beds are sanitized! Housekeeping queue is empty.</td></tr>`;
}

// =========================================================================
// TAB 5: ACTIVITY LOG
// =========================================================================
function renderAdminLogsTab(data) {
  document.getElementById("logs-tbody").innerHTML = data.logs.map(l => `
    <tr>
      <td style="white-space:nowrap;">${l.time}</td>
      <td><strong>${l.staff}</strong> (${l.role})</td>
      <td>${l.action}</td>
    </tr>
  `).join("");
}

// =========================================================================
// CLOUD SYNC SETTINGS MODAL
// =========================================================================
window.openCloudSettingsModal = function() {
  const current = getEffectiveFirebaseConfig();
  showModal("24/7 Cloud Sync Settings (Firebase Firestore)", `
    <p style="font-size:0.84rem;color:var(--muted);margin-bottom:12px;">
      Paste your Firebase Web App config JSON below to enable live 24/7 multi-device synchronization across phones and PCs. Leave blank to use built-in Local Real-Time Sync.
    </p>
    <textarea id="fb-config-input" class="form-control" rows="7" placeholder='{"apiKey":"...","authDomain":"...","projectId":"..."}'>${current ? JSON.stringify(current, null, 2) : ""}</textarea>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
      <button class="btn btn-outline btn-sm" onclick="clearCloudConfig()">Reset to Local Sync</button>
      <button class="btn btn-primary btn-sm" onclick="saveCloudConfig()">Save & Connect</button>
    </div>
  `);
};

window.saveCloudConfig = async function() {
  try {
    const raw = document.getElementById("fb-config-input").value.trim();
    const parsed = JSON.parse(raw);
    if (!parsed.apiKey || !parsed.projectId) throw new Error("Missing apiKey or projectId");
    localStorage.setItem(FB_LOCAL_KEY, JSON.stringify(parsed));
    closeModal();
    showToast("Firebase config saved! Connecting...");
    await tryInitFirebase();
  } catch (err) {
    showToast("Invalid JSON config. Check brackets and quotes.");
  }
};

window.clearCloudConfig = function() {
  localStorage.removeItem(FB_LOCAL_KEY);
  closeModal();
  location.reload();
};

// =========================================================================
// MODAL & TOAST UTILITIES
// =========================================================================
function showModal(title, bodyHtml) {
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = bodyHtml;
  document.getElementById("app-modal").classList.remove("hidden");
}

window.closeModal = function() {
  document.getElementById("app-modal").classList.add("hidden");
};

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("app-toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

document.addEventListener("DOMContentLoaded", initApp);
