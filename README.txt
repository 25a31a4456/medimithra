================================================================
MediMithra — Multilingual Medicine Reminder App (Pure HTML/CSS/JS)
================================================================

No npm, no React, no build tools. Runs with a tiny local HTTP server.

Supports 6 languages end-to-end (login, onboarding, UI, alerts,
notifications, and AI voice):
  - English  (en)
  - Telugu   (te — తెలుగు)
  - Hindi    (hi — हिंदी)
  - Tamil    (ta — தமிழ்)
  - Kannada  (kn — ಕನ್ನಡ)
  - Punjabi  (pa — ਪੰਜਾਬੀ)


1. HOW TO RUN
-------------
Option A (Python):
  cd medimithra
  python -m http.server 8000
  Open: http://localhost:8000/index.html

Option B (VS Code Live Server):
  Right-click index.html -> "Open with Live Server"

NOTE: Always open through http://localhost (not file://), because
fetch() for locales/*.json and the Service Worker require HTTP.


2. FIRST-LAUNCH DEMO DATA
-------------------------
On first login (or "Continue as Guest"), MediMithra automatically seeds:
  - Amoxicillin 500mg
  - 5-day course (starts today)
  - Before food
  - Stock: 10 tablets
  - Expires in 5 days (triggers the yellow Expiry banner right away)
  - Times: 08:00 AM and 08:00 PM
  - 2 previous days marked Taken (shows streak + calendar colors)


3. HOW TO ADD A NEW LANGUAGE
----------------------------
1. Copy locales/en.json to locales/<code>.json (example: locales/bn.json).
2. Translate every VALUE while keeping every KEY identical.
   For "voice.template" and "voice.gentleReminder", keep the
   {placeholders} exactly as written (you may reorder them for grammar).
3. In i18n.js:
   - Add '<code>' to SUPPORTED_LANGS
   - Add an entry to LANGUAGE_LIST with code, native, english, bcp47
4. In voice-languages.js:
   - Add entries to WEB_SPEECH_LOCALES, ELEVENLABS_VOICES, GOOGLE_TTS_VOICES
5. In style.css:
   - Add a Google Font import and html[data-lang="<code>"] rule
6. In sw.js:
   - Add './locales/<code>.json' to APP_ASSETS and bump CACHE_NAME.


4. HOW TO ENABLE NOTIFICATIONS
------------------------------
1. Open Settings -> Notifications -> click "Enable Notifications".
2. Click "Allow" in the browser popup.
3. Click "Test Notification" to verify notifications appear in your language.
4. At scheduled medicine times while the app is open, MediMithra fires:
   - Browser notification in your chosen language
   - AI voice reminder (if voice is ON)
   - Clicking the notification opens schedule.html and speaks the reminder.
5. 5 minutes before a dose is auto-marked Missed (2 hours late), a gentle
   voice + notification reminder fires.
6. If a dose is missed, tap "Alert Caregiver" to open a pre-filled mailto:
   email to the caregiver email saved in Settings.


5. HOW TO SET UP AI VOICE PROVIDERS
-----------------------------------
By default, MediMithra uses Tier 1: Browser Web Speech API (free & offline).
To upgrade to Tier 2 AI natural voices:

A) ElevenLabs (Multilingual v2 — ALL 6 languages supported)
   1. Sign up at https://elevenlabs.io
   2. Open your Profile -> API Keys -> Create a new API key.
   3. In MediMithra -> Settings -> Voice Reminder:
      - Select "ElevenLabs (AI)"
      - Paste your API key
      - Pick a voice (all catalog voices use eleven_multilingual_v2,
        which natively supports English, Telugu, Hindi, Tamil, Kannada,
        and Punjabi automatically from the script text).
   4. Do NOT change model_id to eleven_multilingual_v1 (v1 only supports Hindi).
   5. Voice audio is cached in IndexedDB keyed by (provider + language +
      voiceId + text), so repeated reminders play instantly & offline and
      switching languages never plays wrong-language cached audio.

B) Google Cloud Text-to-Speech (Neural2 / Standard)
   1. Go to https://console.cloud.google.com/ and create/select a project.
   2. Enable the "Cloud Text-to-Speech API".
   3. For browser-side testing (API key):
      - Go to APIs & Services -> Credentials -> Create Credentials -> API key.
      - Restrict the key to Cloud Text-to-Speech API and your HTTP referrer.
      - In MediMithra -> Settings -> Voice Reminder:
        Select "Google Cloud TTS (AI)" and paste the API key.
   4. For production with a Service Account:
      - Create a Service Account with role "Cloud Text-to-Speech Client",
        generate a JSON key, and keep it ONLY on a backend proxy endpoint
        (never ship service account private keys in client-side JS).
      - Call your backend proxy instead of googleapis.com directly.
   5. Voice fallback order inside voice.js:
      - Hindi (hi-IN) & English (en-IN): Neural2 first -> Standard fallback
      - Telugu (te-IN), Tamil (ta-IN), Kannada (kn-IN), Punjabi (pa-IN):
        Standard-A -> Standard-B -> en-IN-Standard-A fallback.
   6. To change or add voice IDs, edit voice-languages.js.


6. HOW TO TEST VOICE IN ALL 6 LANGUAGES
---------------------------------------
1. Go to Settings (bottom right tab).
2. Tap the MediMithra app logo in the top-left corner 10 times quickly.
3. The hidden "Voice Debug (all languages)" panel unlocks!
4. Tap any button:
   - Test English / Test Telugu / Test Hindi / Test Tamil /
     Test Kannada / Test Punjabi
5. The panel shows:
   - Provider used (browser / elevenlabs / google / fallback)
   - Exact Voice ID used
   - Cache status: HIT (instant/offline), MISS (fetched live), or N/A
   - Whether an English fallback voice was used


7. OPTIONAL SUPABASE CLOUD SYNC
-------------------------------
Phase 1 runs 100% in localStorage. To connect Supabase later:
1. Add the Supabase JS CDN script tag above db.js in your HTML files:
   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
2. Enter your Supabase Project URL and Anon Key in Settings -> Cloud Sync.
3. db.js initializes window.DB.getSupabase() automatically.
================================================================
