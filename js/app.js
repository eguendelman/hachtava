import {
  decodeWordList,
  encodeWordList,
  formatWordListText,
  parseWordListText
} from './codec.js';
import { PronunciationEngine } from './audio.js';

const SAMPLE_LIST = {
  title: 'Unit 4 — Vocabulary Practice',
  words: [
    { en: 'beautiful', he: 'יפה' },
    { en: 'because', he: 'בגלל / כי' },
    { en: 'friend', he: 'חבר / חברה' },
    { en: 'tomorrow', he: 'מחר' },
    { en: 'different', he: 'שונה' },
    { en: 'look forward to', he: 'לצפות ל' }
  ]
};

const SVG_PLAY =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.8v10.4L13 8 4 2.8z"/></svg>';
const SVG_EQ =
  '<span class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></span>';
const SVG_CHECK =
  '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4l3.1 3.1 6.5-6.8"/></svg>';
const SVG_TRASH =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.2h11M6 4.2V2.8a.8.8 0 01.8-.8h2.4a.8.8 0 01.8.8v1.4M4 4.2l.7 9a1 1 0 001 .9h4.6a1 1 0 001-.9l.7-9"/></svg>';

const engine = new PronunciationEngine();

const state = {
  view: 'builder', // 'practice' | 'builder'
  practice: {
    title: '',
    items: [], // Array<{ id: number, en: string, he: string, revealed: boolean, checked: boolean }>
    playingKey: null, // `${id}:normal` | `${id}:slow`
    lastSource: '',
    settingsOpen: false,
    accent: 'us', // 'us' | 'uk'
    audioEngine: 'auto', // 'auto' | 'tts'
    voiceURI: ''
  },
  builder: {
    title: '',
    words: [{ en: '', he: '' }, { en: '', he: '' }, { en: '', he: '' }],
    inputTab: 'bulk', // 'bulk' | 'rows'
    generatedUrl: '',
    tokenLength: 0
  }
};

// DOM References
const el = {
  brandLink: document.getElementById('brand-link'),
  headerActionBtn: document.getElementById('header-action-btn'),
  alertBanner: document.getElementById('alert-banner'),
  alertText: document.getElementById('alert-text'),

  practiceView: document.getElementById('practice-view'),
  practiceTitle: document.getElementById('practice-title'),
  practiceSubtitle: document.getElementById('practice-subtitle'),
  progressLabel: document.getElementById('progress-label'),
  progressFill: document.getElementById('progress-fill'),
  shuffleBtn: document.getElementById('shuffle-btn'),
  toggleAllBtn: document.getElementById('toggle-all-btn'),
  audioSettingsBtn: document.getElementById('audio-settings-btn'),
  audioSettingsPanel: document.getElementById('audio-settings-panel'),
  accentButtons: Array.from(document.querySelectorAll('[data-accent]')),
  engineButtons: Array.from(document.querySelectorAll('[data-engine]')),
  voiceSelect: document.getElementById('voice-select'),
  wordList: document.getElementById('word-list'),
  audioStatusText: document.getElementById('audio-status-text'),
  editListBtn: document.getElementById('edit-list-btn'),

  builderView: document.getElementById('builder-view'),
  builderTitleInput: document.getElementById('builder-title-input'),
  tabBulkBtn: document.getElementById('tab-bulk-btn'),
  tabRowsBtn: document.getElementById('tab-rows-btn'),
  loadSampleBtn: document.getElementById('load-sample-btn'),
  bulkPanel: document.getElementById('bulk-panel'),
  bulkTextarea: document.getElementById('bulk-textarea'),
  rowsPanel: document.getElementById('rows-panel'),
  editorRows: document.getElementById('editor-rows'),
  addRowBtn: document.getElementById('add-row-btn'),
  shareMeta: document.getElementById('share-meta'),
  shareUrlInput: document.getElementById('share-url-input'),
  copyLinkBtn: document.getElementById('copy-link-btn'),
  whatsappShareLink: document.getElementById('whatsapp-share-link'),
  startPracticeBtn: document.getElementById('start-practice-btn'),

  toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.remove('is-visible');
  }, 2200);
}

function showAlert(message) {
  el.alertText.textContent = message;
  el.alertBanner.classList.remove('hidden');
}

function clearAlert() {
  el.alertBanner.classList.add('hidden');
}

function getPayloadFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const queryPayload = params.get('d') ?? params.get('json');
  const queryTitle = (params.get('title') ?? params.get('t') ?? '').trim();
  if (queryPayload) {
    return { payload: queryPayload, fallbackTitle: queryTitle };
  }

  const rawHash = window.location.hash.replace(/^#/, '');
  if (rawHash) {
    const hashParams = new URLSearchParams(rawHash);
    const hashPayload = hashParams.get('d') ?? hashParams.get('json');
    const hashTitle = (hashParams.get('title') ?? hashParams.get('t') ?? queryTitle).trim();
    if (hashPayload) {
      return { payload: hashPayload, fallbackTitle: hashTitle };
    }

    let decodedHash = rawHash;
    try {
      decodedHash = decodeURIComponent(rawHash);
    } catch {
      // Keep rawHash if it contains non-URI-encoded percent sequences.
    }
    const trimmedHash = decodedHash.trim();
    if (
      trimmedHash.startsWith('{') ||
      trimmedHash.startsWith('[') ||
      trimmedHash.startsWith('z.') ||
      trimmedHash.startsWith('u.')
    ) {
      return { payload: trimmedHash, fallbackTitle: queryTitle };
    }
  }

  return null;
}

const CANONICAL_BASE_URL = 'https://hachtava.eg42.net/';

function buildShareUrl(token) {
  const url = new URL(CANONICAL_BASE_URL);
  url.search = token ? `?d=${encodeURIComponent(token)}` : '';
  url.hash = '';
  return url.toString();
}

function buildLocalUrl(token) {
  const url = new URL(window.location.href);
  url.search = token ? `?d=${encodeURIComponent(token)}` : '';
  url.hash = '';
  return url.toString();
}

function switchView(view) {
  engine.stop();
  state.practice.playingKey = null;
  state.view = view;

  const isPractice = view === 'practice';
  el.practiceView.classList.toggle('hidden', !isPractice);
  el.builderView.classList.toggle('hidden', isPractice);

  if (isPractice) {
    el.headerActionBtn.textContent = 'Create / Edit list';
    el.headerActionBtn.classList.remove('hidden');
  } else if (state.practice.items.length > 0) {
    el.headerActionBtn.textContent = 'Back to practice';
    el.headerActionBtn.classList.remove('hidden');
  } else {
    el.headerActionBtn.classList.add('hidden');
  }
}

/* ==========================================================================
   Practice Mode Rendering & Interaction
   ========================================================================== */

function loadPracticeList({ title, words }) {
  state.practice.title = title || '';
  state.practice.items = words.map((w, idx) => ({
    id: idx + 1,
    en: w.en,
    he: w.he || '',
    revealed: false,
    checked: false
  }));
  state.practice.playingKey = null;
  state.practice.lastSource = '';

  renderPractice();
  switchView('practice');

  // Quietly resolve Wiktionary MP3 URLs in batch so Play starts instantaneously.
  engine.prefetchWords(
    words.map((w) => w.en),
    state.practice.accent
  );
}

function updateProgressUI() {
  const total = state.practice.items.length;
  const checkedCount = state.practice.items.filter((i) => i.checked).length;
  const pct = total > 0 ? Math.round((checkedCount / total) * 100) : 0;

  el.progressLabel.textContent = `${checkedCount} / ${total} checked`;
  el.progressFill.style.width = `${pct}%`;

  const allRevealed = total > 0 && state.practice.items.every((i) => i.revealed);
  el.toggleAllBtn.textContent = allRevealed ? 'Hide all' : 'Reveal all';
}

function syncAudioSettingsUI() {
  el.audioSettingsPanel.classList.toggle('hidden', !state.practice.settingsOpen);
  el.audioSettingsBtn.setAttribute('aria-expanded', String(state.practice.settingsOpen));

  for (const btn of el.accentButtons) {
    const active = btn.dataset.accent === state.practice.accent;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  for (const btn of el.engineButtons) {
    const active = btn.dataset.engine === state.practice.audioEngine;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function renderPractice() {
  const count = state.practice.items.length;
  el.practiceTitle.textContent = state.practice.title || 'English Dictation Practice';
  el.practiceSubtitle.textContent = `${count} ${count === 1 ? 'word' : 'words'} · Listen, write it down, then reveal to check`;

  updateProgressUI();
  syncAudioSettingsUI();

  el.wordList.innerHTML = '';

  state.practice.items.forEach((item, index) => {
    const li = document.createElement('li');
    li.className = `word-row${item.checked ? ' is-checked' : ''}`;

    // 1. Row index
    const numEl = document.createElement('span');
    numEl.className = 'word-index';
    numEl.textContent = `${index + 1}.`;

    // 2. Audio controls (Play + Slow)
    const audioControls = document.createElement('div');
    audioControls.className = 'audio-controls';

    const normalKey = `${item.id}:normal`;
    const slowKey = `${item.id}:slow`;
    const isPlayingNormal = state.practice.playingKey === normalKey;
    const isPlayingSlow = state.practice.playingKey === slowKey;

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = `play-btn${isPlayingNormal ? ' is-playing' : ''}`;
    playBtn.setAttribute('aria-label', `Play word ${index + 1}`);
    playBtn.innerHTML = `${isPlayingNormal ? SVG_EQ : SVG_PLAY}<span>${isPlayingNormal ? 'Playing' : 'Play'}</span>`;
    playBtn.addEventListener('click', () => handlePlayItem(item, 1, normalKey));

    const slowBtn = document.createElement('button');
    slowBtn.type = 'button';
    slowBtn.className = `slow-btn${isPlayingSlow ? ' is-playing' : ''}`;
    slowBtn.setAttribute('aria-label', `Play word ${index + 1} slowly`);
    slowBtn.title = 'Play slowly (0.75×)';
    slowBtn.textContent = isPlayingSlow ? 'Slow…' : 'Slow';
    slowBtn.addEventListener('click', () => handlePlayItem(item, 0.75, slowKey));

    audioControls.append(playBtn, slowBtn);

    // 3. Answer cell (hidden placeholder OR revealed English + Hebrew)
    const answerCell = document.createElement('div');
    answerCell.className = 'answer-cell';

    if (item.revealed) {
      const revealedWrap = document.createElement('div');
      revealedWrap.className = 'answer-revealed';

      const enSpan = document.createElement('span');
      enSpan.className = 'answer-en';
      enSpan.lang = 'en';
      enSpan.textContent = item.en;
      revealedWrap.appendChild(enSpan);

      if (item.he) {
        const heSpan = document.createElement('span');
        heSpan.className = 'answer-he';
        heSpan.lang = 'he';
        heSpan.dir = 'rtl';
        heSpan.textContent = item.he;
        revealedWrap.appendChild(heSpan);
      }

      answerCell.appendChild(revealedWrap);
    } else {
      const hiddenWrap = document.createElement('div');
      hiddenWrap.className = 'answer-hidden';

      const line = document.createElement('span');
      line.className = 'writing-line';
      line.setAttribute('aria-hidden', 'true');

      const hint = document.createElement('span');
      hint.className = 'hidden-hint';
      hint.textContent = 'Hidden';

      hiddenWrap.append(line, hint);
      answerCell.appendChild(hiddenWrap);
    }

    // 4. Right actions (Show/Hide + Got it checkmark)
    const rowActions = document.createElement('div');
    rowActions.className = 'row-actions';

    const revealBtn = document.createElement('button');
    revealBtn.type = 'button';
    revealBtn.className = 'btn btn-sm reveal-btn';
    revealBtn.textContent = item.revealed ? 'Hide' : 'Show';
    revealBtn.setAttribute('aria-expanded', String(item.revealed));
    revealBtn.addEventListener('click', () => {
      item.revealed = !item.revealed;
      renderPractice();
    });

    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = `check-btn${item.checked ? ' is-checked' : ''}`;
    checkBtn.title = item.checked ? 'Marked as practiced' : 'Mark as got it';
    checkBtn.setAttribute('aria-label', item.checked ? `Unmark word ${index + 1}` : `Mark word ${index + 1} as done`);
    checkBtn.setAttribute('aria-pressed', String(item.checked));
    checkBtn.innerHTML = SVG_CHECK;
    checkBtn.addEventListener('click', () => {
      item.checked = !item.checked;
      renderPractice();
    });

    rowActions.append(revealBtn, checkBtn);
    li.append(numEl, audioControls, answerCell, rowActions);
    el.wordList.appendChild(li);
  });

  if (state.practice.lastSource) {
    el.audioStatusText.textContent = `Last played via ${state.practice.lastSource}`;
  } else {
    el.audioStatusText.textContent = 'Human audio (Wiktionary) with automatic Web Speech fallback';
  }
}

function handlePlayItem(item, rate, playKey) {
  state.practice.playingKey = playKey;
  renderPractice();

  engine.play(item.en, {
    rate,
    accent: state.practice.accent,
    engine: state.practice.audioEngine,
    voiceURI: state.practice.voiceURI,
    onSource: (srcLabel) => {
      state.practice.lastSource = srcLabel;
      el.audioStatusText.textContent = `Last played via ${srcLabel}`;
    },
    onEnd: () => {
      if (state.practice.playingKey === playKey) {
        state.practice.playingKey = null;
        renderPractice();
      }
    },
    onError: (msg) => {
      showToast(msg);
    }
  });
}

/* ==========================================================================
   List Builder Mode Rendering & Live Link Generation
   ========================================================================== */

let encodeCounter = 0;
async function updateGeneratedShareLink() {
  const validWords = state.builder.words.filter((w) => w.en.trim().length > 0);
  const currentSeq = ++encodeCounter;

  if (validWords.length === 0) {
    state.builder.generatedUrl = '';
    state.builder.tokenLength = 0;
    el.shareUrlInput.value = '';
    el.shareUrlInput.placeholder = 'Add at least one English word above to generate your shareable link...';
    el.shareMeta.textContent = '0 words';
    el.copyLinkBtn.disabled = true;
    el.startPracticeBtn.disabled = true;
    el.whatsappShareLink.classList.add('hidden');
    return;
  }

  const token = await encodeWordList({
    title: state.builder.title,
    words: validWords
  });
  if (currentSeq !== encodeCounter) return;

  const url = buildShareUrl(token);
  state.builder.generatedUrl = url;
  state.builder.tokenLength = url.length;

  el.shareUrlInput.value = url;
  el.shareMeta.textContent = `${validWords.length} ${validWords.length === 1 ? 'word' : 'words'} · ${url.length} chars`;
  el.copyLinkBtn.disabled = false;
  el.startPracticeBtn.disabled = false;

  const waPrefix = state.builder.title
    ? `${state.builder.title} — Hachtava practice:`
    : 'English dictation (הכתבה) practice:';
  el.whatsappShareLink.href = `https://wa.me/?text=${encodeURIComponent(`${waPrefix}\n${url}`)}`;
  el.whatsappShareLink.classList.remove('hidden');
}

function syncBuilderTabsUI() {
  const isBulk = state.builder.inputTab === 'bulk';
  el.tabBulkBtn.classList.toggle('is-active', isBulk);
  el.tabBulkBtn.setAttribute('aria-selected', String(isBulk));
  el.tabRowsBtn.classList.toggle('is-active', !isBulk);
  el.tabRowsBtn.setAttribute('aria-selected', String(!isBulk));
  el.bulkPanel.classList.toggle('hidden', !isBulk);
  el.rowsPanel.classList.toggle('hidden', isBulk);
}

function renderBuilderRows() {
  el.editorRows.innerHTML = '';
  const rows = state.builder.words.length ? state.builder.words : [{ en: '', he: '' }];
  state.builder.words = rows;

  rows.forEach((row, index) => {
    const rowEl = document.createElement('div');
    rowEl.className = 'editor-row';

    const num = document.createElement('span');
    num.className = 'editor-row-num';
    num.textContent = `${index + 1}.`;

    const enInput = document.createElement('input');
    enInput.type = 'text';
    enInput.className = 'text-input';
    enInput.placeholder = 'English word or phrase';
    enInput.value = row.en;
    enInput.setAttribute('aria-label', `English word ${index + 1}`);
    enInput.addEventListener('input', () => {
      state.builder.words[index].en = enInput.value;
      updateGeneratedShareLink();
    });

    const heInput = document.createElement('input');
    heInput.type = 'text';
    heInput.className = 'text-input he-input';
    heInput.placeholder = 'תרגום בעברית';
    heInput.dir = 'rtl';
    heInput.lang = 'he';
    heInput.value = row.he;
    heInput.setAttribute('aria-label', `Hebrew translation ${index + 1}`);
    heInput.addEventListener('input', () => {
      state.builder.words[index].he = heInput.value;
      updateGeneratedShareLink();
    });

    const playTestBtn = document.createElement('button');
    playTestBtn.type = 'button';
    playTestBtn.className = 'btn btn-icon row-play-btn';
    playTestBtn.title = 'Test pronunciation';
    playTestBtn.setAttribute('aria-label', `Test audio for row ${index + 1}`);
    playTestBtn.innerHTML = SVG_PLAY;
    playTestBtn.addEventListener('click', () => {
      if (!enInput.value.trim()) return;
      engine.play(enInput.value, {
        rate: 1,
        accent: state.practice.accent,
        engine: state.practice.audioEngine,
        voiceURI: state.practice.voiceURI
      });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-icon icon-delete-btn';
    delBtn.title = 'Remove word';
    delBtn.setAttribute('aria-label', `Remove word ${index + 1}`);
    delBtn.innerHTML = SVG_TRASH;
    delBtn.disabled = rows.length <= 1;
    delBtn.addEventListener('click', () => {
      state.builder.words.splice(index, 1);
      renderBuilderRows();
      updateGeneratedShareLink();
    });

    rowEl.append(num, enInput, heInput, playTestBtn, delBtn);
    el.editorRows.appendChild(rowEl);
  });
}

function populateBuilder({ title = '', words = [] }) {
  state.builder.title = title;
  el.builderTitleInput.value = title;
  state.builder.words = words.length
    ? words.map((w) => ({ en: w.en, he: w.he || '' }))
    : [{ en: '', he: '' }, { en: '', he: '' }, { en: '', he: '' }];
  el.bulkTextarea.value = formatWordListText(words);
  renderBuilderRows();
  syncBuilderTabsUI();
  updateGeneratedShareLink();
}

/* ==========================================================================
   Event Wiring & Routing
   ========================================================================== */

el.brandLink.addEventListener('click', (e) => {
  e.preventDefault();
  clearAlert();
  if (state.view === 'practice') {
    populateBuilder({
      title: state.practice.title,
      words: state.practice.items.map(({ en, he }) => ({ en, he }))
    });
    switchView('builder');
  }
});

el.headerActionBtn.addEventListener('click', () => {
  clearAlert();
  if (state.view === 'practice') {
    populateBuilder({
      title: state.practice.title,
      words: state.practice.items.map(({ en, he }) => ({ en, he }))
    });
    switchView('builder');
  } else if (state.practice.items.length > 0) {
    switchView('practice');
  }
});

el.editListBtn.addEventListener('click', () => {
  clearAlert();
  populateBuilder({
    title: state.practice.title,
    words: state.practice.items.map(({ en, he }) => ({ en, he }))
  });
  switchView('builder');
});

el.shuffleBtn.addEventListener('click', () => {
  const arr = state.practice.items;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  renderPractice();
  showToast('Words shuffled');
});

el.toggleAllBtn.addEventListener('click', () => {
  const allRevealed = state.practice.items.every((i) => i.revealed);
  for (const item of state.practice.items) {
    item.revealed = !allRevealed;
  }
  renderPractice();
});

el.audioSettingsBtn.addEventListener('click', () => {
  state.practice.settingsOpen = !state.practice.settingsOpen;
  syncAudioSettingsUI();
});

for (const btn of el.accentButtons) {
  btn.addEventListener('click', () => {
    state.practice.accent = btn.dataset.accent;
    syncAudioSettingsUI();
    engine.prefetchWords(
      state.practice.items.map((i) => i.en),
      state.practice.accent
    );
  });
}

for (const btn of el.engineButtons) {
  btn.addEventListener('click', () => {
    state.practice.audioEngine = btn.dataset.engine;
    syncAudioSettingsUI();
  });
}

el.voiceSelect.addEventListener('change', () => {
  state.practice.voiceURI = el.voiceSelect.value;
});

engine.onVoicesChange((voices) => {
  const prev = state.practice.voiceURI;
  el.voiceSelect.innerHTML = '';

  const autoOpt = document.createElement('option');
  autoOpt.value = '';
  autoOpt.textContent = 'Auto (best English voice)';
  el.voiceSelect.appendChild(autoOpt);

  for (const v of voices) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    el.voiceSelect.appendChild(opt);
  }

  if (prev && voices.some((v) => v.voiceURI === prev)) {
    el.voiceSelect.value = prev;
  }
});

// Builder listeners
el.builderTitleInput.addEventListener('input', () => {
  state.builder.title = el.builderTitleInput.value;
  updateGeneratedShareLink();
});

el.tabBulkBtn.addEventListener('click', () => {
  if (state.builder.inputTab === 'bulk') return;
  el.bulkTextarea.value = formatWordListText(state.builder.words);
  state.builder.inputTab = 'bulk';
  syncBuilderTabsUI();
});

el.tabRowsBtn.addEventListener('click', () => {
  if (state.builder.inputTab === 'rows') return;
  const parsed = parseWordListText(el.bulkTextarea.value);
  state.builder.words = parsed.length ? parsed : [{ en: '', he: '' }, { en: '', he: '' }];
  state.builder.inputTab = 'rows';
  renderBuilderRows();
  syncBuilderTabsUI();
});

el.bulkTextarea.addEventListener('input', () => {
  state.builder.words = parseWordListText(el.bulkTextarea.value);
  updateGeneratedShareLink();
});

el.addRowBtn.addEventListener('click', () => {
  state.builder.words.push({ en: '', he: '' });
  renderBuilderRows();
  const lastEn = el.editorRows.querySelector('.editor-row:last-child input');
  lastEn?.focus();
});

el.loadSampleBtn.addEventListener('click', () => {
  populateBuilder(SAMPLE_LIST);
  showToast('Loaded sample list');
});

el.copyLinkBtn.addEventListener('click', async () => {
  if (!state.builder.generatedUrl) return;
  try {
    await navigator.clipboard.writeText(state.builder.generatedUrl);
    showToast('Practice link copied!');
  } catch {
    el.shareUrlInput.select();
    document.execCommand('copy');
    showToast('Practice link copied!');
  }
});

el.startPracticeBtn.addEventListener('click', async () => {
  const validWords = state.builder.words.filter((w) => w.en.trim().length > 0);
  if (validWords.length === 0) return;

  clearAlert();
  const token = await encodeWordList({
    title: state.builder.title,
    words: validWords
  });
  const nextUrl = buildLocalUrl(token);
  window.history.pushState({ d: token }, '', nextUrl);
  loadPracticeList({ title: state.builder.title, words: validWords });
});

async function initFromUrl() {
  clearAlert();
  const found = getPayloadFromLocation();
  if (!found) {
    populateBuilder({ title: '', words: [] });
    switchView('builder');
    return;
  }

  try {
    const decoded = await decodeWordList(found.payload);
    if (!decoded.title && found.fallbackTitle) {
      decoded.title = found.fallbackTitle;
    }
    loadPracticeList(decoded);
  } catch (err) {
    showAlert(`Could not load the word list from this link (${err.message}). You can create a new list below.`);
    populateBuilder({ title: '', words: [] });
    switchView('builder');
  }
}

window.addEventListener('popstate', () => {
  initFromUrl();
});

initFromUrl();
