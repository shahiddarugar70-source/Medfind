# MedTrack Pro — Android APK & Vercel Ready Package

This package upgrades **MedTrack Pro** into a full **PWA + Capacitor Android project** with an automated **GitHub Actions APK Builder**.

## Option 1: Auto-Build APK Free on GitHub (No Android Studio Needed)
1. Push all files from this folder to your GitHub repository (`main` branch).
2. Open your repository on GitHub and click the **Actions** tab.
3. Wait ~2–3 minutes for **Build Android APK** to finish (green checkmark).
4. Click the completed run → scroll to **Artifacts** → download **MedTrack-Pro-APK** (`app-debug.apk`).
5. Transfer `app-debug.apk` to your Android phone and install it.

## Option 2: Generate APK in 2 Minutes via PWABuilder (Using Your Vercel Link)
1. Deploy this folder to Vercel (`https://your-app.vercel.app`).
2. Go to [pwabuilder.com](https://www.pwabuilder.com/), paste your Vercel URL, and click **Start**.
3. Click **Package For Stores** → **Android** → **Generate Package** to download a ready-to-install `.apk`.
