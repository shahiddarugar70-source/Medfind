# MedBed Live — Real-Time Smart Hospital Bed Finder

A 100% real-data, cloud-synced hospital bed discovery and management web application built for 24/7 deployment on **GitHub Pages** + **Firebase**.

## Folder Structure
```text
medbed-live/
├── index.html                  # Main application UI (Patient & Admin portals)
├── manifest.json               # PWA manifest (installable on Android/iOS)
├── css/
│   └── styles.css              # Glassmorphic UI & print styles
├── js/
│   ├── firebase-config.js      # Your Firebase project credentials
│   └── app.js                  # Real-time Firestore, Auth, Overpass, Nominatim & OSRM logic
├── firestore.rules             # Production Firestore security rules
├── firebase.json               # Optional Firebase Hosting config
├── .github/
│   └── workflows/
│       └── deploy.yml          # Auto-deploy to GitHub Pages 24/7
└── README.md
```

## Key Features (Zero Simulated Data)
- **Real Authentication:** Firebase Email/Password sign-up & sign-in for both **Patients** and **Hospital Admins**.
- **Standardized 10-Room / 68-Bed Floor Architecture (204 Beds / 3 Floors):**
  - 6 Rooms × 10 Beds (General Wards)
  - 3 Rooms × 1 Bed (Personal Private Suites)
  - 1 Room × 5 Beds (Semi-Private / HDU)
- **Live OpenStreetMap + OSRM Routing:** Discovers real hospitals near your GPS or searched city and draws live road routes.
- **Digital Booking Pass & Printable Billing:** Real scannable QR codes, floor/ward/room wayfinding, and discharge invoices.

---

## Step 1: Connect Free Firebase Backend (3 Minutes)
1. Go to [Firebase Console](https://console.firebase.google.com/) → **Create a Project**.
2. Go to **Build → Authentication → Sign-in method** → Enable **Email/Password**.
3. Go to **Build → Firestore Database → Create database** → Start in **Production mode** → Paste the contents of `firestore.rules` into the **Rules** tab and click **Publish**.
4. Go to **Project Settings (gear icon) → General → Your apps → Web (`</>`)** → Register app and copy `firebaseConfig`.
5. Paste those keys into `js/firebase-config.js` (or paste them directly in the app's first-time setup screen).

---

## Step 2: Push to GitHub & Go Live 24/7 (Free)

### Option A: Using GitHub Website (Works on Phone or PC)
1. Create a new **Public** repository on [GitHub](https://github.com/new) named `medbed-live`.
2. Unzip `medbed-live-github.zip` and upload all files & folders into the repository (`Add file → Upload files`), then click **Commit changes**.
3. Open **Settings → Pages** in your GitHub repo.
4. Under **Build and deployment → Source**, select **GitHub Actions** (or **Deploy from a branch → `main` / `/ (root)`**).
5. Within 1–2 minutes, your site will be live 24/7 at:
   `https://<your-github-username>.github.io/medbed-live/`

### Option B: Using Git Command Line
```bash
git init
git add .
git commit -m "Initial commit: MedBed Live 24/7"
git branch -M main
git remote add origin https://github.com/<your-username>/medbed-live.git
git push -u origin main
```
