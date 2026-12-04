# MedBed Live — Smart Hospital Bed Finder

A multi-hospital, real-time Smart Hospital Bed Finder with role-based **Hospital Staff Admin** and **Patient / Family** portals, standardized 10-room floor layouts, INR billing, printable invoices, and 24/7 live hosting support on **GitHub Pages** or **Netlify**.

## Folder Structure

```text
smart-hospital-bed-finder/
├── index.html              # Main web app entry point
├── css/
│   └── styles.css          # Responsive UI & invoice print stylesheet
├── js/
│   ├── firebase-config.js  # Optional Firebase Firestore keys for 24/7 multi-device sync
│   ├── hospitals-data.js   # 6 hospitals & 3-floor x 10-room (204 beds/hospital) generator
│   └── app.js              # Auth, Patient Portal, 5-Tab Admin Dashboard & Sync logic
├── data/
│   └── hospitals-seed.json # Reference JSON schema & hospital metadata
├── .nojekyll               # Ensures GitHub Pages serves static files directly
├── .gitignore              # Git ignore rules
├── netlify.toml            # Zero-config Netlify deployment settings
└── README.md               # Deployment & usage guide
```

## Key Features

- **Standardized Floor Architecture (Per Hospital)**:
  - **3 Floors** (`Floor 1`, `Floor 2`, `Floor 3`)
  - **10 Rooms per Floor**:
    - 6 Rooms (`X01`–`X06`): **10-Bed General Ward** (60 beds)
    - 3 Rooms (`X07`–`X09`): **1-Bed Personal Private Room** (3 beds)
    - 1 Room (`X10`): **5-Bed Semi-Private / ICU Room** (5 beds)
  - **68 beds/floor** | **204 beds/hospital** | **1,224 total beds** across 6 hospitals.
- **Hospital Staff Admin Login**:
  - Select hospital **before** login.
  - Restricted to **Doctor**, **Nurse**, and **Compounder** (`DOC101`, `NUR202`, `CMP303` / Password: `staff123`).
  - 5-Tab Dashboard: **Bed Management**, **Billing & Revenue** (with CSV Export & Printable Invoices), **Floor & Room Analytics**, **Housekeeping Queue**, and **Activity Log**.
- **Patient / Family Login**:
  - Login or Quick Guest Access -> **Hospital Directory** showing live empty bed counts & starting tariffs (`₹/day`).
  - Privacy-safe view displaying **only empty/available beds** with Floor, Ward, Room Number, Bed Number, and Budget Filter.

## Push to GitHub & Make It Live 24/7 (GitHub Pages)

1. Unzip `smart-hospital-bed-finder.zip` and open a terminal inside the `smart-hospital-bed-finder` folder.
2. Create a new public repository on GitHub (e.g., `smart-hospital-bed-finder`).
3. Run these commands:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: MedBed Live Smart Hospital Bed Finder"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/smart-hospital-bed-finder.git
   git push -u origin main
   ```
4. Enable **24/7 Free Hosting**:
   - Open your repository on GitHub -> **Settings** -> **Pages**.
   - Under **Build and deployment**, set **Source** to `Deploy from a branch`.
   - Select Branch: `main` and Folder: `/ (root)` -> Click **Save**.
   - Your site will be live 24/7 at `https://YOUR_USERNAME.github.io/smart-hospital-bed-finder/`.

## Optional: Enable 24/7 Multi-Device Cloud Sync (Firebase)

Out of the box, the app runs immediately with **Local Real-Time Sync** across browser tabs. To sync changes live between phones and hospital PCs:
1. Open [Firebase Console](https://console.firebase.google.com/) and enable **Firestore Database**.
2. Copy your Web App `firebaseConfig` JSON.
3. Either paste it into `js/firebase-config.js` before pushing to GitHub, **or** click the **Sync pill** in the top bar of the live website and paste your JSON directly.
