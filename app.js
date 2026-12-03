import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDoc,
  addDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  getActiveFirebaseConfig,
  saveFirebaseConfig,
  clearFirebaseConfig
} from "./firebase-config.js";

// =========================================================================
// GLOBAL STATE
// =========================================================================
let auth = null;
let db = null;
let currentUser = null;
let currentUserProfile = null;
let selectedAuthRole = "patient";
let isSignupMode = false;

let hospitals = [];
let bookings = [];
let ambulances = [];
let osmHospitals = [];

let userCoords = { lat: 14.4644, lng: 75.9218 }; // Updated via real GPS or Nominatim search
let patientMap = null;
let mapMarkersLayer = null;
let routeLayer = null;

let selectedAdminHospitalId = null;
let selectedAdminFloor = 1;
let floorChartInstance = null;
let roomChartInstance = null;

const BED_STATUS_CYCLE = ["Available", "Reserved", "Occupied", "Cleaning"];

// =========================================================================
// UTILITIES
// =========================================================================
function toast(msg, type = "info") {
  const box = document.getElementById("toastBox");
  const el = document.createElement("div");
  const colors = {
    info: "bg-slate-800 border-cyan-500/50 text-cyan-200",
    success: "bg-emerald-950/90 border-emerald-500/60 text-emerald-200",
    error: "bg-rose-950/90 border-rose-500/60 text-rose-200"
  };
  el.className = `px-4 py-3 rounded-xl border text-xs font-semibold shadow-xl backdrop-blur ${colors[type] || colors.info}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Standardized 10-Room / 68-Bed per Floor Generator (3 Floors = 204 Beds)
function generateStandardizedBeds(numFloors = 3) {
  const beds = [];
  for (let floor = 1; floor <= numFloors; floor++) {
    // 6 Rooms x 10 Beds (General Wards W-10A / W-10B)
    for (let r = 1; r <= 6; r++) {
      const roomNum = `${floor}0${r}`;
      const ward = r <= 3 ? `F${floor}-W10A` : `F${floor}-W10B`;
      for (let b = 1; b <= 10; b++) {
        beds.push({
          id: `F${floor}-R${roomNum}-B${b}`,
          floor,
          ward,
          room: `Room ${roomNum}`,
          bedNumber: `B-${String(b).padStart(2, "0")}`,
          type: "General",
          roomCapacity: 10,
          tariff: 1400,
          status: "Available"
        });
      }
    }
    // 3 Rooms x 1 Personal Bed (Private Suites W-PVT)
    for (let r = 7; r <= 9; r++) {
      const roomNum = `${floor}0${r}`;
      beds.push({
        id: `F${floor}-R${roomNum}-B1`,
        floor,
        ward: `F${floor}-WPVT`,
        room: `Room ${roomNum}`,
        bedNumber: "PVT-01",
        type: "Private",
        roomCapacity: 1,
        tariff: 5200,
        status: "Available"
      });
    }
    // 1 Room x 5 Beds (Semi-Private / HDU W-5S)
    const roomNum10 = `${floor}10`;
    for (let b = 1; b <= 5; b++) {
      beds.push({
        id: `F${floor}-R${roomNum10}-B${b}`,
        floor,
        ward: `F${floor}-W5S`,
        room: `Room ${roomNum10}`,
        bedNumber: `SP-0${b}`,
        type: "Semi-Private",
        roomCapacity: 5,
        tariff: 2800,
        status: "Available"
      });
    }
  }
  return beds;
}

// =========================================================================
// BOOTSTRAP & FIREBASE SETUP
// =========================================================================
function boot() {
  const cfg = getActiveFirebaseConfig();
  if (!cfg) {
    document.getElementById("setupScreen").classList.remove("hidden");
    bindSetupScreen();
    return;
  }

  try {
    const app = initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app);
    bindAuthUI();
    bindAppUI();

    onAuthStateChanged(auth, async (user) => {
      if (!user) {
        currentUser = null;
        currentUserProfile = null;
        document.getElementById("appShell").classList.add("hidden");
        document.getElementById("authScreen").classList.remove("hidden");
        return;
      }

      currentUser = user;
      const userSnap = await getDoc(doc(db, "users", user.uid));
      if (userSnap.exists()) {
        currentUserProfile = userSnap.data();
      } else {
        currentUserProfile = {
          uid: user.uid,
          email: user.email,
          name: user.email.split("@")[0],
          phone: "",
          role: selectedAuthRole
        };
        await setDoc(doc(db, "users", user.uid), currentUserProfile);
      }

      document.getElementById("authScreen").classList.add("hidden");
      document.getElementById("appShell").classList.remove("hidden");
      document.getElementById("userEmailLabel").textContent = currentUserProfile.email;
      document.getElementById("roleBadge").textContent =
        currentUserProfile.role === "admin" ? "Hospital Admin" : "Patient";

      if (currentUserProfile.role === "admin") {
        document.getElementById("patientPortal").classList.add("hidden");
        document.getElementById("adminPortal").classList.remove("hidden");
      } else {
        document.getElementById("adminPortal").classList.add("hidden");
        document.getElementById("patientPortal").classList.remove("hidden");
        initPatientMap();
        detectUserLocation();
      }

      subscribeRealtimeData();
    });
  } catch (err) {
    console.error(err);
    toast("Firebase config invalid. Please re-enter credentials.", "error");
    clearFirebaseConfig();
    document.getElementById("setupScreen").classList.remove("hidden");
    bindSetupScreen();
  }
}

function bindSetupScreen() {
  document.getElementById("saveFirebaseConfigBtn").onclick = () => {
    const raw = document.getElementById("firebaseConfigInput").value.trim();
    if (!raw) return toast("Please paste your Firebase config JSON.", "error");
    try {
      // Support both strict JSON and JS object snippet
      const cleaned = raw
        .replace(/const\s+\w+\s*=\s*/, "")
        .replace(/;\s*$/, "")
        .replace(/(\w+)\s*:/g, '"$1":')
        .replace(/'/g, '"');
      const parsed = JSON.parse(cleaned);
      if (!parsed.apiKey || !parsed.projectId) {
        return toast("Config must include apiKey and projectId.", "error");
      }
      saveFirebaseConfig(parsed);
      location.reload();
    } catch (e) {
      toast("Invalid JSON format. Copy the firebaseConfig object cleanly.", "error");
    }
  };
}

// =========================================================================
// AUTH UI
// =========================================================================
function bindAuthUI() {
  const rolePatientBtn = document.getElementById("rolePatientBtn");
  const roleAdminBtn = document.getElementById("roleAdminBtn");
  const modeLoginBtn = document.getElementById("modeLoginBtn");
  const modeSignupBtn = document.getElementById("modeSignupBtn");
  const submitBtn = document.getElementById("authSubmitBtn");

  function refreshAuthLabels() {
    rolePatientBtn.className =
      selectedAuthRole === "patient"
        ? "py-2.5 rounded-xl text-xs font-bold bg-teal-500 text-slate-950 transition"
        : "py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition";
    roleAdminBtn.className =
      selectedAuthRole === "admin"
        ? "py-2.5 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 transition"
        : "py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition";

    modeLoginBtn.className = !isSignupMode
      ? "text-teal-400 border-b-2 border-teal-400 pb-2 -mb-2.5"
      : "text-slate-400 hover:text-white pb-2 -mb-2.5";
    modeSignupBtn.className = isSignupMode
      ? "text-teal-400 border-b-2 border-teal-400 pb-2 -mb-2.5"
      : "text-slate-400 hover:text-white pb-2 -mb-2.5";

    document.getElementById("signupNameWrap").classList.toggle("hidden", !isSignupMode);
    document.getElementById("signupPhoneWrap").classList.toggle("hidden", !isSignupMode);

    const roleLabel = selectedAuthRole === "admin" ? "Hospital Admin" : "Patient";
    submitBtn.textContent = isSignupMode
      ? `Create ${roleLabel} Account`
      : `Sign In as ${roleLabel}`;
  }

  rolePatientBtn.onclick = () => {
    selectedAuthRole = "patient";
    refreshAuthLabels();
  };
  roleAdminBtn.onclick = () => {
    selectedAuthRole = "admin";
    refreshAuthLabels();
  };
  modeLoginBtn.onclick = () => {
    isSignupMode = false;
    refreshAuthLabels();
  };
  modeSignupBtn.onclick = () => {
    isSignupMode = true;
    refreshAuthLabels();
  };

  document.getElementById("resetConfigLink").onclick = () => {
    clearFirebaseConfig();
    location.reload();
  };

  document.getElementById("authForm").onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;
    const name = document.getElementById("authName").value.trim();
    const phone = document.getElementById("authPhone").value.trim();

    submitBtn.disabled = true;
    try {
      if (isSignupMode) {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await setDoc(doc(db, "users", cred.user.uid), {
          uid: cred.user.uid,
          email,
          name: name || email.split("@")[0],
          phone,
          role: selectedAuthRole,
          createdAt: serverTimestamp()
        });
        toast("Account created successfully!", "success");
      } else {
        await signInWithEmailAndPassword(auth, email, password);
        toast("Signed in!", "success");
      }
    } catch (err) {
      toast(err.message.replace("Firebase: ", ""), "error");
    } finally {
      submitBtn.disabled = false;
    }
  };
}

// =========================================================================
// REALTIME FIRESTORE LISTENERS
// =========================================================================
let unsubHospitals = null;
let unsubBookings = null;
let unsubAmbulances = null;

function subscribeRealtimeData() {
  if (unsubHospitals) unsubHospitals();
  if (unsubBookings) unsubBookings();
  if (unsubAmbulances) unsubAmbulances();

  unsubHospitals = onSnapshot(collection(db, "hospitals"), (snap) => {
    hospitals = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!selectedAdminHospitalId && hospitals.length > 0) {
      selectedAdminHospitalId = hospitals[0].id;
    }
    renderAll();
  });

  unsubBookings = onSnapshot(
    query(collection(db, "bookings"), orderBy("createdAt", "desc")),
    (snap) => {
      bookings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAll();
    }
  );

  unsubAmbulances = onSnapshot(
    query(collection(db, "ambulances"), orderBy("createdAt", "desc")),
    (snap) => {
      ambulances = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAll();
    }
  );
}

function renderAll() {
  if (!currentUserProfile) return;
  if (currentUserProfile.role === "admin") {
    renderAdminPortal();
  } else {
    renderPatientPortal();
  }
}

// =========================================================================
// APP NAVIGATION & COMMON EVENTS
// =========================================================================
function bindAppUI() {
  document.getElementById("logoutBtn").onclick = () => signOut(auth);

  // Patient tabs
  document.querySelectorAll(".ptab-btn").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.ptab;
      document.querySelectorAll(".ptab-btn").forEach((b) => {
        b.className =
          b.dataset.ptab === target
            ? "ptab-btn px-4 py-2 rounded-xl text-xs font-bold bg-teal-500 text-slate-950"
            : "ptab-btn px-4 py-2 rounded-xl text-xs font-bold bg-slate-800/80 text-slate-300 hover:text-white";
      });
      ["discover", "bookings", "ambulance"].forEach((t) => {
        document.getElementById(`ptab-${t}`).classList.toggle("hidden", t !== target);
      });
      if (target === "discover" && patientMap) {
        setTimeout(() => patientMap.invalidateSize(), 120);
      }
    };
  });

  // Admin tabs
  document.querySelectorAll(".atab-btn").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.atab;
      document.querySelectorAll(".atab-btn").forEach((b) => {
        b.className =
          b.dataset.atab === target
            ? "atab-btn px-3.5 py-2 rounded-xl text-xs font-bold bg-teal-500 text-slate-950"
            : "atab-btn px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-300";
      });
      ["matrix", "queue", "ambulances", "analytics"].forEach((t) => {
        document.getElementById(`atab-${t}`).classList.toggle("hidden", t !== target);
      });
      if (target === "analytics") renderAnalyticsCharts();
    };
  });

  document.getElementById("useGpsBtn").onclick = detectUserLocation;
  document.getElementById("searchLocationBtn").onclick = searchLocationNominatim;
  document.getElementById("roomTypeFilter").onchange = renderPatientPortal;
  document.getElementById("openSosModalBtn").onclick = openSosModal;
  document.getElementById("requestAmbulanceBtn").onclick = requestRealAmbulance;

  // Admin controls
  document.getElementById("adminHospitalSelect").onchange = (e) => {
    selectedAdminHospitalId = e.target.value;
    selectedAdminFloor = 1;
    renderAdminPortal();
  };
  document.getElementById("adminRoomFilter").onchange = renderAdminMatrix;
  document.getElementById("openRegisterHospitalBtn").onclick = openRegisterHospitalModal;
  document.getElementById("openAddBedBtn").onclick = openAddBedModal;
  document.getElementById("resetFloorBtn").onclick = resetSelectedFloor;
  document.getElementById("transferOverflowBtn").onclick = transferOverflowBooking;

  // Close modal on backdrop click
  document.getElementById("modalBackdrop").onclick = (e) => {
    if (e.target.id === "modalBackdrop") closeModal();
  };
}

function openModal(html) {
  const content = document.getElementById("modalContent");
  content.innerHTML = html;
  document.getElementById("modalBackdrop").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modalBackdrop").classList.add("hidden");
}

// =========================================================================
// REAL MAP, GEOLOCATION, NOMINATIM, OVERPASS & OSRM ROUTING
// =========================================================================
function initPatientMap() {
  if (patientMap) return;
  patientMap = L.map("patientMap").setView([userCoords.lat, userCoords.lng], 13);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(patientMap);
  mapMarkersLayer = L.layerGroup().addTo(patientMap);
  routeLayer = L.layerGroup().addTo(patientMap);
}

function detectUserLocation() {
  if (!navigator.geolocation) {
    fetchOsmHospitals(userCoords.lat, userCoords.lng);
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (patientMap) patientMap.setView([userCoords.lat, userCoords.lng], 13);
      toast("GPS location updated!", "success");
      fetchOsmHospitals(userCoords.lat, userCoords.lng);
      renderPatientPortal();
    },
    () => {
      fetchOsmHospitals(userCoords.lat, userCoords.lng);
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

async function searchLocationNominatim() {
  const q = document.getElementById("locationSearchInput").value.trim();
  if (!q) return;
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
    );
    const data = await res.json();
    if (!data.length) return toast("Location not found on OpenStreetMap.", "error");
    userCoords = { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    if (patientMap) patientMap.setView([userCoords.lat, userCoords.lng], 13);
    toast(`Moved to ${data[0].display_name.split(",")[0]}`, "success");
    fetchOsmHospitals(userCoords.lat, userCoords.lng);
    renderPatientPortal();
  } catch (e) {
    toast("Failed to search location.", "error");
  }
}

async function fetchOsmHospitals(lat, lng) {
  const overpassQuery = `[out:json][timeout:15];(node["amenity"="hospital"](around:10000,${lat},${lng});way["amenity"="hospital"](around:10000,${lat},${lng}););out center 18;`;
  try {
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      body: overpassQuery
    });
    const data = await res.json();
    osmHospitals = (data.elements || [])
      .map((el) => {
        const hLat = el.lat ?? el.center?.lat;
        const hLng = el.lon ?? el.center?.lon;
        return {
          osmId: el.id,
          name: el.tags?.name || "Unnamed Local Hospital",
          address: el.tags?.["addr:full"] || el.tags?.["addr:street"] || "OpenStreetMap Verified",
          phone: el.tags?.phone || el.tags?.["contact:phone"] || "",
          lat: hLat,
          lng: hLng,
          distanceKm: hLat && hLng ? haversineKm(lat, lng, hLat, hLng) : 0
        };
      })
      .filter((h) => h.lat && h.lng)
      .sort((a, b) => a.distanceKm - b.distanceKm);
    renderPatientPortal();
  } catch (e) {
    console.warn("Overpass fetch skipped:", e);
  }
}

async function drawOsrmRoute(destLat, destLng, destName) {
  if (!patientMap) return;
  routeLayer.clearLayers();
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${userCoords.lng},${userCoords.lat};${destLng},${destLat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    const data = await res.json();
    if (!data.routes?.length) return;
    const route = data.routes[0];
    const km = (route.distance / 1000).toFixed(1);
    const mins = Math.max(1, Math.round(route.duration / 60));
    const latLngs = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
    L.polyline(latLngs, { color: "#14b8a6", weight: 5, opacity: 0.9 }).addTo(routeLayer);
    patientMap.fitBounds(L.latLngBounds(latLngs), { padding: [40, 40] });
    document.getElementById("routeInfoBadge").textContent =
      `Route to ${destName}: ${km} km • ~${mins} min drive (OSRM Live)`;
  } catch (e) {
    toast("Could not fetch OSRM route.", "error");
  }
}

// =========================================================================
// PATIENT PORTAL RENDERING & ACTIONS
// =========================================================================
function renderPatientPortal() {
  const filterType = document.getElementById("roomTypeFilter").value;
  let totalAvailable = 0;

  const cardsHtml = hospitals
    .map((h) => {
      const beds = h.beds || [];
      const matchingAvailable = beds.filter(
        (b) => b.status === "Available" && (filterType === "all" || b.type === filterType)
      );
      totalAvailable += matchingAvailable.length;
      const dist = h.lat && h.lng ? haversineKm(userCoords.lat, userCoords.lng, h.lat, h.lng).toFixed(1) : "—";
      const minTariff = matchingAvailable.length
        ? Math.min(...matchingAvailable.map((b) => b.tariff || 1400))
        : 0;

      return `
        <div class="glass-card rounded-2xl p-4 flex flex-col justify-between gap-3">
          <div>
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-bold text-white text-base">${escapeHtml(h.name)}</h3>
              <span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${
                matchingAvailable.length > 0
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
              }">${matchingAvailable.length} Empty</span>
            </div>
            <p class="text-xs text-slate-400 mt-1">${escapeHtml(h.address || "Registered Network Hospital")}</p>
            <div class="flex flex-wrap gap-2 mt-3 text-[11px] text-slate-300">
              <span class="px-2 py-0.5 rounded-lg bg-slate-800">📍 ${dist} km</span>
              <span class="px-2 py-0.5 rounded-lg bg-slate-800">🏢 ${h.floors || 3} Floors • 10 Rooms/Floor</span>
              ${minTariff ? `<span class="px-2 py-0.5 rounded-lg bg-slate-800 text-teal-300">From ₹${minTariff}/day</span>` : ""}
            </div>
          </div>
          <div class="flex gap-2 pt-2 border-t border-slate-800">
            <button data-explore="${h.id}" class="flex-1 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs">
              Explore Floors & Rooms
            </button>
            ${
              h.lat && h.lng
                ? `<button data-route="${h.lat},${h.lng},${escapeHtml(h.name)}" class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold text-xs">Route</button>`
                : ""
            }
          </div>
        </div>
      `;
    })
    .join("");

  document.getElementById("hospitalCardsGrid").innerHTML =
    cardsHtml ||
    `<div class="col-span-full glass-panel rounded-2xl p-6 text-center text-sm text-slate-400">
      No hospitals registered in Firestore yet. Sign in as a <b>Hospital Admin</b> and click <b>+ Register Hospital</b> to add your hospital with 3 floors (10 rooms / 68 beds per floor).
    </div>`;

  // Bind buttons
  document.querySelectorAll("[data-explore]").forEach((btn) => {
    btn.onclick = () => openPatientFloorExplorer(btn.dataset.explore, 1, true);
  });
  document.querySelectorAll("[data-route]").forEach((btn) => {
    btn.onclick = () => {
      const [lat, lng, ...nameParts] = btn.dataset.route.split(",");
      drawOsrmRoute(parseFloat(lat), parseFloat(lng), nameParts.join(","));
    };
  });

  // OSM nearby hospitals
  document.getElementById("osmHospitalsGrid").innerHTML =
    osmHospitals
      .slice(0, 9)
      .map(
        (h) => `
      <div class="glass-panel rounded-xl p-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-bold text-white truncate">${escapeHtml(h.name)}</p>
          <p class="text-[11px] text-slate-400 truncate">${escapeHtml(h.address)} • ${h.distanceKm.toFixed(1)} km</p>
        </div>
        <button data-osmroute="${h.lat},${h.lng},${escapeHtml(h.name)}" class="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 text-cyan-300 text-[11px] font-semibold shrink-0">Route</button>
      </div>
    `
      )
      .join("") || `<p class="text-xs text-slate-500">Searching OpenStreetMap for nearby hospitals...</p>`;

  document.querySelectorAll("[data-osmroute]").forEach((btn) => {
    btn.onclick = () => {
      const [lat, lng, ...nameParts] = btn.dataset.osmroute.split(",");
      drawOsrmRoute(parseFloat(lat), parseFloat(lng), nameParts.join(","));
    };
  });

  // Update Map Markers
  if (mapMarkersLayer) {
    mapMarkersLayer.clearLayers();
    L.circleMarker([userCoords.lat, userCoords.lng], {
      radius: 8,
      color: "#38bdf8",
      fillColor: "#0ea5e9",
      fillOpacity: 0.9
    })
      .bindPopup("<b>Your Location</b>")
      .addTo(mapMarkersLayer);

    hospitals.forEach((h) => {
      if (!h.lat || !h.lng) return;
      const avail = (h.beds || []).filter((b) => b.status === "Available").length;
      L.marker([h.lat, h.lng])
        .bindPopup(`<b>${escapeHtml(h.name)}</b><br/>Available Beds: <b>${avail}</b>`)
        .on("click", () => drawOsrmRoute(h.lat, h.lng, h.name))
        .addTo(mapMarkersLayer);
    });

    osmHospitals.slice(0, 12).forEach((h) => {
      L.circleMarker([h.lat, h.lng], {
        radius: 5,
        color: "#f43f5e",
        fillColor: "#fb7185",
        fillOpacity: 0.7
      })
        .bindPopup(`<b>${escapeHtml(h.name)}</b><br/>OSM Live Hospital`)
        .on("click", () => drawOsrmRoute(h.lat, h.lng, h.name))
        .addTo(mapMarkersLayer);
    });
  }

  // Update KPIs
  const myBookings = bookings.filter((b) => b.patientUid === currentUser.uid);
  document.getElementById("kpiHospitals").textContent = hospitals.length;
  document.getElementById("kpiAvailableBeds").textContent = totalAvailable;
  document.getElementById("kpiOsmHospitals").textContent = osmHospitals.length;
  document.getElementById("kpiMyBookings").textContent = myBookings.length;

  // Populate Ambulance hospital dropdown
  const ambSel = document.getElementById("ambHospitalSelect");
  ambSel.innerHTML =
    hospitals.map((h) => `<option value="${h.id}">${escapeHtml(h.name)}</option>`).join("") ||
    `<option value="">No registered hospitals yet</option>`;

  renderMyBookings(myBookings);
  renderPatientAmbulances();
}

function openPatientFloorExplorer(hospitalId, floor = 1, emptyOnly = true) {
  const h = hospitals.find((x) => x.id === hospitalId);
  if (!h) return;
  const numFloors = h.floors || 3;
  const floorBeds = (h.beds || []).filter((b) => b.floor === floor);
  const roomsMap = {};
  floorBeds.forEach((b) => {
    if (!roomsMap[b.room]) roomsMap[b.room] = [];
    roomsMap[b.room].push(b);
  });

  const floorTabs = Array.from({ length: numFloors }, (_, i) => i + 1)
    .map(
      (f) => `<button data-expfloor="${f}" class="px-3 py-1.5 rounded-xl text-xs font-bold ${
        f === floor ? "bg-teal-500 text-slate-950" : "bg-slate-800 text-slate-300"
      }">Floor ${f}</button>`
    )
    .join("");

  const roomsHtml = Object.entries(roomsMap)
    .map(([roomName, rBeds]) => {
      const visibleBeds = emptyOnly ? rBeds.filter((b) => b.status === "Available") : rBeds;
      const sample = rBeds[0];
      return `
        <div class="glass-panel rounded-2xl p-3.5 space-y-2.5">
          <div class="flex items-center justify-between">
            <div>
              <span class="font-bold text-white text-sm">${escapeHtml(roomName)}</span>
              <span class="ml-2 text-[11px] px-2 py-0.5 rounded bg-slate-800 text-cyan-300">${escapeHtml(sample.ward)}</span>
            </div>
            <span class="text-[11px] text-slate-400">${escapeHtml(sample.type)} • ₹${sample.tariff}/day</span>
          </div>
          <div class="flex flex-wrap gap-2">
            ${
              visibleBeds
                .map(
                  (b) => `
              <button ${b.status === "Available" ? `data-bookbed="${b.id}"` : "disabled"}
                class="bed-tile px-2.5 py-1.5 rounded-lg text-[11px] font-bold status-${b.status.toLowerCase()}">
                ${escapeHtml(b.bedNumber)} (${b.status})
              </button>`
                )
                .join("") || `<span class="text-xs text-slate-500">No empty beds in this room</span>`
            }
          </div>
        </div>
      `;
    })
    .join("");

  openModal(`
    <div class="flex items-start justify-between gap-3">
      <div>
        <h3 class="text-xl font-extrabold text-white">${escapeHtml(h.name)}</h3>
        <p class="text-xs text-slate-400">Select any green empty bed to reserve immediately (30-min hold)</p>
      </div>
      <button id="closeModalBtn" class="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold">✕ Close</button>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex gap-2">${floorTabs}</div>
      <button id="toggleEmptyBtn" class="px-3 py-1.5 rounded-xl bg-slate-800 text-cyan-300 text-xs font-semibold">
        ${emptyOnly ? "Show All Beds" : "Show Empty Beds Only"}
      </button>
    </div>
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">${roomsHtml}</div>
  `);

  document.getElementById("closeModalBtn").onclick = closeModal;
  document.getElementById("toggleEmptyBtn").onclick = () =>
    openPatientFloorExplorer(hospitalId, floor, !emptyOnly);
  document.querySelectorAll("[data-expfloor]").forEach((btn) => {
    btn.onclick = () => openPatientFloorExplorer(hospitalId, parseInt(btn.dataset.expfloor, 10), emptyOnly);
  });
  document.querySelectorAll("[data-bookbed]").forEach((btn) => {
    btn.onclick = () => reserveSpecificBed(hospitalId, btn.dataset.bookbed, false);
  });
}

async function reserveSpecificBed(hospitalId, bedId, isSos = false) {
  const h = hospitals.find((x) => x.id === hospitalId);
  if (!h) return;
  const beds = [...(h.beds || [])];
  const idx = beds.findIndex((b) => b.id === bedId);
  if (idx === -1 || beds[idx].status !== "Available") {
    return toast("This bed is no longer available.", "error");
  }

  beds[idx] = { ...beds[idx], status: "Reserved" };
  try {
    await updateDoc(doc(db, "hospitals", hospitalId), { beds });
    const bookingRef = await addDoc(collection(db, "bookings"), {
      patientUid: currentUser.uid,
      patientName: currentUserProfile.name || currentUser.email,
      patientEmail: currentUser.email,
      patientPhone: currentUserProfile.phone || "",
      hospitalId,
      hospitalName: h.name,
      bedId: beds[idx].id,
      floor: beds[idx].floor,
      ward: beds[idx].ward,
      room: beds[idx].room,
      bedNumber: beds[idx].bedNumber,
      bedType: beds[idx].type,
      tariff: beds[idx].tariff,
      isSos,
      status: "Reserved",
      holdExpiresAt: Date.now() + 30 * 60 * 1000,
      createdAt: serverTimestamp()
    });
    closeModal();
    toast(`Reserved Floor ${beds[idx].floor}, ${beds[idx].room}, ${beds[idx].bedNumber}!`, "success");
    setTimeout(() => {
      const created = bookings.find((b) => b.id === bookingRef.id);
      if (created) openBookingPassModal(created);
    }, 500);
  } catch (err) {
    toast("Booking failed: " + err.message, "error");
  }
}

function openSosModal() {
  openModal(`
    <div class="space-y-4">
      <div class="flex justify-between items-center">
        <h3 class="text-xl font-extrabold text-rose-400">⚡ Emergency SOS Auto-Match</h3>
        <button id="closeModalBtn" class="px-3 py-1 rounded-xl bg-slate-800 text-xs">✕</button>
      </div>
      <p class="text-xs text-slate-300">Automatically finds the nearest live hospital with an empty bed of your chosen room type and locks it immediately.</p>
      <select id="sosRoomType" class="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white">
        <option value="any">Any Available Bed (Fastest)</option>
        <option value="General">10-Bed General Ward</option>
        <option value="Semi-Private">5-Bed Semi-Private / HDU</option>
        <option value="Private">1-Bed Personal Private Suite</option>
      </select>
      <button id="confirmSosBtn" class="w-full py-3 rounded-xl bg-gradient-to-r from-rose-600 to-orange-500 text-white font-extrabold text-sm">
        Find & Reserve Nearest Bed Now
      </button>
    </div>
  `);
  document.getElementById("closeModalBtn").onclick = closeModal;
  document.getElementById("confirmSosBtn").onclick = () => {
    const pref = document.getElementById("sosRoomType").value;
    const sorted = [...hospitals].sort((a, b) => {
      const da = a.lat ? haversineKm(userCoords.lat, userCoords.lng, a.lat, a.lng) : 9999;
      const dbDist = b.lat ? haversineKm(userCoords.lat, userCoords.lng, b.lat, b.lng) : 9999;
      return da - dbDist;
    });
    for (const h of sorted) {
      const bed = (h.beds || []).find(
        (b) => b.status === "Available" && (pref === "any" || b.type === pref)
      );
      if (bed) {
        reserveSpecificBed(h.id, bed.id, true);
        return;
      }
    }
    toast("No matching empty beds found across registered hospitals.", "error");
  };
}

function renderMyBookings(myBookings) {
  const list = document.getElementById("myBookingsList");
  list.innerHTML =
    myBookings
      .map(
        (b) => `
      <div class="glass-card rounded-2xl p-4 space-y-3">
        <div class="flex items-start justify-between">
          <div>
            <p class="font-bold text-white">${escapeHtml(b.hospitalName)}</p>
            <p class="text-xs text-teal-300 font-semibold mt-0.5">
              Floor ${b.floor} • ${escapeHtml(b.ward)} • ${escapeHtml(b.room)} • Bed ${escapeHtml(b.bedNumber)}
            </p>
          </div>
          <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-800 text-amber-300">${escapeHtml(b.status)}</span>
        </div>
        <div class="text-xs text-slate-400 flex flex-wrap gap-3">
          <span>Type: ${escapeHtml(b.bedType)}</span>
          <span>Tariff: ₹${b.tariff}/day</span>
          ${b.doctorName ? `<span class="text-cyan-300">Doctor: ${escapeHtml(b.doctorName)}</span>` : ""}
        </div>
        <button data-pass="${b.id}" class="w-full py-2 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-500/40 text-teal-300 font-bold text-xs">
          Open Digital Wayfinding Pass & QR
        </button>
      </div>
    `
      )
      .join("") || `<p class="text-sm text-slate-400">No bookings yet.</p>`;

  document.querySelectorAll("[data-pass]").forEach((btn) => {
    btn.onclick = () => {
      const found = bookings.find((x) => x.id === btn.dataset.pass);
      if (found) openBookingPassModal(found);
    };
  });
}

function openBookingPassModal(b) {
  const minsLeft = b.holdExpiresAt
    ? Math.max(0, Math.round((b.holdExpiresAt - Date.now()) / 60000))
    : 0;
  openModal(`
    <div class="space-y-4">
      <div class="flex justify-between items-center">
        <h3 class="text-lg font-extrabold text-white">Digital Wayfinding Booking Pass</h3>
        <button id="closeModalBtn" class="px-3 py-1 rounded-xl bg-slate-800 text-xs">✕</button>
      </div>
      <div class="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
        <div class="md:col-span-2 space-y-2 text-sm">
          <p class="text-xs text-slate-400 uppercase font-bold">Booking ID: ${escapeHtml(b.id)}</p>
          <p class="text-lg font-extrabold text-white">${escapeHtml(b.hospitalName)}</p>
          <div class="p-3 rounded-xl bg-teal-500/15 border border-teal-500/40 text-teal-200 font-bold text-xs">
            📍 Floor ${b.floor} → Ward ${escapeHtml(b.ward)} → ${escapeHtml(b.room)} → Bed ${escapeHtml(b.bedNumber)}
          </div>
          <p class="text-xs text-slate-300">Patient: <b>${escapeHtml(b.patientName)}</b> | Status: <b>${escapeHtml(b.status)}</b></p>
          <p class="text-xs text-amber-300">Hold Window Remaining: ~${minsLeft} mins</p>
        </div>
        <div class="flex flex-col items-center justify-center bg-white p-3 rounded-2xl">
          <div id="passQrBox"></div>
        </div>
      </div>
      <button id="printPassBtn" class="w-full py-2.5 rounded-xl bg-teal-500 text-slate-950 font-bold text-xs">Print / Save Pass PDF</button>
    </div>
  `);
  document.getElementById("closeModalBtn").onclick = closeModal;
  new QRCode(document.getElementById("passQrBox"), {
    text: JSON.stringify({
      bookingId: b.id,
      hospital: b.hospitalName,
      floor: b.floor,
      ward: b.ward,
      room: b.room,
      bed: b.bedNumber
    }),
    width: 130,
    height: 130
  });
  document.getElementById("printPassBtn").onclick = () => {
    document.getElementById("printArea").innerHTML = document.getElementById("modalContent").innerHTML;
    window.print();
  };
}

async function requestRealAmbulance() {
  const hospitalId = document.getElementById("ambHospitalSelect").value;
  const ambType = document.getElementById("ambTypeSelect").value;
  const h = hospitals.find((x) => x.id === hospitalId);
  if (!h) return toast("Select a registered hospital first.", "error");

  try {
    await addDoc(collection(db, "ambulances"), {
      patientUid: currentUser.uid,
      patientName: currentUserProfile.name || currentUser.email,
      patientPhone: currentUserProfile.phone || "",
      hospitalId: h.id,
      hospitalName: h.name,
      ambType,
      pickupCoords: userCoords,
      status: "Requested",
      createdAt: serverTimestamp()
    });
    toast("Ambulance dispatch request sent live to hospital!", "success");
  } catch (err) {
    toast(err.message, "error");
  }
}

function renderPatientAmbulances() {
  const mine = ambulances.filter((a) => a.patientUid === currentUser.uid);
  document.getElementById("patientAmbulanceList").innerHTML =
    mine
      .map(
        (a) => `
      <div class="glass-card rounded-2xl p-4 space-y-2">
        <div class="flex justify-between items-center">
          <span class="font-bold text-white text-sm">${escapeHtml(a.hospitalName)}</span>
          <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-300">${escapeHtml(a.status)}</span>
        </div>
        <p class="text-xs text-slate-400">Type: ${escapeHtml(a.ambType)}</p>
        <p class="text-xs text-slate-400">Pickup GPS: ${a.pickupCoords?.lat?.toFixed(4)}, ${a.pickupCoords?.lng?.toFixed(4)}</p>
      </div>
    `
      )
      .join("") || `<p class="text-xs text-slate-500">No active ambulance requests.</p>`;
}

// =========================================================================
// HOSPITAL ADMIN PORTAL
// =========================================================================
function renderAdminPortal() {
  const sel = document.getElementById("adminHospitalSelect");
  sel.innerHTML =
    hospitals.map((h) => `<option value="${h.id}">${escapeHtml(h.name)}</option>`).join("") ||
    `<option value="">No Hospitals Registered Yet</option>`;
  if (selectedAdminHospitalId) sel.value = selectedAdminHospitalId;

  const h = hospitals.find((x) => x.id === selectedAdminHospitalId);
  if (!h) {
    document.getElementById("adminMatrixGrid").innerHTML = `
      <div class="col-span-full glass-card rounded-2xl p-8 text-center space-y-3">
        <p class="text-white font-bold">Welcome, Hospital Admin!</p>
        <p class="text-xs text-slate-400">Click <b>+ Register Hospital (3 Floors / 204 Beds)</b> above to create your real hospital in Firestore.</p>
      </div>`;
    return;
  }

  const beds = h.beds || [];
  const total = beds.length;
  const avail = beds.filter((b) => b.status === "Available").length;
  const res = beds.filter((b) => b.status === "Reserved").length;
  const occ = beds.filter((b) => b.status === "Occupied").length;
  const rate = total ? Math.round(((occ + res) / total) * 100) : 0;

  document.getElementById("akpiTotal").textContent = total;
  document.getElementById("akpiAvailable").textContent = avail;
  document.getElementById("akpiReserved").textContent = res;
  document.getElementById("akpiOccupied").textContent = occ;
  document.getElementById("akpiRate").textContent = `${rate}%`;

  // Overflow banner at >=85%
  const banner = document.getElementById("overflowBanner");
  if (rate >= 85) {
    banner.classList.remove("hidden");
    document.getElementById("overflowText").textContent =
      `${h.name} is at ${rate}% occupancy. Transfer pending bookings to a partner hospital.`;
  } else {
    banner.classList.add("hidden");
  }

  // Housekeeping queue
  const cleaningBeds = beds.filter((b) => b.status === "Cleaning");
  const hkStrip = document.getElementById("housekeepingStrip");
  hkStrip.classList.toggle("hidden", cleaningBeds.length === 0);
  document.getElementById("housekeepingList").innerHTML = cleaningBeds
    .map(
      (b) => `
      <button data-sanitize="${b.id}" class="px-3 py-1.5 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/40 text-blue-200 text-xs font-semibold">
        F${b.floor} ${escapeHtml(b.room)} ${escapeHtml(b.bedNumber)} → Mark Sanitized
      </button>`
    )
    .join("");
  document.querySelectorAll("[data-sanitize]").forEach((btn) => {
    btn.onclick = () => setBedStatus(h.id, btn.dataset.sanitize, "Available");
  });

  // Floor tabs
  const numFloors = h.floors || 3;
  document.getElementById("adminFloorTabs").innerHTML = Array.from(
    { length: numFloors },
    (_, i) => i + 1
  )
    .map(
      (f) => `<button data-afloor="${f}" class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${
        f === selectedAdminFloor ? "bg-teal-500 text-slate-950" : "bg-slate-800 text-slate-300"
      }">Floor ${f}</button>`
    )
    .join("");
  document.querySelectorAll("[data-afloor]").forEach((btn) => {
    btn.onclick = () => {
      selectedAdminFloor = parseInt(btn.dataset.afloor, 10);
      renderAdminPortal();
    };
  });

  renderAdminMatrix();
  renderAdminQueue(h);
  renderAdminAmbulances(h);
}

function renderAdminMatrix() {
  const h = hospitals.find((x) => x.id === selectedAdminHospitalId);
  if (!h) return;
  const filter = document.getElementById("adminRoomFilter").value;
  const floorBeds = (h.beds || []).filter(
    (b) => b.floor === selectedAdminFloor && (filter === "all" || b.type === filter)
  );
  const roomsMap = {};
  floorBeds.forEach((b) => {
    if (!roomsMap[b.room]) roomsMap[b.room] = [];
    roomsMap[b.room].push(b);
  });

  document.getElementById("adminMatrixGrid").innerHTML = Object.entries(roomsMap)
    .map(([roomName, rBeds]) => {
      const sample = rBeds[0];
      return `
        <div class="glass-card rounded-2xl p-4 space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <span class="font-bold text-white text-sm">${escapeHtml(roomName)}</span>
              <span class="ml-2 text-[11px] px-2 py-0.5 rounded bg-slate-800 text-cyan-300">${escapeHtml(sample.ward)}</span>
            </div>
            <span class="text-[11px] text-slate-400">${escapeHtml(sample.type)} • ₹${sample.tariff}/day</span>
          </div>
          <div class="flex flex-wrap gap-2">
            ${rBeds
              .map(
                (b) => `
              <button data-cyclebed="${b.id}" class="bed-tile px-2.5 py-1.5 rounded-lg text-[11px] font-bold status-${b.status.toLowerCase()}">
                ${escapeHtml(b.bedNumber)}
              </button>`
              )
              .join("")}
          </div>
        </div>
      `;
    })
    .join("");

  document.querySelectorAll("[data-cyclebed]").forEach((btn) => {
    btn.onclick = () => {
      const bed = (h.beds || []).find((x) => x.id === btn.dataset.cyclebed);
      if (!bed) return;
      const next = BED_STATUS_CYCLE[(BED_STATUS_CYCLE.indexOf(bed.status) + 1) % BED_STATUS_CYCLE.length];
      setBedStatus(h.id, bed.id, next);
    };
  });
}

async function setBedStatus(hospitalId, bedId, newStatus) {
  const h = hospitals.find((x) => x.id === hospitalId);
  if (!h) return;
  const beds = (h.beds || []).map((b) => (b.id === bedId ? { ...b, status: newStatus } : b));
  await updateDoc(doc(db, "hospitals", hospitalId), { beds });
}

function openRegisterHospitalModal() {
  openModal(`
    <form id="regHospitalForm" class="space-y-4">
      <div class="flex justify-between items-center">
        <h3 class="text-lg font-extrabold text-white">Register Real Hospital</h3>
        <button type="button" id="closeModalBtn" class="px-3 py-1 rounded-xl bg-slate-800 text-xs">✕</button>
      </div>
      <p class="text-xs text-slate-400">Automatically generates 3 Floors × 10 Rooms (6×10-Bed General, 3×1-Bed Private, 1×5-Bed Semi-Private = 204 Beds).</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <input id="rhName" required placeholder="Hospital Name (e.g. SSIMS & RC Davangere)" class="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
        <input id="rhAddress" required placeholder="Full Address / City" class="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
        <input id="rhLat" type="number" step="any" value="${userCoords.lat}" required placeholder="Latitude" class="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
        <input id="rhLng" type="number" step="any" value="${userCoords.lng}" required placeholder="Longitude" class="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
      </div>
      <button type="submit" class="w-full py-3 rounded-xl bg-teal-500 text-slate-950 font-bold text-sm">Create Hospital in Firestore</button>
    </form>
  `);
  document.getElementById("closeModalBtn").onclick = closeModal;
  document.getElementById("regHospitalForm").onsubmit = async (e) => {
    e.preventDefault();
    const docRef = await addDoc(collection(db, "hospitals"), {
      name: document.getElementById("rhName").value.trim(),
      address: document.getElementById("rhAddress").value.trim(),
      lat: parseFloat(document.getElementById("rhLat").value),
      lng: parseFloat(document.getElementById("rhLng").value),
      floors: 3,
      beds: generateStandardizedBeds(3),
      adminUid: currentUser.uid,
      createdAt: serverTimestamp()
    });
    selectedAdminHospitalId = docRef.id;
    closeModal();
    toast("Hospital registered with 204 live beds!", "success");
  };
}

function openAddBedModal() {
  const h = hospitals.find((x) => x.id === selectedAdminHospitalId);
  if (!h) return;
  openModal(`
    <form id="addBedForm" class="space-y-3">
      <div class="flex justify-between items-center">
        <h3 class="text-lg font-bold text-white">Add Custom Bed (Floor ${selectedAdminFloor})</h3>
        <button type="button" id="closeModalBtn" class="px-3 py-1 rounded-xl bg-slate-800 text-xs">✕</button>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <input id="abWard" required placeholder="Ward (e.g. F1-ICU)" class="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
        <input id="abRoom" required placeholder="Room (e.g. Room 111)" class="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
        <input id="abNum" required placeholder="Bed No (e.g. ICU-01)" class="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
        <input id="abTariff" type="number" required value="3500" placeholder="INR/day" class="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white" />
      </div>
      <select id="abType" class="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white">
        <option value="General">General</option>
        <option value="Private">Private</option>
        <option value="Semi-Private">Semi-Private</option>
      </select>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-teal-500 text-slate-950 font-bold text-sm">Add Bed Live</button>
    </form>
  `);
  document.getElementById("closeModalBtn").onclick = closeModal;
  document.getElementById("addBedForm").onsubmit = async (e) => {
    e.preventDefault();
    const newBed = {
      id: `F${selectedAdminFloor}-${Date.now()}`,
      floor: selectedAdminFloor,
      ward: document.getElementById("abWard").value.trim(),
      room: document.getElementById("abRoom").value.trim(),
      bedNumber: document.getElementById("abNum").value.trim(),
      type: document.getElementById("abType").value,
      tariff: parseInt(document.getElementById("abTariff").value, 10) || 1500,
      status: "Available"
    };
    await updateDoc(doc(db, "hospitals", h.id), { beds: [...(h.beds || []), newBed] });
    closeModal();
    toast("Custom bed added!", "success");
  };
}

async function resetSelectedFloor() {
  const h = hospitals.find((x) => x.id === selectedAdminHospitalId);
  if (!h) return;
  const otherBeds = (h.beds || []).filter((b) => b.floor !== selectedAdminFloor);
  const freshFloor = generateStandardizedBeds(h.floors || 3).filter(
    (b) => b.floor === selectedAdminFloor
  );
  await updateDoc(doc(db, "hospitals", h.id), { beds: [...otherBeds, ...freshFloor] });
  toast(`Floor ${selectedAdminFloor} reset to 10-room standard layout!`, "success");
}

function renderAdminQueue(h) {
  const hBookings = bookings.filter((b) => b.hospitalId === h.id);
  document.getElementById("adminQueueList").innerHTML =
    hBookings
      .map(
        (b) => `
      <div class="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <span class="font-bold text-white text-sm">${escapeHtml(b.patientName)}</span>
            ${b.isSos ? `<span class="px-2 py-0.5 rounded bg-rose-600 text-[10px] font-bold">SOS</span>` : ""}
            <span class="px-2 py-0.5 rounded bg-slate-800 text-[11px] text-amber-300">${escapeHtml(b.status)}</span>
          </div>
          <p class="text-xs text-teal-300 mt-0.5">Floor ${b.floor} • ${escapeHtml(b.ward)} • ${escapeHtml(b.room)} • Bed ${escapeHtml(b.bedNumber)} (₹${b.tariff}/day)</p>
          ${b.doctorName ? `<p class="text-xs text-cyan-300">Attending: ${escapeHtml(b.doctorName)}</p>` : ""}
        </div>
        <div class="flex flex-wrap gap-2">
          ${
            b.status === "Reserved"
              ? `<button data-admit="${b.id}" class="px-3 py-1.5 rounded-xl bg-teal-500 text-slate-950 font-bold text-xs">Admit & Assign Doctor</button>`
              : ""
          }
          ${
            b.status === "Admitted"
              ? `<button data-discharge="${b.id}" class="px-3 py-1.5 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs">Discharge & Bill</button>`
              : ""
          }
          ${
            b.status !== "Discharged"
              ? `<button data-release="${b.id}" class="px-3 py-1.5 rounded-xl bg-slate-800 text-rose-300 text-xs font-semibold">Release</button>`
              : ""
          }
        </div>
      </div>
    `
      )
      .join("") || `<p class="text-xs text-slate-500">No bookings for this hospital yet.</p>`;

  document.querySelectorAll("[data-admit]").forEach((btn) => {
    btn.onclick = () => {
      const b = bookings.find((x) => x.id === btn.dataset.admit);
      const docName = prompt("Assign Attending Doctor Name:", "Dr. ");
      if (!docName) return;
      updateDoc(doc(db, "bookings", b.id), { status: "Admitted", doctorName: docName });
      setBedStatus(b.hospitalId, b.bedId, "Occupied");
      toast("Patient admitted!", "success");
    };
  });

  document.querySelectorAll("[data-discharge]").forEach((btn) => {
    btn.onclick = async () => {
      const b = bookings.find((x) => x.id === btn.dataset.discharge);
      const days = Math.max(1, parseInt(prompt("Number of days admitted:", "1") || "1", 10));
      const nursing = 600 * days;
      const roomTotal = (b.tariff || 1400) * days;
      const grandTotal = roomTotal + nursing;
      await updateDoc(doc(db, "bookings", b.id), { status: "Discharged", totalBill: grandTotal });
      await setBedStatus(b.hospitalId, b.bedId, "Cleaning");
      openModal(`
        <div class="space-y-4">
          <h3 class="text-xl font-extrabold text-white">Discharge Summary & Invoice</h3>
          <div class="glass-panel rounded-2xl p-4 space-y-2 text-sm">
            <p><b>Hospital:</b> ${escapeHtml(b.hospitalName)}</p>
            <p><b>Patient:</b> ${escapeHtml(b.patientName)} (${escapeHtml(b.patientEmail)})</p>
            <p><b>Location:</b> Floor ${b.floor}, ${escapeHtml(b.room)}, Bed ${escapeHtml(b.bedNumber)}</p>
            <p><b>Attending Doctor:</b> ${escapeHtml(b.doctorName || "On-Duty Physician")}</p>
            <hr class="border-slate-700 my-2" />
            <div class="flex justify-between"><span>Room Tariff (${days} day × ₹${b.tariff})</span><span>₹${roomTotal}</span></div>
            <div class="flex justify-between"><span>Nursing & Care Fee</span><span>₹${nursing}</span></div>
            <div class="flex justify-between text-base font-extrabold text-teal-400 pt-2 border-t border-slate-700"><span>Grand Total</span><span>₹${grandTotal}</span></div>
          </div>
          <div class="flex gap-2">
            <button id="printBillBtn" class="flex-1 py-2.5 rounded-xl bg-teal-500 text-slate-950 font-bold text-xs">Print / Save PDF</button>
            <button id="closeModalBtn" class="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-200 text-xs">Close</button>
          </div>
        </div>
      `);
      document.getElementById("closeModalBtn").onclick = closeModal;
      document.getElementById("printBillBtn").onclick = () => {
        document.getElementById("printArea").innerHTML = document.getElementById("modalContent").innerHTML;
        window.print();
      };
    };
  });

  document.querySelectorAll("[data-release]").forEach((btn) => {
    btn.onclick = async () => {
      const b = bookings.find((x) => x.id === btn.dataset.release);
      await updateDoc(doc(db, "bookings", b.id), { status: "Cancelled" });
      await setBedStatus(b.hospitalId, b.bedId, "Available");
      toast("Bed released back to Available.", "info");
    };
  });
}

async function transferOverflowBooking() {
  const pending = bookings.find(
    (b) => b.hospitalId === selectedAdminHospitalId && b.status === "Reserved"
  );
  if (!pending) return toast("No pending reserved booking to transfer.", "info");
  const partner = hospitals.find(
    (h) => h.id !== selectedAdminHospitalId && (h.beds || []).some((b) => b.status === "Available")
  );
  if (!partner) return toast("No partner hospital with empty beds available.", "error");
  const targetBed = partner.beds.find((b) => b.status === "Available");

  await setBedStatus(pending.hospitalId, pending.bedId, "Available");
  await setBedStatus(partner.id, targetBed.id, "Reserved");
  await updateDoc(doc(db, "bookings", pending.id), {
    hospitalId: partner.id,
    hospitalName: partner.name,
    bedId: targetBed.id,
    floor: targetBed.floor,
    ward: targetBed.ward,
    room: targetBed.room,
    bedNumber: targetBed.bedNumber
  });
  toast(`Transferred ${pending.patientName} to ${partner.name}!`, "success");
}

function renderAdminAmbulances(h) {
  const list = ambulances.filter((a) => a.hospitalId === h.id);
  const steps = ["Requested", "Dispatched", "En Route", "Arrived at ER"];
  document.getElementById("adminAmbulanceList").innerHTML =
    list
      .map((a) => {
        const nextIdx = steps.indexOf(a.status) + 1;
        const nextStep = steps[nextIdx];
        return `
          <div class="glass-card rounded-2xl p-4 space-y-2">
            <div class="flex justify-between items-center">
              <span class="font-bold text-white text-sm">${escapeHtml(a.patientName)}</span>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] bg-rose-500/20 text-rose-300 font-bold">${escapeHtml(a.status)}</span>
            </div>
            <p class="text-xs text-slate-400">${escapeHtml(a.ambType)} • GPS: ${a.pickupCoords?.lat?.toFixed(4)}, ${a.pickupCoords?.lng?.toFixed(4)}</p>
            ${
              nextStep
                ? `<button data-advamb="${a.id},${nextStep}" class="w-full py-2 rounded-xl bg-teal-500 text-slate-950 font-bold text-xs">Advance → ${nextStep}</button>`
                : `<p class="text-xs text-emerald-400 font-semibold">✓ Completed</p>`
            }
          </div>`;
      })
      .join("") || `<p class="text-xs text-slate-500">No ambulance requests for this hospital.</p>`;

  document.querySelectorAll("[data-advamb]").forEach((btn) => {
    btn.onclick = async () => {
      const [id, nextStatus] = btn.dataset.advamb.split(",");
      await updateDoc(doc(db, "ambulances", id), { status: nextStatus });
      toast(`Ambulance status updated to ${nextStatus}`, "success");
    };
  });
}

function renderAnalyticsCharts() {
  const h = hospitals.find((x) => x.id === selectedAdminHospitalId);
  if (!h) return;
  const beds = h.beds || [];
  const floors = [1, 2, 3];

  const availPerFloor = floors.map((f) => beds.filter((b) => b.floor === f && b.status === "Available").length);
  const busyPerFloor = floors.map((f) => beds.filter((b) => b.floor === f && b.status !== "Available").length);

  if (floorChartInstance) floorChartInstance.destroy();
  floorChartInstance = new Chart(document.getElementById("floorChart"), {
    type: "bar",
    data: {
      labels: floors.map((f) => `Floor ${f}`),
      datasets: [
        { label: "Available", data: availPerFloor, backgroundColor: "#10b981" },
        { label: "Reserved / Occupied / Cleaning", data: busyPerFloor, backgroundColor: "#f43f5e" }
      ]
    },
    options: {
      responsive: true,
      scales: { x: { stacked: true }, y: { stacked: true } }
    }
  });

  const types = ["General", "Private", "Semi-Private"];
  const typeCounts = types.map((t) => beds.filter((b) => b.type === t).length);
  if (roomChartInstance) roomChartInstance.destroy();
  roomChartInstance = new Chart(document.getElementById("roomTypeChart"), {
    type: "doughnut",
    data: {
      labels: types,
      datasets: [{ data: typeCounts, backgroundColor: ["#14b8a6", "#6366f1", "#f59e0b"] }]
    }
  });
}

boot();
