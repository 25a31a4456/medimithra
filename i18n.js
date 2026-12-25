/*
 * i18n.js — MediMithra Translation & Language Engine
 * -------------------------------------------------
 * - Loads locales/<lang>.json with fetch()
 * - Supports 6 Indian languages: en, te, hi, ta, kn, pa
 * - Translates elements with:
 *     data-i18n="key"              (sets textContent)
 *     data-i18n-placeholder="key"  (sets placeholder)
 *     data-i18n-title="key"        (sets title attribute)
 *     data-i18n-aria-label="key"   (sets aria-label)
 * - Exposes global window.I18N and helper window.t(key, vars)
 * - Updates <html lang="..." data-lang="..."> so CSS swaps Noto Sans font script
 */

(function () {
  'use strict';

  const SUPPORTED_LANGS = ['en', 'te', 'hi', 'ta', 'kn', 'pa'];

  // Language metadata used by the picker, switcher, and voice fallback notice
  const LANGUAGE_LIST = [
    { code: 'en', native: 'English', english: 'English', bcp47: 'en-IN' },
    { code: 'te', native: 'తెలుగు', english: 'Telugu', bcp47: 'te-IN' },
    { code: 'hi', native: 'हिंदी', english: 'Hindi', bcp47: 'hi-IN' },
    { code: 'ta', native: 'தமிழ்', english: 'Tamil', bcp47: 'ta-IN' },
    { code: 'kn', native: 'ಕನ್ನಡ', english: 'Kannada', bcp47: 'kn-IN' },
    { code: 'pa', native: 'ਪੰਜਾਬੀ', english: 'Punjabi', bcp47: 'pa-IN' }
  ];

  const LANG_STORAGE_KEY = 'medimithra_language';
  const LANG_PICKED_KEY = 'medimithra_language_picked';

  const cache = {};
  let currentLang = 'en';
  let currentDict = {};
  let fallbackDict = {};

  function detectBrowserLang() {
    const raw = (navigator.language || navigator.userLanguage || 'en').toLowerCase();
    const prefix = raw.split('-')[0];
    return SUPPORTED_LANGS.includes(prefix) ? prefix : 'en';
  }

  function getSavedLang() {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved && SUPPORTED_LANGS.includes(saved)) return saved;
      // Also check current user profile if present
      const userRaw = localStorage.getItem('medimithra_current_user');
      if (userRaw) {
        const user = JSON.parse(userRaw);
        if (user && user.language && SUPPORTED_LANGS.includes(user.language)) {
          return user.language;
        }
      }
    } catch (e) {
      // Ignore storage errors
    }
    return detectBrowserLang();
  }

  function hasUserPickedLanguage() {
    try {
      return localStorage.getItem(LANG_PICKED_KEY) === 'true';
    } catch (e) {
      return false;
    }
  }

  async function fetchLocale(lang) {
    const code = SUPPORTED_LANGS.includes(lang) ? lang : 'en';
    if (cache[code]) return cache[code];

    const res = await fetch(`./locales/${code}.json`);
    if (!res.ok) {
      throw new Error(`Could not load locale file: locales/${code}.json`);
    }
    const data = await res.json();
    cache[code] = data;
    return data;
  }

  function substitute(template, vars) {
    if (!vars || typeof template !== 'string') return template;
    return template.replace(/\{(\w+)\}/g, (match, key) => {
      return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match;
    });
  }

  /**
   * Look up a translation key in the active language, with English fallback.
   * Example: t('schedule.greeting', { name: 'Raju' })
   */
  function t(key, vars) {
    let val = currentDict[key];
    if (val === undefined) val = fallbackDict[key];
    if (val === undefined) val = key;
    return substitute(val, vars);
  }

  /**
   * Look up a key in a specific language (used for voice debug testing of all 6 languages).
   */
  async function tInLang(lang, key, vars) {
    const dict = await fetchLocale(lang);
    const val = dict[key] !== undefined ? dict[key] : (fallbackDict[key] !== undefined ? fallbackDict[key] : key);
    return substitute(val, vars);
  }

  /**
   * Apply translations to all elements inside root (defaults to document).
   */
  function applyTranslations(root) {
    const scope = root || document;

    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });

    scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.setAttribute('placeholder', t(key));
    });

    scope.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) el.setAttribute('title', t(key));
    });

    scope.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria-label');
      if (key) el.setAttribute('aria-label', t(key));
    });

    // Update page <title> if declared
    const titleKey = document.body ? document.body.getAttribute('data-page-title-i18n') : null;
    if (titleKey && titleKey !== 'app.title') {
      document.title = `${t(titleKey)} — ${t('app.title')}`;
    } else if (document.title) {
      document.title = t('app.title');
    }
  }

  function updateDocumentLangAttributes(lang) {
    const meta = LANGUAGE_LIST.find((item) => item.code === lang) || LANGUAGE_LIST[0];
    document.documentElement.setAttribute('lang', meta.bcp47);
    document.documentElement.setAttribute('data-lang', meta.code);
  }

  /**
   * Initialize i18n once on page load.
   */
  async function init() {
    currentLang = getSavedLang();
    try {
      fallbackDict = await fetchLocale('en');
    } catch (e) {
      console.error('Failed to load fallback en.json', e);
    }
    try {
      currentDict = currentLang === 'en' ? fallbackDict : await fetchLocale(currentLang);
    } catch (e) {
      console.error('Failed to load locale', currentLang, e);
      currentLang = 'en';
      currentDict = fallbackDict;
    }

    updateDocumentLangAttributes(currentLang);
    applyTranslations();
    return currentLang;
  }

  /**
   * Change language immediately without reloading the page.
   * Persists to localStorage and syncs the logged-in user's language preference.
   */
  async function setLanguage(lang, markPicked = true) {
    const code = SUPPORTED_LANGS.includes(lang) ? lang : 'en';
    currentLang = code;
    try {
      currentDict = await fetchLocale(code);
    } catch (e) {
      console.error('Failed to switch language to', code, e);
      currentDict = fallbackDict;
    }

    try {
      localStorage.setItem(LANG_STORAGE_KEY, code);
      if (markPicked) {
        localStorage.setItem(LANG_PICKED_KEY, 'true');
      }
      // Keep user object in sync so voice.js reads user.language correctly
      if (window.DB && typeof window.DB.updateUserLanguage === 'function') {
        window.DB.updateUserLanguage(code);
      }
    } catch (e) {
      // Ignore storage errors
    }

    updateDocumentLangAttributes(code);
    applyTranslations();

    // Let other scripts (charts, schedule cards, voice picker) re-render cleanly
    window.dispatchEvent(new CustomEvent('medimithra:langchange', { detail: { language: code } }));
    return code;
  }

  function getLanguage() {
    return currentLang;
  }

  function getLanguageMeta(code) {
    return LANGUAGE_LIST.find((item) => item.code === (code || currentLang)) || LANGUAGE_LIST[0];
  }

  window.I18N = {
    SUPPORTED_LANGS,
    LANGUAGE_LIST,
    init,
    setLanguage,
    getLanguage,
    getLanguageMeta,
    hasUserPickedLanguage,
    applyTranslations,
    fetchLocale,
    t,
    tInLang
  };
  window.t = t;
})();
