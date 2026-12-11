/* HSK 3.0 초급 마스터 (1·2·3급) — Complete Interactive Study Engine */
(function () {
  'use strict';

  const STORAGE_KEY = 'hsk3_elementary_master_v1';
  const DATA = window.HSK_DATA || { words: [], chars: [], strokes: {}, grammar: [], dialogues: [], reorder: [] };

  // Topic label mapping
  const TOPIC_KO = {
    daily: '일상', school: '학교·학습', family: '가족·인간관계', place: '장소·위치',
    time: '시간·날짜', food: '음식·식당', shopping: '쇼핑·가격', work: '직장·업무',
    travel: '여행·교통', weather: '날씨·계절', health: '건강·병원', number: '숫자·양사',
    nature: '자연', tech: '디지털·생활', emotion: '감정·태도', grammar: '문법·기능어',
    hobby: '취미·여가', culture: '문화', social: '사교·대화', home: '집·주거'
  };

  const POS_KO = {
    '名': '명사', '动': '동사', '形': '형용사', '副': '부사', '代': '대명사',
    '量': '양사', '数': '수사', '助': '조사', '连': '접속사', '介': '개사(전치사)',
    '叹': '감탄사', '拟声': '의성어'
  };

  function formatPos(pos) {
    if (!pos) return '';
    return pos.split(/[、,，/]/).map(p => {
      const clean = p.replace(/[（）()]/g, '').trim();
      return POS_KO[clean] || clean;
    }).join('·');
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function stripTone(str) {
    return (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  // Persistent Store
  function loadStore() {
    const def = {
      srs: {},
      bookmarks: {},
      wrongWords: [],
      masteredChars: {},
      doneGrammar: {},
      doneReorder: {},
      daily: { date: todayStr(), reviewed: 0, goal: 20, streak: 0, lastDate: '' },
      settings: { ttsRate: 1.0, showPinyinFront: false, autoSpeak: false, theme: '' }
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      const merged = {
        ...def,
        ...parsed,
        daily: { ...def.daily, ...(parsed.daily || {}) },
        settings: { ...def.settings, ...(parsed.settings || {}) }
      };
      if (![0.75, 1.0, 1.15].includes(merged.settings.ttsRate)) merged.settings.ttsRate = 1.0;
      return merged;
    } catch {
      return def;
    }
  }

  let store = loadStore();

  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {}
  }

  function recordDailyActivity(count = 1) {
    const today = todayStr();
    if (store.daily.date !== today) {
      const prev = store.daily.lastDate;
      if (prev) {
        const diffDays = Math.round((new Date(today) - new Date(prev)) / 86400000);
        if (diffDays > 1) store.daily.streak = 0;
      }
      store.daily.date = today;
      store.daily.reviewed = 0;
    }
    if (store.daily.reviewed === 0 && store.daily.lastDate !== today) {
      store.daily.streak = (store.daily.streak || 0) + 1;
      store.daily.lastDate = today;
    }
    store.daily.reviewed += count;
    saveStore();
  }

  // Theme initialization
  function applyTheme() {
    if (document.documentElement.hasAttribute('data-host-themed')) return;
    const saved = store.settings.theme;
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const active = saved || (prefersDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', active);
  }
  applyTheme();

  // ==================== HIGH-QUALITY MALE+FEMALE NEURAL AUDIO ENGINE ====================
  const audioPlayer = new Audio();
  audioPlayer.preload = 'auto';
  try { audioPlayer.playsInline = true; } catch {}

  let spriteBytes = null;
  const blobUrlCache = {};
  let activePlayText = null;
  let activePlayBtn = null;
  let activePlayOnEnd = null;
  let playSeqToken = 0;

  function ensureSpriteBytes() {
    if (spriteBytes) return spriteBytes;
    if (!window.HSK_AUDIO_SPRITE) return null;
    try {
      const bin = atob(window.HSK_AUDIO_SPRITE);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      spriteBytes = arr;
      return spriteBytes;
    } catch {
      return null;
    }
  }

  function getAudioUrl(text) {
    const clean = (text || '').trim();
    if (!clean) return null;
    if (blobUrlCache[clean]) return blobUrlCache[clean];

    // 1. Embedded packed MP3 sprite (Artifact & Offline Standalone HTML)
    if (window.HSK_AUDIO_IDX && window.HSK_AUDIO_IDX[clean]) {
      const bytes = ensureSpriteBytes();
      if (bytes) {
        const [off, len] = window.HSK_AUDIO_IDX[clean];
        const slice = bytes.subarray(off, off + len);
        const url = URL.createObjectURL(new Blob([slice], { type: 'audio/mpeg' }));
        blobUrlCache[clean] = url;
        return url;
      }
    }

    // 2. External local MP3 file (PWA ./audio/<key>.mp3)
    if (DATA.audioMap && DATA.audioMap[clean]) {
      return `./audio/${DATA.audioMap[clean]}.mp3?v=5`;
    }
    return null;
  }

  function clearPlayUI() {
    if (activePlayBtn) {
      activePlayBtn.classList.remove('is-playing');
      activePlayBtn = null;
    }
    activePlayText = null;
    activePlayOnEnd = null;
  }

  function stopAudio() {
    playSeqToken++;
    try {
      audioPlayer.pause();
      audioPlayer.currentTime = 0;
    } catch {}
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    clearPlayUI();
  }

  // Fallback Web Speech API (Male then Female if available)
  function speakFallbackTTS(text, token, onEnd) {
    if (!('speechSynthesis' in window)) {
      showToast('이 미리보기 환경에서는 음성이 제한됩니다. 웹 배포 버전에서 고품질 MP3가 재생됩니다.');
      clearPlayUI();
      if (onEnd) onEnd();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
      const allVoices = window.speechSynthesis.getVoices() || [];
      const zhVoices = allVoices.filter(v => /^zh[-_]?(CN|Hans|SG|HK|TW)?/i.test(v.lang));
      const cnVoices = zhVoices.filter(v => /^zh[-_]?(CN|Hans)/i.test(v.lang)) ;
      const pool = cnVoices.length ? cnVoices : zhVoices;
      const maleV = pool.find(v => /Yunyang|Yunjian|Kangkang|Male|Danny|Li-Mu|Yu-shu|Yunxi/i.test(v.name)) || pool[0] || null;
      const femV = pool.find(v => /Xiaoxiao|Ting-?Ting|Yaoyao|Google\s*普通话|Female|Meijia|Sin-ji/i.test(v.name)) || pool[pool.length - 1] || maleV;
      const rate = store.settings.ttsRate || 1.0;

      const u1 = new SpeechSynthesisUtterance(text);
      u1.lang = 'zh-CN';
      u1.rate = rate;
      if (maleV) u1.voice = maleV;
      u1.pitch = (maleV && femV && maleV !== femV) ? 1.0 : 0.82;

      const u2 = new SpeechSynthesisUtterance(text);
      u2.lang = 'zh-CN';
      u2.rate = rate;
      if (femV) u2.voice = femV;
      u2.pitch = (maleV && femV && maleV !== femV) ? 1.0 : 1.18;

      u1.onend = () => {
        if (token !== playSeqToken) return;
        setTimeout(() => {
          if (token !== playSeqToken) return;
          window.speechSynthesis.speak(u2);
        }, 240);
      };
      u2.onend = () => {
        if (token !== playSeqToken) return;
        clearPlayUI();
        if (onEnd) onEnd();
      };
      u1.onerror = u2.onerror = () => {
        if (token !== playSeqToken) return;
        clearPlayUI();
        if (onEnd) onEnd();
      };
      window.speechSynthesis.speak(u1);
    } catch {
      clearPlayUI();
      if (onEnd) onEnd();
    }
  }

  function speakZh(text, onEnd, triggerBtn) {
    const clean = (text || '').trim();
    if (!clean) return;

    // Clicking the same currently playing button toggles stop
    if (triggerBtn && activePlayBtn === triggerBtn && activePlayText === clean) {
      stopAudio();
      return;
    }

    stopAudio();
    const token = playSeqToken;
    activePlayText = clean;
    activePlayBtn = triggerBtn || null;
    activePlayOnEnd = onEnd || null;
    if (activePlayBtn) activePlayBtn.classList.add('is-playing');

    const url = getAudioUrl(clean);
    if (url) {
      audioPlayer.onended = () => {
        if (token !== playSeqToken) return;
        const cb = activePlayOnEnd;
        clearPlayUI();
        if (cb) cb();
      };
      audioPlayer.onerror = () => {
        if (token !== playSeqToken) return;
        speakFallbackTTS(clean, token, onEnd);
      };
      audioPlayer.src = url;
      audioPlayer.playbackRate = store.settings.ttsRate || 1.0;
      const p = audioPlayer.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (token !== playSeqToken) return;
          speakFallbackTTS(clean, token, onEnd);
        });
      }
      return;
    }

    speakFallbackTTS(clean, token, onEnd);
  }

  // Toast helper
  let toastTimer = null;
  function showToast(msg) {
    let el = document.querySelector('.toast');
    if (el) el.remove();
    el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 2400);
  }

  // Build quick lookup maps
  const wordById = {};
  const wordsByChar = {};
  DATA.words.forEach((w, idx) => {
    w._unit = Math.floor(idx / 20) + 1; // 50 units of 20 words: L1(1-15), L2(16-25), L3(26-50)
    wordById[w.id] = w;
    for (const ch of w.zh) {
      if (/[\u4e00-\u9fff]/.test(ch)) {
        if (!wordsByChar[ch]) wordsByChar[ch] = [];
        if (wordsByChar[ch].length < 8 && !wordsByChar[ch].includes(w)) {
          wordsByChar[ch].push(w);
        }
      }
    }
  });

  // SM-2 Spaced Repetition Helpers
  function getWordStatus(id) {
    const s = store.srs[id];
    if (!s || s.reps === 0) return 'new';
    if (s.interval >= 7) return 'mastered';
    return 'learning';
  }

  function isWordDue(id) {
    const s = store.srs[id];
    if (!s) return false;
    return s.due <= Date.now();
  }

  function rateWordSRS(id, quality) {
    // quality: 1=again, 2=hard, 3=good, 4=easy
    const now = Date.now();
    const prev = store.srs[id] || { ease: 2.5, interval: 0, reps: 0, due: now, lapses: 0 };
    let { ease, interval, reps, lapses } = prev;

    if (quality === 1) {
      reps = 0;
      interval = 0;
      lapses += 1;
      ease = Math.max(1.3, ease - 0.2);
      store.srs[id] = { ease, interval, reps, due: now + 60 * 1000, lapses };
    } else {
      if (reps === 0) {
        interval = quality === 2 ? 1 : quality === 3 ? 3 : 6;
      } else if (reps === 1) {
        interval = quality === 2 ? 2 : quality === 3 ? 6 : 10;
      } else {
        const mult = quality === 2 ? 1.2 : quality === 3 ? ease : ease * 1.35;
        interval = Math.max(1, Math.round(interval * mult));
      }
      reps += 1;
      ease = Math.max(1.3, ease + (quality === 2 ? -0.1 : quality === 4 ? 0.15 : 0));
      store.srs[id] = { ease, interval, reps, due: now + interval * 86400000, lapses };
    }
    recordDailyActivity(1);
    saveStore();
    return store.srs[id];
  }

  function previewNextInterval(id, quality) {
    const prev = store.srs[id] || { ease: 2.5, interval: 0, reps: 0 };
    if (quality === 1) return '1분 뒤';
    let iv;
    if (prev.reps === 0) iv = quality === 2 ? 1 : quality === 3 ? 3 : 6;
    else if (prev.reps === 1) iv = quality === 2 ? 2 : quality === 3 ? 6 : 10;
    else {
      const mult = quality === 2 ? 1.2 : quality === 3 ? prev.ease : prev.ease * 1.35;
      iv = Math.max(1, Math.round(prev.interval * mult));
    }
    return `${iv}일 뒤`;
  }

  // UI Application State
  const ui = {
    tab: 'home',            // home | vocab | hanzi | grammar | quiz
    level: 0,               // 0 = all (1-3), 1, 2, 3
    vocabSub: 'srs',        // srs | list | saved
    vocabSearch: '',
    vocabTopic: '',
    vocabUnit: 0,
    vocabStatus: '',
    vocabLimit: 60,
    srsMode: 'due',         // due | unit | bookmarks | wrong
    srsUnit: 1,
    srsQueue: [],
    srsIndex: 0,
    srsFlipped: false,
    modalWordId: null,

    hanziFilter: 'write',   // write (250) | all (655)
    hanziSearch: '',
    hanziSelected: '一',
    hanziShowGuide: true,
    hanziAnimStep: -1,      // -1 = full ghost, >=0 = animating up to stroke idx

    grammarSub: 'grammar',  // grammar | dialogue
    grammarSearch: '',
    dialogueHidePinyin: false,
    dialogueHideKo: false,
    activeDialogueId: 'd1-01',
    speakingLineIdx: -1,

    quizType: 'meaning',    // meaning | listen | cloze | reorder
    quizScope: 'level',     // level | wrong
    quizQuestions: [],
    quizIdx: 0,
    quizScore: 0,
    quizAnswered: null,     // { chosen, correct }
    quizDone: false,
    reorderSelected: [],
    reorderShowHint: false
  };

  // Stroke animation timer
  let strokeAnimTimer = null;
  let drawHistory = [];

  // SVG Icons
  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>',
    vocab: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h6M7 16h8"/></svg>',
    hanzi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
    grammar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    quiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9 12l2 2 4-4"/></svg>',
    speaker: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    star: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    starFilled: '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    sun: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
  };

  function getFilteredWords() {
    return DATA.words.filter(w => ui.level === 0 || w.lv === ui.level);
  }

  function getDueWords() {
    return getFilteredWords().filter(w => isWordDue(w.id));
  }

  function buildSRSQueue(mode, unitNum) {
    ui.srsMode = mode;
    if (unitNum) ui.srsUnit = unitNum;
    let pool = [];
    const base = getFilteredWords();

    if (mode === 'due') {
      const due = base.filter(w => isWordDue(w.id));
      if (due.length > 0) {
        pool = due;
      } else {
        // fallback: next 20 unlearned words in current level
        pool = base.filter(w => getWordStatus(w.id) === 'new').slice(0, 20);
        if (!pool.length) pool = base.slice(0, 20);
      }
    } else if (mode === 'unit') {
      pool = DATA.words.filter(w => w._unit === ui.srsUnit);
    } else if (mode === 'bookmarks') {
      pool = base.filter(w => store.bookmarks[w.id]);
    } else if (mode === 'wrong') {
      const set = new Set(store.wrongWords);
      pool = base.filter(w => set.has(w.id));
    }

    ui.srsQueue = pool;
    ui.srsIndex = 0;
    ui.srsFlipped = false;
  }

  function startQuiz(type, scope) {
    ui.quizType = type || ui.quizType;
    ui.quizScope = scope || ui.quizScope;
    ui.quizIdx = 0;
    ui.quizScore = 0;
    ui.quizAnswered = null;
    ui.quizDone = false;
    ui.reorderSelected = [];
    ui.reorderShowHint = false;

    if (ui.quizType === 'reorder') {
      const pool = DATA.reorder.filter(r => ui.level === 0 || r.lv === ui.level);
      const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 10);
      ui.quizQuestions = shuffled.map(r => ({
        ...r,
        shuffledTokens: [...r.tokens].map((t, i) => ({ t, i })).sort(() => Math.random() - 0.5)
      }));
      return;
    }

    let pool = getFilteredWords();
    if (ui.quizScope === 'wrong' && store.wrongWords.length >= 4) {
      const set = new Set(store.wrongWords);
      pool = DATA.words.filter(w => set.has(w.id));
    }
    if (ui.quizType === 'cloze') {
      pool = pool.filter(w => w.cloze && w.cloze.includes('＿'));
    }

    const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 10);
    const allPool = DATA.words.filter(w => ui.level === 0 || w.lv === ui.level);

    ui.quizQuestions = picked.map((w, idx) => {
      const distractors = [];
      const tried = new Set([w.id]);
      let guard = 0;
      while (distractors.length < 3 && guard < 200) {
        guard++;
        const cand = allPool[Math.floor(Math.random() * allPool.length)];
        if (cand && !tried.has(cand.id) && cand.ko !== w.ko && cand.zh !== w.zh) {
          tried.add(cand.id);
          distractors.push(cand);
        }
      }
      const options = [w, ...distractors].sort(() => Math.random() - 0.5);
      const reverse = ui.quizType === 'meaning' && idx % 2 === 1;
      return { word: w, options, reverse };
    });
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/\x3c/g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== RENDERING ====================
  function render() {
    const app = document.getElementById('app');
    const dueCount = getDueWords().length;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    const navItems = [
      { id: 'home', label: '홈', icon: ICONS.home },
      { id: 'vocab', label: '단어·SRS', icon: ICONS.vocab, badge: dueCount > 0 ? dueCount : 0 },
      { id: 'hanzi', label: '한자·쓰기', icon: ICONS.hanzi },
      { id: 'grammar', label: '문법·회화', icon: ICONS.grammar },
      { id: 'quiz', label: '실전 퀴즈', icon: ICONS.quiz }
    ];

    app.innerHTML = `
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-seal">汉</div>
          <div class="brand-text">
            <h1>HSK 3.0 초급 마스터</h1>
            <span>1·2·3급 신대강 완주</span>
          </div>
        </div>
        <nav class="nav-list" aria-label="주 메뉴">
          ${navItems.map(n => `
            <button class="nav-item ${ui.tab === n.id ? 'active' : ''}" data-nav="${n.id}">
              ${n.icon}
              <span>${n.label}</span>
              ${n.badge ? `<span class="nav-badge">${n.badge > 99 ? '99+' : n.badge}</span>` : ''}
            </button>
          `).join('')}
        </nav>
        <div class="sidebar-footer">
          <div style="font-size:12px;color:var(--text-muted);display:flex;justify-content:space-between;">
            <span>오늘 학습</span>
            <strong style="color:var(--text);">${store.daily.date === todayStr() ? store.daily.reviewed : 0} / ${store.daily.goal}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill jade" style="width:${Math.min(100, ((store.daily.date === todayStr() ? store.daily.reviewed : 0) / store.daily.goal) * 100)}%"></div>
          </div>
          <div class="sidebar-controls">
            <button class="icon-btn" style="flex:1;" id="btn-rate-side" title="음성 속도 변경">
              ${ICONS.speaker} ${store.settings.ttsRate}x
            </button>
            <button class="icon-btn" id="btn-theme-side" title="테마 전환">
              ${isDark ? ICONS.sun : ICONS.moon}
            </button>
          </div>
        </div>
      </aside>

      <div class="main-wrap">
        <header class="topbar">
          <div class="mobile-brand">
            <div class="brand-seal">汉</div>
            <span>HSK 3.0</span>
          </div>
          <div class="level-pills" role="tablist" aria-label="급수 필터">
            ${[0, 1, 2, 3].map(lv => `
              <button class="level-pill ${ui.level === lv ? 'active' : ''}" data-level="${lv}">
                ${lv === 0 ? '전체 1~3급' : `${lv}급`}
              </button>
            `).join('')}
          </div>
          <div class="topbar-right">
            <button class="icon-btn" id="btn-rate-top" title="발음 속도 조절">${store.settings.ttsRate}x</button>
            <button class="icon-btn" id="btn-theme-top" title="다크/라이트 모드">${isDark ? ICONS.sun : ICONS.moon}</button>
          </div>
        </header>

        <main class="content">
          ${renderMainView()}
        </main>
      </div>

      <nav class="bottom-nav" aria-label="모바일 하단 메뉴">
        ${navItems.map(n => `
          <button class="bottom-nav-item ${ui.tab === n.id ? 'active' : ''}" data-nav="${n.id}">
            ${n.icon}
            <span>${n.label}</span>
            ${n.badge ? '<span class="bottom-dot"></span>' : ''}
          </button>
        `).join('')}
      </nav>

      ${ui.modalWordId ? renderWordModal(wordById[ui.modalWordId]) : ''}
    `;

    bindEvents();
    if (ui.tab === 'hanzi') {
      initDrawCanvas();
      renderStrokeGuideSVG();
    }
  }

  function renderMainView() {
    switch (ui.tab) {
      case 'home': return renderHome();
      case 'vocab': return renderVocab();
      case 'hanzi': return renderHanzi();
      case 'grammar': return renderGrammar();
      case 'quiz': return renderQuiz();
      default: return renderHome();
    }
  }

  // ==================== 1. HOME ====================
  function renderHome() {
    const words = DATA.words;
    const dueCount = getDueWords().length;
    const todayRev = store.daily.date === todayStr() ? store.daily.reviewed : 0;

    const lvStats = [1, 2, 3].map(lv => {
      const list = words.filter(w => w.lv === lv);
      const learned = list.filter(w => getWordStatus(w.id) !== 'new').length;
      const mastered = list.filter(w => getWordStatus(w.id) === 'mastered').length;
      return { lv, total: list.length, learned, mastered };
    });

    const totalLearned = words.filter(w => getWordStatus(w.id) !== 'new').length;
    const totalMastered = words.filter(w => getWordStatus(w.id) === 'mastered').length;
    const writeChars = DATA.chars.filter(c => c.wlv === 2 || c.wlv === 3);
    const masteredWrite = writeChars.filter(c => store.masteredChars[c.c]).length;
    const doneGram = Object.keys(store.doneGrammar).length;
    const doneReo = Object.keys(store.doneReorder).length;

    // Next recommended unit
    let nextUnit = 1;
    for (let u = 1; u <= 50; u++) {
      const uw = words.filter(w => w._unit === u);
      if (ui.level !== 0 && uw[0] && uw[0].lv !== ui.level) continue;
      const unlearned = uw.some(w => getWordStatus(w.id) === 'new');
      if (unlearned) { nextUnit = u; break; }
    }

    const visibleUnits = [];
    for (let u = 1; u <= 50; u++) {
      const uw = words.filter(w => w._unit === u);
      if (!uw.length) continue;
      const lv = uw[0].lv;
      if (ui.level !== 0 && lv !== ui.level) continue;
      const learned = uw.filter(w => getWordStatus(w.id) !== 'new').length;
      visibleUnits.push({ u, lv, total: uw.length, learned, sample: uw.slice(0, 3).map(x => x.zh).join(' · ') });
    }

    return `
      <section class="hero-banner">
        <div class="hero-left">
          <div class="hero-kicker">2025/2026 공식 신대강 기준 · 초급 완주 코스</div>
          <h2 class="hero-title">HSK 3.0 초급 1~3급 마스터</h2>
          <p class="hero-desc">
            누적 어휘 <strong>1,000단어</strong> · 인식 한자 <strong>655자</strong> · 쓰기 한자 <strong>250자</strong> · 핵심 문법 <strong>45개</strong>를 PC와 모바일 어디서나 오프라인으로 학습하세요.
          </p>
          <div class="hero-actions">
            <button class="btn btn-primary" id="home-start-srs" data-next-unit="${nextUnit}" data-has-due="${dueCount > 0 ? '1' : '0'}">
              ${dueCount > 0 ? `오늘 복습 시작 (${dueCount}개 대기)` : `Unit ${nextUnit} 새 단어 배우기`}
            </button>
            <button class="btn btn-secondary" id="home-start-quiz">실전 10문제 퀴즈</button>
            <button class="btn btn-secondary" id="home-start-hanzi">획순 쓰기 연습</button>
          </div>
        </div>
      </section>

      <section class="stats-row">
        <div class="stat-card">
          <div class="stat-label">오늘 학습량</div>
          <div class="stat-value" style="color:var(--accent);">${todayRev}<span style="font-size:14px;color:var(--text-muted);"> / ${store.daily.goal}</span></div>
          <div class="stat-sub">연속 학습 ${store.daily.streak || 0}일째</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">학습한 단어</div>
          <div class="stat-value">${totalLearned}<span style="font-size:14px;color:var(--text-muted);"> / 1,000</span></div>
          <div class="stat-sub">완전 암기 ${totalMastered}단어</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">필수 쓰기 한자</div>
          <div class="stat-value" style="color:var(--jade);">${masteredWrite}<span style="font-size:14px;color:var(--text-muted);"> / ${writeChars.length}</span></div>
          <div class="stat-sub">1~2급 100자 · 3급 150자</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">문법 · 어순 완료</div>
          <div class="stat-value" style="color:var(--slate-blue);">${doneGram + doneReo}<span style="font-size:14px;color:var(--text-muted);"> / ${DATA.grammar.length + DATA.reorder.length}</span></div>
          <div class="stat-sub">문법 ${doneGram}/45 · 어순 ${doneReo}/36</div>
        </div>
      </section>

      <section class="grid-3" style="margin-bottom:20px;">
        ${lvStats.map(s => {
          const pct = Math.round((s.learned / s.total) * 100);
          const colorClass = s.lv === 1 ? 'jade' : s.lv === 2 ? 'ochre' : 'blue';
          const desc = s.lv === 1 ? '기초 일상 소통 · 300단어' : s.lv === 2 ? '기본 쓰기 시작 · +200단어' : '효과적 소통·말하기 · +500단어';
          return `
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span class="tag tag-lv${s.lv}">HSK ${s.lv}급</span>
                <strong style="font-size:14px;">${s.learned} / ${s.total} (${pct}%)</strong>
              </div>
              <div class="progress-track" style="margin-bottom:8px;">
                <div class="progress-fill ${colorClass}" style="width:${pct}%"></div>
              </div>
              <div style="font-size:12.5px;color:var(--text-secondary);display:flex;justify-content:space-between;">
                <span>${desc}</span>
                <span>마스터 ${s.mastered}</span>
              </div>
            </div>
          `;
        }).join('')}
      </section>

      <section class="card" style="margin-bottom:18px;">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <div>
            <h3 style="margin:0;font-size:16px;font-weight:800;">단계별 유닛 학습 (유닛당 20단어)</h3>
            <p style="margin:2px 0 0;font-size:13px;color:var(--text-secondary);">원하는 유닛을 눌러 SRS 플래시카드로 바로 학습하세요.</p>
          </div>
          <span class="tag tag-muted">총 ${visibleUnits.length}개 유닛</span>
        </div>
        <div class="unit-grid">
          ${visibleUnits.map(u => {
            const pct = Math.round((u.learned / u.total) * 100);
            const done = u.learned === u.total;
            return `
              <button class="unit-card ${done ? 'done' : ''}" data-start-unit="${u.u}">
                <div class="unit-top">
                  <span class="tag tag-lv${u.lv}" style="padding:1px 6px;font-size:11px;">${u.lv}급 · U${u.u}</span>
                  <span style="color:var(--text-muted);">${u.learned}/${u.total}</span>
                </div>
                <div class="unit-sample">${esc(u.sample)}</div>
                <div class="progress-track" style="height:5px;">
                  <div class="progress-fill ${done ? 'jade' : ''}" style="width:${pct}%"></div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </section>

      <section class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
          <div>
            <h3 style="margin:0;font-size:15px;font-weight:700;">PC ↔ 모바일 학습 데이터 백업 & 설정</h3>
            <p style="margin:2px 0 0;font-size:13px;color:var(--text-secondary);">학습 기록은 기기에 자동 저장됩니다. JSON 백업 파일로 다른 기기에 옮길 수 있습니다.</p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button class="btn btn-secondary btn-sm" id="btn-export">백업 저장 (.json)</button>
            <label class="btn btn-secondary btn-sm" style="margin:0;">
              백업 불러오기
              <input type="file" id="input-import" accept="application/json" style="display:none;" />
            </label>
            <button class="btn btn-secondary btn-sm" id="btn-goal">일일 목표 (${store.daily.goal}개)</button>
          </div>
        </div>
      </section>
    `;
  }

  // ==================== 2. VOCAB & SRS ====================
  function renderVocab() {
    const dueCount = getDueWords().length;
    const bmCount = getFilteredWords().filter(w => store.bookmarks[w.id]).length;
    const wrongCount = getFilteredWords().filter(w => store.wrongWords.includes(w.id)).length;

    return `
      <div class="page-header">
        <div>
          <h2 class="page-title">어휘 마스터 & SRS 복습</h2>
          <p class="page-sub">망각곡선 기반 간격 반복으로 초급 1,000단어를 완벽하게 기억합니다.</p>
        </div>
        <div class="subtabs" style="margin-bottom:0;">
          <button class="subtab ${ui.vocabSub === 'srs' ? 'active' : ''}" data-vsub="srs">플래시카드</button>
          <button class="subtab ${ui.vocabSub === 'list' ? 'active' : ''}" data-vsub="list">전체 (${getFilteredWords().length})</button>
          <button class="subtab ${ui.vocabSub === 'saved' ? 'active' : ''}" data-vsub="saved">저장·오답 (${bmCount + wrongCount})</button>
        </div>
      </div>

      ${ui.vocabSub === 'srs' ? renderSRSSession(dueCount, bmCount, wrongCount) : renderWordList(ui.vocabSub === 'saved')}
    `;
  }

  function renderSRSSession(dueCount, bmCount, wrongCount) {
    if (!ui.srsQueue.length) buildSRSQueue(ui.srsMode, ui.srsUnit);
    const word = ui.srsQueue[ui.srsIndex];

    const modeSelector = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;align-items:center;justify-content:center;">
        <button class="btn btn-sm ${ui.srsMode === 'due' ? 'btn-primary' : 'btn-secondary'}" data-srs-mode="due">복습/추천 (${dueCount || '신규'})</button>
        <select class="filter-select" id="srs-unit-select" style="height:34px;font-size:13px;">
          ${Array.from({ length: 50 }, (_, i) => i + 1).map(u => {
            const lv = u <= 15 ? 1 : u <= 25 ? 2 : 3;
            return `<option value="${u}" ${ui.srsMode === 'unit' && ui.srsUnit === u ? 'selected' : ''}>${lv}급 · Unit ${u}</option>`;
          }).join('')}
        </select>
        <button class="btn btn-sm ${ui.srsMode === 'bookmarks' ? 'btn-primary' : 'btn-secondary'}" data-srs-mode="bookmarks">북마크 (${bmCount})</button>
        <button class="btn btn-sm ${ui.srsMode === 'wrong' ? 'btn-primary' : 'btn-secondary'}" data-srs-mode="wrong">오답 (${wrongCount})</button>
      </div>
    `;

    if (!word) {
      return `
        <div class="srs-stage">
          ${modeSelector}
          <div class="card" style="text-align:center;padding:42px 20px;">
            <div style="font-size:38px;margin-bottom:10px;">🎉</div>
            <h3 style="margin:0 0 8px;">선택한 학습 세트를 모두 마쳤습니다!</h3>
            <p style="margin:0 0 18px;color:var(--text-secondary);font-size:14px;">다음 유닛의 새 단어를 학습하거나 실전 퀴즈로 점검해 보세요.</p>
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
              <button class="btn btn-primary" id="btn-srs-next-unit">다음 유닛 학습</button>
              <button class="btn btn-secondary" data-nav="quiz">실전 퀴즈 풀기</button>
            </div>
          </div>
        </div>
      `;
    }

    const isBm = !!store.bookmarks[word.id];
    const charsInWord = [...new Set([...word.zh].filter(c => /[\u4e00-\u9fff]/.test(c)))];

    return `
      <div class="srs-stage">
        ${modeSelector}
        <div class="srs-meta">
          <span>진행: <strong>${ui.srsIndex + 1}</strong> / ${ui.srsQueue.length}</span>
          <div style="display:flex;gap:8px;align-items:center;">
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;font-size:12.5px;">
              <input type="checkbox" id="chk-py-front" ${store.settings.showPinyinFront ? 'checked' : ''} /> 앞면 병음
            </label>
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;font-size:12.5px;">
              <input type="checkbox" id="chk-auto-speak" ${store.settings.autoSpeak ? 'checked' : ''} /> 자동 발음
            </label>
          </div>
        </div>

        <div class="flashcard" id="flashcard-el">
          <div class="fc-top">
            <div style="display:flex;gap:6px;align-items:center;">
              <span class="tag tag-lv${word.lv}">HSK ${word.lv}급</span>
              <span class="tag tag-muted">Unit ${word._unit}</span>
              ${word.pos ? `<span class="tag tag-muted">${esc(formatPos(word.pos))}</span>` : ''}
            </div>
            <div style="display:flex;gap:6px;">
              <button class="speak-mini" data-bookmark="${word.id}" title="북마크 (B)" style="${isBm ? 'color:var(--ochre);background:var(--ochre-soft);' : 'background:var(--bg-subtle);color:var(--text-secondary);'}">
                ${isBm ? ICONS.starFilled : ICONS.star}
              </button>
            </div>
          </div>

          <div style="margin:auto 0;width:100%;">
            <div class="fc-hanzi">${esc(word.zh)}</div>
            <div class="fc-pinyin">${ui.srsFlipped || store.settings.showPinyinFront ? esc(word.py) : ''}</div>
            <div style="margin-top:10px;">
              <button class="play-btn" data-speak="${esc(word.zh)}" title="남·여 원어민 발음 재생 (R)">${ICONS.speaker} 남·여 발음 재생</button>
            </div>

            ${ui.srsFlipped ? `
              <div class="fc-answer">
                <div class="fc-ko">${esc(word.ko)}</div>
                ${word.ex ? `
                  <div style="display:flex;flex-direction:column;gap:8px;">
                    <div class="fc-example">
                      <div class="fc-example-zh">
                        <span><span class="tag tag-muted" style="font-size:10.5px;padding:1px 6px;margin-right:6px;vertical-align:middle;">예문 1</span>${esc(word.ex)}</span>
                        <button class="speak-mini" data-speak="${esc(word.ex)}" title="예문 1 남·여 재생">${ICONS.speaker} 재생</button>
                      </div>
                      <div class="fc-example-py">${esc(word.ex_py)}</div>
                      <div class="fc-example-ko">${esc(word.ex_ko)}</div>
                    </div>
                    ${word.ex2 ? `
                      <div class="fc-example">
                        <div class="fc-example-zh">
                          <span><span class="tag tag-lv${word.lv}" style="font-size:10.5px;padding:1px 6px;margin-right:6px;vertical-align:middle;">예문 2 · ${word.lv}급</span>${esc(word.ex2)}</span>
                          <button class="speak-mini" data-speak="${esc(word.ex2)}" title="예문 2 남·여 재생">${ICONS.speaker} 재생</button>
                        </div>
                        <div class="fc-example-py">${esc(word.ex2_py)}</div>
                        <div class="fc-example-ko">${esc(word.ex2_ko)}</div>
                      </div>
                    ` : ''}
                  </div>
                ` : ''}
                ${charsInWord.length ? `
                  <div style="margin-top:12px;display:flex;gap:6px;justify-content:center;flex-wrap:wrap;align-items:center;">
                    <span style="font-size:12px;color:var(--text-muted);">한자 쓰기:</span>
                    ${charsInWord.map(ch => `
                      <button class="btn btn-secondary btn-sm zh" data-jump-hanzi="${ch}" style="min-height:30px;padding:3px 10px;font-size:15px;">${ch}</button>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            ` : `
              <div style="margin-top:26px;font-size:13px;color:var(--text-muted);">카드를 탭하거나 스페이스바를 눌러 뜻과 예문 보기</div>
            `}
          </div>
        </div>

        ${ui.srsFlipped ? `
          <div class="srs-ratings">
            <button class="rate-btn again" data-rate="1"><strong>다시</strong><span>${previewNextInterval(word.id, 1)}</span></button>
            <button class="rate-btn hard" data-rate="2"><strong>어려움</strong><span>${previewNextInterval(word.id, 2)}</span></button>
            <button class="rate-btn good" data-rate="3"><strong>알맞음</strong><span>${previewNextInterval(word.id, 3)}</span></button>
            <button class="rate-btn easy" data-rate="4"><strong>완벽</strong><span>${previewNextInterval(word.id, 4)}</span></button>
          </div>
        ` : `
          <div style="margin-top:14px;">
            <button class="btn btn-primary" style="width:100%;" id="btn-flip-card">정답 확인하기</button>
          </div>
        `}

        <div class="kbd-hint">PC 단축키: Space 뒤집기 · 1~4 복습 평가 · R 발음 듣기 · B 북마크</div>
      </div>
    `;
  }

  function renderWordList(savedOnly) {
    const q = ui.vocabSearch.trim().toLowerCase();
    const qNoTone = stripTone(q);
    const wrongSet = new Set(store.wrongWords);

    const filtered = getFilteredWords().filter(w => {
      if (savedOnly && !store.bookmarks[w.id] && !wrongSet.has(w.id)) return false;
      if (ui.vocabUnit && w._unit !== ui.vocabUnit) return false;
      if (ui.vocabTopic && !(w.topics || []).includes(ui.vocabTopic)) return false;
      if (ui.vocabStatus) {
        if (ui.vocabStatus === 'bookmarked' && !store.bookmarks[w.id]) return false;
        else if (ui.vocabStatus !== 'bookmarked' && getWordStatus(w.id) !== ui.vocabStatus) return false;
      }
      if (q) {
        const hit = w.zh.includes(q) || stripTone(w.py).includes(qNoTone) || (w.ko || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const shown = filtered.slice(0, ui.vocabLimit);

    return `
      <div class="filter-bar">
        <input class="search-input" id="vocab-search" type="search" placeholder="한자, 병음(예: xie), 한국어 뜻 검색..." value="${esc(ui.vocabSearch)}" />
        ${!savedOnly ? `
          <select class="filter-select" id="vocab-topic">
            <option value="">전체 주제</option>
            ${Object.entries(TOPIC_KO).map(([k, v]) => `<option value="${k}" ${ui.vocabTopic === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
          <select class="filter-select" id="vocab-status">
            <option value="">전체 상태</option>
            <option value="new" ${ui.vocabStatus === 'new' ? 'selected' : ''}>미학습</option>
            <option value="learning" ${ui.vocabStatus === 'learning' ? 'selected' : ''}>학습중</option>
            <option value="mastered" ${ui.vocabStatus === 'mastered' ? 'selected' : ''}>마스터</option>
            <option value="bookmarked" ${ui.vocabStatus === 'bookmarked' ? 'selected' : ''}>북마크</option>
          </select>
        ` : ''}
      </div>

      <div style="font-size:13px;color:var(--text-secondary);margin-bottom:10px;">
        검색 결과 <strong>${filtered.length}</strong>개 단어
      </div>

      ${filtered.length === 0 ? `
        <div class="card" style="text-align:center;padding:36px;color:var(--text-secondary);">
          조건에 맞는 단어가 없습니다.
        </div>
      ` : `
        <div class="word-list">
          ${shown.map(w => {
            const st = getWordStatus(w.id);
            const stBadge = st === 'mastered' ? '<span class="tag tag-lv1">마스터</span>' :
                            st === 'learning' ? '<span class="tag tag-lv2">학습중</span>' : '';
            return `
              <div class="word-row" data-open-word="${w.id}">
                <div class="word-zh-col">
                  <div class="word-zh">${esc(w.zh)}</div>
                  <div class="word-py">${esc(w.py)}</div>
                </div>
                <div class="word-info-col">
                  <div class="word-ko">${esc(w.ko)}</div>
                  <div class="word-meta-line">
                    <span class="tag tag-lv${w.lv}" style="padding:1px 6px;font-size:11px;">${w.lv}급</span>
                    ${w.pos ? `<span>${esc(formatPos(w.pos))}</span>` : ''}
                    ${stBadge}
                    ${store.bookmarks[w.id] ? '<span style="color:var(--ochre);">★</span>' : ''}
                    ${wrongSet.has(w.id) ? '<span class="tag tag-accent" style="padding:1px 5px;font-size:10.5px;">오답</span>' : ''}
                  </div>
                </div>
                <button class="speak-mini" data-speak="${esc(w.zh)}" title="남·여 발음 재생">${ICONS.speaker} 재생</button>
              </div>
            `;
          }).join('')}
        </div>
        ${filtered.length > ui.vocabLimit ? `
          <div style="text-align:center;margin-top:16px;">
            <button class="btn btn-secondary" id="btn-load-more">더 보기 (${shown.length} / ${filtered.length})</button>
          </div>
        ` : ''}
      `}
    `;
  }

  function renderWordModal(w) {
    if (!w) return '';
    const isBm = !!store.bookmarks[w.id];
    const charsInWord = [...new Set([...w.zh].filter(c => /[\u4e00-\u9fff]/.test(c)))];
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-sheet" onclick="event.stopPropagation()">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <div style="display:flex;gap:6px;align-items:center;">
              <span class="tag tag-lv${w.lv}">HSK ${w.lv}급</span>
              <span class="tag tag-muted">Unit ${w._unit}</span>
              ${w.pos ? `<span class="tag tag-muted">${esc(formatPos(w.pos))}</span>` : ''}
            </div>
            <button class="icon-btn" id="btn-close-modal" style="min-width:32px;height:32px;">✕</button>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;">
            <div>
              <div class="zh" style="font-size:42px;font-weight:700;line-height:1.15;">${esc(w.zh)}</div>
              <div style="font-size:18px;font-weight:600;color:var(--accent);margin-top:2px;">${esc(w.py)}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button class="play-btn" data-speak="${esc(w.zh)}">${ICONS.speaker} 남·여 재생</button>
              <button class="btn btn-secondary btn-sm" data-bookmark="${w.id}" style="${isBm ? 'color:var(--ochre);' : ''}">
                ${isBm ? ICONS.starFilled : ICONS.star}
              </button>
            </div>
          </div>

          <div style="font-size:19px;font-weight:800;margin-bottom:14px;">${esc(w.ko)}</div>

          ${w.ex ? `
            <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
              <div class="fc-example">
                <div class="fc-example-zh">
                  <span><span class="tag tag-muted" style="font-size:10.5px;padding:1px 6px;margin-right:6px;vertical-align:middle;">예문 1</span>${esc(w.ex)}</span>
                  <button class="speak-mini" data-speak="${esc(w.ex)}">${ICONS.speaker} 재생</button>
                </div>
                <div class="fc-example-py">${esc(w.ex_py)}</div>
                <div class="fc-example-ko">${esc(w.ex_ko)}</div>
              </div>
              ${w.ex2 ? `
                <div class="fc-example">
                  <div class="fc-example-zh">
                    <span><span class="tag tag-lv${w.lv}" style="font-size:10.5px;padding:1px 6px;margin-right:6px;vertical-align:middle;">예문 2 · ${w.lv}급</span>${esc(w.ex2)}</span>
                    <button class="speak-mini" data-speak="${esc(w.ex2)}">${ICONS.speaker} 재생</button>
                  </div>
                  <div class="fc-example-py">${esc(w.ex2_py)}</div>
                  <div class="fc-example-ko">${esc(w.ex2_ko)}</div>
                </div>
              ` : ''}
            </div>
          ` : ''}

          ${charsInWord.length ? `
            <div style="margin-bottom:16px;">
              <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:6px;">포함된 한자 (눌러서 획순 쓰기 연습)</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${charsInWord.map(ch => `
                  <button class="btn btn-secondary btn-sm zh" data-jump-hanzi="${ch}" style="font-size:18px;min-width:44px;">${ch}</button>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <div style="display:flex;gap:8px;">
            <button class="btn btn-primary" style="flex:1;" id="btn-modal-study-unit" data-start-unit="${w._unit}">Unit ${w._unit} 플래시카드 학습</button>
          </div>
        </div>
      </div>
    `;
  }

  // ==================== 3. HANZI & STROKE WRITING STUDIO ====================
  function renderHanzi() {
    const q = ui.hanziSearch.trim().toLowerCase();
    const qNoTone = stripTone(q);
    const list = DATA.chars.filter(c => {
      if (ui.hanziFilter === 'write') {
        if (c.wlv !== 2 && c.wlv !== 3) return false;
        if (ui.level === 1 || ui.level === 2) { if (c.wlv !== 2) return false; }
        else if (ui.level === 3) { if (c.wlv !== 3) return false; }
      } else {
        if (ui.level !== 0 && c.lv !== ui.level) return false;
      }
      if (q) {
        const pyMatch = (c.py || []).some(p => stripTone(p).includes(qNoTone));
        if (!c.c.includes(q) && !pyMatch) return false;
      }
      return true;
    });

    if (!list.some(c => c.c === ui.hanziSelected) && list.length > 0) {
      ui.hanziSelected = list[0].c;
      ui.hanziAnimStep = -1;
    }

    const cur = DATA.chars.find(c => c.c === ui.hanziSelected) || DATA.chars[0];
    const strokeData = DATA.strokes[cur.c];
    const hasStrokes = !!(strokeData && strokeData.s && strokeData.s.length);
    const isMastered = !!store.masteredChars[cur.c];
    const relWords = wordsByChar[cur.c] || [];

    const writeTotal = DATA.chars.filter(c => c.wlv === 2 || c.wlv === 3).length;
    const writeDone = DATA.chars.filter(c => (c.wlv === 2 || c.wlv === 3) && store.masteredChars[c.c]).length;

    return `
      <div class="page-header">
        <div>
          <h2 class="page-title">한자 인식 & 획순 쓰기 스튜디오</h2>
          <p class="page-sub">HSK 3.0 필수 쓰기 한자 250자(1~2급 100 · 3급 150)와 인식 한자 655자를 마스터합니다.</p>
        </div>
        <div class="subtabs" style="margin-bottom:0;">
          <button class="subtab ${ui.hanziFilter === 'write' ? 'active' : ''}" data-hfilter="write">필수 쓰기 (${writeDone}/${writeTotal})</button>
          <button class="subtab ${ui.hanziFilter === 'all' ? 'active' : ''}" data-hfilter="all">인식 전체 (655자)</button>
        </div>
      </div>

      <div class="hanzi-layout">
        <section class="canvas-studio">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="zh" style="font-size:34px;font-weight:700;line-height:1;">${esc(cur.c)}</span>
              <div>
                <div style="font-weight:700;color:var(--accent);font-size:15px;">${esc((cur.py || []).join(' / '))}</div>
                <div style="font-size:12px;color:var(--text-muted);">부수 ${esc(cur.rad || '-')} · ${cur.sc || (hasStrokes ? strokeData.s.length : '-')}획</div>
              </div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;">
              <button class="speak-mini" data-speak="${esc(cur.c)}" title="남·여 발음 재생">${ICONS.speaker} 재생</button>
              <button class="btn btn-sm ${isMastered ? 'btn-jade' : 'btn-secondary'}" id="btn-toggle-char-master">
                ${isMastered ? '✓ 마스터' : '마스터 체크'}
              </button>
            </div>
          </div>

          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
            <span class="tag tag-lv${cur.lv}">인식 ${cur.lv}급</span>
            ${cur.wlv ? `<span class="tag tag-accent">${cur.wlv === 2 ? '1~2급 필수 쓰기' : '3급 필수 쓰기'}</span>` : '<span class="tag tag-muted">인식 전용 한자</span>'}
            ${hasStrokes ? `<span class="tag tag-muted" id="stroke-step-label">획순 지원 (${strokeData.s.length}획)</span>` : ''}
          </div>

          <div class="canvas-box">
            <svg class="rice-grid-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
              <line x1="50" y1="0" x2="50" y2="100" stroke="var(--border-strong)" stroke-width="0.6" stroke-dasharray="3 3" />
              <line x1="0" y1="50" x2="100" y2="50" stroke="var(--border-strong)" stroke-width="0.6" stroke-dasharray="3 3" />
              <line x1="0" y1="0" x2="100" y2="100" stroke="var(--border)" stroke-width="0.5" stroke-dasharray="3 3" />
              <line x1="100" y1="0" x2="0" y2="100" stroke="var(--border)" stroke-width="0.5" stroke-dasharray="3 3" />
            </svg>
            <svg class="stroke-guide-svg" id="stroke-guide-svg" viewBox="0 0 1024 1024"></svg>
            <canvas class="draw-canvas" id="hanzi-draw-canvas"></canvas>
          </div>

          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:7px;margin-bottom:10px;">
            ${hasStrokes ? `
              <button class="btn btn-primary btn-sm" id="btn-play-strokes">▶ 획순 애니메이션</button>
              <button class="btn btn-secondary btn-sm" id="btn-step-stroke">다음 획 보기</button>
            ` : `
              <button class="btn btn-secondary btn-sm" style="grid-column:span 2;" disabled>인식 전용 (따라 쓰기 지원)</button>
            `}
            <button class="btn btn-secondary btn-sm" id="btn-toggle-guide">${ui.hanziShowGuide ? '가이드 숨기기' : '가이드 보이기'}</button>
            <button class="btn btn-secondary btn-sm" id="btn-clear-canvas">지우기</button>
          </div>

          ${relWords.length ? `
            <div style="border-top:1px solid var(--border);padding-top:10px;">
              <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin-bottom:6px;">이 한자가 쓰이는 HSK 1~3급 단어</div>
              <div style="display:flex;flex-direction:column;gap:6px;">
                ${relWords.slice(0, 5).map(rw => `
                  <div style="display:flex;align-items:center;justify-content:space-between;font-size:13px;padding:6px 8px;border-radius:8px;background:var(--bg-subtle);cursor:pointer;" data-open-word="${rw.id}">
                    <span><strong class="zh" style="font-size:15px;">${esc(rw.zh)}</strong> <span style="color:var(--accent);font-size:12px;">${esc(rw.py)}</span></span>
                    <span style="color:var(--text-secondary);max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(rw.ko)}</span>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <section>
          <div class="filter-bar">
            <input class="search-input" id="hanzi-search" type="search" placeholder="한자 또는 병음 검색 (예: 爱, ai)..." value="${esc(ui.hanziSearch)}" />
          </div>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:10px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
            <span>표시 중: <strong>${list.length}</strong>자</span>
            <span>빨간 점(●) = 2~3급 필수 쓰기 한자</span>
          </div>
          <div class="char-grid">
            ${list.map(c => `
              <button class="char-tile ${c.c === ui.hanziSelected ? 'selected' : ''} ${store.masteredChars[c.c] ? 'mastered' : ''}" data-select-char="${esc(c.c)}">
                ${c.wlv ? '<span class="char-write-dot" title="필수 쓰기 한자"></span>' : ''}
                <span class="char-tile-zh">${esc(c.c)}</span>
                <span class="char-tile-py">${esc((c.py || [])[0] || '')}</span>
              </button>
            `).join('')}
          </div>
        </section>
      </div>
    `;
  }

  function renderStrokeGuideSVG() {
    const svg = document.getElementById('stroke-guide-svg');
    if (!svg) return;
    const cur = DATA.chars.find(c => c.c === ui.hanziSelected);
    if (!cur) return;
    const data = DATA.strokes[cur.c];

    if (!ui.hanziShowGuide) {
      svg.innerHTML = '';
      return;
    }

    if (!data || !data.s) {
      // Ghost font character for recognition-only characters
      svg.innerHTML = `<text x="512" y="760" text-anchor="middle" font-size="760" fill="var(--text-muted)" opacity="0.16" font-family="var(--font-zh)">${esc(cur.c)}</text>`;
      return;
    }

    const strokes = data.s;
    const step = ui.hanziAnimStep; // -1 means show all lightly
    let paths = '';

    strokes.forEach((d, idx) => {
      let fill = 'var(--text-muted)';
      let opacity = '0.16';
      if (step >= 0) {
        if (idx < step) {
          fill = 'var(--text)';
          opacity = '0.32';
        } else if (idx === step) {
          fill = 'var(--accent)';
          opacity = '0.82';
        } else {
          fill = 'var(--text-muted)';
          opacity = '0.10';
        }
      }
      paths += `<path d="${d}" fill="${fill}" opacity="${opacity}" />`;
    });

    // Show start dot & number for active stroke
    let indicator = '';
    if (step >= 0 && data.m && data.m[step] && data.m[step].length) {
      const pt = data.m[step][0];
      indicator = `
        <circle cx="${pt[0]}" cy="${pt[1]}" r="34" fill="var(--accent)" />
        <text x="${pt[0]}" y="${pt[1] - 12}" transform="scale(1,-1) translate(0,${-2 * pt[1]})" text-anchor="middle" font-size="38" font-weight="700" fill="#fff">${step + 1}</text>
      `;
    }

    // MakeMeAHanzi coordinate transform: Y is inverted with baseline at 900
    svg.innerHTML = `<g transform="scale(1, -1) translate(0, -900)">${paths}${indicator}</g>`;

    const label = document.getElementById('stroke-step-label');
    if (label) {
      label.textContent = step >= 0 ? `${step + 1} / ${strokes.length}획` : `획순 지원 (${strokes.length}획)`;
    }
  }

  function playStrokeAnimation() {
    clearInterval(strokeAnimTimer);
    const data = DATA.strokes[ui.hanziSelected];
    if (!data || !data.s) return;
    ui.hanziShowGuide = true;
    ui.hanziAnimStep = 0;
    renderStrokeGuideSVG();

    strokeAnimTimer = setInterval(() => {
      ui.hanziAnimStep += 1;
      if (ui.hanziAnimStep >= data.s.length) {
        clearInterval(strokeAnimTimer);
        setTimeout(() => {
          ui.hanziAnimStep = -1;
          renderStrokeGuideSVG();
        }, 700);
      } else {
        renderStrokeGuideSVG();
      }
    }, 620);
  }

  function initDrawCanvas() {
    const canvas = document.getElementById('hanzi-draw-canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(260, Math.round(rect.width * dpr));
    canvas.height = Math.max(260, Math.round(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    let drawing = false;
    let lastPt = null;

    function getInkColor() {
      const style = getComputedStyle(document.documentElement);
      return (style.getPropertyValue('--text') || style.getPropertyValue('--foreground') || '#1D1B18').trim();
    }

    function getPt(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    canvas.onpointerdown = (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drawing = true;
      lastPt = getPt(e);
      ctx.strokeStyle = getInkColor();
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.arc(lastPt.x, lastPt.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = getInkColor();
      ctx.fill();
    };

    canvas.onpointermove = (e) => {
      if (!drawing) return;
      e.preventDefault();
      const pt = getPt(e);
      ctx.strokeStyle = getInkColor();
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      lastPt = pt;
    };

    const stop = () => { drawing = false; lastPt = null; };
    canvas.onpointerup = stop;
    canvas.onpointercancel = stop;
  }

  // ==================== 4. GRAMMAR & DIALOGUES ====================
  function renderGrammar() {
    return `
      <div class="page-header">
        <div>
          <h2 class="page-title">핵심 문법 & 실전 회화</h2>
          <p class="page-sub">HSK 3.0 초급 필수 문법 45개와 일상·학교·직장 실전 회화 12편을 소리와 함께 익힙니다.</p>
        </div>
        <div class="subtabs" style="margin-bottom:0;">
          <button class="subtab ${ui.grammarSub === 'grammar' ? 'active' : ''}" data-gsub="grammar">핵심 문법 (${DATA.grammar.filter(g => ui.level === 0 || g.lv === ui.level).length})</button>
          <button class="subtab ${ui.grammarSub === 'dialogue' ? 'active' : ''}" data-gsub="dialogue">실전 회화 (${DATA.dialogues.filter(d => ui.level === 0 || d.lv === ui.level).length}편)</button>
        </div>
      </div>

      ${ui.grammarSub === 'grammar' ? renderGrammarList() : renderDialogues()}
    `;
  }

  function renderGrammarList() {
    const q = ui.grammarSearch.trim().toLowerCase();
    const list = DATA.grammar.filter(g => {
      if (ui.level !== 0 && g.lv !== ui.level) return false;
      if (q) {
        const hit = g.title.toLowerCase().includes(q) || g.pattern.toLowerCase().includes(q) || g.explain.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return `
      <div class="filter-bar">
        <input class="search-input" id="grammar-search" type="search" placeholder="문법 검색 (예: 把, 了, 비교문, 보어)..." value="${esc(ui.grammarSearch)}" />
      </div>

      <div class="grammar-list">
        ${list.map(g => {
          const done = !!store.doneGrammar[g.id];
          return `
            <article class="grammar-card ${done ? 'done' : ''}">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
                <div>
                  <div style="display:flex;gap:6px;align-items:center;margin-bottom:5px;">
                    <span class="tag tag-lv${g.lv}">HSK ${g.lv}급</span>
                    <span class="tag tag-muted">${esc(g.cat)}</span>
                  </div>
                  <h3 style="margin:0;font-size:17px;font-weight:800;">${esc(g.title)}</h3>
                  <div class="grammar-pattern">${esc(g.pattern)}</div>
                </div>
                <button class="btn btn-sm ${done ? 'btn-jade' : 'btn-secondary'}" data-toggle-grammar="${g.id}">
                  ${done ? '✓ 완료' : '학습 체크'}
                </button>
              </div>
              <p style="margin:12px 0 0;font-size:14.5px;color:var(--text);">${esc(g.explain)}</p>
              ${g.tip ? `<div class="grammar-tip"><strong>시험·실수 팁:</strong> ${esc(g.tip)}</div>` : ''}
              <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
                ${(g.examples || []).map(ex => `
                  <div class="fc-example">
                    <div class="fc-example-zh">
                      <span>${esc(ex.zh)}</span>
                      <button class="speak-mini" data-speak="${esc(ex.zh)}">${ICONS.speaker} 재생</button>
                    </div>
                    <div class="fc-example-py">${esc(ex.py)}</div>
                    <div class="fc-example-ko">${esc(ex.ko)}</div>
                  </div>
                `).join('')}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderDialogues() {
    const list = DATA.dialogues.filter(d => ui.level === 0 || d.lv === ui.level);
    if (!list.some(d => d.id === ui.activeDialogueId) && list.length) {
      ui.activeDialogueId = list[0].id;
    }
    const cur = list.find(d => d.id === ui.activeDialogueId) || list[0];
    if (!cur) return '<div class="card">회화 데이터가 없습니다.</div>';

    return `
      <div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:8px;margin-bottom:14px;">
        ${list.map(d => `
          <button class="btn btn-sm ${d.id === cur.id ? 'btn-primary' : 'btn-secondary'}" style="white-space:nowrap;" data-select-dialogue="${d.id}">
            ${d.lv}급 · ${esc(d.topic)}
          </button>
        `).join('')}
      </div>

      <section class="card">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:10px;padding-bottom:14px;border-bottom:1px solid var(--border);margin-bottom:12px;">
          <div>
            <span class="tag tag-lv${cur.lv}" style="margin-bottom:6px;">HSK ${cur.lv}급 회화</span>
            <h3 style="margin:0;font-size:19px;font-weight:800;">${esc(cur.topic)}</h3>
            <p style="margin:4px 0 0;font-size:13.5px;color:var(--text-secondary);">${esc(cur.summary)}</p>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" id="btn-play-dialogue">▶ 전체 연속 재생</button>
            <button class="btn btn-secondary btn-sm" id="btn-toggle-dpy">${ui.dialogueHidePinyin ? '병음 보이기' : '병음 가리기'}</button>
            <button class="btn btn-secondary btn-sm" id="btn-toggle-dko">${ui.dialogueHideKo ? '해석 보이기' : '해석 가리기'}</button>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:4px;">
          ${cur.lines.map((ln, idx) => `
            <div class="dialogue-line ${ui.speakingLineIdx === idx ? 'speaking' : ''}" data-speak-line="${idx}">
              <div class="speaker-badge speaker-${ln.sp === 'A' ? 'A' : 'B'}">${esc(ln.sp)}</div>
              <div style="flex:1;min-width:0;">
                <div class="zh" style="font-size:17px;font-weight:600;">${esc(ln.zh)}</div>
                ${!ui.dialogueHidePinyin ? `<div style="font-size:12.5px;color:var(--accent);margin-top:2px;">${esc(ln.py)}</div>` : ''}
                ${!ui.dialogueHideKo ? `<div style="font-size:13.5px;color:var(--text-secondary);margin-top:3px;">${esc(ln.ko)}</div>` : ''}
              </div>
              <button class="speak-mini" data-speak="${esc(ln.zh)}" title="남·여 문장 재생">${ICONS.speaker} 재생</button>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  // ==================== 5. QUIZ & EXAM ====================
  function renderQuiz() {
    if (!ui.quizQuestions.length && !ui.quizDone) {
      startQuiz(ui.quizType, ui.quizScope);
    }

    const header = `
      <div class="page-header">
        <div>
          <h2 class="page-title">실전 퀴즈 & HSK 모의훈련</h2>
          <p class="page-sub">뜻·듣기·독해 빈칸·쓰기 어순 배열 4가지 실전 유형으로 점검합니다.</p>
        </div>
        <div class="subtabs" style="margin-bottom:0;">
          <button class="subtab ${ui.quizType === 'meaning' ? 'active' : ''}" data-qtype="meaning">뜻·병음</button>
          <button class="subtab ${ui.quizType === 'listen' ? 'active' : ''}" data-qtype="listen">듣기</button>
          <button class="subtab ${ui.quizType === 'cloze' ? 'active' : ''}" data-qtype="cloze">독해 빈칸</button>
          <button class="subtab ${ui.quizType === 'reorder' ? 'active' : ''}" data-qtype="reorder">쓰기 어순</button>
        </div>
      </div>
    `;

    if (ui.quizDone) {
      const total = ui.quizQuestions.length || 1;
      const pct = Math.round((ui.quizScore / total) * 100);
      return `
        ${header}
        <div class="quiz-box card" style="text-align:center;padding:38px 24px;">
          <div style="font-size:44px;margin-bottom:8px;">${pct >= 80 ? '🏆' : pct >= 50 ? '👍' : '💪'}</div>
          <h3 style="margin:0 0 6px;font-size:22px;font-weight:800;">퀴즈 완료! ${ui.quizScore} / ${total} (${pct}%)</h3>
          <p style="margin:0 0 20px;color:var(--text-secondary);font-size:14px;">
            틀린 단어는 자동으로 오답 목록에 저장되었습니다.
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button class="btn btn-primary" id="btn-quiz-restart">새 10문제 다시 풀기</button>
            ${store.wrongWords.length >= 4 && ui.quizType !== 'reorder' ? `<button class="btn btn-secondary" id="btn-quiz-wrong">오답 집중 퀴즈 (${store.wrongWords.length})</button>` : ''}
          </div>
        </div>
      `;
    }

    const q = ui.quizQuestions[ui.quizIdx];
    if (!q) return `${header}<div class="card">문제를 생성할 수 없습니다.</div>`;

    if (ui.quizType === 'reorder') {
      return `${header}${renderReorderQuestion(q)}`;
    }

    const w = q.word;
    let promptHtml = '';
    if (ui.quizType === 'meaning') {
      promptHtml = q.reverse
        ? `<div style="font-size:13px;color:var(--text-muted);margin-bottom:6px;">알맞은 중국어 단어를 고르세요</div>
           <div style="font-size:24px;font-weight:800;">${esc(w.ko)}</div>`
        : `<div style="font-size:13px;color:var(--text-muted);margin-bottom:6px;">알맞은 한국어 뜻을 고르세요</div>
           <div class="zh" style="font-size:44px;font-weight:700;">${esc(w.zh)}</div>
           <div style="margin-top:10px;"><button class="play-btn" data-speak="${esc(w.zh)}">${ICONS.speaker} 남·여 발음 재생</button></div>`;
    } else if (ui.quizType === 'listen') {
      promptHtml = `
        <div style="font-size:13px;color:var(--text-muted);margin-bottom:10px;">남·여 원어민 음성을 듣고 알맞은 단어를 고르세요 (HSK 듣기 훈련)</div>
        <button class="play-btn play-btn-lg" data-speak="${esc(w.zh)}">
          ${ICONS.speaker} 남·여 발음 재생
        </button>
        ${ui.quizAnswered ? `<div class="zh" style="font-size:28px;font-weight:700;margin-top:12px;">${esc(w.zh)} <span style="font-size:16px;color:var(--accent);">${esc(w.py)}</span></div>` : ''}
      `;
    } else if (ui.quizType === 'cloze') {
      promptHtml = `
        <div style="font-size:13px;color:var(--text-muted);margin-bottom:8px;">빈칸에 들어갈 알맞은 단어를 고르세요 (HSK 독해 유형)</div>
        <div class="zh" style="font-size:23px;font-weight:700;line-height:1.5;">${esc(w.cloze)}</div>
        <div style="font-size:14px;color:var(--text-secondary);margin-top:6px;">${esc(w.ex_ko)}</div>
      `;
    }

    return `
      ${header}
      <div class="quiz-box">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:13px;color:var(--text-secondary);">
          <span>문제 <strong>${ui.quizIdx + 1}</strong> / ${ui.quizQuestions.length} · <span class="tag tag-lv${w.lv}">${w.lv}급</span></span>
          <span>정답 <strong>${ui.quizScore}</strong></span>
        </div>
        <div class="progress-track" style="margin-bottom:16px;">
          <div class="progress-fill" style="width:${((ui.quizIdx + 1) / ui.quizQuestions.length) * 100}%"></div>
        </div>

        <div class="card" style="text-align:center;padding:28px 20px;margin-bottom:14px;">
          ${promptHtml}
        </div>

        <div style="display:flex;flex-direction:column;gap:9px;">
          ${q.options.map((opt, idx) => {
            let cls = 'quiz-option';
            if (ui.quizAnswered) {
              if (opt.id === w.id) cls += ' correct';
              else if (opt.id === ui.quizAnswered.chosen) cls += ' wrong';
            }
            let label = '';
            if (ui.quizType === 'meaning') {
              label = q.reverse
                ? `<span class="zh" style="font-size:21px;">${esc(opt.zh)}</span> <span style="font-size:13px;color:var(--text-muted);">${ui.quizAnswered ? esc(opt.py) : ''}</span>`
                : `${esc(opt.ko)}`;
            } else if (ui.quizType === 'listen') {
              label = `<span class="zh" style="font-size:20px;">${esc(opt.zh)}</span> <span style="color:var(--text-secondary);font-weight:500;">${esc(opt.ko)}</span>`;
            } else {
              label = `<span class="zh" style="font-size:20px;">${esc(opt.zh)}</span> <span style="font-size:13px;color:var(--accent);">${esc(opt.py)}</span> ${ui.quizAnswered ? `<span style="color:var(--text-secondary);font-size:13px;">— ${esc(opt.ko)}</span>` : ''}`;
            }
            return `
              <button class="${cls}" data-quiz-opt="${opt.id}" ${ui.quizAnswered ? 'disabled' : ''}>
                <span class="tag tag-muted">${String.fromCharCode(65 + idx)}</span>
                <span>${label}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${ui.quizAnswered ? `
          <div class="card" style="margin-top:14px;background:var(--bg-subtle);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
              <strong>${ui.quizAnswered.correct ? '✅ 정답입니다!' : `❌ 오답 — 정답: ${esc(w.zh)} (${esc(w.py)})`}</strong>
              <button class="speak-mini" data-speak="${esc(w.ex || w.zh)}">${ICONS.speaker} 재생</button>
            </div>
            <div class="zh" style="font-size:15px;">${esc(w.ex)}</div>
            <div style="font-size:13px;color:var(--text-secondary);margin-top:2px;">${esc(w.ex_ko)}</div>
            ${w.ex2 ? `
              <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <div>
                  <div class="zh" style="font-size:15px;"><span class="tag tag-lv${w.lv}" style="font-size:10px;padding:1px 5px;margin-right:5px;vertical-align:middle;">예문 2</span>${esc(w.ex2)}</div>
                  <div style="font-size:13px;color:var(--text-secondary);margin-top:2px;">${esc(w.ex2_ko)}</div>
                </div>
                <button class="speak-mini" data-speak="${esc(w.ex2)}">${ICONS.speaker} 재생</button>
              </div>
            ` : ''}
            <button class="btn btn-primary" style="width:100%;margin-top:12px;" id="btn-quiz-next">
              ${ui.quizIdx + 1 < ui.quizQuestions.length ? '다음 문제 →' : '결과 보기'}
            </button>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderReorderQuestion(r) {
    const usedSet = new Set(ui.reorderSelected.map(s => s.i));
    const currentStr = ui.reorderSelected.map(s => s.t).join('');

    return `
      <div class="quiz-box">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:13px;color:var(--text-secondary);">
          <span>어순 배열 <strong>${ui.quizIdx + 1}</strong> / ${ui.quizQuestions.length} · <span class="tag tag-lv${r.lv}">${r.lv}급 쓰기</span></span>
          <span>정답 <strong>${ui.quizScore}</strong></span>
        </div>
        <div class="progress-track" style="margin-bottom:16px;">
          <div class="progress-fill" style="width:${((ui.quizIdx + 1) / ui.quizQuestions.length) * 100}%"></div>
        </div>

        <div class="card" style="margin-bottom:14px;">
          <div style="font-size:13px;color:var(--text-muted);margin-bottom:4px;">아래 한국어 뜻에 맞게 단어를 순서대로 배열하세요</div>
          <div style="font-size:18px;font-weight:800;margin-bottom:12px;">${esc(r.ko)}</div>

          <div class="token-answer" style="margin-bottom:12px;">
            ${ui.reorderSelected.length ? ui.reorderSelected.map((s, idx) => `
              <button class="token-chip" data-reorder-remove="${idx}">${esc(s.t)}</button>
            `).join('') : '<span style="font-size:13px;color:var(--text-muted);">아래 단어를 눌러 문장을 완성하세요</span>'}
          </div>

          <div class="token-bank">
            ${r.shuffledTokens.map(tok => `
              <button class="token-chip ${usedSet.has(tok.i) ? 'used' : ''}" data-reorder-add="${tok.i}">${esc(tok.t)}</button>
            `).join('')}
          </div>

          ${ui.reorderShowHint ? `<div class="grammar-tip" style="margin-top:12px;"><strong>어순 힌트:</strong> ${esc(r.hint)}</div>` : ''}

          <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;">
            ${!ui.quizAnswered ? `
              <button class="btn btn-primary" style="flex:1;" id="btn-check-reorder" ${ui.reorderSelected.length < r.tokens.length ? 'disabled style="opacity:0.5;flex:1;"' : ''}>정답 확인</button>
              <button class="btn btn-secondary btn-sm" id="btn-reorder-clear">초기화</button>
              <button class="btn btn-secondary btn-sm" id="btn-reorder-hint">힌트</button>
            ` : ''}
          </div>
        </div>

        ${ui.quizAnswered ? `
          <div class="card" style="background:var(--bg-subtle);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong>${ui.quizAnswered.correct ? '✅ 완벽한 중국어 어순입니다!' : '❌ 어순을 다시 확인해 보세요'}</strong>
              <button class="speak-mini" data-speak="${esc(r.answer)}">${ICONS.speaker} 재생</button>
            </div>
            <div class="zh" style="font-size:19px;font-weight:700;">${esc(r.answer)}</div>
            <div style="font-size:13px;color:var(--accent);margin-top:2px;">${esc(r.py)}</div>
            <div style="font-size:12.5px;color:var(--text-secondary);margin-top:6px;">문법 포인트: ${esc(r.hint)}</div>
            <button class="btn btn-primary" style="width:100%;margin-top:12px;" id="btn-quiz-next">
              ${ui.quizIdx + 1 < ui.quizQuestions.length ? '다음 문제 →' : '결과 보기'}
            </button>
          </div>
        ` : ''}
      </div>
    `;
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    // Navigation
    document.querySelectorAll('[data-nav]').forEach(el => {
      el.onclick = () => {
        clearInterval(strokeAnimTimer);
        stopAudio();
        ui.tab = el.getAttribute('data-nav');
        if (ui.tab === 'vocab' && ui.vocabSub === 'srs' && !ui.srsQueue.length) {
          buildSRSQueue('due');
        }
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      };
    });

    // Level pills
    document.querySelectorAll('[data-level]').forEach(el => {
      el.onclick = () => {
        ui.level = Number(el.getAttribute('data-level'));
        ui.vocabLimit = 60;
        if (ui.tab === 'vocab' && ui.vocabSub === 'srs') buildSRSQueue(ui.srsMode, ui.srsUnit);
        if (ui.tab === 'quiz') startQuiz(ui.quizType, ui.quizScope);
        render();
      };
    });

    // Theme & TTS speed toggles
    ['btn-theme-side', 'btn-theme-top'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => {
        const cur = document.documentElement.getAttribute('data-theme');
        const next = cur === 'dark' ? 'light' : 'dark';
        store.settings.theme = next;
        saveStore();
        document.documentElement.setAttribute('data-theme', next);
        render();
      };
    });

    ['btn-rate-side', 'btn-rate-top'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => {
        const rates = [0.75, 1.0, 1.15];
        const idx = rates.indexOf(store.settings.ttsRate);
        store.settings.ttsRate = rates[(idx + 1) % rates.length];
        saveStore();
        showToast(`원어민 재생 속도: ${store.settings.ttsRate}x`);
        render();
      };
    });

    // Speak buttons
    document.querySelectorAll('[data-speak]').forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        speakZh(el.getAttribute('data-speak'), null, el);
      };
    });

    // Bookmarks
    document.querySelectorAll('[data-bookmark]').forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const id = el.getAttribute('data-bookmark');
        if (store.bookmarks[id]) delete store.bookmarks[id];
        else store.bookmarks[id] = true;
        saveStore();
        render();
      };
    });

    // Home quick actions
    const homeSrs = document.getElementById('home-start-srs');
    if (homeSrs) homeSrs.onclick = () => {
      ui.tab = 'vocab';
      ui.vocabSub = 'srs';
      if (homeSrs.getAttribute('data-has-due') === '1') {
        buildSRSQueue('due');
      } else {
        buildSRSQueue('unit', Number(homeSrs.getAttribute('data-next-unit')) || 1);
      }
      render();
    };
    const homeQuiz = document.getElementById('home-start-quiz');
    if (homeQuiz) homeQuiz.onclick = () => {
      ui.tab = 'quiz';
      startQuiz('meaning', 'level');
      render();
    };
    const homeHanzi = document.getElementById('home-start-hanzi');
    if (homeHanzi) homeHanzi.onclick = () => {
      ui.tab = 'hanzi';
      render();
    };

    // Start unit buttons
    document.querySelectorAll('[data-start-unit]').forEach(el => {
      el.onclick = () => {
        const u = Number(el.getAttribute('data-start-unit'));
        ui.modalWordId = null;
        ui.tab = 'vocab';
        ui.vocabSub = 'srs';
        buildSRSQueue('unit', u);
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      };
    });

    // Export / Import / Goal
    const btnExport = document.getElementById('btn-export');
    if (btnExport) btnExport.onclick = () => {
      const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `hsk3-master-backup-${todayStr()}.json`;
      a.click();
      showToast('학습 데이터 백업 파일이 저장되었습니다.');
    };

    const inputImport = document.getElementById('input-import');
    if (inputImport) inputImport.onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (parsed && typeof parsed === 'object' && parsed.srs) {
            store = { ...store, ...parsed };
            saveStore();
            showToast('학습 기록을 성공적으로 불러왔습니다!');
            render();
          } else {
            showToast('올바른 백업 파일이 아닙니다.');
          }
        } catch {
          showToast('JSON 파일을 읽는 데 실패했습니다.');
        }
      };
      reader.readAsText(file);
    };

    const btnGoal = document.getElementById('btn-goal');
    if (btnGoal) btnGoal.onclick = () => {
      const goals = [10, 20, 30, 50];
      const idx = goals.indexOf(store.daily.goal);
      store.daily.goal = goals[(idx + 1) % goals.length];
      saveStore();
      showToast(`일일 학습 목표가 ${store.daily.goal}개로 변경되었습니다.`);
      render();
    };

    // Vocab subtabs
    document.querySelectorAll('[data-vsub]').forEach(el => {
      el.onclick = () => {
        ui.vocabSub = el.getAttribute('data-vsub');
        render();
      };
    });

    // SRS Controls
    document.querySelectorAll('[data-srs-mode]').forEach(el => {
      el.onclick = () => {
        buildSRSQueue(el.getAttribute('data-srs-mode'));
        render();
      };
    });

    const unitSel = document.getElementById('srs-unit-select');
    if (unitSel) unitSel.onchange = () => {
      buildSRSQueue('unit', Number(unitSel.value));
      render();
    };

    const chkPy = document.getElementById('chk-py-front');
    if (chkPy) chkPy.onchange = () => {
      store.settings.showPinyinFront = chkPy.checked;
      saveStore();
      render();
    };

    const chkAuto = document.getElementById('chk-auto-speak');
    if (chkAuto) chkAuto.onchange = () => {
      store.settings.autoSpeak = chkAuto.checked;
      saveStore();
    };

    const fcEl = document.getElementById('flashcard-el');
    if (fcEl) fcEl.onclick = () => {
      if (!ui.srsFlipped) {
        ui.srsFlipped = true;
        render();
      }
    };

    const flipBtn = document.getElementById('btn-flip-card');
    if (flipBtn) flipBtn.onclick = () => {
      ui.srsFlipped = true;
      render();
    };

    document.querySelectorAll('[data-rate]').forEach(el => {
      el.onclick = () => {
        const q = Number(el.getAttribute('data-rate'));
        const w = ui.srsQueue[ui.srsIndex];
        if (!w) return;
        rateWordSRS(w.id, q);
        if (q === 1) {
          // Re-insert into queue shortly
          ui.srsQueue.push(w);
        }
        ui.srsIndex += 1;
        ui.srsFlipped = false;
        render();
        const nextW = ui.srsQueue[ui.srsIndex];
        if (nextW && store.settings.autoSpeak) speakZh(nextW.zh);
      };
    });

    const btnNextUnit = document.getElementById('btn-srs-next-unit');
    if (btnNextUnit) btnNextUnit.onclick = () => {
      const next = ui.srsMode === 'unit' ? Math.min(50, ui.srsUnit + 1) : 1;
      buildSRSQueue('unit', next);
      render();
    };

    // Word List Search & Filters
    const vSearch = document.getElementById('vocab-search');
    if (vSearch) vSearch.oninput = () => {
      ui.vocabSearch = vSearch.value;
      ui.vocabLimit = 60;
      const pos = vSearch.selectionStart;
      render();
      const el = document.getElementById('vocab-search');
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    };

    const vTopic = document.getElementById('vocab-topic');
    if (vTopic) vTopic.onchange = () => { ui.vocabTopic = vTopic.value; ui.vocabLimit = 60; render(); };

    const vStatus = document.getElementById('vocab-status');
    if (vStatus) vStatus.onchange = () => { ui.vocabStatus = vStatus.value; ui.vocabLimit = 60; render(); };

    const loadMore = document.getElementById('btn-load-more');
    if (loadMore) loadMore.onclick = () => { ui.vocabLimit += 80; render(); };

    // Open Word Modal
    document.querySelectorAll('[data-open-word]').forEach(el => {
      el.onclick = () => {
        ui.modalWordId = el.getAttribute('data-open-word');
        render();
      };
    });

    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop) backdrop.onclick = () => { ui.modalWordId = null; render(); };
    const closeModal = document.getElementById('btn-close-modal');
    if (closeModal) closeModal.onclick = () => { ui.modalWordId = null; render(); };

    // Jump to Hanzi Studio from word
    document.querySelectorAll('[data-jump-hanzi]').forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const ch = el.getAttribute('data-jump-hanzi');
        ui.modalWordId = null;
        ui.tab = 'hanzi';
        const entry = DATA.chars.find(c => c.c === ch);
        if (entry) {
          ui.hanziFilter = (entry.wlv === 2 || entry.wlv === 3) ? 'write' : 'all';
          ui.hanziSelected = ch;
          ui.hanziAnimStep = -1;
        }
        render();
      };
    });

    // Hanzi Studio Controls
    document.querySelectorAll('[data-hfilter]').forEach(el => {
      el.onclick = () => {
        clearInterval(strokeAnimTimer);
        ui.hanziFilter = el.getAttribute('data-hfilter');
        ui.hanziAnimStep = -1;
        render();
      };
    });

    const hSearch = document.getElementById('hanzi-search');
    if (hSearch) hSearch.oninput = () => {
      ui.hanziSearch = hSearch.value;
      const pos = hSearch.selectionStart;
      render();
      const el = document.getElementById('hanzi-search');
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    };

    document.querySelectorAll('[data-select-char]').forEach(el => {
      el.onclick = () => {
        clearInterval(strokeAnimTimer);
        ui.hanziSelected = el.getAttribute('data-select-char');
        ui.hanziAnimStep = -1;
        render();
        if (window.innerWidth <= 900) window.scrollTo({ top: 0, behavior: 'smooth' });
      };
    });

    const btnPlayStrokes = document.getElementById('btn-play-strokes');
    if (btnPlayStrokes) btnPlayStrokes.onclick = playStrokeAnimation;

    const btnStepStroke = document.getElementById('btn-step-stroke');
    if (btnStepStroke) btnStepStroke.onclick = () => {
      clearInterval(strokeAnimTimer);
      const data = DATA.strokes[ui.hanziSelected];
      if (!data || !data.s) return;
      ui.hanziShowGuide = true;
      ui.hanziAnimStep = (ui.hanziAnimStep + 1) % data.s.length;
      renderStrokeGuideSVG();
    };

    const btnToggleGuide = document.getElementById('btn-toggle-guide');
    if (btnToggleGuide) btnToggleGuide.onclick = () => {
      clearInterval(strokeAnimTimer);
      ui.hanziShowGuide = !ui.hanziShowGuide;
      renderStrokeGuideSVG();
      btnToggleGuide.textContent = ui.hanziShowGuide ? '가이드 숨기기' : '가이드 보이기';
    };

    const btnClearCanvas = document.getElementById('btn-clear-canvas');
    if (btnClearCanvas) btnClearCanvas.onclick = () => {
      const c = document.getElementById('hanzi-draw-canvas');
      if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
    };

    const btnMasterChar = document.getElementById('btn-toggle-char-master');
    if (btnMasterChar) btnMasterChar.onclick = () => {
      if (store.masteredChars[ui.hanziSelected]) delete store.masteredChars[ui.hanziSelected];
      else { store.masteredChars[ui.hanziSelected] = true; recordDailyActivity(1); }
      saveStore();
      render();
    };

    // Grammar & Dialogues Controls
    document.querySelectorAll('[data-gsub]').forEach(el => {
      el.onclick = () => { ui.grammarSub = el.getAttribute('data-gsub'); render(); };
    });

    const gSearch = document.getElementById('grammar-search');
    if (gSearch) gSearch.oninput = () => {
      ui.grammarSearch = gSearch.value;
      const pos = gSearch.selectionStart;
      render();
      const el = document.getElementById('grammar-search');
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    };

    document.querySelectorAll('[data-toggle-grammar]').forEach(el => {
      el.onclick = () => {
        const id = el.getAttribute('data-toggle-grammar');
        if (store.doneGrammar[id]) delete store.doneGrammar[id];
        else { store.doneGrammar[id] = true; recordDailyActivity(1); }
        saveStore();
        render();
      };
    });

    document.querySelectorAll('[data-select-dialogue]').forEach(el => {
      el.onclick = () => {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        ui.activeDialogueId = el.getAttribute('data-select-dialogue');
        ui.speakingLineIdx = -1;
        render();
      };
    });

    const btnDpy = document.getElementById('btn-toggle-dpy');
    if (btnDpy) btnDpy.onclick = () => { ui.dialogueHidePinyin = !ui.dialogueHidePinyin; render(); };

    const btnDko = document.getElementById('btn-toggle-dko');
    if (btnDko) btnDko.onclick = () => { ui.dialogueHideKo = !ui.dialogueHideKo; render(); };

    const btnPlayDial = document.getElementById('btn-play-dialogue');
    if (btnPlayDial) btnPlayDial.onclick = () => {
      const cur = DATA.dialogues.find(d => d.id === ui.activeDialogueId);
      if (!cur) return;
      let idx = 0;
      const playNext = () => {
        if (ui.tab !== 'grammar' || ui.grammarSub !== 'dialogue' || idx >= cur.lines.length) {
          ui.speakingLineIdx = -1;
          render();
          return;
        }
        ui.speakingLineIdx = idx;
        render();
        speakZh(cur.lines[idx].zh, () => {
          idx += 1;
          setTimeout(playNext, 350);
        });
      };
      playNext();
    };

    document.querySelectorAll('[data-speak-line]').forEach(el => {
      el.onclick = () => {
        const idx = Number(el.getAttribute('data-speak-line'));
        const cur = DATA.dialogues.find(d => d.id === ui.activeDialogueId);
        if (cur && cur.lines[idx]) speakZh(cur.lines[idx].zh);
      };
    });

    // Quiz Controls
    document.querySelectorAll('[data-qtype]').forEach(el => {
      el.onclick = () => {
        startQuiz(el.getAttribute('data-qtype'), 'level');
        render();
        if (ui.quizType === 'listen' && ui.quizQuestions[0]) {
          setTimeout(() => speakZh(ui.quizQuestions[0].word.zh), 200);
        }
      };
    });

    document.querySelectorAll('[data-quiz-opt]').forEach(el => {
      el.onclick = () => {
        if (ui.quizAnswered) return;
        const chosen = el.getAttribute('data-quiz-opt');
        const q = ui.quizQuestions[ui.quizIdx];
        const correct = chosen === q.word.id;
        ui.quizAnswered = { chosen, correct };
        if (correct) {
          ui.quizScore += 1;
          store.wrongWords = store.wrongWords.filter(id => id !== q.word.id);
        } else if (!store.wrongWords.includes(q.word.id)) {
          store.wrongWords.unshift(q.word.id);
        }
        recordDailyActivity(1);
        saveStore();
        render();
      };
    });

    // Reorder quiz controls
    document.querySelectorAll('[data-reorder-add]').forEach(el => {
      el.onclick = () => {
        if (ui.quizAnswered) return;
        const i = Number(el.getAttribute('data-reorder-add'));
        const r = ui.quizQuestions[ui.quizIdx];
        const tok = r.shuffledTokens.find(x => x.i === i);
        if (tok) { ui.reorderSelected.push(tok); render(); }
      };
    });

    document.querySelectorAll('[data-reorder-remove]').forEach(el => {
      el.onclick = () => {
        if (ui.quizAnswered) return;
        const idx = Number(el.getAttribute('data-reorder-remove'));
        ui.reorderSelected.splice(idx, 1);
        render();
      };
    });

    const btnReorderClear = document.getElementById('btn-reorder-clear');
    if (btnReorderClear) btnReorderClear.onclick = () => { ui.reorderSelected = []; render(); };

    const btnReorderHint = document.getElementById('btn-reorder-hint');
    if (btnReorderHint) btnReorderHint.onclick = () => { ui.reorderShowHint = !ui.reorderShowHint; render(); };

    const btnCheckReorder = document.getElementById('btn-check-reorder');
    if (btnCheckReorder) btnCheckReorder.onclick = () => {
      const r = ui.quizQuestions[ui.quizIdx];
      const userAns = ui.reorderSelected.map(s => s.t).join('');
      const cleanExpected = r.answer.replace(/[。？！.,?!\s]/g, '');
      const cleanUser = userAns.replace(/[。？！.,?!\s]/g, '');
      const correct = cleanUser === cleanExpected;
      ui.quizAnswered = { chosen: userAns, correct };
      if (correct) {
        ui.quizScore += 1;
        store.doneReorder[r.id] = true;
      }
      recordDailyActivity(1);
      saveStore();
      render();
      speakZh(r.answer);
    };

    const btnQuizNext = document.getElementById('btn-quiz-next');
    if (btnQuizNext) btnQuizNext.onclick = () => {
      ui.quizIdx += 1;
      ui.quizAnswered = null;
      ui.reorderSelected = [];
      ui.reorderShowHint = false;
      if (ui.quizIdx >= ui.quizQuestions.length) {
        ui.quizDone = true;
      }
      render();
      if (!ui.quizDone && ui.quizType === 'listen' && ui.quizQuestions[ui.quizIdx]) {
        setTimeout(() => speakZh(ui.quizQuestions[ui.quizIdx].word.zh), 200);
      }
    };

    const btnRestart = document.getElementById('btn-quiz-restart');
    if (btnRestart) btnRestart.onclick = () => { startQuiz(ui.quizType, 'level'); render(); };

    const btnWrongQuiz = document.getElementById('btn-quiz-wrong');
    if (btnWrongQuiz) btnWrongQuiz.onclick = () => { startQuiz(ui.quizType, 'wrong'); render(); };
  }

  // PC Keyboard Shortcuts for SRS & Quiz
  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (ui.modalWordId && e.key === 'Escape') {
      ui.modalWordId = null;
      render();
      return;
    }
    if (ui.tab === 'vocab' && ui.vocabSub === 'srs' && ui.srsQueue[ui.srsIndex]) {
      const w = ui.srsQueue[ui.srsIndex];
      if (e.code === 'Space') {
        e.preventDefault();
        if (!ui.srsFlipped) { ui.srsFlipped = true; render(); }
      } else if (ui.srsFlipped && ['1', '2', '3', '4'].includes(e.key)) {
        const btn = document.querySelector(`[data-rate="${e.key}"]`);
        if (btn) btn.click();
      } else if (e.key.toLowerCase() === 'r') {
        speakZh(w.zh);
      } else if (e.key.toLowerCase() === 'b') {
        if (store.bookmarks[w.id]) delete store.bookmarks[w.id];
        else store.bookmarks[w.id] = true;
        saveStore();
        render();
      }
    }
  });

  // Live host themechange support for artifact preview
  window.addEventListener('themechange', () => {
    if (ui.tab === 'hanzi') renderStrokeGuideSVG();
  });

  // Initial render
  render();
})();
