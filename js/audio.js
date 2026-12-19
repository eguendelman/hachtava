/**
 * Hybrid pronunciation engine for Hachtava (הכתבה).
 *
 * Strategy:
 *   1. Batch-resolves real human English MP3 recordings via Wiktionary + Wikimedia Commons
 *      (CORS-enabled, free, universal MP3 transcodes for iOS Safari, Android, and desktop).
 *   2. Automatically falls back to the browser's Web Speech API for multi-word phrases,
 *      unrecorded words, offline use, or when the user chooses Web Speech mode.
 */

const WIKTIONARY_API = 'https://en.wiktionary.org/w/api.php';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

const AUDIO_EXT_RE = /\.(ogg|oga|mp3|wav)$/i;
const ENGLISH_AUDIO_RE = /^File:(?:en[-_](?:us|uk|gb|au|ca|nz|ie|za|in)?[-_]?|ll-q1860\s*\(eng\))/i;

function normalizeKey(text) {
  return String(text || '').trim().replace(/\s+/g, ' ');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreAudioFile(filename, targetWord, accent = 'us') {
  if (!AUDIO_EXT_RE.test(filename) || !ENGLISH_AUDIO_RE.test(filename)) {
    return -1;
  }

  const lower = filename.toLowerCase();
  const cleanWord = targetWord.toLowerCase().trim();
  const baseNoExt = lower.replace(/^file:/, '').replace(AUDIO_EXT_RE, '');

  // Reject clearly unrelated words that happen to appear on the same Wiktionary page.
  const wordPattern = new RegExp(`(?:^|[-_\\s])${escapeRegExp(cleanWord)}(?:\\d*)$`);
  const looseWordMatch = baseNoExt.includes(cleanWord);
  if (!looseWordMatch) {
    return -1;
  }

  let score = 10;
  if (wordPattern.test(baseNoExt)) {
    score += 120;
  }

  const isUS = /en[-_]us[-_]/i.test(lower);
  const isUK = /en[-_](uk|gb)[-_]/i.test(lower);
  const isOtherEn = /en[-_](ca|au|nz|ie)[-_]/i.test(lower);
  const isLinguaLibre = /ll-q1860\s*\(eng\)/i.test(lower);

  if (accent === 'uk') {
    if (isUK) score += 100;
    else if (isOtherEn) score += 75;
    else if (isUS) score += 65;
    else if (isLinguaLibre) score += 50;
    else score += 40;
  } else {
    if (isUS) score += 100;
    else if (isUK) score += 70;
    else if (isOtherEn) score += 65;
    else if (isLinguaLibre) score += 50;
    else score += 40;
  }

  if (lower.endsWith('.mp3')) score += 10;
  else if (lower.endsWith('.ogg')) score += 6;
  else if (lower.endsWith('.wav')) score += 2;

  return score;
}

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

async function fetchWiktionaryAudioFiles(titles) {
  // Returns Map<lowercaseTitle, string[]> of audio File: titles
  const map = new Map();
  const uniqueTitles = Array.from(new Set(titles.filter(Boolean)));
  if (uniqueTitles.length === 0) return map;

  for (const batch of chunkArray(uniqueTitles, 12)) {
    let imcontinue = null;
    let pagesFetched = 0;

    while (pagesFetched < 3) {
      const params = new URLSearchParams({
        action: 'query',
        titles: batch.join('|'),
        prop: 'images',
        imlimit: '500',
        format: 'json',
        origin: '*'
      });
      if (imcontinue) {
        params.set('imcontinue', imcontinue);
      }

      const resp = await fetch(`${WIKTIONARY_API}?${params.toString()}`);
      if (!resp.ok) break;
      const data = await resp.json();
      const pages = data?.query?.pages || {};

      for (const page of Object.values(pages)) {
        if (!page || page.missing !== undefined || !page.title) continue;
        const key = page.title.toLowerCase();
        const existing = map.get(key) || [];
        for (const im of page.images || []) {
          if (im?.title && AUDIO_EXT_RE.test(im.title) && ENGLISH_AUDIO_RE.test(im.title)) {
            if (!existing.includes(im.title)) {
              existing.push(im.title);
            }
          }
        }
        map.set(key, existing);
      }

      imcontinue = data?.continue?.imcontinue || null;
      pagesFetched += 1;
      if (!imcontinue) break;
    }
  }

  return map;
}

async function fetchCommonsMp3Urls(fileTitles) {
  // Returns Map<fileTitleLower, mp3Url>
  const urlMap = new Map();
  const uniqueFiles = Array.from(new Set(fileTitles.filter(Boolean)));
  if (uniqueFiles.length === 0) return urlMap;

  for (const batch of chunkArray(uniqueFiles, 25)) {
    const params = new URLSearchParams({
      action: 'query',
      titles: batch.join('|'),
      prop: 'videoinfo',
      viprop: 'url|derivatives',
      format: 'json',
      origin: '*'
    });

    const resp = await fetch(`${COMMONS_API}?${params.toString()}`);
    if (!resp.ok) continue;
    const data = await resp.json();

    // Map normalized titles back to original requested keys if Wikimedia capitalizes "File:en-..." -> "File:En-..."
    const normalizedLookup = new Map();
    for (const norm of data?.query?.normalized || []) {
      normalizedLookup.set(norm.to.toLowerCase(), norm.from.toLowerCase());
    }

    for (const page of Object.values(data?.query?.pages || {})) {
      if (!page || page.missing !== undefined || !page.videoinfo?.length) continue;
      const info = page.videoinfo[0];
      const mp3Deriv = (info.derivatives || []).find((d) => d?.type === 'audio/mpeg' && d?.src);
      let playableUrl = mp3Deriv?.src || null;

      if (!playableUrl && info.url && /\.mp3(\?|$)/i.test(info.url)) {
        playableUrl = info.url;
      }

      if (playableUrl) {
        const canonicalKey = page.title.toLowerCase();
        urlMap.set(canonicalKey, playableUrl);
        const origKey = normalizedLookup.get(canonicalKey);
        if (origKey) {
          urlMap.set(origKey, playableUrl);
        }
      }
    }
  }

  return urlMap;
}

export class PronunciationEngine {
  constructor() {
    this.cache = new Map(); // key: `${accent}:${lowerWord}` -> { url: string|null, accentLabel?: string }
    this.inflight = new Map();
    this.currentAudio = null;
    this.voices = [];
    this.voiceListeners = new Set();

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this._refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', () => this._refreshVoices());
      // Fallback for browsers where onvoiceschanged is preferred
      window.speechSynthesis.onvoiceschanged = () => this._refreshVoices();
    }
  }

  _refreshVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const all = window.speechSynthesis.getVoices() || [];
    const english = all.filter((v) => (v.lang || '').toLowerCase().startsWith('en'));
    this.voices = (english.length ? english : all).slice().sort((a, b) => this._scoreVoice(b, 'us') - this._scoreVoice(a, 'us'));
    for (const listener of this.voiceListeners) {
      listener(this.voices);
    }
  }

  _scoreVoice(voice, accent = 'us') {
    let score = 0;
    const lang = (voice.lang || '').toLowerCase();
    const name = (voice.name || '').toLowerCase();

    if (accent === 'uk') {
      if (lang === 'en-gb' || lang === 'en_gb') score += 35;
      else if (lang === 'en-us' || lang === 'en_us') score += 20;
      else if (lang.startsWith('en')) score += 15;
    } else {
      if (lang === 'en-us' || lang === 'en_us') score += 35;
      else if (lang === 'en-gb' || lang === 'en_gb') score += 25;
      else if (lang.startsWith('en')) score += 15;
    }

    if (
      name.includes('natural') ||
      name.includes('neural') ||
      name.includes('google') ||
      name.includes('samantha') ||
      name.includes('daniel') ||
      name.includes('alex') ||
      name.includes('aria')
    ) {
      score += 20;
    }
    if (voice.default) score += 4;
    return score;
  }

  onVoicesChange(callback) {
    this.voiceListeners.add(callback);
    callback(this.voices);
    return () => this.voiceListeners.delete(callback);
  }

  stop() {
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  async prefetchWords(words, accent = 'us') {
    const missing = [];
    for (const raw of words) {
      const cleaned = normalizeKey(raw);
      if (!cleaned) continue;
      const cacheKey = `${accent}:${cleaned.toLowerCase()}`;
      if (!this.cache.has(cacheKey) && !this.inflight.has(cacheKey)) {
        missing.push(cleaned);
      }
    }
    if (missing.length === 0) return;

    const task = (async () => {
      try {
        // Query both lowercase and original casing (for proper nouns like "Monday", "English").
        const queryTitles = [];
        for (const w of missing) {
          queryTitles.push(w.toLowerCase());
          if (w !== w.toLowerCase()) {
            queryTitles.push(w);
          }
        }

        const fileMap = await fetchWiktionaryAudioFiles(queryTitles);
        const chosenByWord = new Map();
        const filesToResolve = [];

        for (const w of missing) {
          const lower = w.toLowerCase();
          const candidates = fileMap.get(lower) || [];
          let bestFile = null;
          let bestScore = -1;

          for (const fileTitle of candidates) {
            const s = scoreAudioFile(fileTitle, w, accent);
            if (s > bestScore) {
              bestScore = s;
              bestFile = fileTitle;
            }
          }

          if (bestFile) {
            chosenByWord.set(lower, bestFile);
            filesToResolve.push(bestFile);
          } else {
            this.cache.set(`${accent}:${lower}`, { url: null });
          }
        }

        if (filesToResolve.length > 0) {
          const mp3Map = await fetchCommonsMp3Urls(filesToResolve);
          for (const [lower, fileTitle] of chosenByWord.entries()) {
            const mp3Url = mp3Map.get(fileTitle.toLowerCase()) || null;
            const accentLabel = /en[-_](uk|gb)[-_]/i.test(fileTitle)
              ? 'UK'
              : /en[-_]us[-_]/i.test(fileTitle)
                ? 'US'
                : 'EN';
            this.cache.set(`${accent}:${lower}`, { url: mp3Url, accentLabel });
          }
        }
      } catch {
        // Network error or offline: leave uncached so playback falls back gracefully to Web Speech.
      } finally {
        for (const w of missing) {
          this.inflight.delete(`${accent}:${w.toLowerCase()}`);
        }
      }
    })();

    for (const w of missing) {
      this.inflight.set(`${accent}:${w.toLowerCase()}`, task);
    }
    await task;
  }

  _playSpeech(text, { rate = 1, accent = 'us', voiceURI = '', onStart, onEnd, onError, onSource }) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      onError?.('Speech synthesis is not supported in this browser.');
      onEnd?.();
      return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    const chosenVoice =
      (voiceURI && this.voices.find((v) => v.voiceURI === voiceURI)) ||
      this.voices.slice().sort((a, b) => this._scoreVoice(b, accent) - this._scoreVoice(a, accent))[0] ||
      null;

    if (chosenVoice) {
      utter.voice = chosenVoice;
      utter.lang = chosenVoice.lang;
    } else {
      utter.lang = accent === 'uk' ? 'en-GB' : 'en-US';
    }

    utter.rate = rate;
    utter.pitch = 1;

    utter.onstart = () => {
      onSource?.('Web Speech');
      onStart?.();
    };
    utter.onend = () => onEnd?.();
    utter.onerror = (event) => {
      if (event?.error !== 'interrupted' && event?.error !== 'canceled') {
        onError?.('Could not play speech audio in this browser.');
      }
      onEnd?.();
    };

    window.speechSynthesis.speak(utter);
  }

  async play(word, options = {}) {
    const {
      rate = 1,
      accent = 'us',
      engine = 'auto',
      voiceURI = '',
      onStart,
      onEnd,
      onError,
      onSource
    } = options;

    const cleaned = normalizeKey(word);
    if (!cleaned) return;

    this.stop();

    if (engine === 'tts') {
      const ttsRate = rate < 1 ? 0.7 : 1;
      this._playSpeech(cleaned, { rate: ttsRate, accent, voiceURI, onStart, onEnd, onError, onSource });
      return;
    }

    const cacheKey = `${accent}:${cleaned.toLowerCase()}`;
    if (!this.cache.has(cacheKey)) {
      const pending = this.inflight.get(cacheKey);
      if (pending) {
        await pending;
      } else {
        await this.prefetchWords([cleaned], accent);
      }
    }

    const resolved = this.cache.get(cacheKey);
    if (!resolved?.url) {
      const ttsRate = rate < 1 ? 0.7 : 1;
      this._playSpeech(cleaned, { rate: ttsRate, accent, voiceURI, onStart, onEnd, onError, onSource });
      return;
    }

    const audio = new Audio(resolved.url);
    audio.preservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.webkitPreservesPitch = true;
    audio.playbackRate = rate;
    this.currentAudio = audio;

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (this.currentAudio === audio) {
        this.currentAudio = null;
      }
      onEnd?.();
    };

    audio.addEventListener('ended', finish);
    audio.addEventListener('error', () => {
      if (this.currentAudio === audio) this.currentAudio = null;
      if (finished) return;
      finished = true;
      const ttsRate = rate < 1 ? 0.7 : 1;
      this._playSpeech(cleaned, { rate: ttsRate, accent, voiceURI, onStart, onEnd, onError, onSource });
    });

    onSource?.(`Human audio (${resolved.accentLabel || 'EN'})`);
    onStart?.();

    try {
      await audio.play();
    } catch {
      if (this.currentAudio === audio) this.currentAudio = null;
      if (finished) return;
      finished = true;
      const ttsRate = rate < 1 ? 0.7 : 1;
      this._playSpeech(cleaned, { rate: ttsRate, accent, voiceURI, onStart, onEnd, onError, onSource });
    }
  }
}
