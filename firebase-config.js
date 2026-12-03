// =========================================================================
// MedBed Live — Firebase Configuration (Pre-Configured & Ready to Deploy)
// =========================================================================

export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDv9dYJLDpTj-mxV27hvzD6ZhISQp6IPLk",
  authDomain: "medbed-live.firebaseapp.com",
  projectId: "medbed-live",
  storageBucket: "medbed-live.firebasestorage.app",
  messagingSenderId: "606374220486",
  appId: "1:606374220486:web:a403a930a99a65d5bb3dc7",
  measurementId: "G-EPRD07RL0W"
};

export function getActiveFirebaseConfig() {
  if (DEFAULT_FIREBASE_CONFIG.apiKey && DEFAULT_FIREBASE_CONFIG.projectId) {
    return DEFAULT_FIREBASE_CONFIG;
  }
  try {
    const saved = localStorage.getItem("medbed_firebase_config");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed.apiKey && parsed.projectId) return parsed;
    }
  } catch (e) {
    console.warn("Invalid saved Firebase config:", e);
  }
  return null;
}

export function saveFirebaseConfig(configObj) {
  localStorage.setItem("medbed_firebase_config", JSON.stringify(configObj));
}

export function clearFirebaseConfig() {
  localStorage.removeItem("medbed_firebase_config");
}
