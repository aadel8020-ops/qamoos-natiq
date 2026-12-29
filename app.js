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

  // ==================== TEXT HELPERS ====================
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

  // ==================== BUILD UNIFIED 87,400+ WORD INDEX ====================
  const CORE_RAW = Array.isArray(window.CORE_DICT_RAW) ? window.CORE_DICT_RAW : [];
  const EXTRA_RAW = Array.isArray(window.EXTRA_DICT) ? window.EXTRA_DICT : [];

  const DICT = [];
  const KEY_TO_IDX = new Map();

  for (let i = 0; i < CORE_RAW.length; i++) {
    const r = CORE_RAW[i];
    const enLower = r[0].toLowerCase();
    const arAltNorm = normalizeAr(r[4] + ' ' + (r[5] || ''));
    const entry = {
      idx: DICT.length,
      core: true,
      en: r[0],
      enL: enLower,
      ipa: r[1],
      arPhon: r[2],
      pos: r[3],
      ar: r[4],
      arN: arAltNorm,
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
    const en = pair[0];
    const ar = pair[1];
    const enL = en.toLowerCase();
    if (KEY_TO_IDX.has(enL)) continue;
    const entry = {
      idx: DICT.length,
      core: false,
      en,
      enL,
      ar,
      arN: normalizeAr(ar)
    };
    KEY_TO_IDX.set(enL, entry.idx);
    DICT.push(entry);
  }

  const CORE_WORDS = DICT.slice(0, CORE_RAW.length);

  // ==================== STATE ====================
  const state = {
    tab: 'dict',
    query: '',
    dir: 'auto',
    category: 'all',
    scope: 'all', // all | core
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
    // Flashcards
    fcDeck: [],
    fcIndex: 0,
    fcFlipped: false,
    fcKnown: new Set(loadJSON('qamoos_fc_known', [])),
    fcReview: new Set(loadJSON('qamoos_fc_review', [])),
    // Audio & Online Enrichment
    voices: [],
    playlistRunning: false,
    playlistStopFlag: false,
    currentAudioEl: null,
    speechSeqId: 0,
    enrichCache: new Map(),
    audioCache: new Map(),
    deferredInstallPrompt: null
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
      const hasAr = v.some(x => (x.lang || '').toLowerCase().startsWith('ar'));
      $('noArabicVoiceNotice').classList.toggle('hidden', hasAr);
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
      showNowSpeaking(word, langCode === 'en-gb' ? 'بريطاني (تسجيل بشري واضح)' : 'أمريكي (تسجيل بشري واضح)', audio.playbackRate);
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
          showToast('لا يوجد صوت عربي مُثبّت على جهازك — اضغط زر الصوت لمعرفة خطوات التفعيل.');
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

  function primaryArabic(entry) {
    return (entry?.ar || '').split('/')[0].trim();
  }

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

  // ==================== FAST SEARCH ENGINE (87,409 WORDS) ====================
  function runSearch() {
    const t0 = performance.now();
    const qRaw = state.query.trim();
    const qEn = qRaw.toLowerCase();
    const qAr = normalizeAr(qRaw);
    const detectAr = state.dir === 'ar-en' || (state.dir === 'auto' && isArabicText(qRaw));
    const onlyCore = state.scope === 'core' || state.category !== 'all';
    const source = onlyCore ? CORE_WORDS : DICT;

    const exact = [];
    const prefixCore = [];
    const prefixExtra = [];
    const sub = [];
    const maxCollect = 2000;

    for (let i = 0; i < source.length; i++) {
      const w = source[i];
      if (state.category !== 'all' && w.cat !== state.category) continue;
      if (state.letter && !qRaw && !w.enL.startsWith(state.letter)) continue;

      if (!qRaw) {
        if (w.core) prefixCore.push(w);
        else prefixExtra.push(w);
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

    // Sort prefix matches smartly: shorter words first when searching
    if (qRaw) {
      const byLen = (a, b) => a.en.length - b.en.length || a.enL.localeCompare(b.enL);
      prefixCore.sort(byLen);
      prefixExtra.sort(byLen);
      sub.sort((a, b) => (b.core - a.core) || (a.en.length - b.en.length));
    } else if (state.letter) {
      prefixCore.sort((a, b) => a.enL.localeCompare(b.enL));
    }

    state.results = qRaw
      ? [...exact, ...prefixCore, ...prefixExtra, ...sub]
      : [...prefixCore, ...prefixExtra];
    state.shownCount = PAGE_SIZE;

    const dt = (performance.now() - t0).toFixed(1);
    $('searchTimeText').textContent = `${dt} ms`;
    renderWordList();
  }

  // ==================== FAVORITES & HISTORY ====================
  function isFav(en) { return state.favs.includes(en.toLowerCase()); }
  function toggleFav(en) {
    const k = en.toLowerCase();
    if (isFav(k)) {
      state.favs = state.favs.filter(x => x !== k);
      showToast('تمت الإزالة من المفضلة');
    } else {
      state.favs.unshift(k);
      showToast('تمت الإضافة للمفضلة ★');
    }
    saveJSON('qamoos_favs', state.favs);
    updateFavBadge();
    renderWordList();
    renderDetail();
    if (state.tab === 'favs') renderFavorites();
  }
  function addHistory(en) {
    const k = en.toLowerCase();
    state.history = [k, ...state.history.filter(x => x !== k)].slice(0, 60);
    saveJSON('qamoos_history', state.history);
  }
  function updateFavBadge() { $('favCountBadge').textContent = state.favs.length; }

  // ==================== RENDERING ====================
  function renderCategoryChips() {
    $('categoryChips').innerHTML = CATEGORIES.map(c =>
      `<button type="button" data-cat="${c.id}" class="chip ${state.category === c.id ? 'active' : ''}">${c.label}</button>`
    ).join('');
    $('categoryChips').querySelectorAll('[data-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.category = btn.dataset.cat;
        if (state.category !== 'all') state.letter = '';
        renderCategoryChips();
        renderAlphaRow();
        runSearch();
      });
    });
  }

  function renderAlphaRow() {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    $('alphaRow').innerHTML =
      `<button type="button" data-let="" class="alpha-btn ${state.letter === '' ? 'active' : ''}">All</button>` +
      letters.map(l => {
        const low = l.toLowerCase();
        return `<button type="button" data-let="${low}" class="alpha-btn ${state.letter === low ? 'active' : ''}">${l}</button>`;
      }).join('');
    $('alphaRow').querySelectorAll('[data-let]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.letter = btn.dataset.let;
        if (state.letter) {
          state.category = 'all';
          state.query = '';
          $('searchInput').value = '';
          $('clearSearchBtn').classList.add('hidden');
          renderCategoryChips();
        }
        renderAlphaRow();
        runSearch();
      });
    });
  }

  function renderDirButtons() {
    document.querySelectorAll('.dir-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.dir === state.dir);
    });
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
    const cappedNote = (!state.query.trim() && total >= 2000) ? ' (أول 2,000 من ' + DICT.length.toLocaleString('en-US') + ')' : '';
    $('resultsCountText').textContent = `${total.toLocaleString('en-US')} نتيجة${cappedNote}`;

    const container = $('wordListContainer');
    const emptyEl = $('emptySearchState');
    const moreWrap = $('loadMoreWrap');

    if (!total) {
      container.innerHTML = '';
      moreWrap.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    const slice = list.slice(0, state.shownCount);
    container.innerHTML = slice.map(w => {
      const sel = w.idx === state.selectedIdx;
      const fav = isFav(w.en);
      return `
        <div class="word-row ${sel ? 'selected' : ''}" data-idx="${w.idx}" role="button" tabindex="0">
          <div class="word-row-main">
            <div class="word-row-top">
              <span class="word-row-en font-en">${esc(w.en)}</span>
              ${w.core ? `<span class="tag-mini rich">${esc(w.lvl)}</span>` : ''}
              ${fav ? '<span class="star-mini" title="مفضلة">★</span>' : ''}
            </div>
            <div class="word-row-ar">${esc(formatAr(w.ar))}</div>
          </div>
          <div class="row-btns">
            <button type="button" class="mini-spk" data-qen="${w.idx}" title="استماع إنجليزي">🇺🇸</button>
            <button type="button" class="mini-spk" data-qar="${w.idx}" title="استماع عربي">🔊</button>
          </div>
        </div>`;
    }).join('');

    if (total > state.shownCount) {
      moreWrap.classList.remove('hidden');
      $('loadMoreBtn').textContent = `عرض المزيد (${state.shownCount} من ${total.toLocaleString('en-US')})`;
    } else {
      moreWrap.classList.add('hidden');
    }

    container.querySelectorAll('.word-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        selectWord(Number(row.dataset.idx), true);
      });
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectWord(Number(row.dataset.idx), true);
        }
      });
    });
    container.querySelectorAll('[data-qen]').forEach(b => {
      b.addEventListener('click', e => {
        e.stopPropagation();
        const w = DICT[Number(b.dataset.qen)];
        if (w) speakWord(w.en, 'en-us');
      });
    });
    container.querySelectorAll('[data-qar]').forEach(b => {
      b.addEventListener('click', e => {
        e.stopPropagation();
        const w = DICT[Number(b.dataset.qar)];
        if (w) speakWord(primaryArabic(w), 'ar-eg');
      });
    });
  }

  function selectWord(idx, openMobile = false) {
    const w = DICT[idx];
    if (!w) return;
    state.selectedIdx = idx;
    addHistory(w.en);
    if (openMobile) {
      const wrap = $('masterDetailWrap');
      wrap.classList.remove('mobile-detail-closed');
      wrap.classList.add('mobile-detail-open');
    }
    renderWordList();
    renderDetail();
    if (state.settings.autoSpeak) speakWord(w.en, 'en-us');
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
              ` : `
                <span class="badge">القاموس الموسّع · ArabEyes</span>
              `}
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
            <strong style="color:var(--text);">🔊 الاستماع الصوتي الواضح (عربي وإنجليزي)</strong>
            <span class="hide-sm">اختصارات: E أمريكي · A عربي · S بطيء · B الاثنين</span>
          </div>
          <div class="audio-btns">
            <button id="speakUSBtn" type="button" class="btn primary">🇺🇸 استمع (أمريكي)</button>
            <button id="speakUKBtn" type="button" class="btn soft">🇬🇧 استمع (بريطاني)</button>
            <button id="speakSlowBtn" type="button" class="btn">🐢 بطيء 0.65×</button>
            <button id="speakARBtn" type="button" class="btn soft">🇪🇬 استمع عربي</button>
            <button id="speakBothBtn" type="button" class="btn outline-primary">🔁 استمع للاثنين</button>
          </div>
        </div>

        <div>
          <h3 class="section-label">المعنى بالعربية (اضغط على أي معنى لسماع نطقه)</h3>
          <div class="meanings-wrap">
            ${meanings.map((m, i) => `
              <button type="button" class="meaning-pill" data-arm="${esc(m)}">
                ${meanings.length > 1 ? `<span class="meaning-num">${i + 1}</span>` : ''}
                <span>${esc(formatAr(m))}</span>
                <span style="font-size:13px;opacity:0.65;">🔊</span>
              </button>
            `).join('')}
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
              ${w.syns.length ? `
                <div class="syn-box">
                  <h3 class="section-label">مرادفات (Synonyms)</h3>
                  <div class="syn-chips">
                    ${w.syns.map(s => `<button type="button" class="jump-chip font-en" data-jump="${esc(s)}">${esc(s)}</button>`).join('')}
                  </div>
                </div>` : ''}
              ${w.ants.length ? `
                <div class="syn-box">
                  <h3 class="section-label">أضداد (Antonyms)</h3>
                  <div class="syn-chips">
                    ${w.ants.map(a => `<button type="button" class="jump-chip font-en" data-jump="${esc(a)}">${esc(a)}</button>`).join('')}
                  </div>
                </div>` : ''}
            </div>
          ` : ''}
        ` : `
          <div id="extraEnrichBox"></div>
        `}

        <div class="detail-footer">
          <button id="detailOnlineMoreBtn" type="button" class="link-btn">🌐 عرض تعريفات وأمثلة وترجمة إضافية أونلاين</button>
          <span class="font-en">#${w.idx + 1} / ${DICT.length.toLocaleString('en-US')}</span>
        </div>
      </div>
    `;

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
    $('speakSlowBtn').addEventListener('click', () => speakWord(w.en, 'en-us', 0.65, 'نُطق بطيء للتعلم'));
    $('speakARBtn').addEventListener('click', () => speakWord(primaryArabic(w), 'ar-eg'));
    $('speakBothBtn').addEventListener('click', () => speakBoth(w));
    $('speakDefBtn')?.addEventListener('click', () => speakWord(w.enDef, 'en-us'));
    $('speakExEnBtn')?.addEventListener('click', () => speakWord(w.exEn, 'en-us'));
    $('speakExSlowBtn')?.addEventListener('click', () => speakWord(w.exEn, 'en-us', 0.65, 'جملة ببطء'));
    $('speakExArBtn')?.addEventListener('click', () => speakWord(w.exAr, 'ar-eg'));
    $('detailOnlineMoreBtn').addEventListener('click', () => openOnlineLookup(w.en));

    $('detailContent').querySelectorAll('[data-arm]').forEach(b => {
      b.addEventListener('click', () => speakWord(b.dataset.arm, 'ar-eg'));
    });
    $('detailContent').querySelectorAll('[data-jump]').forEach(b => {
      b.addEventListener('click', () => {
        const target = KEY_TO_IDX.get(b.dataset.jump.toLowerCase());
        if (target !== undefined) selectWord(target, true);
        else speakWord(b.dataset.jump, 'en-us');
      });
    });

    // Silently enrich non-core words with IPA, definitions & examples when online
    if (!w.core && state.settings.autoEnrich && navigator.onLine && !w.en.includes(' ')) {
      const currentIdx = w.idx;
      fetchDictApi(w.en).then(data => {
        if (!data || state.selectedIdx !== currentIdx) return;
        const ipa = data.phonetic || data.phonetics?.find(p => p.text)?.text || '';
        const pWrap = $('phoneticsWrap');
        if (ipa && pWrap && !pWrap.querySelector('.font-ipa')) {
          pWrap.insertAdjacentHTML('afterbegin', `<span class="phon-pill font-ipa">${esc(ipa)}</span>`);
        }
        const box = $('extraEnrichBox');
        if (!box) return;
        const meaningsList = (data.meanings || []).slice(0, 2);
        if (!meaningsList.length) return;
        box.innerHTML = meaningsList.map(m => {
          const defs = (m.definitions || []).slice(0, 2);
          return `
            <div style="margin-bottom:10px;">
              <h3 class="section-label font-en" style="color:var(--primary);text-transform:uppercase;">${esc(m.partOfSpeech)}</h3>
              <div class="def-box font-en" style="display:flex;flex-direction:column;gap:8px;">
                ${defs.map(d => `
                  <div>
                    <div>${esc(d.definition)}</div>
                    ${d.example ? `<div style="font-size:13px;color:var(--text-muted);margin-top:3px;">“${esc(d.example)}”</div>` : ''}
                  </div>
                `).join('')}
              </div>
            </div>`;
        }).join('');
      });
    }
  }

  function renderCardGrid(containerId, words, emptyText, isFavTab = false) {
    const el = $(containerId);
    if (!words.length) {
      el.innerHTML = `<div class="card empty-box" style="grid-column:1/-1;color:var(--text-muted);">${emptyText}</div>`;
      return;
    }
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
      </div>
    `).join('');

    el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
      switchTab('dict');
      selectWord(Number(b.dataset.open), true);
    }));
    el.querySelectorAll('[data-pen]').forEach(b => b.addEventListener('click', () => speakWord(DICT[Number(b.dataset.pen)].en, 'en-us')));
    el.querySelectorAll('[data-par]').forEach(b => b.addEventListener('click', () => speakWord(primaryArabic(DICT[Number(b.dataset.par)]), 'ar-eg')));
    el.querySelectorAll('[data-pboth]').forEach(b => b.addEventListener('click', () => speakBoth(DICT[Number(b.dataset.pboth)])));
    el.querySelectorAll('[data-unfav]').forEach(b => b.addEventListener('click', () => toggleFav(b.dataset.unfav)));
  }

  function renderFavorites() {
    const words = state.favs.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]);
    renderCardGrid('favsContainer', words, 'لا توجد كلمات في المفضلة بعد. اضغط ☆ بجانب أي كلمة لحفظها هنا.', true);
  }
  function renderHistory() {
    const words = state.history.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]);
    renderCardGrid('historyContainer', words, 'سجل البحث فارغ حالياً.');
  }

  async function togglePlayAllFavs() {
    if (state.playlistRunning) { stopAllAudio(); return; }
    const words = state.favs.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]);
    if (!words.length) { showToast('أضف كلمات إلى المفضلة أولاً.'); return; }
    stopAllAudio();
    state.playlistRunning = true;
    state.playlistStopFlag = false;
    $('playAllFavsBtn').textContent = '⏹ إيقاف القائمة';
    const seq = state.speechSeqId;
    for (let i = 0; i < words.length; i++) {
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      const w = words[i];
      await speakTTS(w.en, 'en-us', state.settings.rate, `قائمة ${i + 1}/${words.length} · إنجليزي`);
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      await new Promise(r => setTimeout(r, (state.settings.gap ?? 0.6) * 1000));
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      await speakTTS(primaryArabic(w), 'ar-eg', Math.max(0.7, state.settings.rate * 0.95), `قائمة ${i + 1}/${words.length} · عربي`);
      if (state.playlistStopFlag || seq !== state.speechSeqId) break;
      await new Promise(r => setTimeout(r, 650));
    }
    state.playlistRunning = false;
    $('playAllFavsBtn').textContent = '▶ تشغيل الكل (إنجليزي ← عربي)';
    if (!state.playlistStopFlag) showToast('انتهت القائمة الصوتية 🎉');
  }

  // ==================== FLASHCARDS ====================
  function buildFcDeck() {
    const src = $('fcSourceSelect').value;
    if (src === 'core') state.fcDeck = [...CORE_WORDS];
    else if (src === 'favs') state.fcDeck = state.favs.map(k => KEY_TO_IDX.get(k)).filter(i => i !== undefined).map(i => DICT[i]);
    else if (src === 'random100') {
      const picked = new Set();
      while (picked.size < Math.min(100, DICT.length)) picked.add(Math.floor(Math.random() * DICT.length));
      state.fcDeck = [...picked].map(i => DICT[i]);
    } else state.fcDeck = CORE_WORDS.filter(w => w.cat === src);
    state.fcIndex = 0;
    state.fcFlipped = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    $('fcCard').classList.toggle('is-flipped', state.fcFlipped);
    if (!state.fcDeck.length) {
      $('fcCounterText').textContent = 'لا توجد بطاقات';
      $('fcProgressBar').style.width = '0%';
      $('fcFront').innerHTML = '<div style="margin:auto;color:var(--text-muted);">اختر مجموعة أخرى أو أضف كلمات للمفضلة.</div>';
      $('fcBack').innerHTML = '';
      return;
    }
    const w = state.fcDeck[state.fcIndex];
    const enFirst = $('fcModeSelect').value === 'en-ar';
    const pct = Math.round(((state.fcIndex + 1) / state.fcDeck.length) * 100);
    $('fcCounterText').textContent = `بطاقة ${state.fcIndex + 1} من ${state.fcDeck.length}`;
    $('fcStatsText').textContent = `تم حفظ: ${state.fcKnown.size} · للمراجعة: ${state.fcReview.size}`;
    $('fcProgressBar').style.width = `${pct}%`;

    const badge = state.fcKnown.has(w.en)
      ? '<span class="badge" style="color:var(--success);">✓ محفوظة</span>'
      : state.fcReview.has(w.en)
        ? '<span class="badge" style="color:var(--warning);">↺ مراجعة</span>' : '';

    $('fcFront').innerHTML = enFirst ? `
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);">
        <span>${w.core ? (CAT_LABELS[w.cat] + ' · ' + w.lvl) : 'القاموس الموسّع'}</span>${badge}
      </div>
      <div style="margin:auto;padding:12px 0;">
        <div class="font-en" style="font-size:clamp(28px,5vw,38px);font-weight:800;">${esc(w.en)}</div>
        ${w.ipa ? `<div class="font-ipa" style="color:var(--text-muted);margin-top:6px;">${esc(w.ipa)}</div>` : ''}
        ${w.arPhon ? `<div style="font-size:13px;color:var(--text-muted);margin-top:3px;">(${esc(w.arPhon)})</div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:12px;">
        <button type="button" id="fcSpkF" class="btn primary sm">🇺🇸 استمع</button>
        <span style="font-size:12px;color:var(--text-muted);">اضغط على البطاقة لقلبها</span>
      </div>` : `
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);">
        <span>${w.core ? (CAT_LABELS[w.cat] + ' · ' + w.lvl) : 'القاموس الموسّع'}</span>${badge}
      </div>
      <div style="margin:auto;padding:12px 0;">
        <div style="font-size:clamp(22px,4vw,30px);font-weight:800;">${esc(formatAr(w.ar))}</div>
        ${w.exAr ? `<div style="font-size:13px;color:var(--text-muted);margin-top:8px;">${esc(formatAr(w.exAr))}</div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:12px;">
        <button type="button" id="fcSpkF" class="btn primary sm">🔊 استمع عربي</button>
        <span style="font-size:12px;color:var(--text-muted);">اضغط على البطاقة لقلبها</span>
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

    $('fcSpkF')?.addEventListener('click', e => {
      e.stopPropagation();
      enFirst ? speakWord(w.en, 'en-us') : speakWord(primaryArabic(w), 'ar-eg');
    });
    $('fcSpkB1')?.addEventListener('click', e => { e.stopPropagation(); speakWord(w.en, 'en-us'); });
    $('fcSpkB2')?.addEventListener('click', e => {
      e.stopPropagation();
      enFirst ? speakWord(primaryArabic(w), 'ar-eg') : speakWord(w.en, 'en-us', 0.65, 'بطيء');
    });
    $('fcSpkB3')?.addEventListener('click', e => { e.stopPropagation(); speakBoth(w); });
  }

  // ==================== ONLINE LOOKUP MODAL ====================
  async function openOnlineLookup(qRaw) {
    const q = (qRaw || state.query || '').trim();
    if (!q) return;
    $('onlineLookupModal').classList.remove('hidden');
    const body = $('onlineModalBody');
    body.innerHTML = `<div style="text-align:center;padding:30px;color:var(--text-muted);">جاري جلب معلومات "${esc(q)}" أونلاين...</div>`;
    const isAr = isArabicText(q);
    let trans = null, entry = null, ok = false;

    try {
      const c = new AbortController();
      const t = setTimeout(() => c.abort(), 5000);
      const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${isAr ? 'ar|en' : 'en|ar'}`, { signal: c.signal });
      clearTimeout(t);
      if (r.ok) { ok = true; trans = (await r.json())?.responseData?.translatedText || null; }
    } catch {}
    if (!isAr && !q.includes(' ')) {
      entry = await fetchDictApi(q);
      if (entry) ok = true;
    }

    if (!ok) {
      body.innerHTML = `<div class="empty-box">
        <div style="font-size:28px;">📡</div>
        <p style="font-weight:700;">لا يوجد اتصال بالإنترنت حالياً</p>
        <p style="font-size:12.5px;color:var(--text-muted);">القاموس المحلي (${DICT.length.toLocaleString('en-US')} كلمة) يعمل بالكامل أوفلاين!</p>
        <button type="button" id="olSpk" class="btn primary sm">🔊 اسمع نطق "${esc(q)}"</button>
      </div>`;
      $('olSpk')?.addEventListener('click', () => speakWord(q, isAr ? 'ar-eg' : 'en-us'));
      return;
    }

    const ipa = entry?.phonetic || entry?.phonetics?.find(p => p.text)?.text || '';
    body.innerHTML = `
      <div class="def-box" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <div class="${isAr ? '' : 'font-en'}" style="font-size:24px;font-weight:800;">${esc(q)}</div>
            ${ipa ? `<div class="font-ipa" style="font-size:12.5px;color:var(--text-muted);">${esc(ipa)}</div>` : ''}
          </div>
          <button type="button" id="olSpkQ" class="btn soft sm">🔊 نطق</button>
        </div>
        ${trans ? `
          <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              <div style="font-size:12px;color:var(--text-muted);">الترجمة:</div>
              <div class="${isAr ? 'font-en' : ''}" style="font-size:20px;font-weight:800;">${esc(trans)}</div>
            </div>
            <button type="button" id="olSpkT" class="btn primary sm">🔊 نطق</button>
          </div>` : ''}
      </div>
      ${(entry?.meanings || []).slice(0, 3).map(m => `
        <div>
          <h3 class="section-label font-en" style="color:var(--primary);text-transform:uppercase;">${esc(m.partOfSpeech)}</h3>
          <ul style="margin:0;padding-right:18px;display:flex;flex-direction:column;gap:6px;" class="font-en">
            ${(m.definitions || []).slice(0, 3).map(d => `<li>${esc(d.definition)}${d.example ? `<div style="font-size:12.5px;color:var(--text-muted);">“${esc(d.example)}”</div>` : ''}</li>`).join('')}
          </ul>
        </div>`).join('')}
    `;
    $('olSpkQ')?.addEventListener('click', () => speakWord(q, isAr ? 'ar-eg' : 'en-us'));
    $('olSpkT')?.addEventListener('click', () => speakWord(trans, isAr ? 'en-us' : 'ar-eg'));
  }

  // ==================== READER ====================
  function updateReaderMatches() {
    const txt = $('readerInput').value.trim();
    if (!txt || isArabicText(txt)) {
      $('readerMatchesWrap').classList.add('hidden');
      return;
    }
    const tokens = [...new Set((txt.toLowerCase().match(/[a-z][a-z'-]{1,}/g) || []))];
    const found = [];
    for (const tok of tokens) {
      const idx = KEY_TO_IDX.get(tok);
      if (idx !== undefined) found.push(DICT[idx]);
      if (found.length >= 24) break;
    }
    if (!found.length) {
      $('readerMatchesWrap').classList.add('hidden');
      return;
    }
    $('readerMatchesWrap').classList.remove('hidden');
    $('readerMatchesChips').innerHTML = found.map(w => `
      <button type="button" class="jump-chip" data-rw="${w.idx}" style="display:inline-flex;gap:6px;align-items:center;">
        <span class="font-en">${esc(w.en)}</span>
        <span style="color:var(--text-muted);">—</span>
        <span>${esc(formatAr(primaryArabic(w)))}</span>
      </button>
    `).join('');
    $('readerMatchesChips').querySelectorAll('[data-rw]').forEach(b => {
      b.addEventListener('click', () => speakBoth(DICT[Number(b.dataset.rw)]));
    });
  }

  async function translateReader() {
    const txt = $('readerInput').value.trim();
    if (!txt) { showToast('اكتب نصاً أولاً.'); return; }
    const isAr = isArabicText(txt);
    $('readerOutputWrap').classList.remove('hidden');
    $('readerOutputText').textContent = 'جاري الترجمة...';
    $('readerOutputNote').textContent = '';
    try {
      const c = new AbortController();
      const t = setTimeout(() => c.abort(), 6000);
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
      $('readerOutputNote').textContent = 'يمكنك سماع النص الكامل بالأزرار أعلاه، ومراجعة معاني الكلمات الفردية بالأسفل أوفلاين.';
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
    if (id === 'reader') updateReaderMatches();
  }

  function startVoiceSearch() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast('البحث الصوتي غير مدعوم في هذا المتصفح — جرّب Chrome أو Edge.'); return; }
    const btn = $('voiceSearchBtn');
    const rec = new SR();
    rec.lang = state.dir === 'ar-en' ? 'ar-EG' : 'en-US';
    rec.interimResults = false;
    btn.classList.add('mic-active');
    showToast(rec.lang.startsWith('ar') ? 'تحدّث بالعربية الآن...' : 'Speak an English word...', 2400);
    rec.onresult = e => {
      const s = (e.results?.[0]?.[0]?.transcript || '').replace(/\.$/, '').trim();
      if (s) {
        $('searchInput').value = s;
        state.query = s;
        $('clearSearchBtn').classList.remove('hidden');
        runSearch();
        if (state.results.length) selectWord(state.results[0].idx, true);
      }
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
    syncSettingsUI();
    renderWOTD();
    renderWordList();
    renderDetail();
    if (state.tab === 'cards') renderFlashcard();
  }

  // ==================== PWA INSTALL & SERVICE WORKER ====================
  function setupPWA() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $('installPwaBtn').classList.remove('hidden');
    });
    $('installPwaBtn').addEventListener('click', async () => {
      const p = state.deferredInstallPrompt;
      if (!p) return;
      p.prompt();
      const { outcome } = await p.userChoice;
      if (outcome === 'accepted') showToast('تم تثبيت القاموس الناطق على جهازك 🎉');
      state.deferredInstallPrompt = null;
      $('installPwaBtn').classList.add('hidden');
    });
    // iOS Safari hint
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (isIos && !isStandalone && !loadJSON('qamoos_ios_dismissed', false)) {
      $('iosInstallHint').classList.remove('hidden');
    }
    $('dismissIosHint').addEventListener('click', () => {
      $('iosInstallHint').classList.add('hidden');
      saveJSON('qamoos_ios_dismissed', true);
    });
  }

  // ==================== INIT ====================
  function init() {
    applyTheme();
    $('wordCountBadge').textContent = `${DICT.length.toLocaleString('en-US')} كلمة وتعبير`;
    $('scopeSelect').options[0].textContent = `الكل (${DICT.length.toLocaleString('en-US')})`;
    $('scopeSelect').options[1].textContent = `القاموس المميز (${CORE_WORDS.length})`;
    $('fcSourceSelect').options[0].textContent = `القاموس المميز (${CORE_WORDS.length})`;
    updateFavBadge();
    syncSettingsUI();
    renderCategoryChips();
    renderAlphaRow();
    renderDirButtons();
    renderWOTD();
    runSearch();
    renderDetail();
    setupPWA();

    // Hash shortcut support
    const hash = (location.hash || '').replace('#', '');
    if (['dict', 'favs', 'history', 'cards', 'reader'].includes(hash)) switchTab(hash);

    loadVoices();
    if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = loadVoices;

    // Theme
    $('themeToggleBtn').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveJSON('qamoos_theme', state.theme);
      applyTheme();
    });

    // Tabs
    document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

    // Search with tiny debounce for ultra-smooth typing over 87,409 words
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
        clearTimeout(searchTimer);
        runSearch();
        if (state.results.length) selectWord(state.results[0].idx, true);
        else if (state.query.trim()) openOnlineLookup(state.query.trim());
      }
    });
    $('clearSearchBtn').addEventListener('click', () => {
      input.value = '';
      state.query = '';
      $('clearSearchBtn').classList.add('hidden');
      runSearch();
      input.focus();
    });
    $('voiceSearchBtn').addEventListener('click', startVoiceSearch);
    $('loadMoreBtn').addEventListener('click', () => { state.shownCount += PAGE_SIZE; renderWordList(); });

    document.querySelectorAll('.dir-btn').forEach(b => b.addEventListener('click', () => {
      state.dir = b.dataset.dir;
      renderDirButtons();
      runSearch();
    }));
    $('scopeSelect').addEventListener('change', e => {
      state.scope = e.target.value;
      runSearch();
    });

    $('emptyLookupOnlineBtn').addEventListener('click', () => openOnlineLookup(state.query));
    $('emptySpeakQueryBtn').addEventListener('click', () => {
      const q = state.query.trim();
      if (q) speakWord(q, isArabicText(q) ? 'ar-eg' : 'en-us');
    });

    // WOTD
    $('wotdOpenBtn').addEventListener('click', () => selectWord(state.wotdIdx, true));
    $('wotdSpeakEn').addEventListener('click', () => speakWord(DICT[state.wotdIdx].en, 'en-us'));
    $('wotdSpeakAr').addEventListener('click', () => speakWord(primaryArabic(DICT[state.wotdIdx]), 'ar-eg'));
    $('wotdRandomBtn').addEventListener('click', () => {
      state.wotdIdx = Math.floor(Math.random() * DICT.length);
      renderWOTD();
    });

    $('stopSpeakingBtn').addEventListener('click', stopAllAudio);
    $('tashkeelQuickBtn').addEventListener('click', () => {
      state.settings.showTashkeel = !state.settings.showTashkeel;
      saveSettings();
      showToast(state.settings.showTashkeel ? 'تم تفعيل التشكيل العربي' : 'تم إخفاء التشكيل');
    });

    // Settings modal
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

    // Online modal
    $('closeOnlineModalBtn').addEventListener('click', () => $('onlineLookupModal').classList.add('hidden'));
    $('onlineLookupModal').addEventListener('click', e => { if (e.target.id === 'onlineLookupModal') e.target.classList.add('hidden'); });

    // Favorites
    $('playAllFavsBtn').addEventListener('click', togglePlayAllFavs);
    $('copyFavsBtn').addEventListener('click', () => {
      const txt = state.favs.map(k => {
        const i = KEY_TO_IDX.get(k);
        return i !== undefined ? `${DICT[i].en} — ${formatAr(DICT[i].ar)}` : null;
      }).filter(Boolean).join('\n');
      if (!txt) return showToast('المفضلة فارغة.');
      navigator.clipboard?.writeText(txt).then(() => showToast('تم نسخ قائمة المفضلة!'));
    });
    $('clearFavsBtn').addEventListener('click', () => {
      state.favs = []; saveJSON('qamoos_favs', []); updateFavBadge(); renderFavorites(); renderWordList(); renderDetail();
      showToast('تم مسح المفضلة');
    });

    // History
    $('clearHistoryBtn').addEventListener('click', () => {
      state.history = []; saveJSON('qamoos_history', []); renderHistory(); showToast('تم مسح السجل');
    });

    // Flashcards
    $('fcSourceSelect').addEventListener('change', buildFcDeck);
    $('fcModeSelect').addEventListener('change', () => { state.fcFlipped = false; renderFlashcard(); });
    $('fcShuffleBtn').addEventListener('click', () => {
      state.fcDeck.sort(() => Math.random() - 0.5); state.fcIndex = 0; state.fcFlipped = false; renderFlashcard(); showToast('تم خلط البطاقات!');
    });
    $('fcCard').addEventListener('click', () => { state.fcFlipped = !state.fcFlipped; renderFlashcard(); });
    $('fcNextBtn').addEventListener('click', () => { if (!state.fcDeck.length) return; state.fcIndex = (state.fcIndex + 1) % state.fcDeck.length; state.fcFlipped = false; renderFlashcard(); });
    $('fcPrevBtn').addEventListener('click', () => { if (!state.fcDeck.length) return; state.fcIndex = (state.fcIndex - 1 + state.fcDeck.length) % state.fcDeck.length; state.fcFlipped = false; renderFlashcard(); });
    $('fcKnowBtn').addEventListener('click', () => {
      const w = state.fcDeck[state.fcIndex]; if (!w) return;
      state.fcKnown.add(w.en); state.fcReview.delete(w.en);
      saveJSON('qamoos_fc_known', [...state.fcKnown]); saveJSON('qamoos_fc_review', [...state.fcReview]);
      state.fcIndex = (state.fcIndex + 1) % state.fcDeck.length; state.fcFlipped = false; renderFlashcard();
    });
    $('fcReviewBtn').addEventListener('click', () => {
      const w = state.fcDeck[state.fcIndex]; if (!w) return;
      state.fcReview.add(w.en); state.fcKnown.delete(w.en);
      saveJSON('qamoos_fc_known', [...state.fcKnown]); saveJSON('qamoos_fc_review', [...state.fcReview]);
      state.fcIndex = (state.fcIndex + 1) % state.fcDeck.length; state.fcFlipped = false; renderFlashcard();
    });

    // Reader
    $('readerInput').addEventListener('input', updateReaderMatches);
    $('readerSampleEn').addEventListener('click', () => {
      $('readerInput').value = 'Knowledge is a wonderful habit. Listen clearly every morning to improve your pronunciation and achieve great success.';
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
    $('readerSpeakOutBtn').addEventListener('click', () => {
      const el = $('readerOutputText'); if (el.textContent) speakWord(el.textContent, el.dataset.lang || 'ar-eg');
    });
    $('readerCopyOutBtn').addEventListener('click', () => {
      const t = $('readerOutputText').textContent; if (t) navigator.clipboard?.writeText(t).then(() => showToast('تم نسخ الترجمة!'));
    });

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
