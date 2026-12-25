/*
 * db.js — MediMithra Data Layer (localStorage + Optional Supabase)
 * ----------------------------------------------------------------
 * Phase 1 uses localStorage so the app works 100% offline with zero setup.
 * Optional Phase 2+: paste your Supabase Project URL & Anon Key in Settings
 * and db.js will initialize the Supabase CDN client automatically.
 *
 * Stored collections (exact schema):
 *   users:     { id, name, email, password, language, role, caregiverEmail,
 *                voiceEnabled, voiceProvider, voiceApiKey, voiceSpeed,
 *                voiceVolume, voiceRepeat, voiceIdPerLanguage, onboarded }
 *   medicines: { id, name, nameLocal, dosage, unit, meal,
 *                expiryDate, stock, startDate, endDate }
 *   schedules: { id, medicineId, times[], days[] }
 *   doseLogs:  { id, scheduleId, scheduledAt, status, takenAt, time }
 */

(function () {
  'use strict';

  const KEYS = {
    USERS: 'medimithra_users',
    CURRENT_USER: 'medimithra_current_user',
    MEDICINES: 'medimithra_medicines',
    SCHEDULES: 'medimithra_schedules',
    DOSE_LOGS: 'medimithra_doseLogs',
    DEMO_SEEDED: 'medimithra_demo_seeded',
    SUPABASE_CFG: 'medimithra_supabase_config'
  };

  let supabaseClient = null;

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error('localStorage write failed for', key, e);
      return false;
    }
  }

  function uid(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function formatDateISO(date) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDays(date, days) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + days);
    return d;
  }

  // ---- Optional Supabase setup ----
  function getSupabaseConfig() {
    return readJSON(KEYS.SUPABASE_CFG, { url: '', key: '' });
  }

  function saveSupabaseConfig(url, key) {
    writeJSON(KEYS.SUPABASE_CFG, { url: (url || '').trim(), key: (key || '').trim() });
    initSupabase();
  }

  function initSupabase() {
    const cfg = getSupabaseConfig();
    if (cfg.url && cfg.key && window.supabase && typeof window.supabase.createClient === 'function') {
      try {
        supabaseClient = window.supabase.createClient(cfg.url, cfg.key);
      } catch (e) {
        console.warn('Supabase init failed, continuing with localStorage:', e);
        supabaseClient = null;
      }
    } else {
      supabaseClient = null;
    }
    return supabaseClient;
  }

  function getSupabase() {
    return supabaseClient;
  }

  // ---- User Helpers ----
  function defaultUserFields(overrides) {
    const savedLang = localStorage.getItem('medimithra_language') || 'en';
    return Object.assign(
      {
        id: uid('usr'),
        name: '',
        email: '',
        password: '',
        language: savedLang,
        role: 'patient', // 'patient' or 'caregiver'
        caregiverEmail: '',
        voiceEnabled: true,
        voiceProvider: 'browser', // 'browser' | 'elevenlabs' | 'google'
        voiceApiKey: '',
        voiceSpeed: 0.85,
        voiceVolume: 1,
        voiceRepeat: true,
        voiceIdPerLanguage: {},
        onboarded: false,
        isGuest: false
      },
      overrides || {}
    );
  }

  function getUsers() {
    return readJSON(KEYS.USERS, []);
  }

  function getCurrentUser() {
    return readJSON(KEYS.CURRENT_USER, null);
  }

  function setCurrentUser(user) {
    if (!user) {
      localStorage.removeItem(KEYS.CURRENT_USER);
      return null;
    }
    writeJSON(KEYS.CURRENT_USER, user);
    // Keep standalone language key in sync for index.html / login screen
    if (user.language) {
      localStorage.setItem('medimithra_language', user.language);
    }
    // Sync inside users array if non-guest account exists
    if (user.email) {
      const users = getUsers();
      const idx = users.findIndex((u) => u.id === user.id || u.email.toLowerCase() === user.email.toLowerCase());
      if (idx >= 0) {
        users[idx] = Object.assign({}, users[idx], user);
        writeJSON(KEYS.USERS, users);
      }
    }
    return user;
  }

  function updateCurrentUser(patch) {
    const current = getCurrentUser() || defaultUserFields({ isGuest: true });
    const updated = Object.assign({}, current, patch);
    return setCurrentUser(updated);
  }

  function updateUserLanguage(lang) {
    const current = getCurrentUser();
    if (current) {
      current.language = lang;
      setCurrentUser(current);
    }
  }

  function signup(email, password) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const users = getUsers();
    if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return { ok: false, errorKey: 'login.error.exists' };
    }
    const user = defaultUserFields({
      email: cleanEmail,
      password: btoa(unescape(encodeURIComponent(password))),
      onboarded: false
    });
    users.push(user);
    writeJSON(KEYS.USERS, users);
    setCurrentUser(user);
    ensureDemoSeed();
    return { ok: true, user };
  }

  function login(email, password) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const users = getUsers();
    const encoded = btoa(unescape(encodeURIComponent(password)));
    const found = users.find((u) => u.email.toLowerCase() === cleanEmail && u.password === encoded);
    if (!found) {
      return { ok: false, errorKey: 'login.error.invalid' };
    }
    // Preserve language chosen on login screen before logging in
    const pickedLang = localStorage.getItem('medimithra_language');
    if (pickedLang && localStorage.getItem('medimithra_language_picked') === 'true') {
      found.language = pickedLang;
    }
    setCurrentUser(found);
    ensureDemoSeed();
    return { ok: true, user: found };
  }

  function loginAsGuest() {
    const existing = getCurrentUser();
    if (existing && existing.isGuest) {
      const pickedLang = localStorage.getItem('medimithra_language');
      if (pickedLang) existing.language = pickedLang;
      setCurrentUser(existing);
      ensureDemoSeed();
      return existing;
    }
    const guest = defaultUserFields({
      id: 'guest_user',
      name: '',
      email: '',
      isGuest: true,
      onboarded: false
    });
    setCurrentUser(guest);
    ensureDemoSeed();
    return guest;
  }

  function logout() {
    // Keep chosen language & medicines safely on device; just clear active session
    const lang = (getCurrentUser() && getCurrentUser().language) || localStorage.getItem('medimithra_language') || 'en';
    localStorage.setItem('medimithra_language', lang);
    localStorage.removeItem(KEYS.CURRENT_USER);
  }

  // ---- Medicines & Schedules CRUD ----
  function getMedicines() {
    return readJSON(KEYS.MEDICINES, []);
  }

  function getMedicineById(id) {
    return getMedicines().find((m) => m.id === id) || null;
  }

  function getSchedules() {
    return readJSON(KEYS.SCHEDULES, []);
  }

  function getScheduleForMedicine(medicineId) {
    return getSchedules().find((s) => s.medicineId === medicineId) || null;
  }

  function saveMedicineWithSchedule(medData, scheduleData) {
    const meds = getMedicines();
    const schedules = getSchedules();

    const isEdit = Boolean(medData.id);
    const medId = medData.id || uid('med');
    const med = {
      id: medId,
      name: medData.name.trim(),
      nameLocal: (medData.nameLocal || '').trim(),
      dosage: Number(medData.dosage) || 1,
      unit: medData.unit || 'tablet',
      meal: medData.meal || 'after',
      expiryDate: medData.expiryDate || '',
      stock: Number.isFinite(Number(medData.stock)) ? Math.max(0, Number(medData.stock)) : 0,
      startDate: medData.startDate || formatDateISO(new Date()),
      endDate: medData.endDate || ''
    };

    if (isEdit) {
      const idx = meds.findIndex((m) => m.id === medId);
      if (idx >= 0) meds[idx] = med;
      else meds.push(med);
    } else {
      meds.push(med);
    }
    writeJSON(KEYS.MEDICINES, meds);

    const existingSchedIdx = schedules.findIndex((s) => s.medicineId === medId);
    const times = Array.isArray(scheduleData.times) && scheduleData.times.length > 0
      ? scheduleData.times.slice().sort()
      : ['08:00'];
    const days = Array.isArray(scheduleData.days) && scheduleData.days.length > 0
      ? scheduleData.days.map(Number)
      : [0, 1, 2, 3, 4, 5, 6];

    const sched = {
      id: existingSchedIdx >= 0 ? schedules[existingSchedIdx].id : uid('sch'),
      medicineId: medId,
      times,
      days
    };

    if (existingSchedIdx >= 0) schedules[existingSchedIdx] = sched;
    else schedules.push(sched);
    writeJSON(KEYS.SCHEDULES, schedules);

    return { medicine: med, schedule: sched };
  }

  function adjustMedicineStock(medicineId, delta) {
    const meds = getMedicines();
    const idx = meds.findIndex((m) => m.id === medicineId);
    if (idx < 0) return null;
    const nextStock = Math.max(0, Number(meds[idx].stock || 0) + Number(delta));
    meds[idx].stock = nextStock;
    writeJSON(KEYS.MEDICINES, meds);
    return meds[idx];
  }

  function deleteMedicine(medicineId) {
    const meds = getMedicines().filter((m) => m.id !== medicineId);
    const schedules = getSchedules();
    const removedScheduleIds = schedules.filter((s) => s.medicineId === medicineId).map((s) => s.id);
    const keptSchedules = schedules.filter((s) => s.medicineId !== medicineId);
    const keptLogs = getDoseLogs().filter((l) => !removedScheduleIds.includes(l.scheduleId));

    writeJSON(KEYS.MEDICINES, meds);
    writeJSON(KEYS.SCHEDULES, keptSchedules);
    writeJSON(KEYS.DOSE_LOGS, keptLogs);
  }

  // ---- Dose Logs CRUD ----
  function getDoseLogs() {
    return readJSON(KEYS.DOSE_LOGS, []);
  }

  function findDoseLog(scheduleId, scheduledAt) {
    return getDoseLogs().find(
      (l) => l.scheduleId === scheduleId && l.scheduledAt === scheduledAt
    ) || null;
  }

  function upsertDoseLog(entry) {
    const logs = getDoseLogs();
    const idx = logs.findIndex(
      (l) => l.scheduleId === entry.scheduleId && l.scheduledAt === entry.scheduledAt
    );

    if (idx >= 0) {
      logs[idx] = Object.assign({}, logs[idx], entry);
      writeJSON(KEYS.DOSE_LOGS, logs);
      return logs[idx];
    }

    const newLog = Object.assign(
      {
        id: uid('log'),
        scheduleId: entry.scheduleId,
        scheduledAt: entry.scheduledAt,
        status: 'pending',
        takenAt: null,
        snoozedUntil: null
      },
      entry
    );
    logs.push(newLog);
    writeJSON(KEYS.DOSE_LOGS, logs);
    return newLog;
  }

  // ---- Demo Seed (first launch) ----
  // Seeds: Amoxicillin 500mg, 5-day course, before food, stock 10, expires in 5 days
  function seedDemoMedicine(force) {
    const meds = getMedicines();
    if (!force && meds.length > 0) return false;

    const today = new Date();
    const startDate = formatDateISO(today);
    const endDate = formatDateISO(addDays(today, 4)); // 5-day course inclusive
    const expiryDate = formatDateISO(addDays(today, 5)); // expires in 5 days (triggers yellow banner!)

    const existingDemo = meds.find((m) => m.id === 'demo_amoxicillin');
    if (existingDemo && !force) return false;

    const { medicine, schedule } = saveMedicineWithSchedule(
      {
        id: force ? 'demo_amoxicillin' : undefined,
        name: 'Amoxicillin 500mg',
        nameLocal: '',
        dosage: 1,
        unit: 'tablet',
        meal: 'before',
        expiryDate,
        stock: 10,
        startDate,
        endDate
      },
      {
        times: ['08:00', '20:00'],
        days: [0, 1, 2, 3, 4, 5, 6]
      }
    );

    // Seed two previous days of taken demo logs so History & Streak look lively immediately
    if (getDoseLogs().length === 0) {
      const yesterday = formatDateISO(addDays(today, -1));
      const twoDaysAgo = formatDateISO(addDays(today, -2));
      upsertDoseLog({
        scheduleId: schedule.id,
        scheduledAt: `${twoDaysAgo}T08:00`,
        status: 'taken',
        takenAt: `${twoDaysAgo}T08:05`
      });
      upsertDoseLog({
        scheduleId: schedule.id,
        scheduledAt: `${twoDaysAgo}T20:00`,
        status: 'taken',
        takenAt: `${twoDaysAgo}T20:10`
      });
      upsertDoseLog({
        scheduleId: schedule.id,
        scheduledAt: `${yesterday}T08:00`,
        status: 'taken',
        takenAt: `${yesterday}T08:04`
      });
      upsertDoseLog({
        scheduleId: schedule.id,
        scheduledAt: `${yesterday}T20:00`,
        status: 'taken',
        takenAt: `${yesterday}T20:08`
      });
    }

    localStorage.setItem(KEYS.DEMO_SEEDED, 'true');
    return medicine;
  }

  function ensureDemoSeed() {
    if (localStorage.getItem(KEYS.DEMO_SEEDED) === 'true') return false;
    return seedDemoMedicine(false);
  }

  // Initialize Supabase if already configured
  initSupabase();

  window.DB = {
    KEYS,
    uid,
    formatDateISO,
    addDays,
    getSupabaseConfig,
    saveSupabaseConfig,
    getSupabase,
    getUsers,
    getCurrentUser,
    setCurrentUser,
    updateCurrentUser,
    updateUserLanguage,
    signup,
    login,
    loginAsGuest,
    logout,
    getMedicines,
    getMedicineById,
    getSchedules,
    getScheduleForMedicine,
    saveMedicineWithSchedule,
    adjustMedicineStock,
    deleteMedicine,
    getDoseLogs,
    findDoseLog,
    upsertDoseLog,
    seedDemoMedicine,
    ensureDemoSeed
  };
})();
