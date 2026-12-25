/*
 * app.js — MediMithra Shared Application Logic
 * --------------------------------------------
 * Handles cross-page features:
 *   - Top-bar language switcher on EVERY page
 *   - Service worker registration + offline indicator
 *   - Bottom navigation active state
 *   - Toast messages & accessible voice subtitle banner
 *   - Scheduled dose generation for any date
 *   - Auto-mark Missed after 2 hours + 5-min gentle voice warning
 *   - Web Notification API firing in user's language
 *   - Caregiver mailto: alert builder
 *   - Streak calculation & expiry / low stock alerts
 */

(function () {
  'use strict';

  const AUTO_MISSED_MS = 2 * 60 * 60 * 1000; // 2 hours
  const GENTLE_WARN_BEFORE_MS = 5 * 60 * 1000; // 5 minutes before auto-missed
  const FIRED_NOTIFS_KEY = 'medimithra_fired_notifs';

  let reminderIntervalId = null;

  // ---- HTML escaping for safe DOM rendering ----
  function esc(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---- Service Worker Registration ----
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service worker registration skipped:', err);
      });

      // Listen for notification click messages when tab is already open
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'SPEAK_REMINDER' && window.Voice) {
          if (event.data.speakText) {
            window.Voice.speak(event.data.speakText, { force: false });
          } else if (event.data.scheduleId) {
            const sch = window.DB.getSchedules().find((s) => s.id === event.data.scheduleId);
            const med = sch && window.DB.getMedicineById(sch.medicineId);
            if (med) window.Voice.speakReminder(med, event.data.time || sch.times[0]);
          }
        }
      });
    }
  }

  // ---- Offline Banner ----
  function setupOfflineBanner() {
    let banner = document.getElementById('offline-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'offline-banner';
      banner.className = 'offline-banner hidden';
      banner.setAttribute('data-i18n', 'app.offline');
      document.body.prepend(banner);
    }
    const update = () => {
      banner.textContent = window.t('app.offline');
      banner.classList.toggle('hidden', navigator.onLine);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('medimithra:langchange', update);
    update();
  }

  // ---- Toast Notifications ----
  function showToast(message, type, duration) {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${type || 'info'}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, duration || 3200);
  }

  // ---- Accessible Subtitle Banner (always shows spoken text) ----
  function setupSubtitleBanner() {
    if (document.getElementById('subtitle-banner')) return;

    const el = document.createElement('div');
    el.id = 'subtitle-banner';
    el.className = 'subtitle-banner hidden';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      <div class="subtitle-top">
        <span class="speaking-status" id="subtitle-status">
          <span class="pulse-dot" id="subtitle-dot"></span>
          <span id="subtitle-status-text"></span>
        </span>
        <span id="subtitle-lang-badge" class="badge badge-taken" style="font-size:12px;"></span>
      </div>
      <div id="subtitle-fallback" class="subtitle-fallback hidden"></div>
      <div id="subtitle-text" class="subtitle-text"></div>
      <div class="subtitle-actions">
        <button type="button" class="btn btn-sm btn-secondary" id="subtitle-repeat-btn"></button>
        <button type="button" class="btn btn-sm btn-missed" id="subtitle-stop-btn"></button>
      </div>
    `;
    document.body.appendChild(el);

    const statusText = el.querySelector('#subtitle-status-text');
    const dot = el.querySelector('#subtitle-dot');
    const langBadge = el.querySelector('#subtitle-lang-badge');
    const fallbackBox = el.querySelector('#subtitle-fallback');
    const textBox = el.querySelector('#subtitle-text');
    const repeatBtn = el.querySelector('#subtitle-repeat-btn');
    const stopBtn = el.querySelector('#subtitle-stop-btn');

    let lastText = '';
    let lastLang = 'en';

    const updateButtons = () => {
      repeatBtn.textContent = `🔁 ${window.t('btn.repeat')}`;
      stopBtn.textContent = `⏹ ${window.t('btn.stop')}`;
    };
    updateButtons();

    repeatBtn.addEventListener('click', () => {
      if (lastText && window.Voice) {
        window.Voice.speak(lastText, { lang: lastLang, force: true, repeat: 1 });
      }
    });

    stopBtn.addEventListener('click', () => {
      if (window.Voice) window.Voice.stop();
      el.classList.add('hidden');
    });

    window.addEventListener('medimithra:voice-start', (e) => {
      const d = e.detail || {};
      lastText = d.text || '';
      lastLang = d.lang || window.I18N.getLanguage();
      const meta = window.I18N.getLanguageMeta(lastLang);
      langBadge.textContent = meta.native;
      textBox.textContent = lastText;
      fallbackBox.classList.add('hidden');
      updateButtons();

      if (d.generating) {
        dot.className = 'spinner';
        statusText.textContent = window.t('voice.generating');
      } else {
        dot.className = 'pulse-dot';
        statusText.textContent = window.t('voice.speaking');
      }
      el.classList.remove('hidden');
    });

    window.addEventListener('medimithra:voice-ready', (e) => {
      const d = e.detail || {};
      dot.className = 'pulse-dot';
      statusText.textContent = window.t('voice.speaking');
      if (d.isFallback && d.fallbackMessage) {
        fallbackBox.textContent = d.fallbackMessage;
        fallbackBox.classList.remove('hidden');
      } else {
        fallbackBox.classList.add('hidden');
      }
    });

    window.addEventListener('medimithra:voice-end', () => {
      // Keep subtitle visible briefly for hearing-impaired readers, then hide
      setTimeout(() => {
        if (window.Voice && !window.Voice.isSpeaking()) {
          el.classList.add('hidden');
        }
      }, 2500);
    });

    window.addEventListener('medimithra:langchange', updateButtons);
  }

  // ---- Top-bar Language Switcher ----
  function populateLangSwitcher() {
    const selects = document.querySelectorAll('.js-lang-switcher');
    if (!selects.length || !window.I18N) return;

    const active = window.I18N.getLanguage();
    selects.forEach((select) => {
      if (select.options.length === 0) {
        window.I18N.LANGUAGE_LIST.forEach((lang) => {
          const opt = document.createElement('option');
          opt.value = lang.code;
          opt.textContent = lang.native;
          select.appendChild(opt);
        });
        select.addEventListener('change', async () => {
          await window.I18N.setLanguage(select.value, true);
        });
      }
      select.value = active;
    });
  }

  // ---- Auth Guard & Caregiver Helpers ----
  function requireAuth() {
    const user = window.DB.getCurrentUser();
    if (!user) {
      window.location.href = './index.html';
      return null;
    }
    return user;
  }

  function isCaregiver() {
    const user = window.DB.getCurrentUser();
    return Boolean(user && user.role === 'caregiver');
  }

  function showCaregiverBannerIfNeeded() {
    const target = document.getElementById('caregiver-banner-slot');
    if (!target) return;
    if (isCaregiver()) {
      target.innerHTML = `<div class="caregiver-banner">👁️ ${esc(window.t('role.caregiverBanner'))}</div>`;
    } else {
      target.innerHTML = '';
    }
  }

  // ---- Date & Time Helpers ----
  function formatTime12h(timeStr) {
    if (!timeStr) return '';
    const [hh, mm] = timeStr.split(':').map(Number);
    const period = hh >= 12 ? 'PM' : 'AM';
    const h12 = hh % 12 || 12;
    return `${h12}:${String(mm || 0).padStart(2, '0')} ${period}`;
  }

  function getPeriodKey(timeStr) {
    const hh = Number((timeStr || '08:00').split(':')[0]);
    if (hh < 12) return 'morning';
    if (hh < 17) return 'afternoon';
    return 'night';
  }

  function getDisplayMedicineName(med) {
    const lang = window.I18N ? window.I18N.getLanguage() : 'en';
    if (lang !== 'en' && med.nameLocal) {
      return { primary: med.nameLocal, secondary: med.name };
    }
    return { primary: med.name, secondary: med.nameLocal || '' };
  }

  function parseISODateTime(scheduledAt) {
    // Format: "YYYY-MM-DDTHH:MM"
    const [datePart, timePart] = scheduledAt.split('T');
    const [y, m, d] = datePart.split('-').map(Number);
    const [hh, mm] = (timePart || '00:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }

  function getDaysUntil(dateStr) {
    if (!dateStr) return null;
    const today = new Date();
    const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const [y, m, d] = dateStr.split('-').map(Number);
    const target = new Date(y, m - 1, d);
    return Math.round((target - todayMid) / (24 * 60 * 60 * 1000));
  }

  // ---- Build Doses for Any Date (hides medicines after endDate or before startDate) ----
  function getDosesForDate(dateObj) {
    const dateISO = window.DB.formatDateISO(dateObj);
    const weekday = dateObj.getDay();
    const meds = window.DB.getMedicines();
    const schedules = window.DB.getSchedules();
    const items = [];

    schedules.forEach((sch) => {
      const med = meds.find((m) => m.id === sch.medicineId);
      if (!med) return;
      if (med.startDate && dateISO < med.startDate) return;
      if (med.endDate && dateISO > med.endDate) return;
      if (Array.isArray(sch.days) && sch.days.length > 0 && !sch.days.includes(weekday)) return;

      (sch.times || []).forEach((time) => {
        const scheduledAt = `${dateISO}T${time}`;
        const log = window.DB.findDoseLog(sch.id, scheduledAt);
        items.push({
          medicine: med,
          schedule: sch,
          time,
          scheduledAt,
          period: getPeriodKey(time),
          log,
          status: log ? log.status : 'pending'
        });
      });
    });

    items.sort((a, b) => a.time.localeCompare(b.time));
    return items;
  }

  // ---- Fired Notification Deduplication ----
  function getFiredMap() {
    try {
      return JSON.parse(localStorage.getItem(FIRED_NOTIFS_KEY) || '{}');
    } catch (e) {
      return {};
    }
  }

  function markFired(key) {
    const map = getFiredMap();
    map[key] = Date.now();
    // Clean old entries older than 3 days
    const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
    Object.keys(map).forEach((k) => {
      if (map[k] < cutoff) delete map[k];
    });
    try {
      localStorage.setItem(FIRED_NOTIFS_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function hasFired(key) {
    return Boolean(getFiredMap()[key]);
  }

  // ---- Show Web Notification (uses SW if available, else Notification API) ----
  async function showLocalNotification(title, body, data) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) {
          await reg.showNotification(title, {
            body,
            icon: './icons/icon-192.svg',
            badge: './icons/icon-192.svg',
            tag: (data && data.tag) || `medimithra-${Date.now()}`,
            requireInteraction: true,
            data: data || {}
          });
          return true;
        }
      }
      new Notification(title, { body, icon: './icons/icon-192.svg' });
      return true;
    } catch (e) {
      console.warn('Notification error:', e);
      return false;
    }
  }

  // ---- Caregiver Email Alert (pre-filled mailto:) ----
  function buildCaregiverMailto(med, scheduledAt) {
    const user = window.DB.getCurrentUser() || {};
    const email = (user.caregiverEmail || '').trim();
    if (!email) return '';

    const [datePart, timePart] = (scheduledAt || '').split('T');
    const names = getDisplayMedicineName(med);
    const subject = window.t('email.subject', { patient: user.name || window.t('onboard.patient') });
    const body = window.t('email.body', {
      patient: user.name || window.t('onboard.patient'),
      medicine: names.primary,
      dosage: med.dosage,
      unit: window.t(`unit.${med.unit || 'tablet'}`),
      meal: window.t(`meal.${med.meal || 'after'}`),
      time: formatTime12h(timePart || '08:00'),
      date: datePart || window.DB.formatDateISO(new Date())
    });

    return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  // ---- Auto-Mark Missed (2h), 5-min Gentle Reminder, & Scheduled Reminders ----
  function checkDueDoses(options) {
    const opts = options || {};
    const now = Date.now();
    const todayDoses = getDosesForDate(new Date());
    let changed = false;

    todayDoses.forEach((dose) => {
      if (dose.status === 'taken' || dose.status === 'missed') return;

      const scheduledMs = parseISODateTime(dose.scheduledAt).getTime();
      const baseDueMs = (dose.status === 'snoozed' && dose.log && dose.log.snoozedUntil)
        ? new Date(dose.log.snoozedUntil).getTime()
        : scheduledMs;
      const autoMissAtMs = scheduledMs + AUTO_MISSED_MS;

      // 1. Auto-mark as Missed after 2 hours with no action
      if (now >= autoMissAtMs) {
        window.DB.upsertDoseLog({
          scheduleId: dose.schedule.id,
          scheduledAt: dose.scheduledAt,
          status: 'missed',
          takenAt: null,
          autoMissed: true
        });
        changed = true;
        const names = getDisplayMedicineName(dose.medicine);
        showToast(window.t('schedule.autoMissed', { medicine: names.primary }), 'warning', 4500);
        return;
      }

      // 2. Gentle voice + notification 5 minutes before auto-mark missed
      const warnKey = `gentle:${dose.schedule.id}:${dose.scheduledAt}`;
      if (now >= autoMissAtMs - GENTLE_WARN_BEFORE_MS && now < autoMissAtMs && !hasFired(warnKey)) {
        markFired(warnKey);
        const names = getDisplayMedicineName(dose.medicine);
        showLocalNotification(
          window.t('notif.gentleTitle'),
          window.t('notif.gentleBody', { medicine: names.primary }),
          { scheduleId: dose.schedule.id, time: dose.time, tag: warnKey }
        );
        if (window.Voice && window.Voice.getPrefs().enabled) {
          window.Voice.speakReminder(dose.medicine, dose.time, { gentle: true });
        }
        return;
      }

      // 3. Fire scheduled reminder (within 2-minute window of scheduled/snoozed time)
      const fireKey = `due:${dose.schedule.id}:${dose.scheduledAt}:${dose.status === 'snoozed' ? baseDueMs : 'orig'}`;
      if (now >= baseDueMs && now < baseDueMs + 2 * 60 * 1000 && !hasFired(fireKey)) {
        markFired(fireKey);
        const names = getDisplayMedicineName(dose.medicine);
        const body = window.t('notif.body', {
          medicine: names.primary,
          dosage: dose.medicine.dosage,
          unit: window.t(`unit.${dose.medicine.unit || 'tablet'}`),
          meal: window.t(`meal.${dose.medicine.meal || 'after'}`)
        });
        const activeLang = window.I18N ? window.I18N.getLanguage() : 'en';
        const speakText = window.Voice
          ? window.Voice.buildReminderText(dose.medicine, dose.time, { lang: activeLang })
          : body;

        showLocalNotification(window.t('notif.title'), body, {
          scheduleId: dose.schedule.id,
          time: dose.time,
          speakText,
          tag: fireKey
        });
        if (window.Voice && window.Voice.getPrefs().enabled) {
          window.Voice.speak(speakText, { lang: activeLang, saveAsLast: true });
        }
      }
    });

    if (changed && typeof opts.onChange === 'function') {
      opts.onChange();
    }
    return changed;
  }

  function startReminderWatcher(onChange) {
    if (reminderIntervalId) clearInterval(reminderIntervalId);
    checkDueDoses({ onChange });
    reminderIntervalId = setInterval(() => checkDueDoses({ onChange }), 60 * 1000);
  }

  // ---- Expiry (within 7 days) & Low Stock (<= 3 doses) Alerts ----
  function getAlerts() {
    const meds = window.DB.getMedicines();
    const expiry = [];
    const lowStock = [];

    meds.forEach((med) => {
      const names = getDisplayMedicineName(med);
      if (med.expiryDate) {
        const daysLeft = getDaysUntil(med.expiryDate);
        if (daysLeft !== null && daysLeft <= 7) {
          let message;
          if (daysLeft < 0) message = window.t('alert.expired', { medicine: names.primary, date: med.expiryDate });
          else if (daysLeft === 0) message = window.t('alert.expiryToday', { medicine: names.primary, date: med.expiryDate });
          else message = window.t('alert.expiryDetail', { medicine: names.primary, days: daysLeft, date: med.expiryDate });
          expiry.push({ medicine: med, daysLeft, message });
        }
      }
      if (Number(med.stock) <= 3) {
        const message = Number(med.stock) <= 0
          ? window.t('alert.outOfStock', { medicine: names.primary })
          : window.t('alert.lowStockDetail', { medicine: names.primary, count: med.stock });
        lowStock.push({ medicine: med, stock: med.stock, message });
      }
    });

    return { expiry, lowStock };
  }

  function renderAlertBanners(container) {
    if (!container) return;
    const { expiry, lowStock } = getAlerts();
    let html = '';

    if (expiry.length > 0) {
      html += `
        <div class="alert-banner alert-warning" role="alert">
          <div style="font-size:22px;">⚠️</div>
          <div class="alert-body">
            <div class="alert-title">${esc(window.t('alert.expiry'))}</div>
            ${expiry.map((a) => `<div class="alert-item">${esc(a.message)}</div>`).join('')}
          </div>
        </div>
      `;
    }

    if (lowStock.length > 0) {
      html += `
        <div class="alert-banner alert-danger" role="alert">
          <div style="font-size:22px;">🚨</div>
          <div class="alert-body">
            <div class="alert-title">${esc(window.t('alert.lowStock'))}</div>
            ${lowStock.map((a) => `<div class="alert-item">${esc(a.message)}</div>`).join('')}
          </div>
        </div>
      `;
    }

    container.innerHTML = html;
  }

  // ---- Streak Calculator (consecutive days with 100% scheduled doses taken) ----
  function calculateStreak() {
    const today = new Date();
    let streak = 0;

    // Check today first; if all today's doses are taken, count today too
    const todayDoses = getDosesForDate(today);
    if (todayDoses.length > 0 && todayDoses.every((d) => d.status === 'taken')) {
      streak++;
    }

    // Walk backward up to 90 days
    for (let i = 1; i <= 90; i++) {
      const date = window.DB.addDays(today, -i);
      const doses = getDosesForDate(date);
      const logsForDay = window.DB.getDoseLogs().filter(
        (l) => l.scheduledAt.startsWith(window.DB.formatDateISO(date))
      );

      if (doses.length === 0 && logsForDay.length === 0) break;

      if (logsForDay.length > 0) {
        const allTaken = logsForDay.every((l) => l.status === 'taken');
        if (allTaken) streak++;
        else break;
      } else {
        break;
      }
    }
    return streak;
  }

  // ---- Common Boot Sequence for Every Page ----
  async function boot(options) {
    const opts = options || {};
    await window.I18N.init();
    registerServiceWorker();
    setupOfflineBanner();
    setupSubtitleBanner();
    populateLangSwitcher();

    if (opts.requireAuth) {
      const user = requireAuth();
      if (!user) return null;
      window.DB.ensureDemoSeed();
    }

    showCaregiverBannerIfNeeded();

    window.addEventListener('medimithra:langchange', () => {
      populateLangSwitcher();
      showCaregiverBannerIfNeeded();
    });

    return window.DB.getCurrentUser();
  }

  window.App = {
    boot,
    esc,
    showToast,
    requireAuth,
    isCaregiver,
    formatTime12h,
    getPeriodKey,
    getDisplayMedicineName,
    getDaysUntil,
    getDosesForDate,
    checkDueDoses,
    startReminderWatcher,
    showLocalNotification,
    buildCaregiverMailto,
    getAlerts,
    renderAlertBanners,
    calculateStreak
  };
})();
