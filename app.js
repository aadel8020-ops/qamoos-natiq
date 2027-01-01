(() => {
  'use strict';

  // ==================== CATEGORIES & LABELS ====================
  const CATEGORIES = [
    { id: 'all', label: 'الكل' },
    { id: 'daily', label: 'الحياة اليومية' },
    { id: 'verbs', label: 'أفعال شائعة' },
    { id: 'tech', label: 'التقنية والبرمجة' },
    { id: 'work', label: 'العمل والأعمال' },
    { id: 'edu', label: 'التعليم والعلم' },
    { id: 'travel', label: 'السفر والأماكن' },
    { id: 'food', label: 'الطعام والمنزل' },
    { id: 'health', label: 'الصحة والجسم' },
    { id: 'nature', label: 'الطبيعة والطقس' },
    { id: 'feelings', label: 'المشاعر والصفات' },
    { id: 'society', label: 'المجتمع والقانون' },
    { id: 'phrases', label: 'تعبيرات شائعة' }
  ];
  const CAT_LABELS = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]));
  const POS_LABELS = {
    n: { ar: 'اسم', en: 'noun' },
    v: { ar: 'فعل', en: 'verb' },
    adj: { ar: 'صفة', en: 'adjective' },
    adv: { ar: 'ظرف / حال', en: 'adverb' },
    prep: { ar: 'حرف جر', en: 'preposition' },
    conj: { ar: 'أداة ربط', en: 'conjunction' },
    pron: { ar: 'ضمير', en: 'pronoun' },
    phr: { ar: 'تعبير / جملة', en: 'phrase' }
  };

  const PAGE_SIZE = 60;
  const DAY_MS = 24 * 60 * 60 * 1000;

  // ==================== TEXT & FUZZY HELPERS ====================
  function stripTashkeel(t) { return (t || '').replace(/[\u064B-\u065F\u0670]/g, ''); }
  function normalizeAr(t) {
    return stripTashkeel(t || '')
      .toLowerCase()
      .replace(/[إأآا]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function isArabicText(t) { return /[\u0600-\u06FF]/.test(t || ''); }
  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function formatAr(t) { return state.settings.showTashkeel ? t : stripTashkeel(t); }
  function loadJSON(k, fb) { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch { return fb; } }
  function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

  // Fast Damerau-Levenshtein distance for spelling suggestions & pronunciation scoring
  function editDistance(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = val;
      }
    }
    return dp[m][n];
  }

  function similarityPct(target, spoken) {
    const a = target.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    const b = spoken.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (!a || !b) return 0;
    if (a === b) return 100;
    const d = editDistance(a, b);
    const maxLen = Math.max(a.length, b.length);
    return Math.max(0, Math.round((1 - d / maxLen) * 100));
  }

  // ==================== BUILD UNIFIED 87,400+ WORD INDEX ====================
  const CORE_RAW = Array.isArray(window.CORE_DICT_RAW) ? window.CORE_DICT_RAW : [];
  const EXTRA_RAW = Array.isArray(window.EXTRA_DICT) ? window.EXTRA_DICT : [];
  const WORD_FORMS = window.WORD_FORMS || {};

  const DICT = [];
  const KEY_TO_IDX = new Map();

  for (let i = 0; i < CORE_RAW.length; i++) {
    const r = CORE_RAW[i];
    const enLower = r[0].toLowerCase();
    const entry = {
      idx: DICT.length,
      core: true,
      en: r[0],
      enL: enLower,
      ipa: r[1],
      arPhon: r[2],
      pos: r[3],
      ar: r[4],
      arN: normalizeAr(r[4] + ' ' + (r[5] || '')),
      enDef: r[6],
      exEn: r[7],
      exAr: r[8],
      syns: r[9] || [],
      ants: r[10] || [],
      cat: r[11],
      lvl: r[12]
    };
    KEY_TO_IDX.set(enLower, entry.idx);
    DICT.push(entry);
  }

  for (let i = 0; i < EXTRA_RAW.length; i++) {
    const pair = EXTRA_RAW[i];
    const en = pair[0], ar = pair[1];
    const enL = en.toLowerCase();
    if (KEY_TO_IDX.has(enL)) continue;
    const entry = { idx: DICT.length, core: false, en, enL, ar, arN: normalizeAr(ar) };
    KEY_TO_IDX.set(enL, entry.idx);
    DICT.push(entry);
  }

  const CORE_WORDS = DICT.slice(0, CORE_RAW.length);

  function findFuzzyMatches(rawQuery, limit = 6) {
    const q = rawQuery.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    const ar = isArabicText(q);
    const qAr = normalizeAr(q);
    const maxDist = q.length <= 4 ? 1 : (q.length <= 7 ? 2 : 3);
    const scored = [];

    // First scan all 543 core words (always fast & high value)
    for (let i = 0; i < CORE_WORDS.length; i++) {
      const w = CORE_WORDS[i];
      if (ar) {
        const first = normalizeAr(primaryArabic(w));
        if (Math.abs(first.length - qAr.length) > maxDist) continue;
        const d = editDistance(qAr, first);
        if (d > 0 && d <= maxDist) scored.push([d, -1, w]);
      } else {
        if (Math.abs(w.enL.length - q.length) > maxDist) continue;
        const d = editDistance(q, w.enL);
        if (d > 0 && d <= maxDist) scored.push([d, -1, w]);
      }
    }

    // If English query needs more candidates, scan same-first-letter extra words
    if (!ar && scored.length < limit) {
      const ch = q[0];
      for (let i = CORE_WORDS.length; i < DICT.length; i++) {
        const w = DICT[i];
        if (w.enL[0] !== ch) continue;
        if (Math.abs(w.enL.length - q.length) > maxDist - (q.length > 5 ? 0 : 0)) continue;
        const d = editDistance(q, w.enL);
        if (d > 0 && d <= Math.min(2, maxDist)) scored.push([d, 1, w]);
        if (scored.length > 40) break;
      }
    }

    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].en.length - b[2].en.length);
    const out = [];
    const used = new Set();
    for (const item of scored) {
      const w = item[2];
      if (used.has(w.idx)) continue;
      used.add(w.idx);
      out.push(w);
      if (out.length >= limit) break;
    }
    return out;
  }

  // ==================== STATE ====================
  const state = {
    tab: 'dict',
    query: '',
    dir: 'auto',
    category: 'all',
    scope: 'all',
    letter: '',
    results: [],
    shownCount: PAGE_SIZE,
    selectedIdx: KEY_TO_IDX.get('knowledge') ?? 0,
    wotdIdx: KEY_TO_IDX.get('opportunity') ?? 0,
    favs: loadJSON('qamoos_favs', ['knowledge', 'pronunciation', 'patience', 'peace']),
    history: loadJSON('qamoos_history', []),
    theme: loadJSON('qamoos_theme', window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
    settings: Object.assign({
      enVoiceURI: '',
      arVoiceURI: '',
      rate: 0.95,
      pitch: 1.0,
      gap: 0.6,
      showTashkeel: true,
      autoSpeak: false,
      onlineAudio: true,
      autoEnrich: true
    }, loadJSON('qamoos_settings', {})),
    // SM-2 Spaced Repetition: { [enLower]: { reps, intervalDays, ease, dueTs } }
    sm2: loadJSON('qamoos_sm2', {}),
    fcDeck: [],
    fcIndex: 0,
    fcFlipped: false,
    // Quiz state
    quiz: {
      questions: [],
      index: 0,
      score: 0,
      streak: 0,
      answered: false,
      best: loadJSON('qamoos_quiz_best', 0)
    },
    // Audio & Online Enrichment
    voices: [],
    playlistRunning: false,
    playlistStopFlag: false,
    currentAudioEl: null,
    speechSeqId: 0,
    enrichCache: new Map(),
    audioCache: new Map(),
    deferredInstallPrompt: null,
    waitingSW: null,
    pronFeedback: null // { word, heard, pct }
  };

  const $ = id => document.getElementById(id);
  let toastTimer = null;
  function showToast(msg, ms = 2700) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  // ==================== THEME ====================
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    $('themeIcon').textContent = state.theme === 'dark' ? '☀️' : '🌙';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#0c1418' : '#0f766e');
  }

  // ==================== SMART AUDIO ENGINE ====================
  function loadVoices() {
    if (!('speechSynthesis' in window)) return;
    const v = window.speechSynthesis.getVoices() || [];
    if (v.length) {
      state.voices = v;
      populateVoiceDropdowns();
      $('noArabicVoiceNotice').classList.toggle('hidden', v.some(x => (x.lang || '').toLowerCase().startsWith('ar')));
    }
  }

  function scoreVoice(v, target) {
    const lang = (v.lang || '').toLowerCase();
    const name = (v.name || '').toLowerCase();
    let s = 0;
    if (target === 'ar') {
      if (lang.startsWith('ar-eg')) s += 45;
      else if (lang.startsWith('ar-sa')) s += 40;
      else if (lang.startsWith('ar')) s += 28;
      else return -1;
      if (name.includes('natural') || name.includes('online') || name.includes('neural')) s += 30;
      if (name.includes('google') || name.includes('microsoft')) s += 20;
      if (/salma|shakir|hamed|maged|tarik|zariyah|hoda/.test(name)) s += 15;
    } else {
      if (lang === target) s += 42;
      else if (lang.startsWith('en')) s += 25;
      else return -1;
      if (name.includes('natural') || name.includes('online') || name.includes('neural')) s += 30;
      if (name.includes('google') || name.includes('microsoft')) s += 20;
      if (/samantha|daniel|karen|aria|guy|sonia|jenny|libby/.test(name)) s += 15;
    }
    if (v.default) s += 2;
    return s;
  }

  function pickBestVoice(langCode) {
    if (!state.voices.length) return null;
    const isAr = langCode.startsWith('ar');
    const saved = isAr ? state.settings.arVoiceURI : state.settings.enVoiceURI;
    if (saved && langCode !== 'en-gb') {
      const m = state.voices.find(v => v.voiceURI === saved);
      if (m) return m;
    }
    if (saved && langCode === 'en-gb') {
      const m = state.voices.find(v => v.voiceURI === saved && v.lang.toLowerCase().startsWith('en-gb'));
      if (m) return m;
    }
    let best = null, bestS = -1;
    for (const v of state.voices) {
      const sc = scoreVoice(v, isAr ? 'ar' : langCode);
      if (sc > bestS) { bestS = sc; best = v; }
    }
    return best;
  }

  function populateVoiceDropdowns() {
    const en = state.voices.filter(v => (v.lang || '').toLowerCase().startsWith('en'))
      .sort((a, b) => scoreVoice(b, 'en-us') - scoreVoice(a, 'en-us'));
    const ar = state.voices.filter(v => (v.lang || '').toLowerCase().startsWith('ar'))
      .sort((a, b) => scoreVoice(b, 'ar') - scoreVoice(a, 'ar'));
    $('enVoiceSelect').innerHTML = `<option value="">اختيار تلقائي لأوضح صوت إنجليزي</option>` +
      en.map(v => `<option value="${esc(v.voiceURI)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
    $('enVoiceSelect').value = state.settings.enVoiceURI || '';
    $('arVoiceSelect').innerHTML = `<option value="">اختيار تلقائي لأوضح صوت عربي</option>` +
      ar.map(v => `<option value="${esc(v.voiceURI)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
    $('arVoiceSelect').value = state.settings.arVoiceURI || '';
    $('voiceCountSummary').textContent = `الأصوات المتاحة على جهازك: ${en.length} إنجليزي · ${ar.length} عربي`;
  }

  function showNowSpeaking(text, label, rate) {
    $('speakingLangLabel').textContent = label;
    $('speakingRateLabel').textContent = `${Number(rate).toFixed(2).replace(/\.00$/, '.0')}×`;
    $('speakingTextPreview').textContent = text;
    $('nowSpeakingBar').classList.remove('hidden');
  }
  function hideNowSpeaking() { $('nowSpeakingBar').classList.add('hidden'); }

  function stopAllAudio() {
    state.speechSeqId++;
    state.playlistStopFlag = true;
    state.playlistRunning = false;
    try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch {}
    if (state.currentAudioEl) {
      try { state.currentAudioEl.pause(); state.currentAudioEl.currentTime = 0; } catch {}
      state.currentAudioEl = null;
    }
    hideNowSpeaking();
    const b = $('playAllFavsBtn');
    if (b) b.textContent = '▶ تشغيل الكل (إنجليزي ← عربي)';
  }

  async function fetchDictApi(word) {
    const k = (word || '').trim().toLowerCase();
    if (!k || k.includes(' ')) return null;
    if (state.enrichCache.has(k)) return state.enrichCache.get(k);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2800);
      const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(k)}`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) { state.enrichCache.set(k, null); return null; }
      const data = await r.json();
      const entry = data?.[0] || null;
      state.enrichCache.set(k, entry);
      return entry;
    } catch {
      state.enrichCache.set(k, null);
      return null;
    }
  }

  async function tryOnlineHumanAudio(word, langCode, rate) {
    if (!state.settings.onlineAudio || !langCode.startsWith('en') || !navigator.onLine) return false;
    const clean = (word || '').trim().toLowerCase();
    if (!clean || clean.includes(' ')) return false;
    const cacheKey = `${clean}_${langCode}`;
    let url = state.audioCache.get(cacheKey);
    if (url === undefined) {
      const data = await fetchDictApi(clean);
      const phonetics = (data?.phonetics || []).filter(p => p.audio);
      const wantUk = langCode === 'en-gb';
      const best = phonetics.find(p => wantUk ? p.audio.includes('-uk') : p.audio.includes('-us')) || phonetics[0];
      url = best?.audio || null;
      state.audioCache.set(cacheKey, url);
    }
    if (!url) return false;
    return new Promise(resolve => {
      const audio = new Audio(url);
      audio.playbackRate = Math.max(0.5, Math.min(1.5, rate));
      state.currentAudioEl = audio;
      const seq = state.speechSeqId;
      showNowSpeaking(word, langCode === 'en-gb' ? 'بريطاني (تسجيل بشري)' : 'أمريكي (تسجيل بشري)', audio.playbackRate);
      const done = ok => {
        if (state.currentAudioEl === audio) state.currentAudioEl = null;
        if (seq === state.speechSeqId) hideNowSpeaking();
        resolve(ok);
      };
      audio.onended = () => done(true);
      audio.onerror = () => done(false);
      audio.play().catch(() => done(false));
    });
  }

  function speakTTS(text, langCode, customRate, labelOverride) {
    return new Promise(resolve => {
      if (!('speechSynthesis' in window)) {
        showToast('هذا المتصفح لا يدعم النطق الصوتي.');
        return resolve(false);
      }
      const rate = customRate ?? state.settings.rate ?? 0.95;
      const seq = state.speechSeqId;
      const isAr = langCode.startsWith('ar');
      const label = labelOverride || (isAr ? 'نُطق عربي' : (langCode === 'en-gb' ? 'إنجليزي (بريطاني)' : 'إنجليزي (أمريكي)'));
      const voice = pickBestVoice(langCode);

      try { window.speechSynthesis.cancel(); } catch {}
      const u = new SpeechSynthesisUtterance(text);
      u.lang = voice?.lang || (isAr ? 'ar-EG' : (langCode === 'en-gb' ? 'en-GB' : 'en-US'));
      if (voice) u.voice = voice;
      u.rate = Math.max(0.5, Math.min(1.5, rate));
      u.pitch = Math.max(0.8, Math.min(1.2, state.settings.pitch ?? 1.0));
      u.volume = 1.0;

      let settled = false;
      const done = ok => {
        if (settled) return;
        settled = true;
        if (seq === state.speechSeqId) hideNowSpeaking();
        resolve(ok);
      };
      u.onstart = () => { if (seq === state.speechSeqId) showNowSpeaking(text, label, u.rate); };
      u.onend = () => done(true);
      u.onerror = () => {
        if (isAr && !state.voices.some(v => (v.lang || '').toLowerCase().startsWith('ar'))) {
          showToast('لا يوجد صوت عربي مُثبّت على جهازك — راجع إعدادات الصوت لتفعيله.');
        }
        done(false);
      };
      showNowSpeaking(text, label, u.rate);
      try {
        window.speechSynthesis.speak(u);
        setTimeout(() => { if (!settled) done(false); }, Math.max(4000, text.length * 145));
      } catch { done(false); }
    });
  }

  async function speakWord(text, langCode = 'en-us', customRate = null, labelOverride = null) {
    stopAllAudio();
    const t = String(text || '').trim();
    if (!t) return;
    const rate = customRate ?? state.settings.rate ?? 0.95;
    if (langCode.startsWith('en') && !t.includes(' ') && state.settings.onlineAudio && !labelOverride) {
      if (await tryOnlineHumanAudio(t, langCode, rate)) return;
    }
    await speakTTS(t, langCode, rate, labelOverride);
  }

  function primaryArabic(entry) { return (entry?.ar || '').split('/')[0].trim(); }

  async function speakBoth(entry) {
    if (!entry) return;
    stopAllAudio();
    const seq = state.speechSeqId;
    const rate = state.settings.rate ?? 0.95;
    const played = await tryOnlineHumanAudio(entry.en, 'en-us', rate);
    if (seq !== state.speechSeqId) return;
    if (!played) {
      await speakTTS(entry.en, 'en-us', rate, '1/2 · إنجليزي');
      if (seq !== state.speechSeqId) return;
    }
    await new Promise(r => setTimeout(r, (state.settings.gap ?? 0.6) * 1000));
    if (seq !== state.speechSeqId) return;
    await speakTTS(primaryArabic(entry), 'ar-eg', Math.max(0.7, rate * 0.95), '2/2 · عربي');
  }

  // ==================== PRONUNCIATION PRACTICE (MIC TEST) ====================
  function testPronunciation(targetWord) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showToast('اختبار النطق بالمايك غير مدعوم في هذا المتصفح — جرّب Chrome أو Edge.');
      return;
    }
    stopAllAudio();
    const btn = $('pronTestBtn');
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    btn?.classList.add('mic-active');
    showToast(`قل بصوت واضح: "${targetWord}" 🎙️`, 3000);

    rec.onresult = (e) => {
      const alts = Array.from(e.results?.[0] || []).map(a => (a.transcript || '').replace(/\.$/, '').trim());
      let bestHeard = alts[0] || '';
      let bestPct = 0;
      for (const alt of alts) {
        const pct = similarityPct(targetWord, alt);
        if (pct > bestPct) { bestPct = pct; bestHeard = alt; }
      }
      state.pronFeedback = { word: targetWord, heard: bestHeard, pct: bestPct };
      renderPronFeedback();
    };
    rec.onerror = () => showToast('لم نسمع صوتك بوضوح — اقترب من المايك وحاول مرة أخرى.');
    rec.onend = () => btn?.classList.remove('mic-active');
    try { rec.start(); } catch { btn?.classList.remove('mic-active'); }
  }

  function renderPronFeedback() {
    const box = $('pronResultSlot');
    const fb = state.pronFeedback;
    const w = DICT[state.selectedIdx];
    if (!box || !fb || !w || fb.word !== w.en) { if (box) box.innerHTML = ''; return; }
    const cls = fb.pct >= 85 ? 'high' : (fb.pct >= 55 ? 'mid' : 'low');
    const msg = fb.pct >= 90
      ? 'ممتاز جداً! نطقك مطابق وواضح 🎉'
      : fb.pct >= 70
        ? 'رائع وقريب جداً! كرّرها ببطء مرة أخرى لتتقنها.'
        : 'محاولة طيبة! استمع للوضع البطيء (0.65×) ثم أعد المحاولة.';
    box.innerHTML = `
      <div class="pron-result-box">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
          <strong>نتيجة اختبار النطق</strong>
          <strong class="font-en" style="font-size:15px;">${fb.pct}%</strong>
        </div>
        <div class="pron-meter"><div class="pron-fill ${cls}" style="width:${fb.pct}%"></div></div>
        <div style="font-size:12.5px;color:var(--text-muted);">
          سمعنا: <strong class="font-en" style="color:var(--text);">${esc(fb.heard || '—')}</strong> · المطلوب: <strong class="font-en" style="color:var(--text);">${esc(fb.word)}</strong>
        </div>
        <div style="font-size:12.5px;font-weight:700;">${msg}</div>
      </div>`;
  }

  // ==================== FAST SEARCH ENGINE + FUZZY ====================
  function runSearch() {
    const t0 = performance.now();
    const qRaw = state.query.trim();
    const qEn = qRaw.toLowerCase();
    const qAr = normalizeAr(qRaw);
    const detectAr = state.dir === 'ar-en' || (state.dir === 'auto' && isArabicText(qRaw));
    const onlyCore = state.scope === 'core' || state.category !== 'all';
    const source = onlyCore ? CORE_WORDS : DICT;

    const exact = [], prefixCore = [], prefixExtra = [], sub = [];
    const maxCollect = 2000;

    for (let i = 0; i < source.length; i++) {
      const w = source[i];
      if (state.category !== 'all' && w.cat !== state.category) continue;
      if (state.letter && !qRaw && !w.enL.startsWith(state.letter)) continue;
      if (!qRaw) {
        (w.core ? prefixCore : prefixExtra).push(w);
        if (prefixCore.length + prefixExtra.length >= maxCollect) break;
        continue;
      }
      if (detectAr) {
        if (w.arN === qAr || normalizeAr(primaryArabic(w)) === qAr) exact.push(w);
        else if (w.arN.startsWith(qAr)) (w.core ? prefixCore : prefixExtra).push(w);
        else if (w.arN.includes(qAr)) sub.push(w);
      } else if (state.dir === 'en-ar') {
        if (w.enL === qEn) exact.push(w);
        else if (w.enL.startsWith(qEn)) (w.core ? prefixCore : prefixExtra).push(w);
        else if (w.enL.includes(qEn)) sub.push(w);
      } else {
        if (w.enL === qEn || w.arN === qAr) exact.push(w);
        else if (w.enL.startsWith(qEn) || w.arN.startsWith(qAr)) (w.core ? prefixCore : prefixExtra).push(w);
        else if (w.enL.includes(qEn) || w.arN.includes(qAr)) sub.push(w);
      }
    }

    if (qRaw) {
      const byLen = (a, b) => a.en.length - b.en.length || a.enL.localeCompare(b.enL);
      prefixCore.sort(byLen); prefixExtra.sort(byLen);
      sub.sort((a, b) => (b.core - a.core) || (a.en.length - b.en.length));
    } else if (state.letter) {
      prefixCore.sort((a, b) => a.enL.localeCompare(b.enL));
    }

    state.results = qRaw ? [...exact, ...prefixCore, ...prefixExtra, ...sub] : [...prefixCore, ...prefixExtra];
    state.shownCount = PAGE_SIZE;

    const dt = (performance.now() - t0).toFixed(1);
    $('searchTimeText').textContent = `${dt} ms`;
    renderWordList();

    // Fuzzy suggestions when query has 0–2 hits
    const fuzzyBar = $('fuzzyBar');
    if (qRaw && state.results.length <= 2 && exact.length === 0) {
      const fuzzy = findFuzzyMatches(qRaw, 6).filter(f => !state.results.some(r => r.idx === f.idx));
      if (fuzzy.length) {
        if (state.results.length) {
          fuzzyBar.classList.remove('hidden');
          fuzzyBar.innerHTML = `<span style="font-weight:700;">هل تقصد؟</span>` + fuzzy.map(f =>
            `<button type="button" class="jump-chip font-en" data-fz="${esc(f.en)}">${esc(f.en)}</button>`
          ).join('');
          fuzzyBar.querySelectorAll('[data-fz]').forEach(b => b.addEventListener('click', () => applyQuery(b.dataset.fz)));
        } else {
          fuzzyBar.classList.add('hidden');
          $('emptyFuzzyChips').innerHTML = fuzzy.map(f =>
            `<button type="button" class="jump-chip font-en" data-fz="${esc(f.en)}">${esc(f.en)} <span style="color:var(--text-muted);font-family:var(--font-ar);">(${esc(primaryArabic(f))})</span></button>`
          ).join('');
          $('emptyFuzzyChips').querySelectorAll('[data-fz]').forEach(b => b.addEventListener('click', () => applyQuery(b.dataset.fz)));
        }
        return;
      }
    }
    fuzzyBar.classList.add('hidden');
    $('emptyFuzzyChips').innerHTML = '';
  }

  function applyQuery(text) {
    state.query = text;
    $('searchInput').value = text;
    $('clearSearchBtn').classList.toggle('hidden', !text);
    runSearch();
    if (state.results.length) selectWord(state.results[0].idx, true);
  }

  // ==================== FAVORITES, HISTORY & BACKUP ====================
  function isFav(en) { return state.favs.includes(en.toLowerCase()); }
  function toggleFav(en) {
    const k = en.toLowerCase();
    if (isFav(k)) { state.favs = state.favs.filter(x => x !== k); showToast('تمت الإزالة من المفضلة'); }
    else { state.favs.unshift(k); showToast('تمت الإضافة للمفضلة ★'); }
    saveJSON('qamoos_favs', state.favs);
    updateFavBadge(); renderWordList(); renderDetail();
    if (state.tab === 'favs') renderFavorites();
  }
  function addHistory(en) {
    const k = en.toLowerCase();
    state.history = [k, ...state.history.filter(x => x !== k)].slice(0, 60);
    saveJSON('qamoos_history', state.history);
  }
  function updateFavBadge() { $('favCountBadge').textContent = state.favs.length; }

  function exportBackup() {
    const payload = {
      app: 'qamoos-natiq',
      version: 2,
      exportedAt: new Date().toISOString(),
      favs: state.favs,
      history: state.history,
      sm2: state.sm2,
      quizBest: state.quiz.best,
      settings: state.settings
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `qamoos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast('تم تصدير النسخة الاحتياطية بنجاح 💾');
  }

  function importBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (data.app !== 'qamoos-natiq') throw new Error('Invalid file');
        if (Array.isArray(data.favs)) { state.favs = data.favs; saveJSON('qamoos_favs', state.favs); }
        if (Array.isArray(data.history)) { state.history = data.history; saveJSON('qamoos_history', state.history); }
        if (data.sm2 && typeof data.sm2 === 'object') { state.sm2 = data.sm2; saveJSON('qamoos_sm2', state.sm2); }
        if (typeof data.quizBest === 'number') { state.quiz.best = data.quizBest; saveJSON('qamoos_quiz_best', state.quiz.best); }
        if (data.settings && typeof data.settings === 'object') {
          state.settings = Object.assign(state.settings, data.settings);
          saveSettings();
        }
        updateFavBadge(); renderFavorites(); renderWordList(); renderDetail();
        showToast('تمت استعادة بياناتك وتقدمك بنجاح 🎉');
      } catch {
        showToast('الملف غير صالح — اختر ملف نسخة احتياطية من القاموس الناطق.');
      }
    };
    reader.readAsText(file);
  }

  // ==================== RENDERING ====================
  function renderCategoryChips() {
    $('categoryChips').innerHTML = CATEGORIES.map(c =>
      `<button type="button" data-cat="${c.id}" class="chip ${state.category === c.id ? 'active' : ''}">${c.label}</button>`
    ).join('');
    $('categoryChips').querySelectorAll('[data-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.category = btn.dataset.cat;
        if (state.category !== 'all') state.letter = '';
        renderCategoryChips(); renderAlphaRow(); runSearch();
      });
    });
  }

  function renderAlphaRow() {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    $('alphaRow').innerHTML =
      `<button type="button" data-let="" class="alpha-btn ${state.letter === '' ? 'active' : ''}">All</button>` +
      letters.map(l => `<button type="button" data-let="${l.toLowerCase()}" class="alpha-btn ${state.letter === l.toLowerCase() ? 'active' : ''}">${l}</button>`).join('');
    $('alphaRow').querySelectorAll('[data-let]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.letter = btn.dataset.let;
        if (state.letter) {
          state.category = 'all'; state.query = '';
          $('searchInput').value = ''; $('clearSearchBtn').classList.add('hidden');
          renderCategoryChips();
        }
        renderAlphaRow(); runSearch();
      });
    });
  }

  function renderDirButtons() {
    document.querySelectorAll('.dir-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.dir === state.dir));
  }

  function renderWOTD() {
    const w = DICT[state.wotdIdx] || DICT[0];
    $('wotdOpenBtn').textContent = w.en;
    $('wotdIpa').textContent = w.ipa || '';
    $('wotdAr').textContent = '— ' + formatAr(primaryArabic(w));
  }

  function renderWordList() {
    const list = state.results;
    const total = list.length;
    const capped = (!state.query.trim() && total >= 2000) ? ` (أول 2,000 من ${DICT.length.toLocaleString('en-US')})` : '';
    $('resultsCountText').textContent = `${total.toLocaleString('en-US')} نتيجة${capped}`;

    const container = $('wordListContainer');
    const emptyEl = $('emptySearchState');
    const moreWrap = $('loadMoreWrap');

    if (!total) {
      container.innerHTML = ''; moreWrap.classList.add('hidden'); emptyEl.classList.remove('hidden'); return;
    }
    emptyEl.classList.add('hidden');

    container.innerHTML = list.slice(0, state.shownCount).map(w => `
      <div class="word-row ${w.idx === state.selectedIdx ? 'selected' : ''}" data-idx="${w.idx}" role="button" tabindex="0">
        <div class="word-row-main">
          <div class="word-row-top">
            <span class="word-row-en font-en">${esc(w.en)}</span>
            ${w.core ? `<span class="tag-mini rich">${esc(w.lvl)}</span>` : ''}
            ${isFav(w.en) ? '<span class="star-mini">★</span>' : ''}
          </div>
          <div class="word-row-ar">${esc(formatAr(w.ar))}</div>
        </div>
        <div class="row-btns">
          <button type="button" class="mini-spk" data-qen="${w.idx}" title="إنجليزي">🇺🇸</button>
          <button type="button" class="mini-spk" data-qar="${w.idx}" title="عربي">🔊</button>
        </div>
      </div>`).join('');

    if (total > state.shownCount) {
      moreWrap.classList.remove('hidden');
      $('loadMoreBtn').textContent = `عرض المزيد (${state.shownCount} من ${total.toLocaleString('en-US')})`;
    } else moreWrap.classList.add('hidden');

    container.querySelectorAll('.word-row').forEach(row => {
      row.addEventListener('click', e => { if (!e.target.closest('button')) selectWord(Number(row.dataset.idx), true); });
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectWord(Number(row.dataset.idx), true); } });
    });
    container.querySelectorAll('[data-qen]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); speakWord(DICT[Number(b.dataset.qen)].en, 'en-us'); }));
    container.querySelectorAll('[data-qar]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); speakWord(primaryArabic(DICT[Number(b.dataset.qar)]), 'ar-eg'); }));
  }

  function selectWord(idx, openMobile = false) {
    const w = DICT[idx];
    if (!w) return;
    state.selectedIdx = idx;
    state.pronFeedback = null;
    addHistory(w.en);
    if (openMobile) {
      $('masterDetailWrap').classList.remove('mobile-detail-closed');
      $('masterDetailWrap').classList.add('mobile-detail-open');
    }
    renderWordList(); renderDetail();
    if (state.settings.autoSpeak) speakWord(w.en, 'en-us');
  }

  function buildWordFormsHtml(w) {
    const f = WORD_FORMS[w.enL];
    if (!f) return '';
    if (f[0] === 'verb') {
      const cleanPast = f[1].split('/')[0].replace(/\/.*\//g, '').trim();
      const cleanPP = f[2].split('/')[0].replace(/\/.*\//g, '').trim();
      return `
        <div class="forms-box">
          <div class="section-label" style="margin:0;color:var(--accent);">📐 تصريفات الفعل (Verb Forms) — ${esc(formatAr(f[3]))}</div>
          <div class="forms-row">
            <button type="button" class="form-pill font-en" data-form-spk="${esc(w.en)}"><span class="form-tag">V1</span> ${esc(w.en)} 🔊</button>
            <button type="button" class="form-pill font-en" data-form-spk="${esc(cleanPast)}"><span class="form-tag">V2</span> ${esc(f[1])} 🔊</button>
            <button type="button" class="form-pill font-en" data-form-spk="${esc(cleanPP)}"><span class="form-tag">V3</span> ${esc(f[2])} 🔊</button>
          </div>
        </div>`;
    }
    if (f[0] === 'noun') {
      const cleanPl = f[1].split('/')[0].trim();
      return `
        <div class="forms-box">
          <div class="section-label" style="margin:0;color:var(--accent);">📐 المفرد والجمع (Singular / Plural) — ${esc(formatAr(f[2]))}</div>
          <div class="forms-row">
            <button type="button" class="form-pill font-en" data-form-spk="${esc(w.en)}"><span class="form-tag">مفرد</span> ${esc(w.en)} 🔊</button>
            <button type="button" class="form-pill font-en" data-form-spk="${esc(cleanPl)}"><span class="form-tag">جمع</span> ${esc(f[1])} 🔊</button>
          </div>
        </div>`;
    }
    return '';
  }

  function renderDetail() {
    const w = DICT[state.selectedIdx] || DICT[0];
    if (!w) return;
    const fav = isFav(w.en);
    const meanings = w.ar.split('/').map(s => s.trim()).filter(Boolean);
    const posInfo = w.core ? (POS_LABELS[w.pos] || { ar: w.pos, en: w.pos }) : null;

    $('detailContent').innerHTML = `
      <div class="detail-inner">
        <button id="mobileBackBtn" type="button" class="btn soft sm mobile-back">→ رجوع لقائمة الكلمات</button>

        <div class="detail-header">
          <div style="min-width:0;flex:1;">
            <div class="badges-row">
              ${w.core ? `
                <span class="badge accent">${posInfo.ar} · <span class="font-en">${posInfo.en}</span></span>
                <span class="badge">${CAT_LABELS[w.cat] || w.cat}</span>
                <span class="badge primary font-en">${esc(w.lvl)}</span>
              ` : `<span class="badge">القاموس الموسّع · ArabEyes</span>`}
            </div>
            <h2 class="headword font-en">${esc(w.en)}</h2>
            <div id="phoneticsWrap" class="phonetics-row">
              ${w.ipa ? `<span class="phon-pill font-ipa">${esc(w.ipa)}</span>` : ''}
              ${w.arPhon ? `<span class="phon-pill"><span style="color:var(--text-muted);font-size:12px;">النُّطق بالعربي:</span> <strong>${esc(w.arPhon)}</strong></span>` : ''}
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button id="detailFavBtn" type="button" class="btn sm ${fav ? 'warn' : 'soft'}">${fav ? '★ مفضلة' : '☆ حفظ'}</button>
            <button id="detailCopyBtn" type="button" class="btn sm">نسخ</button>
          </div>
        </div>

        <div class="audio-panel">
          <div class="audio-panel-head">
            <strong style="color:var(--text);">🔊 الاستماع واختبار النطق (عربي وإنجليزي)</strong>
            <span class="hide-sm">E أمريكي · A عربي · S بطيء · B الاثنين</span>
          </div>
          <div class="audio-btns">
            <button id="speakUSBtn" type="button" class="btn primary">🇺🇸 أمريكي</button>
            <button id="speakUKBtn" type="button" class="btn soft">🇬🇧 بريطاني</button>
            <button id="speakSlowBtn" type="button" class="btn">🐢 بطيء 0.65×</button>
            <button id="speakARBtn" type="button" class="btn soft">🇪🇬 عربي</button>
            <button id="speakBothBtn" type="button" class="btn outline-primary">🔁 الاثنين</button>
            <button id="pronTestBtn" type="button" class="btn">🎙️ اختبر نطقك</button>
          </div>
          <div id="pronResultSlot"></div>
        </div>

        ${buildWordFormsHtml(w)}

        <div>
          <h3 class="section-label">المعنى بالعربية (اضغط على أي معنى لسماع نطقه)</h3>
          <div class="meanings-wrap">
            ${meanings.map((m, i) => `
              <button type="button" class="meaning-pill" data-arm="${esc(m)}">
                ${meanings.length > 1 ? `<span class="meaning-num">${i + 1}</span>` : ''}
                <span>${esc(formatAr(m))}</span>
                <span style="font-size:13px;opacity:0.65;">🔊</span>
              </button>`).join('')}
          </div>
        </div>

        ${w.core ? `
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <h3 class="section-label" style="margin:0;">التعريف بالإنجليزية</h3>
              <button id="speakDefBtn" type="button" class="link-btn">🔊 استمع للتعريف</button>
            </div>
            <p class="def-box font-en">${esc(w.enDef)}</p>
          </div>

          <div>
            <h3 class="section-label">مثال في جملة</h3>
            <div class="example-box">
              <div class="example-line">
                <p class="example-en font-en">${esc(w.exEn)}</p>
                <div style="display:flex;gap:4px;flex-shrink:0;">
                  <button id="speakExEnBtn" type="button" class="btn soft sm">🇺🇸 🔊</button>
                  <button id="speakExSlowBtn" type="button" class="btn sm">🐢</button>
                </div>
              </div>
              <div class="example-line example-sep">
                <p class="example-ar">${esc(formatAr(w.exAr))}</p>
                <button id="speakExArBtn" type="button" class="btn soft sm" style="flex-shrink:0;">عربي 🔊</button>
              </div>
            </div>
          </div>

          ${(w.syns.length || w.ants.length) ? `
            <div class="syn-grid">
              ${w.syns.length ? `<div class="syn-box"><h3 class="section-label">مرادفات (Synonyms)</h3><div class="syn-chips">${w.syns.map(s => `<button type="button" class="jump-chip font-en" data-jump="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>` : ''}
              ${w.ants.length ? `<div class="syn-box"><h3 class="section-label">أضداد (Antonyms)</h3><div class="syn-chips">${w.ants.map(a => `<button type="button" class="jump-chip font-en" data-jump="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>` : ''}
            </div>` : ''}
        ` : `<div id="extraEnrichBox"></div>`}

        <div class="detail-footer">
          <button id="detailOnlineMoreBtn" type="button" class="link-btn">🌐 عرض تعريفات وأمثلة وترجمة إضافية أونلاين</button>
          <span class="font-en">#${w.idx + 1} / ${DICT.length.toLocaleString('en-US')}</span>
        </div>
      </div>`;

    renderPronFeedback();

    $('mobileBackBtn')?.addEventListener('click', () => {
      $('masterDetailWrap').classList.remove('mobile-detail-open');
      $('masterDetailWrap').classList.add('mobile-detail-closed');
    });
    $('detailFavBtn').addEventListener('click', () => toggleFav(w.en));
    $('detailCopyBtn').addEventListener('click', () => {
      const txt = `${w.en}${w.ipa ? ' ' + w.ipa : ''} — ${formatAr(w.ar)}${w.exEn ? '\n' + w.exEn + '\n' + formatAr(w.exAr) : ''}`;
      navigator.clipboard?.writeText(txt).then(() => showToast('تم نسخ الكلمة والمعنى!')).catch(() => {});
    });
    $('speakUSBtn').addEventListener('click', () => speakWord(w.en, 'en-us'));
    $('speakUKBtn').addEventListener('click', () => speakWord(w.en, 'en-gb'));
    $('speakSlowBtn').addEventListener('click', () => speakWord(w.en, 'en-us', 0.65, 'نُطق بطيء'));
    $('speakARBtn').addEventListener('click', () => speakWord(primaryArabic(w), 'ar-eg'));
    $('speakBothBtn').addEventListener('click', () => speakBoth(w));
    $('pronTestBtn').addEventListener('click', () => testPronunciation(w.en));
    $('speakDefBtn')?.addEventListener('click', () => speakWord(w.enDef, 'en-us'));
    $('speakExEnBtn')?.addEventListener('click', () => speakWord(w.exEn, 'en-us'));
    $('speakExSlowBtn')?.addEventListener('click', () => speakWord(w.exEn, 'en-us', 0.65, 'جملة ببطء'));
    $('speakExArBtn')?.addEventListener('click', () => speakWord(w.exAr, 'ar-eg'));
    $('detailOnlineMoreBtn').addEventListener('click', () => openOnlineLookup(w.en));

    $('detailContent').querySelectorAll('[data-arm]').forEach(b => b.addEventListener('click', () => speakWord(b.dataset.arm, 'ar-eg')));
    $('detailContent').querySelectorAll('[data-form-spk]').forEach(b => b.addEventListener('click', () => speakWord(b.dataset.formSpk, 'en-us')));
    $('detailContent').querySelectorAll('[data-jump]').forEach(b => b.addEventListener('click', () => {
      const target = KEY_TO_IDX.get(b.dataset.jump.toLowerCase());
      if (target !== undefined) selectWord(target, true);
      else speakWord(b.dataset.jump, 'en-us');
    }));

    if (!w.core && state.settings.autoEnrich && navigator.onLine && !w.en.includes(' ')) {
      const curIdx = w.idx;
      fetchDictApi(w.en).then(data => {
        if (!data || state.selectedIdx !== curIdx) return;
        const ipa = data.phonetic || data.phonetics?.find(p => p.text)?.text || '';
        const pWrap = $('phoneticsWrap');
        if (ipa && pWrap && !pWrap.querySelector('.font-ipa')) {
          pWrap.insertAdjacentHTML('afterbegin', `<span class="phon-pill font-ipa">${esc(ipa)}</span>`);
        }
        const box = $('extraEnrichBox');
        const list = (data.meanings || []).slice(0, 2);
        if (!box || !list.length) return;
        box.innerHTML = list.map(m => `
          <div style="margin-bottom:10px;">
            <h3 class="section-label font-en" style="color:var(--primary);text-transform:uppercase;">${esc(m.partOfSpeech)}</h3>
            <div class="def-box font-en" style="display:flex;flex-direction:column;gap:8px;">
              ${(m.definitions || []).slice(0, 2).map(d => `<div><div>${esc(d.definition)}</div>${d.example ? `<div style="font-size:13px;color:var(--text-muted);margin-top:3px;">“${esc(d.example)}”</div>` : ''}</div>`).join('')}
            </div>
          </div>`).join('');
      });
    }
  }

  function renderCardGrid(containerId, words, emptyText, isFavTab = false) {
    const el = $(containerId);
    if (!words.length) { el.innerHTML = `<div class="card empty-box" style="grid-column:1/-1;color:var(--text-muted);">${emptyText}</div>`; return; }
    el.innerHTML = words.map(w => `
      <div class="card mini-card">
        <div>
          <div class="mini-card-head">
            <button type="button" class="mini-card-word font-en" data-open="${w.idx}">${esc(w.en)}</button>
            <div style="display:flex;gap:5px;align-items:center;">
              ${w.core ? `<span class="tag-mini rich font-en">${w.lvl}</span>` : ''}
              ${isFavTab ? `<button type="button" class="mini-spk" data-unfav="${esc(w.en)}" style="color:var(--warning);">★</button>` : ''}
            </div>
          </div>
          ${w.ipa ? `<div class="font-ipa" style="font-size:12px;color:var(--text-muted);">${esc(w.ipa)}</div>` : ''}
          <div class="mini-card-ar">${esc(formatAr(w.ar))}</div>
        </div>
        <div class="mini-card-actions">
          <button type="button" class="btn soft" data-pen="${w.idx}">🇺🇸 EN</button>
          <button type="button" class="btn soft" data-par="${w.idx}">🔊 عربي</button>
          <button type="button" class="btn" data-pboth="${w.idx}" style="flex:0 0 auto;">🔁</button>
        </div>
      </div>`).join('');
    el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { switchTab('dict'); selectWord(Number(b.dataset.open), true); }));
    el.querySelectorAll('[data-pen]').forEach(b => b.addEventListener('click', () => speakWord(DICT[Number(b.dataset.pen)].en, 'en-us')));
    el.querySelectorAll('[data-par]').forEach(b => b.addEventListener('click', () => speakWord(primaryArabic(DICT[Number(b.dataset.par)]), 'ar-eg')));
    el.querySelectorAll('[data-pboth]').forEach(b => b.addEventListener('click', () => speakBoth(DICT[Number(b.dataset.pboth)])));
    el.querySelectorAll('[data-unfav]').forEach(b => b.addEventListener('click', () => toggleFav(b.dataset.unfav)));
  }

  function renderFavorites() {
    renderCardGrid('favsContainer', state.favs.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]),
      'لا توجد كلمات في المفضلة بعد. اضغط ☆ بجانب أي كلمة لحفظها هنا.', true);
  }
  function renderHistory() {
    renderCardGrid('historyContainer', state.history.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]),
      'سجل البحث فارغ حالياً.');
  }

  async function togglePlayAllFavs() {
    if (state.playlistRunning) { stopAllAudio(); return; }
    const words = state.favs.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]);
    if (!words.length) { showToast('أضف كلمات للمفضلة أولاً.'); return; }
    stopAllAudio();
    state.playlistRunning = true; state.playlistStopFlag = false;
    $('playAllFavsBtn').textContent = '⏹ إيقاف القائمة';
    const seq = state.speechSeqId;
    for (let i = 0; i < words.length; i++) {
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      await speakTTS(words[i].en, 'en-us', state.settings.rate, `قائمة ${i + 1}/${words.length} · إنجليزي`);
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      await new Promise(r => setTimeout(r, (state.settings.gap ?? 0.6) * 1000));
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      await speakTTS(primaryArabic(words[i]), 'ar-eg', Math.max(0.7, state.settings.rate * 0.95), `قائمة ${i + 1}/${words.length} · عربي`);
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      await new Promise(r => setTimeout(r, 650));
    }
    state.playlistRunning = false;
    $('playAllFavsBtn').textContent = '▶ تشغيل الكل (إنجليزي ← عربي)';
    if (!state.playlistStopFlag) showToast('انتهت القائمة الصوتية 🎉');
  }

  // ==================== SM-2 SPACED REPETITION FLASHCARDS ====================
  function getSm2Stats() {
    const now = Date.now();
    let mastered = 0, review = 0, due = 0;
    for (const w of CORE_WORDS) {
      const rec = state.sm2[w.enL];
      if (!rec) { due++; continue; }
      if (rec.reps >= 2 && rec.intervalDays >= 3) mastered++;
      else review++;
      if ((rec.dueTs || 0) <= now) due++;
    }
    return { mastered, review, due };
  }

  function nextIntervalLabel(rec, quality) {
    if (quality === 'hard') return 'بعد قليل';
    if (!rec) return quality === 'easy' ? 'بعد 4 أيام' : 'بعد يوم';
    const next = quality === 'easy' ? Math.max(4, Math.round(rec.intervalDays * 2.5)) : Math.max(1, Math.round(rec.intervalDays * (rec.ease || 2.1)));
    return next === 1 ? 'بعد يوم' : (next === 2 ? 'بعد يومين' : `بعد ${next} أيام`);
  }

  function gradeSm2(quality) {
    const w = state.fcDeck[state.fcIndex];
    if (!w) return;
    const now = Date.now();
    const prev = state.sm2[w.enL] || { reps: 0, intervalDays: 1, ease: 2.3, dueTs: now };
    let next;
    if (quality === 'hard') {
      next = { reps: 0, intervalDays: 0.01, ease: Math.max(1.4, prev.ease - 0.2), dueTs: now + 5 * 60 * 1000 };
      // Re-insert soon in current deck
      if (state.fcDeck.length > 2) {
        state.fcDeck.splice(Math.min(state.fcDeck.length, state.fcIndex + 3), 0, w);
      }
      showToast('تمت جدولتها للمراجعة قريباً ↺');
    } else if (quality === 'good') {
      const days = prev.reps === 0 ? 1 : Math.max(2, Math.round(prev.intervalDays * prev.ease));
      next = { reps: prev.reps + 1, intervalDays: days, ease: prev.ease, dueTs: now + days * DAY_MS };
      showToast(`ممتاز! المراجعة القادمة بعد ${days} ${days === 1 ? 'يوم' : 'أيام'}`);
    } else {
      const days = prev.reps === 0 ? 4 : Math.max(4, Math.round(prev.intervalDays * prev.ease * 1.4));
      next = { reps: prev.reps + 1, intervalDays: days, ease: Math.min(3.0, prev.ease + 0.15), dueTs: now + days * DAY_MS };
      showToast(`رائع! المراجعة القادمة بعد ${days} أيام ✓`);
    }
    state.sm2[w.enL] = next;
    saveJSON('qamoos_sm2', state.sm2);
    state.fcIndex = (state.fcIndex + 1) % state.fcDeck.length;
    state.fcFlipped = false;
    renderFlashcard();
  }

  function buildFcDeck() {
    const src = $('fcSourceSelect').value;
    const now = Date.now();
    if (src === 'due') {
      state.fcDeck = CORE_WORDS.filter(w => !state.sm2[w.enL] || state.sm2[w.enL].dueTs <= now).slice(0, 60);
    } else if (src === 'core') state.fcDeck = [...CORE_WORDS];
    else if (src === 'favs') state.fcDeck = state.favs.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]);
    else if (src === 'random100') {
      const picked = new Set();
      while (picked.size < Math.min(100, DICT.length)) picked.add(Math.floor(Math.random() * DICT.length));
      state.fcDeck = [...picked].map(i => DICT[i]);
    } else state.fcDeck = CORE_WORDS.filter(w => w.cat === src);
    state.fcIndex = 0; state.fcFlipped = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    $('fcCard').classList.toggle('is-flipped', state.fcFlipped);
    const stats = getSm2Stats();
    $('fcStatsText').textContent = `محفوظة: ${stats.mastered} · للمراجعة: ${stats.review} · مستحقة اليوم: ${stats.due}`;

    if (!state.fcDeck.length) {
      $('fcCounterText').textContent = 'أحسنت! لا توجد بطاقات مستحقة الآن';
      $('fcProgressBar').style.width = '100%';
      $('fcFront').innerHTML = '<div style="margin:auto;color:var(--text-muted);">اختر مجموعة أخرى أو جرّب «كل القاموس المميز».</div>';
      $('fcBack').innerHTML = '';
      return;
    }
    const w = state.fcDeck[state.fcIndex];
    const rec = state.sm2[w.enL];
    $('fcGoodInterval').textContent = nextIntervalLabel(rec, 'good');
    $('fcEasyInterval').textContent = nextIntervalLabel(rec, 'easy');

    const enFirst = $('fcModeSelect').value === 'en-ar';
    $('fcCounterText').textContent = `بطاقة ${state.fcIndex + 1} من ${state.fcDeck.length}`;
    $('fcProgressBar').style.width = `${Math.round(((state.fcIndex + 1) / state.fcDeck.length) * 100)}%`;

    $('fcFront').innerHTML = enFirst ? `
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);">
        <span>${w.core ? (CAT_LABELS[w.cat] + ' · ' + w.lvl) : 'القاموس الموسّع'}</span><span>${rec ? 'مراجعة' : 'جديدة'}</span>
      </div>
      <div style="margin:auto;padding:12px 0;">
        <div class="font-en" style="font-size:clamp(28px,5vw,38px);font-weight:800;">${esc(w.en)}</div>
        ${w.ipa ? `<div class="font-ipa" style="color:var(--text-muted);margin-top:6px;">${esc(w.ipa)}</div>` : ''}
        ${w.arPhon ? `<div style="font-size:13px;color:var(--text-muted);margin-top:3px;">(${esc(w.arPhon)})</div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:12px;">
        <button type="button" id="fcSpkF" class="btn primary sm">🇺🇸 استمع</button>
        <span style="font-size:12px;color:var(--text-muted);">اضغط البطاقة لإظهار المعنى</span>
      </div>` : `
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);">
        <span>${w.core ? (CAT_LABELS[w.cat] + ' · ' + w.lvl) : 'القاموس الموسّع'}</span><span>${rec ? 'مراجعة' : 'جديدة'}</span>
      </div>
      <div style="margin:auto;padding:12px 0;">
        <div style="font-size:clamp(22px,4vw,30px);font-weight:800;">${esc(formatAr(w.ar))}</div>
        ${w.exAr ? `<div style="font-size:13px;color:var(--text-muted);margin-top:8px;">${esc(formatAr(w.exAr))}</div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:12px;">
        <button type="button" id="fcSpkF" class="btn primary sm">🔊 استمع عربي</button>
        <span style="font-size:12px;color:var(--text-muted);">اضغط البطاقة لإظهار الإنجليزي</span>
      </div>`;

    $('fcBack').innerHTML = enFirst ? `
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);">
        <span>المعنى بالعربية</span><strong class="font-en">${esc(w.en)}</strong>
      </div>
      <div style="margin:auto;padding:12px 0;">
        <div style="font-size:clamp(22px,4vw,30px);font-weight:800;">${esc(formatAr(w.ar))}</div>
        ${w.exEn ? `<div class="font-en" style="font-size:13px;color:var(--text-muted);margin-top:8px;">${esc(w.exEn)}</div>` : ''}
        ${w.exAr ? `<div style="font-size:13px;margin-top:4px;">${esc(formatAr(w.exAr))}</div>` : ''}
      </div>
      <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:12px;">
        <button type="button" id="fcSpkB1" class="btn soft sm">🇺🇸 إنجليزي</button>
        <button type="button" id="fcSpkB2" class="btn soft sm">🔊 عربي</button>
        <button type="button" id="fcSpkB3" class="btn outline-primary sm">🔁 الاثنين</button>
      </div>` : `
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);">
        <span>الترجمة الإنجليزية</span><span>${esc(formatAr(primaryArabic(w)))}</span>
      </div>
      <div style="margin:auto;padding:12px 0;">
        <div class="font-en" style="font-size:clamp(28px,5vw,38px);font-weight:800;">${esc(w.en)}</div>
        ${w.ipa ? `<div class="font-ipa" style="color:var(--text-muted);margin-top:4px;">${esc(w.ipa)}</div>` : ''}
        ${w.exEn ? `<div class="font-en" style="font-size:13px;color:var(--text-muted);margin-top:8px;">${esc(w.exEn)}</div>` : ''}
      </div>
      <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:12px;">
        <button type="button" id="fcSpkB1" class="btn soft sm">🇺🇸 أمريكي</button>
        <button type="button" id="fcSpkB2" class="btn soft sm">🐢 بطيء</button>
        <button type="button" id="fcSpkB3" class="btn outline-primary sm">🔁 الاثنين</button>
      </div>`;

    $('fcSpkF')?.addEventListener('click', e => { e.stopPropagation(); enFirst ? speakWord(w.en, 'en-us') : speakWord(primaryArabic(w), 'ar-eg'); });
    $('fcSpkB1')?.addEventListener('click', e => { e.stopPropagation(); speakWord(w.en, 'en-us'); });
    $('fcSpkB2')?.addEventListener('click', e => { e.stopPropagation(); enFirst ? speakWord(primaryArabic(w), 'ar-eg') : speakWord(w.en, 'en-us', 0.65, 'بطيء'); });
    $('fcSpkB3')?.addEventListener('click', e => { e.stopPropagation(); speakBoth(w); });
  }

  // ==================== QUICK QUIZ (MULTIPLE CHOICE & LISTENING) ====================
  function startQuiz() {
    const src = $('quizSourceSelect').value;
    let pool = [];
    if (src === 'core') pool = [...CORE_WORDS];
    else if (src === 'favs') pool = state.favs.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]);
    else pool = CORE_WORDS.filter(w => w.cat === src);
    if (pool.length < 4) pool = [...CORE_WORDS];

    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 10);
    state.quiz.questions = shuffled.map(target => {
      const distractors = [];
      const used = new Set([target.idx]);
      while (distractors.length < 3) {
        const cand = CORE_WORDS[Math.floor(Math.random() * CORE_WORDS.length)];
        if (used.has(cand.idx)) continue;
        used.add(cand.idx);
        distractors.push(cand);
      }
      return {
        target,
        options: [target, ...distractors].sort(() => Math.random() - 0.5)
      };
    });
    state.quiz.index = 0;
    state.quiz.score = 0;
    state.quiz.streak = 0;
    state.quiz.answered = false;
    renderQuiz();
  }

  function renderQuiz() {
    const qz = state.quiz;
    const mode = $('quizModeSelect').value;
    $('quizBestText').textContent = `أعلى نتيجة: ${qz.best}`;
    $('quizScoreText').textContent = `النتيجة: ${qz.score} · السلسلة: ${qz.streak} 🔥`;

    if (!qz.questions.length || qz.index >= qz.questions.length) {
      const total = qz.questions.length || 10;
      const pct = Math.round((qz.score / total) * 100);
      $('quizProgressText').textContent = `انتهى الاختبار!`;
      $('quizProgressBar').style.width = '100%';
      $('quizBody').innerHTML = `
        <div style="display:flex;flex-direction:column;gap:14px;align-items:center;padding:12px 0;">
          <div style="font-size:44px;">${pct >= 80 ? '🏆' : (pct >= 50 ? '👏' : '💪')}</div>
          <div style="font-size:24px;font-weight:800;">نتيجتك: ${qz.score} من ${total} (${pct}%)</div>
          <p style="margin:0;color:var(--text-muted);font-size:14px;">${pct >= 80 ? 'ممتاز جداً! حصيلتك اللغوية قوية.' : 'أداء رائع! جرّب جولة جديدة لترفع نتيجتك.'}</p>
          <button type="button" id="quizPlayAgain" class="btn primary">🔄 جولة جديدة</button>
        </div>`;
      $('quizPlayAgain')?.addEventListener('click', startQuiz);
      return;
    }

    const q = qz.questions[qz.index];
    $('quizProgressText').textContent = `سؤال ${qz.index + 1} من ${qz.questions.length}`;
    $('quizProgressBar').style.width = `${Math.round(((qz.index + 1) / qz.questions.length) * 100)}%`;

    let promptHtml = '';
    if (mode === 'en-ar') {
      promptHtml = `
        <div style="font-size:13px;color:var(--text-muted);">اختر المعنى العربي الصحيح لكلمة:</div>
        <div class="font-en" style="font-size:clamp(30px,5vw,42px);font-weight:800;">${esc(q.target.en)}</div>
        <div style="display:flex;justify-content:center;gap:8px;">
          <button type="button" id="quizSpeakBtn" class="btn soft sm">🔊 استمع</button>
          <span class="font-ipa" style="color:var(--text-muted);align-self:center;font-size:13px;">${esc(q.target.ipa || '')}</span>
        </div>`;
    } else if (mode === 'ar-en') {
      promptHtml = `
        <div style="font-size:13px;color:var(--text-muted);">اختر الكلمة الإنجليزية الصحيحة لمعنى:</div>
        <div style="font-size:clamp(24px,4.5vw,34px);font-weight:800;">${esc(formatAr(primaryArabic(q.target)))}</div>
        <button type="button" id="quizSpeakBtn" class="btn soft sm" style="align-self:center;">🔊 استمع عربي</button>`;
    } else {
      promptHtml = `
        <div style="font-size:13px;color:var(--text-muted);">🎧 استمع للكلمة الإنجليزية واختر معناها العربي:</div>
        <div style="display:flex;justify-content:center;gap:10px;padding:8px 0;">
          <button type="button" id="quizSpeakBtn" class="btn primary">🔊 استمع للكلمة</button>
          <button type="button" id="quizSpeakSlowBtn" class="btn soft">🐢 بطيء</button>
        </div>`;
    }

    $('quizBody').innerHTML = `
      <div style="display:flex;flex-direction:column;gap:10px;">${promptHtml}</div>
      <div class="quiz-options" style="margin-top:18px;">
        ${q.options.map(opt => `
          <button type="button" class="quiz-opt ${mode === 'ar-en' ? 'font-en' : ''}" data-qopt="${opt.idx}">
            ${esc(mode === 'ar-en' ? opt.en : formatAr(primaryArabic(opt)))}
          </button>`).join('')}
      </div>
      <div id="quizFeedback" style="min-height:24px;margin-top:10px;font-size:13.5px;font-weight:700;"></div>
      <div style="display:flex;justify-content:center;margin-top:6px;">
        <button type="button" id="quizNextBtn" class="btn primary sm hidden">السؤال التالي ←</button>
      </div>`;

    $('quizSpeakBtn')?.addEventListener('click', () => {
      if (mode === 'ar-en') speakWord(primaryArabic(q.target), 'ar-eg');
      else speakWord(q.target.en, 'en-us');
    });
    $('quizSpeakSlowBtn')?.addEventListener('click', () => speakWord(q.target.en, 'en-us', 0.65, 'بطيء'));
    if (mode === 'listen' && !qz.answered) setTimeout(() => speakWord(q.target.en, 'en-us'), 180);

    $('quizBody').querySelectorAll('[data-qopt]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (qz.answered) return;
        qz.answered = true;
        const picked = Number(btn.dataset.qopt);
        const ok = picked === q.target.idx;
        if (ok) {
          qz.score++; qz.streak++;
          if (qz.score > qz.best) { qz.best = qz.score; saveJSON('qamoos_quiz_best', qz.best); }
          btn.classList.add('correct');
          $('quizFeedback').style.color = 'var(--success)';
          $('quizFeedback').textContent = `إجابة صحيحة! ${q.target.en} = ${formatAr(primaryArabic(q.target))} ✓`;
        } else {
          qz.streak = 0;
          btn.classList.add('wrong');
          $('quizBody').querySelector(`[data-qopt="${q.target.idx}"]`)?.classList.add('correct');
          $('quizFeedback').style.color = 'var(--danger)';
          $('quizFeedback').textContent = `الإجابة الصحيحة: ${q.target.en} = ${formatAr(primaryArabic(q.target))}`;
        }
        $('quizBody').querySelectorAll('[data-qopt]').forEach(x => x.disabled = true);
        $('quizScoreText').textContent = `النتيجة: ${qz.score} · السلسلة: ${qz.streak} 🔥`;
        $('quizBestText').textContent = `أعلى نتيجة: ${qz.best}`;
        $('quizNextBtn').classList.remove('hidden');
        speakWord(q.target.en, 'en-us');
      });
    });

    $('quizNextBtn')?.addEventListener('click', () => {
      qz.index++; qz.answered = false; renderQuiz();
    });
  }

  // ==================== ONLINE LOOKUP & READER ====================
  async function openOnlineLookup(qRaw) {
    const q = (qRaw || state.query || '').trim();
    if (!q) return;
    $('onlineLookupModal').classList.remove('hidden');
    const body = $('onlineModalBody');
    body.innerHTML = `<div style="text-align:center;padding:30px;color:var(--text-muted);">جاري جلب معلومات "${esc(q)}" أونلاين...</div>`;
    const isAr = isArabicText(q);
    let trans = null, entry = null, ok = false;
    try {
      const c = new AbortController(); const t = setTimeout(() => c.abort(), 5000);
      const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${isAr ? 'ar|en' : 'en|ar'}`, { signal: c.signal });
      clearTimeout(t);
      if (r.ok) { ok = true; trans = (await r.json())?.responseData?.translatedText || null; }
    } catch {}
    if (!isAr && !q.includes(' ')) { entry = await fetchDictApi(q); if (entry) ok = true; }
    if (!ok) {
      body.innerHTML = `<div class="empty-box"><div style="font-size:28px;">📡</div><p style="font-weight:700;">لا يوجد اتصال بالإنترنت حالياً</p><p style="font-size:12.5px;color:var(--text-muted);">القاموس المحلي (${DICT.length.toLocaleString('en-US')} كلمة) يعمل أوفلاين بالكامل!</p><button type="button" id="olSpk" class="btn primary sm">🔊 اسمع "${esc(q)}"</button></div>`;
      $('olSpk')?.addEventListener('click', () => speakWord(q, isAr ? 'ar-eg' : 'en-us'));
      return;
    }
    const ipa = entry?.phonetic || entry?.phonetics?.find(p => p.text)?.text || '';
    body.innerHTML = `
      <div class="def-box" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div><div class="${isAr ? '' : 'font-en'}" style="font-size:24px;font-weight:800;">${esc(q)}</div>${ipa ? `<div class="font-ipa" style="font-size:12.5px;color:var(--text-muted);">${esc(ipa)}</div>` : ''}</div>
          <button type="button" id="olSpkQ" class="btn soft sm">🔊 نطق</button>
        </div>
        ${trans ? `<div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;"><div><div style="font-size:12px;color:var(--text-muted);">الترجمة:</div><div class="${isAr ? 'font-en' : ''}" style="font-size:20px;font-weight:800;">${esc(trans)}</div></div><button type="button" id="olSpkT" class="btn primary sm">🔊 نطق</button></div>` : ''}
      </div>
      ${(entry?.meanings || []).slice(0, 3).map(m => `<div><h3 class="section-label font-en" style="color:var(--primary);text-transform:uppercase;">${esc(m.partOfSpeech)}</h3><ul style="margin:0;padding-right:18px;display:flex;flex-direction:column;gap:6px;" class="font-en">${(m.definitions || []).slice(0, 3).map(d => `<li>${esc(d.definition)}${d.example ? `<div style="font-size:12.5px;color:var(--text-muted);">“${esc(d.example)}”</div>` : ''}</li>`).join('')}</ul></div>`).join('')}`;
    $('olSpkQ')?.addEventListener('click', () => speakWord(q, isAr ? 'ar-eg' : 'en-us'));
    $('olSpkT')?.addEventListener('click', () => speakWord(trans, isAr ? 'en-us' : 'ar-eg'));
  }

  function updateReaderMatches() {
    const txt = $('readerInput').value.trim();
    if (!txt || isArabicText(txt)) { $('readerMatchesWrap').classList.add('hidden'); return; }
    const tokens = [...new Set((txt.toLowerCase().match(/[a-z][a-z'-]{1,}/g) || []))];
    const found = [];
    for (const tok of tokens) {
      const idx = KEY_TO_IDX.get(tok);
      if (idx !== undefined) found.push(DICT[idx]);
      if (found.length >= 24) break;
    }
    if (!found.length) { $('readerMatchesWrap').classList.add('hidden'); return; }
    $('readerMatchesWrap').classList.remove('hidden');
    $('readerMatchesChips').innerHTML = found.map(w =>
      `<button type="button" class="jump-chip" data-rw="${w.idx}" style="display:inline-flex;gap:6px;align-items:center;"><span class="font-en">${esc(w.en)}</span><span style="color:var(--text-muted);">—</span><span>${esc(formatAr(primaryArabic(w)))}</span></button>`
    ).join('');
    $('readerMatchesChips').querySelectorAll('[data-rw]').forEach(b => b.addEventListener('click', () => speakBoth(DICT[Number(b.dataset.rw)])));
  }

  async function translateReader() {
    const txt = $('readerInput').value.trim();
    if (!txt) { showToast('اكتب نصاً أولاً.'); return; }
    const isAr = isArabicText(txt);
    $('readerOutputWrap').classList.remove('hidden');
    $('readerOutputText').textContent = 'جاري الترجمة...';
    $('readerOutputNote').textContent = '';
    try {
      const c = new AbortController(); const t = setTimeout(() => c.abort(), 6000);
      const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(txt)}&langpair=${isAr ? 'ar|en' : 'en|ar'}`, { signal: c.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error();
      const translated = (await r.json())?.responseData?.translatedText || '';
      if (!translated) throw new Error();
      $('readerOutputText').textContent = translated;
      $('readerOutputText').dir = isAr ? 'ltr' : 'rtl';
      $('readerOutputText').dataset.lang = isAr ? 'en-us' : 'ar-eg';
      $('readerOutputNote').textContent = 'تمت الترجمة بنجاح — اضغط "استمع" لسماعها بوضوح.';
    } catch {
      $('readerOutputText').dir = 'rtl';
      $('readerOutputText').textContent = 'الترجمة الكاملة للجمل تتطلب اتصالاً بالإنترنت.';
      $('readerOutputText').dataset.lang = 'ar-eg';
      $('readerOutputNote').textContent = 'يمكنك سماع النص الكامل بالأزرار أعلاه، ومراجعة معاني الكلمات الفردية أوفلاين.';
    }
  }

  // ==================== TABS & VOICE SEARCH ====================
  function switchTab(id) {
    state.tab = id;
    document.querySelectorAll('main > section').forEach(s => s.classList.add('hidden'));
    $(`tab-${id}`).classList.remove('hidden');
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
    if (id === 'favs') renderFavorites();
    if (id === 'history') renderHistory();
    if (id === 'cards' && !state.fcDeck.length) buildFcDeck();
    if (id === 'quiz' && !state.quiz.questions.length) startQuiz();
    if (id === 'reader') updateReaderMatches();
  }

  function startVoiceSearch() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast('البحث الصوتي غير مدعوم — جرّب Chrome أو Edge.'); return; }
    const btn = $('voiceSearchBtn');
    const rec = new SR();
    rec.lang = state.dir === 'ar-en' ? 'ar-EG' : 'en-US';
    rec.interimResults = false;
    btn.classList.add('mic-active');
    showToast(rec.lang.startsWith('ar') ? 'تحدّث بالعربية الآن...' : 'Speak an English word...', 2400);
    rec.onresult = e => {
      const s = (e.results?.[0]?.[0]?.transcript || '').replace(/\.$/, '').trim();
      if (s) applyQuery(s);
    };
    rec.onerror = () => showToast('لم يُسمَع الصوت بوضوح، حاول مجدداً.');
    rec.onend = () => btn.classList.remove('mic-active');
    try { rec.start(); } catch { btn.classList.remove('mic-active'); }
  }

  // ==================== SETTINGS ====================
  function syncSettingsUI() {
    $('rateRange').value = state.settings.rate;
    $('rateValueLabel').textContent = `${Number(state.settings.rate).toFixed(2).replace(/\.00$/, '.0')}×`;
    $('pitchRange').value = state.settings.pitch;
    $('pitchValueLabel').textContent = Number(state.settings.pitch).toFixed(2).replace(/\.00$/, '.0');
    $('gapRange').value = state.settings.gap;
    $('gapValueLabel').textContent = `${Number(state.settings.gap).toFixed(1)}s`;
    $('tashkeelSettingToggle').checked = !!state.settings.showTashkeel;
    $('autoSpeakToggle').checked = !!state.settings.autoSpeak;
    $('onlineAudioToggle').checked = !!state.settings.onlineAudio;
    $('autoEnrichToggle').checked = !!state.settings.autoEnrich;
    $('tashkeelDot').classList.toggle('on', !!state.settings.showTashkeel);
  }
  function saveSettings() {
    saveJSON('qamoos_settings', state.settings);
    syncSettingsUI(); renderWOTD(); renderWordList(); renderDetail();
    if (state.tab === 'cards') renderFlashcard();
  }

  // ==================== PWA INSTALL + AUTO UPDATE BANNER ====================
  function setupPWA() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
        try { reg.update(); } catch {}
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && navigator.onLine) {
            try { reg.update(); } catch {}
          }
        });
        if (reg.waiting) { state.waitingSW = reg.waiting; $('updateBanner').classList.remove('hidden'); }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              state.waitingSW = nw;
              $('updateBanner').classList.remove('hidden');
            }
          });
        });
      }).catch(() => {});

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) { refreshing = true; location.reload(); }
      });
    }

    $('applyUpdateBtn').addEventListener('click', () => {
      if (state.waitingSW) state.waitingSW.postMessage({ type: 'SKIP_WAITING' });
      else location.reload();
    });
    $('dismissUpdateBtn').addEventListener('click', () => $('updateBanner').classList.add('hidden'));

    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault(); state.deferredInstallPrompt = e; $('installPwaBtn').classList.remove('hidden');
    });
    $('installPwaBtn').addEventListener('click', async () => {
      const p = state.deferredInstallPrompt; if (!p) return;
      p.prompt();
      const { outcome } = await p.userChoice;
      if (outcome === 'accepted') showToast('تم تثبيت القاموس الناطق على جهازك 🎉');
      state.deferredInstallPrompt = null; $('installPwaBtn').classList.add('hidden');
    });

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (isIos && !isStandalone && !loadJSON('qamoos_ios_dismissed', false)) $('iosInstallHint').classList.remove('hidden');
    $('dismissIosHint').addEventListener('click', () => { $('iosInstallHint').classList.add('hidden'); saveJSON('qamoos_ios_dismissed', true); });
  }

  // ==================== INIT ====================
  function init() {
    applyTheme();
    $('wordCountBadge').textContent = `${DICT.length.toLocaleString('en-US')} كلمة وتعبير`;
    $('scopeSelect').options[0].textContent = `الكل (${DICT.length.toLocaleString('en-US')})`;
    $('scopeSelect').options[1].textContent = `القاموس المميز (${CORE_WORDS.length})`;
    $('fcSourceSelect').options[1].textContent = `كل القاموس المميز (${CORE_WORDS.length})`;
    $('quizSourceSelect').options[0].textContent = `القاموس المميز (${CORE_WORDS.length})`;

    updateFavBadge(); syncSettingsUI();
    renderCategoryChips(); renderAlphaRow(); renderDirButtons();
    renderWOTD(); runSearch(); renderDetail(); setupPWA();

    const hash = (location.hash || '').replace('#', '');
    if (['dict', 'favs', 'history', 'cards', 'quiz', 'reader'].includes(hash)) switchTab(hash);

    loadVoices();
    if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = loadVoices;

    $('themeToggleBtn').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveJSON('qamoos_theme', state.theme); applyTheme();
    });
    document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

    let searchTimer = null;
    const input = $('searchInput');
    input.addEventListener('input', () => {
      state.query = input.value;
      $('clearSearchBtn').classList.toggle('hidden', !state.query);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 70);
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        clearTimeout(searchTimer); runSearch();
        if (state.results.length) selectWord(state.results[0].idx, true);
        else if (state.query.trim()) openOnlineLookup(state.query.trim());
      }
    });
    $('clearSearchBtn').addEventListener('click', () => { input.value = ''; state.query = ''; $('clearSearchBtn').classList.add('hidden'); runSearch(); input.focus(); });
    $('voiceSearchBtn').addEventListener('click', startVoiceSearch);
    $('loadMoreBtn').addEventListener('click', () => { state.shownCount += PAGE_SIZE; renderWordList(); });
    document.querySelectorAll('.dir-btn').forEach(b => b.addEventListener('click', () => { state.dir = b.dataset.dir; renderDirButtons(); runSearch(); }));
    $('scopeSelect').addEventListener('change', e => { state.scope = e.target.value; runSearch(); });
    $('emptyLookupOnlineBtn').addEventListener('click', () => openOnlineLookup(state.query));
    $('emptySpeakQueryBtn').addEventListener('click', () => { const q = state.query.trim(); if (q) speakWord(q, isArabicText(q) ? 'ar-eg' : 'en-us'); });

    $('wotdOpenBtn').addEventListener('click', () => selectWord(state.wotdIdx, true));
    $('wotdSpeakEn').addEventListener('click', () => speakWord(DICT[state.wotdIdx].en, 'en-us'));
    $('wotdSpeakAr').addEventListener('click', () => speakWord(primaryArabic(DICT[state.wotdIdx]), 'ar-eg'));
    $('wotdRandomBtn').addEventListener('click', () => { state.wotdIdx = Math.floor(Math.random() * CORE_WORDS.length); renderWOTD(); });

    $('stopSpeakingBtn').addEventListener('click', stopAllAudio);
    $('tashkeelQuickBtn').addEventListener('click', () => {
      state.settings.showTashkeel = !state.settings.showTashkeel; saveSettings();
      showToast(state.settings.showTashkeel ? 'تم تفعيل التشكيل العربي' : 'تم إخفاء التشكيل');
    });

    // Audio settings modal
    const modal = $('audioSettingsModal');
    const openSet = () => { loadVoices(); syncSettingsUI(); modal.classList.remove('hidden'); };
    $('openAudioSettingsBtn').addEventListener('click', openSet);
    $('openHelpFromNotice').addEventListener('click', openSet);
    $('closeAudioSettingsBtn').addEventListener('click', () => modal.classList.add('hidden'));
    $('saveAudioSettingsBtn').addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
    $('enVoiceSelect').addEventListener('change', e => { state.settings.enVoiceURI = e.target.value; saveSettings(); });
    $('arVoiceSelect').addEventListener('change', e => { state.settings.arVoiceURI = e.target.value; saveSettings(); });
    $('testEnVoiceBtn').addEventListener('click', () => speakTTS('Hello! Your English dictionary voice is crystal clear.', 'en-us', state.settings.rate, 'تجربة إنجليزي'));
    $('testArVoiceBtn').addEventListener('click', () => speakTTS('مَرْحَباً بِكَ فِي القَامُوسِ النَّاطِق، هَذَا هُوَ الصَّوْتُ العَرَبِيّ.', 'ar-eg', state.settings.rate, 'تجربة عربي'));
    $('rateRange').addEventListener('input', e => { state.settings.rate = Number(e.target.value); saveSettings(); });
    document.querySelectorAll('.rate-preset').forEach(b => b.addEventListener('click', () => { state.settings.rate = Number(b.dataset.rate); saveSettings(); }));
    $('pitchRange').addEventListener('input', e => { state.settings.pitch = Number(e.target.value); saveSettings(); });
    $('gapRange').addEventListener('input', e => { state.settings.gap = Number(e.target.value); saveSettings(); });
    $('tashkeelSettingToggle').addEventListener('change', e => { state.settings.showTashkeel = e.target.checked; saveSettings(); });
    $('autoSpeakToggle').addEventListener('change', e => { state.settings.autoSpeak = e.target.checked; saveSettings(); });
    $('onlineAudioToggle').addEventListener('change', e => { state.settings.onlineAudio = e.target.checked; saveSettings(); });
    $('autoEnrichToggle').addEventListener('change', e => { state.settings.autoEnrich = e.target.checked; saveSettings(); });

    $('closeOnlineModalBtn').addEventListener('click', () => $('onlineLookupModal').classList.add('hidden'));
    $('onlineLookupModal').addEventListener('click', e => { if (e.target.id === 'onlineLookupModal') e.target.classList.add('hidden'); });

    // Favorites & Backup
    $('playAllFavsBtn').addEventListener('click', togglePlayAllFavs);
    $('copyFavsBtn').addEventListener('click', () => {
      const txt = state.favs.map(k => { const i = KEY_TO_IDX.get(k); return i !== undefined ? `${DICT[i].en} — ${formatAr(DICT[i].ar)}` : null; }).filter(Boolean).join('\n');
      if (!txt) return showToast('المفضلة فارغة.');
      navigator.clipboard?.writeText(txt).then(() => showToast('تم نسخ قائمة المفضلة!'));
    });
    $('exportBackupBtn').addEventListener('click', exportBackup);
    $('importBackupBtn').addEventListener('click', () => $('importBackupInput').click());
    $('importBackupInput').addEventListener('change', e => { importBackup(e.target.files?.[0]); e.target.value = ''; });
    $('clearFavsBtn').addEventListener('click', () => {
      state.favs = []; saveJSON('qamoos_favs', []); updateFavBadge(); renderFavorites(); renderWordList(); renderDetail(); showToast('تم مسح المفضلة');
    });

    $('clearHistoryBtn').addEventListener('click', () => { state.history = []; saveJSON('qamoos_history', []); renderHistory(); showToast('تم مسح السجل'); });

    // Flashcards SM-2
    $('fcSourceSelect').addEventListener('change', buildFcDeck);
    $('fcModeSelect').addEventListener('change', () => { state.fcFlipped = false; renderFlashcard(); });
    $('fcShuffleBtn').addEventListener('click', () => { state.fcDeck.sort(() => Math.random() - 0.5); state.fcIndex = 0; state.fcFlipped = false; renderFlashcard(); showToast('تم خلط البطاقات!'); });
    $('fcCard').addEventListener('click', () => { state.fcFlipped = !state.fcFlipped; renderFlashcard(); });
    $('fcPrevBtn').addEventListener('click', () => { if (!state.fcDeck.length) return; state.fcIndex = (state.fcIndex - 1 + state.fcDeck.length) % state.fcDeck.length; state.fcFlipped = false; renderFlashcard(); });
    $('fcNextBtn').addEventListener('click', () => { if (!state.fcDeck.length) return; state.fcIndex = (state.fcIndex + 1) % state.fcDeck.length; state.fcFlipped = false; renderFlashcard(); });
    $('fcHardBtn').addEventListener('click', () => gradeSm2('hard'));
    $('fcGoodBtn').addEventListener('click', () => gradeSm2('good'));
    $('fcEasyBtn').addEventListener('click', () => gradeSm2('easy'));

    // Quiz
    $('quizSourceSelect').addEventListener('change', startQuiz);
    $('quizModeSelect').addEventListener('change', startQuiz);
    $('quizRestartBtn').addEventListener('click', startQuiz);

    // Reader
    $('readerInput').addEventListener('input', updateReaderMatches);
    $('readerSampleEn').addEventListener('click', () => {
      $('readerInput').value = 'Knowledge is a wonderful habit. Listen carefully every morning to improve your pronunciation and achieve great success.';
      updateReaderMatches();
    });
    $('readerSampleAr').addEventListener('click', () => {
      $('readerInput').value = 'القِرَاءَةُ وَالاسْتِمَاعُ كُلَّ يَوْمٍ يُحَسِّنَانِ النُّطْقَ وَيَفْتَحَانِ أَبْوَابَ المَعْرِفَةِ وَالنَّجَاحِ.';
      updateReaderMatches();
    });
    $('readerSpeakUS').addEventListener('click', () => speakWord($('readerInput').value, 'en-us'));
    $('readerSpeakUK').addEventListener('click', () => speakWord($('readerInput').value, 'en-gb'));
    $('readerSpeakSlow').addEventListener('click', () => { const t = $('readerInput').value; speakWord(t, isArabicText(t) ? 'ar-eg' : 'en-us', 0.65, 'بطيء'); });
    $('readerSpeakAr').addEventListener('click', () => speakWord($('readerInput').value, 'ar-eg'));
    $('readerTranslateBtn').addEventListener('click', translateReader);
    $('readerSpeakOutBtn').addEventListener('click', () => { const el = $('readerOutputText'); if (el.textContent) speakWord(el.textContent, el.dataset.lang || 'ar-eg'); });
    $('readerCopyOutBtn').addEventListener('click', () => { const t = $('readerOutputText').textContent; if (t) navigator.clipboard?.writeText(t).then(() => showToast('تم نسخ الترجمة!')); });

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === '/') { e.preventDefault(); switchTab('dict'); input.focus(); return; }
      if (state.tab !== 'dict') return;
      const w = DICT[state.selectedIdx]; if (!w) return;
      const k = e.key.toLowerCase();
      if (k === 'e') speakWord(w.en, 'en-us');
      else if (k === 'a') speakWord(primaryArabic(w), 'ar-eg');
      else if (k === 's') speakWord(w.en, 'en-us', 0.65, 'بطيء');
      else if (k === 'b') speakBoth(w);
      else if (k === 'f') toggleFav(w.en);
      else if (k === 'escape') stopAllAudio();
    });
  }

  init();
})();
