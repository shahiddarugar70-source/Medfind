// =========================================================================
// MedBed Live — Firebase Configuration (100% Real Cloud Database & Auth)
// =========================================================================
// Replace the placeholder values below with your own FREE Firebase project
// credentials from https://console.firebase.google.com/
// (Project Settings -> General -> Your apps -> Web app -> firebaseConfig)
//
// TIP: You can ALSO paste your Firebase config JSON directly inside the
// app's "Connect Firebase" setup screen if you deploy first and configure later.

export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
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
