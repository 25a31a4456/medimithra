/*
 * voice.js — MediMithra Multi-Language AI Voice Reminder Engine
 * -------------------------------------------------------------
 * Two-tier pluggable voice engine supporting ALL 6 languages:
 *   en (English), te (Telugu), hi (Hindi), ta (Tamil), kn (Kannada), pa (Punjabi)
 *
 * TIER 1 — Built-in Web Speech API (always available, offline, free)
 *   Voice selection order:
 *     1. Exact locale match (e.g., "te-IN")
 *     2. Language prefix match (e.g., "te")
 *     3. Any Indian English voice (en-IN)
 *     4. Default English voice
 *   When using fallback voice, triggers a clear indicator message while still
 *   showing the full text in the user's chosen language on screen.
 *
 * TIER 2 — AI Premium Voice (optional API key in Settings)
 *   - ElevenLabs (eleven_multilingual_v2) — supports all 6 languages natively
 *   - Google Cloud TTS (tries Neural2 -> Standard -> en-IN fallback)
 *   Audio Blobs are cached in IndexedDB keyed by (provider + language + voiceId + text) hash,
 *   so switching languages NEVER plays cached audio from another language.
 *   If any AI call fails, falls back silently to Web Speech API.
 */

(function () {
  'use strict';

  const IDB_NAME = 'medimithra_voice_cache';
  const IDB_STORE = 'audio_blobs';
  const IDB_VERSION = 1;

  const LAST_REMINDER_KEY = 'medimithra_last_reminder';
  const VOICE_ENABLED_KEY = 'medimithra_voice_enabled';
  const VOICE_SPEED_KEY = 'medimithra_voice_speed';
  const VOICE_VOLUME_KEY = 'medimithra_voice_volume';
  const VOICE_REPEAT_KEY = 'medimithra_voice_repeat';

  let currentAudio = null;
  let currentObjectUrl = null;
  let isCancelled = false;
  let isSpeaking = false;
  let voicesLoadedPromise = null;
  let audioCtx = null;

  // ---- Gentle Web Audio Reminder Chime (always audible, works offline) ----
  function getAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playChime(volume) {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const gainLevel = Math.max(0.05, Math.min(0.28, (volume === undefined ? 1 : volume) * 0.22));
      const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 (soft wellness chime)
      const start = ctx.currentTime + 0.01;
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start + idx * 0.14);
        gain.gain.setValueAtTime(0.0001, start + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(gainLevel, start + idx * 0.14 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + idx * 0.14 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start + idx * 0.14);
        osc.stop(start + idx * 0.14 + 0.3);
      });
    } catch (e) {
      // Ignore Web Audio errors on restricted devices
    }
  }

  // ---- Preferences helpers ----
  function getPrefs() {
    const user = (window.DB && window.DB.getCurrentUser && window.DB.getCurrentUser()) || null;
    const language = (window.I18N && window.I18N.getLanguage && window.I18N.getLanguage())
      || (user && user.language)
      || localStorage.getItem('medimithra_language')
      || 'en';

    const enabledRaw = user && typeof user.voiceEnabled === 'boolean'
      ? user.voiceEnabled
      : localStorage.getItem(VOICE_ENABLED_KEY) !== 'false';

    const speedRaw = user && user.voiceSpeed
      ? Number(user.voiceSpeed)
      : Number(localStorage.getItem(VOICE_SPEED_KEY) || 0.85);

    const volumeRaw = user && typeof user.voiceVolume === 'number'
      ? user.voiceVolume
      : Number(localStorage.getItem(VOICE_VOLUME_KEY) !== null ? localStorage.getItem(VOICE_VOLUME_KEY) : 1);

    const repeatRaw = user && typeof user.voiceRepeat === 'boolean'
      ? user.voiceRepeat
      : localStorage.getItem(VOICE_REPEAT_KEY) !== 'false';

    return {
      language,
      enabled: enabledRaw,
      provider: (user && user.voiceProvider) || 'browser',
      apiKey: (user && user.voiceApiKey) || '',
      speed: Number.isFinite(speedRaw) ? Math.min(1.5, Math.max(0.6, speedRaw)) : 0.85,
      volume: Number.isFinite(volumeRaw) ? Math.min(1, Math.max(0, volumeRaw)) : 1,
      repeat: repeatRaw,
      voiceIdPerLanguage: (user && user.voiceIdPerLanguage) || {}
    };
  }

  function savePrefs(patch) {
    if (typeof patch.enabled === 'boolean') localStorage.setItem(VOICE_ENABLED_KEY, String(patch.enabled));
    if (patch.speed !== undefined) localStorage.setItem(VOICE_SPEED_KEY, String(patch.speed));
    if (patch.volume !== undefined) localStorage.setItem(VOICE_VOLUME_KEY, String(patch.volume));
    if (typeof patch.repeat === 'boolean') localStorage.setItem(VOICE_REPEAT_KEY, String(patch.repeat));

    if (window.DB && window.DB.getCurrentUser && window.DB.getCurrentUser()) {
      const dbPatch = {};
      if (typeof patch.enabled === 'boolean') dbPatch.voiceEnabled = patch.enabled;
      if (patch.provider !== undefined) dbPatch.voiceProvider = patch.provider;
      if (patch.apiKey !== undefined) dbPatch.voiceApiKey = patch.apiKey;
      if (patch.speed !== undefined) dbPatch.voiceSpeed = Number(patch.speed);
      if (patch.volume !== undefined) dbPatch.voiceVolume = Number(patch.volume);
      if (typeof patch.repeat === 'boolean') dbPatch.voiceRepeat = patch.repeat;
      if (patch.voiceIdPerLanguage !== undefined) dbPatch.voiceIdPerLanguage = patch.voiceIdPerLanguage;
      window.DB.updateCurrentUser(dbPatch);
    }
  }

  function getSelectedVoiceId(lang, provider) {
    const prefs = getPrefs();
    const key = `${provider}:${lang}`;
    return (prefs.voiceIdPerLanguage && prefs.voiceIdPerLanguage[key]) || '';
  }

  function setSelectedVoiceId(lang, provider, voiceId) {
    const prefs = getPrefs();
    const map = Object.assign({}, prefs.voiceIdPerLanguage);
    const key = `${provider}:${lang}`;
    if (voiceId) map[key] = voiceId;
    else delete map[key];
    savePrefs({ voiceIdPerLanguage: map });
  }

  // ---- IndexedDB Caching for AI Voices ----
  function openCacheDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        return reject(new Error('IndexedDB not supported'));
      }
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  // Deterministic hash key incorporating provider + language + voiceId + text
  // Guarantees Telugu and Hindi NEVER collide in cache.
  function makeCacheKey(provider, lang, voiceId, text) {
    const raw = `${provider}||${lang}||${voiceId}||${text}`;
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const hash = (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
    return `${provider}_${lang}_${voiceId}_${hash}`;
  }

  async function getCachedBlob(key) {
    try {
      const db = await openCacheDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ? req.result.blob : null);
        req.onerror = () => resolve(null);
      });
    } catch (e) {
      return null;
    }
  }

  async function putCachedBlob(key, blob, meta) {
    try {
      const db = await openCacheDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(Object.assign({ key, blob, createdAt: Date.now() }, meta || {}));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) {
      return false;
    }
  }

  async function clearCache() {
    try {
      const db = await openCacheDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) {
      return false;
    }
  }

  // ---- Web Speech API Helpers ----
  function hasWebSpeech() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  }

  function normalizeLangTag(tag) {
    return String(tag || '').trim().toLowerCase().replace(/_/g, '-');
  }

  function getLangConfig(lang) {
    return (window.VOICE_LANGUAGES && window.VOICE_LANGUAGES.webSpeech[lang]) || {
      locale: 'en-IN',
      prefix: 'en',
      altCodes: ['eng'],
      nameHints: ['english']
    };
  }

  function voiceMatchesLanguage(voice, lang) {
    if (!voice) return false;
    const cfg = getLangConfig(lang);
    const vLang = normalizeLangTag(voice.lang);
    const vName = String(voice.name || '').toLowerCase();
    const localeLower = normalizeLangTag(cfg.locale);
    const prefixLower = normalizeLangTag(cfg.prefix);
    const altCodes = Array.isArray(cfg.altCodes) ? cfg.altCodes : [];
    const nameHints = Array.isArray(cfg.nameHints) ? cfg.nameHints : [];

    if (vLang === localeLower) return true;
    if (vLang === prefixLower || vLang.startsWith(prefixLower + '-')) return true;
    if (altCodes.some((code) => vLang === code || vLang.startsWith(code + '-'))) return true;
    if (nameHints.some((hint) => vName.includes(String(hint).toLowerCase()))) return true;
    return false;
  }

  function scoreBrowserVoice(voice, lang) {
    const cfg = getLangConfig(lang);
    const vLang = normalizeLangTag(voice.lang);
    const vName = String(voice.name || '').toLowerCase();
    const localeLower = normalizeLangTag(cfg.locale);
    let score = 0;
    if (vLang === localeLower) score += 100;
    else if (voiceMatchesLanguage(voice, lang)) score += 60;
    if (vName.includes('google')) score += 20;
    if (vName.includes('natural') || vName.includes('neural') || vName.includes('online')) score += 18;
    if (vName.includes('microsoft')) score += 10;
    if (voice.localService) score += 5;
    return score;
  }

  // Keep UI in sync if browser populates voices asynchronously later
  if (hasWebSpeech() && typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', () => {
      voicesLoadedPromise = null;
      emit('voices-updated', { count: (window.speechSynthesis.getVoices() || []).length });
    });
  }

  function loadVoices(forceRefresh) {
    if (!hasWebSpeech()) return Promise.resolve([]);
    if (forceRefresh) voicesLoadedPromise = null;

    const list = window.speechSynthesis.getVoices();
    if (list && list.length > 0 && !forceRefresh) return Promise.resolve(list);

    if (!voicesLoadedPromise) {
      voicesLoadedPromise = new Promise((resolve) => {
        let done = false;
        const onChanged = () => {
          const updated = window.speechSynthesis.getVoices() || [];
          if (updated.length > 0) finish(updated);
        };
        const finish = (voices) => {
          if (done) return;
          done = true;
          if (typeof window.speechSynthesis.removeEventListener === 'function') {
            window.speechSynthesis.removeEventListener('voiceschanged', onChanged);
          }
          const finalVoices = voices || window.speechSynthesis.getVoices() || [];
          // Never permanently cache an empty list — allow retry next time
          if (finalVoices.length === 0) voicesLoadedPromise = null;
          resolve(finalVoices);
        };
        if (typeof window.speechSynthesis.addEventListener === 'function') {
          window.speechSynthesis.addEventListener('voiceschanged', onChanged);
        }
        // Trigger browser voice enumeration
        try { window.speechSynthesis.getVoices(); } catch (e) {}
        setTimeout(() => finish(), 1500);
      });
    }
    return voicesLoadedPromise;
  }

  function getVoicesForLanguage(voices, lang) {
    return (voices || [])
      .filter((v) => voiceMatchesLanguage(v, lang))
      .sort((a, b) => scoreBrowserVoice(b, lang) - scoreBrowserVoice(a, lang));
  }

  function pickBestBrowserVoice(voices, lang, preferredVoiceName) {
    const cfg = getLangConfig(lang);

    // Respect user's explicit selection if present
    if (preferredVoiceName) {
      const chosen = (voices || []).find((v) => v.name === preferredVoiceName || v.voiceURI === preferredVoiceName);
      if (chosen) {
        const isNative = voiceMatchesLanguage(chosen, lang);
        return { voice: chosen, isFallback: lang !== 'en' && !isNative, locale: isNative ? chosen.lang : cfg.locale };
      }
    }

    // 1. Best matching native voice for the preferred language (exact locale -> prefix -> ISO-639-2 -> name hint)
    const nativeMatches = getVoicesForLanguage(voices, lang);
    if (nativeMatches.length > 0) {
      return { voice: nativeMatches[0], isFallback: false, locale: nativeMatches[0].lang || cfg.locale };
    }

    // 2. For non-English languages when NO local voice object exists:
    //    DO NOT force an English voice object onto Telugu/Hindi/Tamil/Kannada/Punjabi text!
    //    Leave voice=null and keep utter.lang=cfg.locale (e.g. "te-IN") so browsers with
    //    on-demand cloud/OS speech can still speak the preferred language natively.
    if (lang !== 'en') {
      return { voice: null, isFallback: true, locale: cfg.locale };
    }

    // 3. English fallback: Indian English first, then any English voice
    const enIN = (voices || []).find((v) => normalizeLangTag(v.lang) === 'en-in');
    if (enIN) return { voice: enIN, isFallback: false, locale: 'en-IN' };

    const anyEn = (voices || []).find((v) => normalizeLangTag(v.lang).startsWith('en'));
    if (anyEn) return { voice: anyEn, isFallback: false, locale: anyEn.lang || 'en-US' };

    return { voice: (voices && voices[0]) || null, isFallback: false, locale: cfg.locale };
  }

  // ---- UI Events (subtitle bar, speaking dot, spinner, toasts) ----
  function emit(name, detail) {
    window.dispatchEvent(new CustomEvent(`medimithra:${name}`, { detail: detail || {} }));
  }

  function stop() {
    isCancelled = true;
    if (hasWebSpeech()) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch (e) {}
      currentAudio = null;
    }
    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }
    if (isSpeaking) {
      isSpeaking = false;
      emit('voice-end');
    }
  }

  // ---- Smart Reminder Sentence Builders ----
  function getGreetingKey(hour) {
    if (hour >= 5 && hour < 12) return 'voice.greeting.morning';
    if (hour >= 12 && hour < 17) return 'voice.greeting.afternoon';
    if (hour >= 17 && hour < 21) return 'voice.greeting.evening';
    return 'voice.greeting.night';
  }

  function formatSpokenTime(timeStr, lang) {
    // timeStr is "HH:MM" (24h). Return localized natural time string.
    const parts = (timeStr || '08:00').split(':');
    const h = Number(parts[0]);
    const m = Number(parts[1] || 0);
    try {
      const date = new Date();
      date.setHours(h, m, 0, 0);
      const bcp = (window.VOICE_LANGUAGES && window.VOICE_LANGUAGES.webSpeech[lang]?.locale) || 'en-IN';
      return new Intl.DateTimeFormat(bcp, { hour: 'numeric', minute: m === 0 ? undefined : '2-digit', hour12: true }).format(date);
    } catch (e) {
      const period = h >= 12 ? 'PM' : 'AM';
      const h12 = h % 12 || 12;
      return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, '0')} ${period}`;
    }
  }

  function resolveSpokenMedicineName(medicine, lang) {
    if (lang !== 'en' && medicine.nameLocal) return medicine.nameLocal;
    // Speak the localized medicine name for the seeded demo Amoxicillin so the
    // entire sentence stays cleanly in the user's preferred language script.
    if (lang !== 'en' && /^amoxicillin\b/i.test(String(medicine.name || ''))) {
      return window.t('voice.sampleMedicine');
    }
    return medicine.name;
  }

  function buildReminderText(medicine, timeStr, options) {
    const opts = options || {};
    const lang = opts.lang || getPrefs().language;
    const hour = timeStr ? Number(timeStr.split(':')[0]) : new Date().getHours();
    const greeting = window.t(getGreetingKey(hour));
    const displayTime = formatSpokenTime(timeStr || `${new Date().getHours()}:${new Date().getMinutes()}`, lang);

    // Prefer local-language medicine name when user is NOT on English
    const medName = resolveSpokenMedicineName(medicine, lang);
    const dosage = medicine.dosage || 1;
    const unit = window.t(`unit.${medicine.unit || 'tablet'}`);
    const meal = window.t(`meal.${medicine.meal || 'after'}`);

    const encIndex = Math.floor(Math.random() * 5) + 1;
    const encouragement = window.t(`voice.encourage.${encIndex}`);
    const templateKey = opts.gentle ? 'voice.gentleReminder' : 'voice.template';

    return window.t(templateKey, {
      greeting,
      time: displayTime,
      medicine: medName,
      dosage,
      unit,
      meal,
      encouragement
    });
  }

  async function buildReminderTextInLang(lang, medicine, timeStr, options) {
    const opts = options || {};
    const tLang = (key, vars) => window.I18N.tInLang(lang, key, vars);
    const hour = timeStr ? Number(timeStr.split(':')[0]) : new Date().getHours();
    const greeting = await tLang(getGreetingKey(hour));
    const displayTime = formatSpokenTime(timeStr || `${new Date().getHours()}:${new Date().getMinutes()}`, lang);

    let medName = medicine.name;
    if (lang !== 'en' && medicine.nameLocal) {
      medName = medicine.nameLocal;
    } else if (lang !== 'en' && /^amoxicillin\b/i.test(String(medicine.name || ''))) {
      medName = await tLang('voice.sampleMedicine');
    }

    const dosage = medicine.dosage || 1;
    const unit = await tLang(`unit.${medicine.unit || 'tablet'}`);
    const meal = await tLang(`meal.${medicine.meal || 'after'}`);
    const encIndex = Math.floor(Math.random() * 5) + 1;
    const encouragement = await tLang(`voice.encourage.${encIndex}`);
    const templateKey = opts.gentle ? 'voice.gentleReminder' : 'voice.template';

    return tLang(templateKey, {
      greeting,
      time: displayTime,
      medicine: medName,
      dosage,
      unit,
      meal,
      encouragement
    });
  }

  async function buildSampleReminderInLang(lang) {
    const tLang = (key, vars) => window.I18N.tInLang(lang, key, vars);
    const greeting = await tLang('voice.greeting.morning');
    const medicine = await tLang('voice.sampleMedicine');
    const unit = await tLang('unit.tablet');
    const meal = await tLang('meal.after');
    const encouragement = await tLang('voice.encourage.1');
    const time = formatSpokenTime('08:00', lang);
    return tLang('voice.template', {
      greeting,
      time,
      medicine,
      dosage: 1,
      unit,
      meal,
      encouragement
    });
  }

  // ---- Tier 2 Providers ----
  async function fetchElevenLabsAudio(text, lang, apiKey, overrideVoiceId) {
    const cfg = (window.VOICE_LANGUAGES && window.VOICE_LANGUAGES.elevenlabs[lang])
      || { model: 'eleven_multilingual_v2', voiceId: 'EXAVITQu4vr4xnSDxMaL' };

    const voiceId = overrideVoiceId || cfg.voiceId;
    const model = 'eleven_multilingual_v2'; // Always v2 for all 6 Indian languages
    const cacheKey = makeCacheKey('elevenlabs', lang, voiceId, text);

    const cached = await getCachedBlob(cacheKey);
    if (cached) {
      return { blob: cached, voiceId, cacheStatus: 'hit' };
    }

    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: {
        'Accept': 'audio/mpeg',
        'Content-Type': 'application/json',
        'xi-api-key': apiKey
      },
      body: JSON.stringify({
        text,
        model_id: model,
        voice_settings: {
          stability: 0.65,
          similarity_boost: 0.75,
          style: 0.15,
          use_speaker_boost: true
        }
      })
    });

    if (!res.ok) {
      let detail = '';
      try {
        const errJson = await res.json();
        detail = (errJson && errJson.detail && (errJson.detail.message || errJson.detail.status || errJson.detail)) || '';
      } catch (e) {}
      throw new Error(`ElevenLabs HTTP ${res.status}${detail ? ': ' + detail : ''}`);
    }

    const blob = await res.blob();
    await putCachedBlob(cacheKey, blob, { provider: 'elevenlabs', lang, voiceId });
    return { blob, voiceId, cacheStatus: 'miss' };
  }

  function base64ToBlob(base64, mimeType) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || 'audio/mp3' });
  }

  async function callGoogleTTSOnce(text, languageCode, voiceName, apiKey, speakingRate) {
    const url = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text },
        voice: {
          languageCode,
          name: voiceName
        },
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: speakingRate || 0.85
        }
      })
    });

    if (!res.ok) {
      throw new Error(`Google TTS HTTP ${res.status}`);
    }
    const json = await res.json();
    if (!json.audioContent) {
      throw new Error('Google TTS returned empty audioContent');
    }
    return base64ToBlob(json.audioContent, 'audio/mp3');
  }

  async function fetchGoogleTTSAudio(text, lang, apiKey, overrideVoiceName, speakingRate) {
    const langCfg = (window.VOICE_LANGUAGES && window.VOICE_LANGUAGES.google[lang])
      || { languageCode: 'en-IN', voiceName: 'en-IN-Standard-A' };

    // Order of attempts: chosen/primary (Neural2 for en/hi, Standard for te/ta/kn/pa)
    // -> language fallback Standard voice -> en-IN Standard fallback
    const attempts = [];
    if (overrideVoiceName) {
      attempts.push({ languageCode: langCfg.languageCode, voiceName: overrideVoiceName });
    }
    attempts.push({ languageCode: langCfg.languageCode, voiceName: langCfg.voiceName });
    if (langCfg.fallbackVoiceName && langCfg.fallbackVoiceName !== langCfg.voiceName) {
      attempts.push({ languageCode: langCfg.languageCode, voiceName: langCfg.fallbackVoiceName });
    }
    if (langCfg.languageCode !== 'en-IN') {
      attempts.push({ languageCode: 'en-IN', voiceName: 'en-IN-Standard-A' });
    }

    // Deduplicate attempts
    const uniqueAttempts = [];
    const seen = new Set();
    attempts.forEach((a) => {
      const k = `${a.languageCode}:${a.voiceName}`;
      if (!seen.has(k)) {
        seen.add(k);
        uniqueAttempts.push(a);
      }
    });

    // Check cache first across candidate voice names
    for (const attempt of uniqueAttempts) {
      const cacheKey = makeCacheKey('google', lang, attempt.voiceName, text);
      const cached = await getCachedBlob(cacheKey);
      if (cached) {
        return {
          blob: cached,
          voiceId: attempt.voiceName,
          cacheStatus: 'hit',
          isFallback: lang !== 'en' && attempt.languageCode === 'en-IN'
        };
      }
    }

    let lastError = null;
    for (const attempt of uniqueAttempts) {
      try {
        const blob = await callGoogleTTSOnce(text, attempt.languageCode, attempt.voiceName, apiKey, speakingRate);
        const cacheKey = makeCacheKey('google', lang, attempt.voiceName, text);
        await putCachedBlob(cacheKey, blob, { provider: 'google', lang, voiceId: attempt.voiceName });
        return {
          blob,
          voiceId: attempt.voiceName,
          cacheStatus: 'miss',
          isFallback: lang !== 'en' && attempt.languageCode === 'en-IN'
        };
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error('Google TTS failed for all voices');
  }

  function playBlob(blob, volume, playbackRate) {
    return new Promise((resolve, reject) => {
      if (isCancelled) return resolve();
      const url = URL.createObjectURL(blob);
      currentObjectUrl = url;
      const audio = new Audio(url);
      currentAudio = audio;
      audio.volume = Math.min(1, Math.max(0, volume));
      audio.playbackRate = Math.min(1.5, Math.max(0.6, playbackRate || 1));

      audio.onended = () => {
        if (currentObjectUrl === url) {
          URL.revokeObjectURL(url);
          currentObjectUrl = null;
        }
        if (currentAudio === audio) currentAudio = null;
        resolve();
      };
      audio.onerror = (e) => {
        if (currentObjectUrl === url) {
          URL.revokeObjectURL(url);
          currentObjectUrl = null;
        }
        if (currentAudio === audio) currentAudio = null;
        reject(e);
      };
      audio.play().catch(reject);
    });
  }

  function speakSingleUtterance(text, lang, speed, volume, pickedVoice, fallbackLocale) {
    return new Promise((resolve) => {
      if (!hasWebSpeech()) {
        return resolve({ ok: false, error: 'unavailable', elapsed: 0, didStart: false, voiceId: 'none' });
      }
      if (isCancelled) {
        return resolve({ ok: true, cancelled: true, elapsed: 0, didStart: false, voiceId: 'cancelled' });
      }

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = pickedVoice ? (pickedVoice.lang || fallbackLocale) : fallbackLocale;
      if (pickedVoice) utter.voice = pickedVoice;
      utter.rate = speed;
      utter.volume = volume;
      utter.pitch = 1.0;

      const startedAt = Date.now();
      let didStart = false;
      let settled = false;

      // Safety watchdog so a hung Chrome speech engine never blocks the UI forever
      const maxWaitMs = Math.max(8000, Math.min(25000, text.length * 220));
      const watchdog = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({
            ok: didStart,
            error: didStart ? '' : 'timeout',
            elapsed: Date.now() - startedAt,
            didStart,
            voiceId: pickedVoice ? `${pickedVoice.name} (${pickedVoice.lang})` : `${fallbackLocale} (system default)`
          });
        }
      }, maxWaitMs);

      const finish = (ok, errCode) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        resolve({
          ok,
          error: errCode || '',
          elapsed: Date.now() - startedAt,
          didStart,
          voiceId: pickedVoice ? `${pickedVoice.name} (${pickedVoice.lang})` : `${fallbackLocale} (system default)`
        });
      };

      utter.onstart = () => {
        didStart = true;
      };
      utter.onend = () => {
        finish(true, '');
      };
      utter.onerror = (err) => {
        const code = (err && err.error) || 'synthesis-failed';
        if (code === 'canceled' || code === 'interrupted') {
          finish(true, '');
        } else {
          finish(false, code);
        }
      };

      try {
        // Classic Chrome fix: resume() un-pauses a stuck speechSynthesis queue
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        // Speak synchronously inside the current call stack to keep user-gesture activation
        window.speechSynthesis.speak(utter);
        // Kick resume again for Safari/Chromium edge cases where speak() starts paused
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch (e) {
        finish(false, e && e.message ? e.message : 'exception');
      }
    });
  }

  function pickEnglishVoice(voices) {
    const enIN = (voices || []).find((v) => normalizeLangTag(v.lang) === 'en-in');
    if (enIN) return enIN;
    const anyEn = (voices || []).find((v) => normalizeLangTag(v.lang).startsWith('en'));
    return anyEn || (voices && voices[0]) || null;
  }

  async function speakBrowserOnce(text, lang, speed, volume, preferredVoiceName, englishFallbackText) {
    if (!hasWebSpeech()) throw new Error('Web Speech API unavailable');
    if (isCancelled) return { voiceId: 'cancelled', isFallback: false };

    // Read synchronously first so user gesture context is preserved when voices are loaded
    let voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) {
      voices = await loadVoices();
    }
    const picked = pickBestBrowserVoice(voices, lang, preferredVoiceName);

    const attempt = await speakSingleUtterance(text, lang, speed, volume, picked.voice, picked.locale);

    // If a non-English language had NO native voice and completed silently or errored,
    // fall back to speaking the English reminder text aloud so the user actually HEARS something
    // (while the full preferred-language text stays visible on screen).
    const endedSilently = !attempt.ok || (!attempt.didStart && attempt.elapsed < 350 && text.length > 12);
    if (lang !== 'en' && !picked.voice && endedSilently && !isCancelled && englishFallbackText) {
      const enVoice = pickEnglishVoice(voices);
      const enAttempt = await speakSingleUtterance(
        englishFallbackText,
        'en',
        speed,
        volume,
        enVoice,
        enVoice ? enVoice.lang : 'en-IN'
      );
      return {
        voiceId: enAttempt.voiceId,
        isFallback: true,
        silentOriginal: true,
        error: attempt.error || ''
      };
    }

    if (!attempt.ok && !isCancelled) {
      throw new Error(attempt.error || 'Web Speech failed');
    }

    return {
      voiceId: attempt.voiceId,
      isFallback: picked.isFallback,
      error: attempt.error || ''
    };
  }

  // ---- Main Public speak() Function ----
  async function speak(text, options) {
    const opts = options || {};
    const prefs = getPrefs();

    if (!text) return { ok: false, error: 'empty' };
    if (!opts.force && !prefs.enabled) return { ok: false, skipped: true };

    const lang = opts.lang || prefs.language;
    const provider = opts.provider || prefs.provider;
    const apiKey = opts.apiKey !== undefined ? opts.apiKey : prefs.apiKey;
    const speed = opts.speed !== undefined ? Number(opts.speed) : prefs.speed;
    const volume = opts.volume !== undefined ? Number(opts.volume) : prefs.volume;
    const repeatCount = opts.repeat !== undefined ? Number(opts.repeat) : (prefs.repeat ? 2 : 1);
    const voiceOverride = opts.voiceId !== undefined ? opts.voiceId : getSelectedVoiceId(lang, provider);

    // Save last reminder for Replay button
    if (opts.saveAsLast !== false) {
      try {
        localStorage.setItem(LAST_REMINDER_KEY, JSON.stringify({ text, lang, timestamp: Date.now() }));
      } catch (e) {}
    }

    stop();
    isCancelled = false;
    isSpeaking = true;

    // Unlock Web Audio + play soft wellness chime immediately inside the click gesture
    // so the user ALWAYS gets audible feedback even if TTS voice packs are missing.
    getAudioContext();
    if (opts.chime !== false && volume > 0) {
      playChime(volume);
    }

    const langMeta = window.I18N ? window.I18N.getLanguageMeta(lang) : { english: lang };
    const resultInfo = {
      ok: true,
      providerUsed: provider,
      voiceId: '',
      cacheStatus: 'n/a',
      isFallback: false,
      aiError: '',
      language: lang
    };

    emit('voice-start', { text, lang, provider, generating: provider !== 'browser' && Boolean(apiKey) });

    let playedViaAI = false;

    // Attempt Tier 2 AI provider first when configured
    if ((provider === 'elevenlabs' || provider === 'google') && apiKey) {
      try {
        let fetched;
        if (provider === 'elevenlabs') {
          fetched = await fetchElevenLabsAudio(text, lang, apiKey, voiceOverride);
        } else {
          fetched = await fetchGoogleTTSAudio(text, lang, apiKey, voiceOverride, speed);
        }

        resultInfo.voiceId = fetched.voiceId;
        resultInfo.cacheStatus = fetched.cacheStatus;
        resultInfo.isFallback = Boolean(fetched.isFallback);

        emit('voice-ready', {
          text,
          lang,
          provider,
          voiceId: fetched.voiceId,
          cacheStatus: fetched.cacheStatus,
          isFallback: resultInfo.isFallback,
          fallbackMessage: resultInfo.isFallback
            ? window.t('voice.fallback', { language: langMeta.english })
            : ''
        });

        for (let i = 0; i < repeatCount; i++) {
          if (isCancelled) break;
          await playBlob(fetched.blob, volume, provider === 'elevenlabs' ? speed : 1);
          if (i < repeatCount - 1 && !isCancelled) {
            await new Promise((r) => setTimeout(r, 700));
          }
        }
        playedViaAI = true;
      } catch (err) {
        const errMsg = err && err.message ? err.message : String(err);
        console.warn('AI voice failed, falling back to Web Speech API:', errMsg);
        resultInfo.providerUsed = 'browser (fallback)';
        resultInfo.aiError = errMsg;
        if (opts.force && window.App && window.App.showToast) {
          window.App.showToast(`${provider}: ${errMsg}`, 'warning', 4500);
        }
      }
    }

    // Tier 1: Web Speech API (default OR fallback from Tier 2)
    if (!playedViaAI && !isCancelled) {
      try {
        const browserOverride = provider === 'browser' ? voiceOverride : '';
        const syncVoices = hasWebSpeech() ? (window.speechSynthesis.getVoices() || []) : [];
        const voices = syncVoices.length > 0 ? syncVoices : await loadVoices();
        const previewPick = pickBestBrowserVoice(voices, lang, browserOverride);

        emit('voice-ready', {
          text,
          lang,
          provider: 'browser',
          voiceId: previewPick.voice ? `${previewPick.voice.name} (${previewPick.voice.lang})` : `${previewPick.locale} (system default)`,
          cacheStatus: 'n/a',
          isFallback: previewPick.isFallback,
          fallbackMessage: previewPick.isFallback
            ? window.t('voice.fallbackNoNative', { language: langMeta.native || langMeta.english })
            : ''
        });

        for (let i = 0; i < repeatCount; i++) {
          if (isCancelled) break;
          const res = await speakBrowserOnce(text, lang, speed, volume, browserOverride, opts.englishFallbackText);
          resultInfo.voiceId = res.voiceId;
          resultInfo.isFallback = res.isFallback;
          if (res.silentOriginal && window.App && window.App.showToast) {
            window.App.showToast(window.t('voice.fallback', { language: langMeta.native || langMeta.english }), 'warning', 4000);
          }
          if (i < repeatCount - 1 && !isCancelled) {
            await new Promise((r) => setTimeout(r, 700));
          }
        }
      } catch (err) {
        console.error('Web Speech failed:', err);
        resultInfo.ok = false;
        resultInfo.error = err && err.message ? err.message : 'unavailable';
        if (window.App && window.App.showToast) {
          window.App.showToast(window.t('voice.unavailable'), 'warning');
        }
      }
    }

    isSpeaking = false;
    emit('voice-end', resultInfo);
    return resultInfo;
  }

  async function speakReminder(medicine, timeStr, options) {
    const opts = options || {};
    const lang = opts.lang || getPrefs().language;
    const text = (lang !== (window.I18N && window.I18N.getLanguage()))
      ? await buildReminderTextInLang(lang, medicine, timeStr, opts)
      : buildReminderText(medicine, timeStr, Object.assign({ lang }, opts));
    const englishFallbackText = lang !== 'en'
      ? await buildReminderTextInLang('en', medicine, timeStr, opts)
      : text;
    return speak(text, Object.assign({ lang, englishFallbackText, saveAsLast: true }, opts));
  }

  async function speakTakenConfirmation() {
    const prefs = getPrefs();
    if (!prefs.enabled) return;
    const englishFallbackText = prefs.language !== 'en'
      ? await window.I18N.tInLang('en', 'voice.taken')
      : undefined;
    return speak(window.t('voice.taken'), { lang: prefs.language, englishFallbackText, repeat: 1, saveAsLast: false });
  }

  async function speakTest(langOverride) {
    const lang = langOverride || getPrefs().language;
    const sample = await buildSampleReminderInLang(lang);
    const englishFallbackText = lang !== 'en'
      ? await buildSampleReminderInLang('en')
      : sample;
    return speak(sample, { lang, englishFallbackText, force: true, repeat: 1, saveAsLast: true });
  }

  async function replayLast() {
    try {
      const raw = localStorage.getItem(LAST_REMINDER_KEY);
      if (!raw) {
        if (window.App && window.App.showToast) window.App.showToast(window.t('voice.noLast'), 'info');
        return { ok: false, error: 'none' };
      }
      const last = JSON.parse(raw);
      return speak(last.text, { lang: last.lang || getPrefs().language, force: true, repeat: 1, saveAsLast: false });
    } catch (e) {
      return { ok: false, error: 'none' };
    }
  }

  window.Voice = {
    getPrefs,
    savePrefs,
    getSelectedVoiceId,
    setSelectedVoiceId,
    hasWebSpeech,
    loadVoices,
    getVoicesForLanguage,
    pickBestBrowserVoice,
    buildReminderText,
    buildReminderTextInLang,
    buildSampleReminderInLang,
    voiceMatchesLanguage,
    speak,
    speakReminder,
    speakTakenConfirmation,
    speakTest,
    replayLast,
    stop,
    clearCache,
    isSpeaking: () => isSpeaking
  };
})();
