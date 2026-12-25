// storage.js - 単語データの保存・読み込み

const STORE_KEY = 'fc_words';
const LANGS = ['en', 'ja', 'zh'];

// 保存データ・インポートデータを正しい形に整える。単語として使えないものは null
function normalizeWord(x) {
  if (!x || typeof x !== 'object') return null;
  const str = v => (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
  const num = v => (Number.isFinite(v) && v > 0) ? Math.floor(v) : 0;
  const word = str(x.word);
  if (!word) return null;

  const lang = LANGS.includes(x.lang) ? x.lang : (/[\u3040-\u30ff\u4e00-\u9fff]/.test(word) ? 'ja' : 'en');
  const translations = {};
  for (const l of LANGS) {
    const v = str(x.translations?.[l]);
    if (v && l !== lang) translations[l] = v;
  }
  const t = num(x.stats?.t);
  return {
    // idはonclick属性に埋め込まれるため、英数字以外を含むものは作り直す
    id: typeof x.id === 'string' && /^[\w-]+$/.test(x.id) ? x.id : uid(),
    word, lang, translations,
    deck: str(x.deck) || 'デフォルト',
    memo: str(x.memo),
    furigana: str(x.furigana),
    imageUrl: /^(https:\/\/|\/img\/\d+$)/.test(x.imageUrl) ? x.imageUrl : null,
    imageSkip: num(x.imageSkip),
    stats: { c: Math.min(num(x.stats?.c), t), t },
  };
}

function loadWords() {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw === null) return [];
  try {
    const seen = new Set();
    return JSON.parse(raw).map(normalizeWord).filter(Boolean).map(w => {
      if (seen.has(w.id)) w.id = uid(); // 過去のインポートで重複したidを修復
      seen.add(w.id);
      return w;
    });
  } catch (e) {
    // 壊れたデータを上書きで失わないよう退避しておく
    console.error('保存データを読み込めません', e);
    localStorage.setItem(STORE_KEY + '_backup', raw);
    return [];
  }
}

const isFirstVisit = localStorage.getItem(STORE_KEY) === null;
let words = loadWords();

// HTMLエスケープ（XSS防止）
function esc(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(words));
  } catch (e) {
    console.error('save error', e);
    alert(e.name === 'QuotaExceededError'
      ? '保存容量が上限に達しました。不要な単語を削除するか、エクスポートしてください。'
      : 'データを保存できませんでした。ブラウザの設定を確認してください。');
  }
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// 偏りのないシャッフル（元の配列は変更しない）
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getDecks() {
  return [...new Set(words.map(w => w.deck || 'デフォルト'))];
}

function fillDecks(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const v = el.value;
  el.innerHTML = '<option value="all">すべてのデッキ</option>' +
    getDecks().map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
  // 選択中のデッキが無くなっていたら「すべて」に戻す
  if (v) el.value = v;
  if (el.selectedIndex < 0) el.value = 'all';
}

function fillAllDecks() {
  fillDecks('studyDeck');
  fillDecks('quizDeck');
  fillDecks('fDeck');
  const dl = document.getElementById('deckDL');
  if (dl) dl.innerHTML = getDecks().map(d => `<option value="${esc(d)}">`).join('');
}

let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}
