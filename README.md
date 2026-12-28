# MediMithra 💊

**Never forget your medicine** — an elderly-friendly, offline-ready multilingual medicine reminder Progressive Web App (PWA) for India with AI voice reminders in **6 languages**.

## 🌐 Live Public App (Open in Browser)

👉 **https://25a31a4456.github.io/medimithra/**

Anyone can open the link above on a phone or computer, pick their language, and tap **Continue as Guest** to start using MediMithra immediately — no sign-up or installation required. It can also be installed to the home screen as a PWA and works offline.

## 🌍 Supported Languages (100% Translated — Including Login & Onboarding)

| Language | Native Script | Code |
| :--- | :--- | :--- |
| English | English | `en` |
| Telugu | తెలుగు | `te` |
| Hindi | हिंदी | `hi` |
| Tamil | தமிழ் | `ta` |
| Kannada | ಕನ್ನಡ | `kn` |
| Punjabi | ਪੰਜਾਬੀ | `pa` |

## ✨ Features

- **Big Language Picker on First Screen** — 2×3 native-script buttons before login, plus a persistent language switcher on every page.
- **Guest Mode & Login** — Works immediately with `localStorage` (offline-first); optional Supabase Cloud Sync supported in Settings.
- **Elderly-Friendly Design** — 18px base text, 24px+ headings, 48px+ touch targets, high contrast, Noto Sans fonts matched per script, and bottom navigation.
- **Multi-Language AI Voice Reminders** (`voice.js` + `voice-languages.js`):
  - **Tier 1 (Free, Offline)**: Built-in Web Speech API with smart matching across all 6 locales and accessible on-screen subtitles.
  - **Tier 2 (Optional AI Voice)**: **ElevenLabs (`eleven_multilingual_v2`)** and **Google Cloud TTS (Neural2 / Standard)** with IndexedDB caching keyed by provider + language + voiceId + text.
  - Full empathetic sentences with greeting, time, medicine name, dosage, meal instruction, and encouragement.
  - Hidden **Voice Debug Panel** in Settings (tap the top-left MediMithra logo **10 times**) to test all 6 languages.
- **Schedule & Safety Tracking**:
  - Grouped by Morning / Afternoon / Night with **Taken**, **Missed**, **Snooze (10 min)**, and **Listen** buttons.
  - Auto-marks doses as Missed after 2 hours with a gentle 5-minute warning.
  - Yellow expiry banner (within 7 days) and red low-stock banner (≤ 3 doses left).
  - Pre-filled caregiver `mailto:` alert for missed doses and read-only **Caregiver** role.
- **History & Adherence** — Per-medicine adherence percentages, color-coded monthly calendar, and filterable dose log.
- **Offline PWA** — Service worker (`sw.js`) caches all pages, scripts, styles, icons, and all 6 locale JSON files.

## 🏃 Run Locally

No npm, no bundler, no build step:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/index.html`.

See [README.txt](./README.txt) for detailed setup instructions (notifications, adding new languages, ElevenLabs v2, Google Cloud TTS, and Supabase).

## Tech Stack

- Pure HTML, CSS, and vanilla JavaScript
- Google Fonts (`Noto Sans`, Telugu, Devanagari, Tamil, Kannada, Gurmukhi)
- Service Worker + Web App Manifest (PWA)
- Web Speech API + optional ElevenLabs / Google Cloud TTS + IndexedDB audio cache
- `localStorage` + optional Supabase JS CDN
