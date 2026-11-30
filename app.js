// ---------- State ----------
let allWords = [];          // every card from words.json
let deck = [];              // active cards being shown (all or favorites)
let index = 0;              // current index in deck
let filterMode = 'all';     // 'all' | 'favorites'
let isFlipped = false;
let swapTimer = null;
let animTimer = null;
let toastTimer = null;
let undoHandler = null;

// Favorites, theme, and last studied position persist locally on the device
const FAVORITES_KEY = 'flashcards-favorites';
const THEME_KEY = 'flashcards-theme';
const INSTALL_KEY = 'flashcards-install-dismissed';
const LAST_WORD_KEY = 'flashcards-last-word';
const WORDLIST_PAGE_SIZE = 60;
let wordListLimit = WORDLIST_PAGE_SIZE;
let favorites = new Set(loadFavorites());

function loadFavorites() {
  try { return JSON.parse(localStorage.getItem(FAVORITES_KEY)) || []; }
  catch { return []; }
}

function saveFavorites() {
  try { localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites])); }
  catch { /* storage unavailable: favorites just won't persist */ }
}

// ---------- Elements ----------
const $ = (id) => document.getElementById(id);
const card = $('card');
const cardStack = $('card-stack');
const emptyState = $('empty-state');
const controls = $('controls');

// ---------- Theme ----------
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch {}
  if (saved === 'light' || saved === 'dark') {
    applyTheme(saved);
  } else {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
  }
}

$('btn-theme').addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  const nextTheme = current === 'dark' ? 'light' : 'dark';
  applyTheme(nextTheme);
  try { localStorage.setItem(THEME_KEY, nextTheme); } catch {}
});

initTheme();

// ---------- Load words ----------
fetch('words.json')
  .then((r) => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  })
  .then((data) => {
    allWords = Array.isArray(data) ? data : [];
    let savedWord = null;
    try { savedWord = localStorage.getItem(LAST_WORD_KEY); } catch {}
    buildDeck({ preserveWord: false });
    if (savedWord) {
      const savedIdx = deck.findIndex((w) => w.word === savedWord);
      if (savedIdx > 0) {
        index = savedIdx;
        render();
      }
    }
  })
  .catch(() => {
    $('word').textContent = 'Could not load words';
    $('prev').disabled = true;
    $('next').disabled = true;
  });

// ---------- Deck & Filtering ----------
function getFilteredWords() {
  if (filterMode === 'favorites') {
    return allWords.filter((w) => favorites.has(w.word));
  }
  return [...allWords];
}

function buildDeck({ preserveWord = true, direction = 'none' } = {}) {
  const previousWord = preserveWord && deck[index] ? deck[index].word : null;
  deck = getFilteredWords();

  if (previousWord) {
    const nextIdx = deck.findIndex((w) => w.word === previousWord);
    index = nextIdx >= 0 ? nextIdx : Math.min(index, Math.max(0, deck.length - 1));
  } else if (index >= deck.length) {
    index = 0;
  }

  render({ direction });
}

function setFilter(mode) {
  if (filterMode === mode) return;
  filterMode = mode;
  index = 0;
  document.querySelectorAll('#filter-tabs .seg-btn').forEach((btn) => {
    const active = btn.dataset.filter === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  buildDeck({ preserveWord: false });
}

// ---------- Rendering ----------
function updateTabCounts() {
  const favCount = allWords.filter((w) => favorites.has(w.word)).length;
  $('count-all').textContent = allWords.length;
  $('count-favorites').textContent = favCount;
  $('btn-clear-favs').classList.toggle('hidden', favCount === 0);
}

function renderTextWithHighlight(container, sentence, word) {
  container.textContent = '';
  if (!sentence) return;
  if (!word) {
    container.textContent = sentence;
    return;
  }

  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let pattern = `${escaped}\\w*`;
  if (word.length >= 5 && /e$/i.test(word)) {
    const stem = word.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = `(?:${escaped}\\w*|${stem}(?:ed|es|ing))`;
  }
  const regex = new RegExp(`(\\b${pattern}\\b)`, 'gi');
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(sentence)) !== null) {
    if (match.index > lastIndex) {
      container.appendChild(document.createTextNode(sentence.slice(lastIndex, match.index)));
    }
    const mark = document.createElement('mark');
    mark.textContent = match[0];
    container.appendChild(mark);
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < sentence.length) {
    container.appendChild(document.createTextNode(sentence.slice(lastIndex)));
  }
}

function syncFavoriteUI(word) {
  const isFav = Boolean(word && favorites.has(word));
  card.classList.toggle('is-favorite', isFav);

  [$('btn-fav-front'), $('btn-fav-back')].forEach((btn) => {
    btn.setAttribute('aria-pressed', String(isFav));
    btn.setAttribute('aria-label', isFav ? 'Remove from favorites' : 'Add to favorites');
    btn.querySelector('.fav-label').textContent = isFav ? 'Favorited' : 'Favorite';
  });
}

function populateCardContent(entry) {
  const pos = entry.partOfSpeech || '';
  const def = entry.definition || entry.explanation || '';
  const mnem = entry.mnemonic || '';
  const mnemExp = entry.mnemonicExplanation || entry.example || '';

  $('word').textContent = entry.word;
  $('word-back').textContent = entry.word;
  $('pos-back').textContent = pos;
  $('pos-back').classList.toggle('hidden', !pos);
  $('definition').textContent = def;

  $('mnemonic').textContent = mnem;
  $('mnemonic').classList.toggle('hidden', !mnem);
  renderTextWithHighlight($('mnemonic-explanation'), mnemExp, entry.word);
  $('mnemonic-explanation').classList.toggle('hidden', !mnemExp);
  $('mnemonic-box').classList.toggle('hidden', !mnem && !mnemExp);

  syncFavoriteUI(entry.word);
}

function renderEmptyState() {
  cardStack.classList.add('hidden');
  emptyState.classList.remove('hidden');
  controls.classList.add('hidden');
  $('counter').textContent = '0 cards';
  $('deck-progress-fill').style.width = '0%';
  $('btn-shuffle').disabled = true;

  if (allWords.length === 0) {
    $('empty-title').textContent = 'No words yet';
    $('empty-desc').textContent = 'Add words to words.json to get started.';
    $('btn-empty-action').classList.add('hidden');
  } else {
    $('empty-title').textContent = 'No favorites yet';
    $('empty-desc').textContent = 'Tap the star on any card to save words you want to focus on.';
    $('btn-empty-action').classList.remove('hidden');
  }
}

function render({ direction = 'none' } = {}) {
  updateTabCounts();
  clearTimeout(swapTimer);
  clearTimeout(animTimer);

  if (deck.length === 0) {
    isFlipped = false;
    card.classList.remove('flipped');
    renderEmptyState();
    return;
  }

  cardStack.classList.remove('hidden');
  emptyState.classList.add('hidden');
  controls.classList.remove('hidden');
  cardStack.classList.toggle('single-card', deck.length <= 1);
  $('btn-shuffle').disabled = deck.length <= 1;
  $('prev').disabled = deck.length <= 1;
  $('next').disabled = deck.length <= 1;

  const wasFlipped = isFlipped;
  isFlipped = false;
  card.classList.remove('flipped');

  const entry = deck[index];
  $('counter').textContent = `Card ${index + 1} of ${deck.length}`;
  $('deck-progress-fill').style.width = `${((index + 1) / deck.length) * 100}%`;
  if (filterMode === 'all' && entry) {
    try { localStorage.setItem(LAST_WORD_KEY, entry.word); } catch {}
  }

  // Wait briefly if flipping back so the next card's answer never flashes
  swapTimer = setTimeout(() => {
    populateCardContent(entry);
    card.classList.remove('slide-in-left', 'slide-in-right');
    if (direction === 'next') {
      void card.offsetWidth;
      card.classList.add('slide-in-right');
    } else if (direction === 'prev') {
      void card.offsetWidth;
      card.classList.add('slide-in-left');
    }
    animTimer = setTimeout(() => {
      card.classList.remove('slide-in-left', 'slide-in-right');
    }, 260);
  }, wasFlipped ? 180 : 0);
}

// ---------- Actions ----------
function flip() {
  if (deck.length === 0) return;
  isFlipped = !isFlipped;
  card.classList.toggle('flipped', isFlipped);
}

function stepCard(delta) {
  if (deck.length <= 1) return;
  index = (index + delta + deck.length) % deck.length;
  render({ direction: delta > 0 ? 'next' : 'prev' });
}

function next() { stepCard(1); }
function prev() { stepCard(-1); }

function toggleFavoriteCurrent(e) {
  if (e) e.stopPropagation();
  if (deck.length === 0) return;

  const word = deck[index].word;
  const willFavorite = !favorites.has(word);

  if (willFavorite) favorites.add(word);
  else favorites.delete(word);
  saveFavorites();

  if (filterMode === 'favorites' && !willFavorite) {
    deck.splice(index, 1);
    if (index >= deck.length) index = 0;
    render({ direction: 'next' });

    showToast(`Removed: ${word}`, () => {
      favorites.add(word);
      saveFavorites();
      buildDeck({ preserveWord: false });
      const restoredIdx = deck.findIndex((w) => w.word === word);
      if (restoredIdx >= 0) {
        index = restoredIdx;
        render();
      }
    });
  } else {
    updateTabCounts();
    syncFavoriteUI(word);
  }
}

function shuffle() {
  if (deck.length <= 1) return;
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  index = 0;
  render({ direction: 'next' });
  showToast('Deck shuffled');
}

// ---------- Pronunciation (Web Speech API) ----------
const speechSupported = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
let preferredVoice = null;

function pickPreferredVoice() {
  if (!speechSupported) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const enVoices = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
  if (!enVoices.length) return null;

  // Prefer natural/neural gentle female English voices over robotic desktop defaults
  const priorityMatchers = [
    /aria.*natural/i,
    /jenny.*natural/i,
    /ava.*(premium|enhanced|natural)/i,
    /samantha.*(enhanced|premium)/i,
    /google us english/i,
    /natural/i,
    /samantha/i,
    /karen/i,
    /zira/i,
    /google uk english female/i
  ];

  for (const rx of priorityMatchers) {
    const match = enVoices.find((v) => rx.test(v.name));
    if (match) return match;
  }
  return enVoices.find((v) => /en-US/i.test(v.lang)) || enVoices[0];
}

if (!speechSupported) {
  $('btn-speak-front').classList.add('hidden');
  $('btn-speak-back').classList.add('hidden');
} else {
  preferredVoice = pickPreferredVoice();
  window.speechSynthesis.addEventListener('voiceschanged', () => {
    preferredVoice = pickPreferredVoice();
  });
}

function speakCurrentWord(e) {
  if (e) e.stopPropagation();
  if (!speechSupported || deck.length === 0) return;

  const text = deck[index].word;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  const voice = preferredVoice || pickPreferredVoice();
  if (voice) {
    utter.voice = voice;
    utter.lang = voice.lang;
  } else {
    utter.lang = 'en-US';
  }
  utter.rate = 0.94;
  utter.pitch = 1.04;

  const btns = [$('btn-speak-front'), $('btn-speak-back')];
  btns.forEach((b) => b.classList.add('speaking'));
  utter.onend = utter.onerror = () => btns.forEach((b) => b.classList.remove('speaking'));

  window.speechSynthesis.speak(utter);
}

$('btn-speak-front').addEventListener('click', speakCurrentWord);
$('btn-speak-back').addEventListener('click', speakCurrentWord);
$('btn-fav-front').addEventListener('click', toggleFavoriteCurrent);
$('btn-fav-back').addEventListener('click', toggleFavoriteCurrent);

// ---------- Toast ----------
function showToast(message, onUndo = null) {
  clearTimeout(toastTimer);
  $('toast-msg').textContent = message;
  undoHandler = onUndo;
  $('toast-undo').classList.toggle('hidden', !onUndo);
  $('toast').classList.remove('hidden');

  toastTimer = setTimeout(hideToast, 4000);
}

function hideToast() {
  clearTimeout(toastTimer);
  $('toast').classList.add('hidden');
  undoHandler = null;
}

$('toast-undo').addEventListener('click', () => {
  const fn = undoHandler;
  hideToast();
  if (fn) fn();
});

// ---------- Word List Sheet ----------
function openWordList() {
  $('wordlist-search').value = '';
  wordListLimit = WORDLIST_PAGE_SIZE;
  renderWordList();
  $('wordlist-backdrop').classList.remove('hidden');
  $('wordlist-sheet').classList.remove('hidden');
  $('wordlist-search').focus();
}

function closeWordList() {
  $('wordlist-backdrop').classList.add('hidden');
  $('wordlist-sheet').classList.add('hidden');
}

function renderWordList() {
  const query = $('wordlist-search').value.trim().toLowerCase();
  const listEl = $('wordlist-items');
  listEl.textContent = '';

  const matches = allWords.filter((w) => {
    if (!query) return true;
    const def = (w.definition || w.explanation || '').toLowerCase();
    const mnem = (w.mnemonic || '').toLowerCase();
    return w.word.toLowerCase().includes(query) ||
      def.includes(query) ||
      mnem.includes(query);
  });

  $('wordlist-empty').classList.toggle('hidden', matches.length > 0);

  const visibleMatches = matches.slice(0, wordListLimit);
  const fragment = document.createDocumentFragment();

  visibleMatches.forEach((entry) => {
    const li = document.createElement('li');
    li.className = 'word-item';

    const mainBtn = document.createElement('button');
    mainBtn.className = 'word-item-main';
    mainBtn.type = 'button';

    const title = document.createElement('div');
    title.className = 'word-item-title';
    title.appendChild(document.createTextNode(entry.word));
    if (entry.partOfSpeech) {
      const posSpan = document.createElement('span');
      posSpan.className = 'word-item-pos';
      posSpan.textContent = entry.partOfSpeech;
      title.appendChild(posSpan);
    }

    const sub = document.createElement('div');
    sub.className = 'word-item-sub';
    sub.textContent = entry.definition || entry.explanation || '';

    mainBtn.appendChild(title);
    mainBtn.appendChild(sub);
    mainBtn.addEventListener('click', () => {
      closeWordList();
      if (filterMode === 'favorites' && !favorites.has(entry.word)) {
        setFilter('all');
      }
      const idx = deck.findIndex((d) => d.word === entry.word);
      if (idx >= 0) {
        index = idx;
        render();
      }
    });

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    const isFav = favorites.has(entry.word);
    starBtn.className = `word-star-btn${isFav ? ' active' : ''}`;
    starBtn.setAttribute('aria-pressed', String(isFav));
    starBtn.setAttribute('aria-label', isFav ? `Unfavorite ${entry.word}` : `Favorite ${entry.word}`);
    starBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
    starBtn.addEventListener('click', () => {
      if (favorites.has(entry.word)) favorites.delete(entry.word);
      else favorites.add(entry.word);
      saveFavorites();
      renderWordList();
      buildDeck({ preserveWord: true });
    });

    li.appendChild(mainBtn);
    li.appendChild(starBtn);
    fragment.appendChild(li);
  });

  if (matches.length > wordListLimit) {
    const moreLi = document.createElement('li');
    moreLi.className = 'wordlist-more-item';
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'wordlist-more-btn';
    moreBtn.textContent = `Show more (${matches.length - wordListLimit} remaining)`;
    moreBtn.addEventListener('click', () => {
      wordListLimit += WORDLIST_PAGE_SIZE;
      renderWordList();
    });
    moreLi.appendChild(moreBtn);
    fragment.appendChild(moreLi);
  }

  listEl.appendChild(fragment);
}

$('btn-wordlist').addEventListener('click', openWordList);
$('wordlist-close').addEventListener('click', closeWordList);
$('wordlist-backdrop').addEventListener('click', closeWordList);
$('wordlist-search').addEventListener('input', () => {
  wordListLimit = WORDLIST_PAGE_SIZE;
  renderWordList();
});

$('btn-clear-favs').addEventListener('click', () => {
  if (favorites.size === 0) return;
  const backup = [...favorites];
  favorites.clear();
  saveFavorites();
  renderWordList();
  buildDeck({ preserveWord: true });

  showToast('Favorites cleared', () => {
    favorites = new Set(backup);
    saveFavorites();
    if (!$('wordlist-sheet').classList.contains('hidden')) renderWordList();
    buildDeck({ preserveWord: true });
  });
});

// ---------- Wire up main controls & filters ----------
document.querySelectorAll('#filter-tabs .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => setFilter(btn.dataset.filter));
});

$('btn-empty-action').addEventListener('click', () => setFilter('all'));
card.addEventListener('click', flip);
$('next').addEventListener('click', next);
$('prev').addEventListener('click', prev);
$('btn-shuffle').addEventListener('click', shuffle);

// Prevent mouse clicks on buttons from stealing Space/Enter shortcuts away from the card
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (btn && e.detail > 0) btn.blur();
});

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  const inModal = !$('wordlist-sheet').classList.contains('hidden') ||
    !$('ios-install').classList.contains('hidden');

  if (e.key === 'Escape') {
    closeWordList();
    hideInstallGuide();
    return;
  }

  if (inModal || document.activeElement.tagName === 'INPUT') return;

  if (e.key === 'ArrowRight') next();
  else if (e.key === 'ArrowLeft') prev();
  else if (e.key === ' ' || e.key === 'Enter') {
    if (document.activeElement.tagName !== 'BUTTON') {
      e.preventDefault();
      flip();
    }
  } else if (e.key.toLowerCase() === 'f') {
    toggleFavoriteCurrent();
  } else if (e.key.toLowerCase() === 'r') {
    speakCurrentWord();
  }
});

// Interactive touch swipe left/right with real-time follow
let touchStartX = null;
let touchStartY = null;
let swipeDeltaX = 0;
let isSwiping = false;

card.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || deck.length <= 1) return;
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
  swipeDeltaX = 0;
  isSwiping = false;
}, { passive: true });

card.addEventListener('touchmove', (e) => {
  if (touchStartX === null) return;
  const dx = e.touches[0].clientX - touchStartX;
  const dy = e.touches[0].clientY - touchStartY;

  if (!isSwiping && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    isSwiping = true;
    card.classList.add('is-dragging');
  }

  if (isSwiping) {
    swipeDeltaX = dx;
    const tilt = Math.max(-8, Math.min(8, dx * 0.04));
    const baseRotate = isFlipped ? 'rotateY(180deg) ' : '';
    card.style.transform = `translateX(${dx}px) rotate(${tilt}deg) ${baseRotate}`;
  }
}, { passive: true });

card.addEventListener('touchend', (e) => {
  if (touchStartX === null) return;
  card.classList.remove('is-dragging');
  card.style.transform = '';

  if (isSwiping && Math.abs(swipeDeltaX) > 60) {
    e.preventDefault();
    swipeDeltaX < 0 ? next() : prev();
  }

  touchStartX = null;
  touchStartY = null;
  swipeDeltaX = 0;
  isSwiping = false;
});

// ---------- iPhone/iPad install guide ----------
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = window.navigator.standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;

function showInstallGuide() {
  $('install-backdrop').classList.remove('hidden');
  $('ios-install').classList.remove('hidden');
}

function hideInstallGuide() {
  $('install-backdrop').classList.add('hidden');
  $('ios-install').classList.add('hidden');
  try { localStorage.setItem(INSTALL_KEY, '1'); } catch {}
}

if (isIOS && !isInstalled) {
  $('btn-install-help').classList.remove('hidden');
  $('btn-install-help').addEventListener('click', showInstallGuide);
  $('ios-install-close').addEventListener('click', hideInstallGuide);
  $('install-backdrop').addEventListener('click', hideInstallGuide);
  let dismissed = false;
  try { dismissed = localStorage.getItem(INSTALL_KEY) === '1'; } catch {}
  if (!dismissed) setTimeout(showInstallGuide, 1500);
}

// ---------- PWA: register the service worker ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js')
      .catch((err) => console.log('Service worker failed:', err));
  });
}

window.addEventListener('offline', () => {
  $('offline-note').textContent = 'Offline mode — your cards still work.';
});
window.addEventListener('online', () => {
  $('offline-note').textContent = '';
});
