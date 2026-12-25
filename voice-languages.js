/*
 * voice-languages.js — Language -> Voice ID Lookup Table
 * ------------------------------------------------------
 * Keep ALL provider voice IDs and locale mappings in this file (NOT hardcoded in voice.js)
 * so they are easy to inspect and update later.
 *
 * Supports all 6 MediMithra languages:
 *   en (English), te (Telugu), hi (Hindi), ta (Tamil), kn (Kannada), pa (Punjabi)
 */

(function () {
  'use strict';

  // Web Speech API (Tier 1 — built-in, free, offline)
  // Includes aliases (ISO-639-2 codes & common voice name keywords) so browsers
  // on Windows, Android, macOS, and iOS match regional voices reliably.
  const WEB_SPEECH_LOCALES = {
    en: {
      locale: 'en-IN',
      prefix: 'en',
      altCodes: ['eng'],
      nameHints: ['english', 'neerja', 'prabhat', 'ravi', 'heera'],
      label: 'English (India)'
    },
    te: {
      locale: 'te-IN',
      prefix: 'te',
      altCodes: ['tel'],
      nameHints: ['telugu', 'తెలుగు', 'shruti', 'mohan', 'chitra'],
      label: 'Telugu (తెలుగు)'
    },
    hi: {
      locale: 'hi-IN',
      prefix: 'hi',
      altCodes: ['hin'],
      nameHints: ['hindi', 'हिंदी', 'हिन्दी', 'swara', 'madhur', 'kalpana', 'hemant', 'lekha'],
      label: 'Hindi (हिंदी)'
    },
    ta: {
      locale: 'ta-IN',
      prefix: 'ta',
      altCodes: ['tam'],
      nameHints: ['tamil', 'தமிழ்', 'pallavi', 'valluvar', 'vani'],
      label: 'Tamil (தமிழ்)'
    },
    kn: {
      locale: 'kn-IN',
      prefix: 'kn',
      altCodes: ['kan'],
      nameHints: ['kannada', 'ಕನ್ನಡ', 'sapna', 'gagan'],
      label: 'Kannada (ಕನ್ನಡ)'
    },
    pa: {
      locale: 'pa-IN',
      prefix: 'pa',
      altCodes: ['pan'],
      nameHints: ['punjabi', 'ਪੰਜਾਬੀ', 'ojas', 'vaani', 'gurmukhi'],
      label: 'Punjabi (ਪੰਜਾਬੀ)'
    }
  };

  // ElevenLabs (Tier 2 — ALWAYS uses eleven_multilingual_v2 so all 6 languages work natively)
  // eleven_multilingual_v1 only supports Hindi; v2 auto-detects language from the script text.
  const ELEVENLABS_VOICES = {
    en: { model: 'eleven_multilingual_v2', voiceId: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Warm)' },
    te: { model: 'eleven_multilingual_v2', voiceId: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Multilingual)' },
    hi: { model: 'eleven_multilingual_v2', voiceId: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Multilingual)' },
    ta: { model: 'eleven_multilingual_v2', voiceId: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Multilingual)' },
    kn: { model: 'eleven_multilingual_v2', voiceId: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Multilingual)' },
    pa: { model: 'eleven_multilingual_v2', voiceId: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Multilingual)' }
  };

  // Catalog of selectable ElevenLabs multilingual v2 voices shown in Settings voice picker
  // (All work across all 6 languages because of eleven_multilingual_v2)
  const ELEVENLABS_VOICE_CATALOG = [
    { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah — Warm & Calm (Multilingual v2)' },
    { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel — Gentle & Clear (Multilingual v2)' },
    { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam — Deep & Reassuring (Multilingual v2)' },
    { id: 'MF3mGyEYCl7XYWbV9V6O', name: 'Elli — Friendly & Soft (Multilingual v2)' },
    { id: 'TxGEqnHWrfWFTfGW9XjX', name: 'Josh — Steady & Caring (Multilingual v2)' }
  ];

  // Google Cloud TTS (Tier 2 — tries Neural2 first, then Standard, then en-IN fallback)
  const GOOGLE_TTS_VOICES = {
    en: {
      languageCode: 'en-IN',
      voiceName: 'en-IN-Neural2-A',
      fallbackVoiceName: 'en-IN-Standard-A',
      candidates: [
        { voiceName: 'en-IN-Neural2-A', languageCode: 'en-IN', label: 'en-IN Neural2 A (Female)' },
        { voiceName: 'en-IN-Neural2-B', languageCode: 'en-IN', label: 'en-IN Neural2 B (Male)' },
        { voiceName: 'en-IN-Standard-A', languageCode: 'en-IN', label: 'en-IN Standard A (Female)' },
        { voiceName: 'en-IN-Standard-B', languageCode: 'en-IN', label: 'en-IN Standard B (Male)' }
      ]
    },
    te: {
      languageCode: 'te-IN',
      voiceName: 'te-IN-Standard-A',
      fallbackVoiceName: 'te-IN-Standard-B',
      candidates: [
        { voiceName: 'te-IN-Standard-A', languageCode: 'te-IN', label: 'te-IN Standard A (Female)' },
        { voiceName: 'te-IN-Standard-B', languageCode: 'te-IN', label: 'te-IN Standard B (Male)' }
      ]
    },
    hi: {
      languageCode: 'hi-IN',
      voiceName: 'hi-IN-Neural2-A',
      fallbackVoiceName: 'hi-IN-Standard-A',
      candidates: [
        { voiceName: 'hi-IN-Neural2-A', languageCode: 'hi-IN', label: 'hi-IN Neural2 A (Female)' },
        { voiceName: 'hi-IN-Neural2-B', languageCode: 'hi-IN', label: 'hi-IN Neural2 B (Male)' },
        { voiceName: 'hi-IN-Standard-A', languageCode: 'hi-IN', label: 'hi-IN Standard A (Female)' },
        { voiceName: 'hi-IN-Standard-B', languageCode: 'hi-IN', label: 'hi-IN Standard B (Male)' }
      ]
    },
    ta: {
      languageCode: 'ta-IN',
      voiceName: 'ta-IN-Standard-A',
      fallbackVoiceName: 'ta-IN-Standard-B',
      candidates: [
        { voiceName: 'ta-IN-Standard-A', languageCode: 'ta-IN', label: 'ta-IN Standard A (Female)' },
        { voiceName: 'ta-IN-Standard-B', languageCode: 'ta-IN', label: 'ta-IN Standard B (Male)' }
      ]
    },
    kn: {
      languageCode: 'kn-IN',
      voiceName: 'kn-IN-Standard-A',
      fallbackVoiceName: 'kn-IN-Standard-B',
      candidates: [
        { voiceName: 'kn-IN-Standard-A', languageCode: 'kn-IN', label: 'kn-IN Standard A (Female)' },
        { voiceName: 'kn-IN-Standard-B', languageCode: 'kn-IN', label: 'kn-IN Standard B (Male)' }
      ]
    },
    pa: {
      languageCode: 'pa-IN',
      voiceName: 'pa-IN-Standard-A',
      fallbackVoiceName: 'pa-IN-Standard-B',
      candidates: [
        { voiceName: 'pa-IN-Standard-A', languageCode: 'pa-IN', label: 'pa-IN Standard A (Female)' },
        { voiceName: 'pa-IN-Standard-B', languageCode: 'pa-IN', label: 'pa-IN Standard B (Male)' }
      ]
    }
  };

  window.VOICE_LANGUAGES = {
    webSpeech: WEB_SPEECH_LOCALES,
    elevenlabs: ELEVENLABS_VOICES,
    elevenlabsCatalog: ELEVENLABS_VOICE_CATALOG,
    google: GOOGLE_TTS_VOICES
  };
})();
