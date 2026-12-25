// translate.js - 翻訳APIの呼び出し（Cloudflare Worker経由でAPIキーを隠す）

const TRANS_FIELDS = { en: 'fen', ja: 'fja', zh: 'fzh', hira: 'ffuri' };

let transTimer = null;
let transJob = null;    // 実行中の翻訳 { key, promise }
let lastTransKey = '';  // 翻訳フィールドの内容に対応する「言語|単語」
let manualLang = false; // ユーザーが言語を手動で選んだか

function transKey(word, lang) { return lang + '|' + word; }

function transTargets(lang) {
  return lang === 'ja' ? ['en', 'zh', 'hira'] : lang === 'zh' ? ['en', 'ja'] : ['ja', 'zh'];
}

// 日本の文字コード(JIS)に無い漢字（你・习など）が含まれていれば中国語とみなす
let jisKanji = null;
function looksChinese(kanji) {
  if (!jisKanji) {
    const bytes = [];
    for (let hi = 0xb0; hi <= 0xf4; hi++)
      for (let lo = 0xa1; lo <= 0xfe; lo++) bytes.push(hi, lo);
    jisKanji = new Set(new TextDecoder('euc-jp').decode(new Uint8Array(bytes)));
  }
  return kanji.some(c => !jisKanji.has(c));
}

// 自動言語検出。日中どちらでも使う漢字だけの単語（図書館など）は日本語とみなす
function detectLang(text) {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  const kanji = text.match(/[\u4e00-\u9fff]/g);
  if (kanji) return looksChinese(kanji) ? 'zh' : 'ja';
  return 'en';
}

function clearTransFields() {
  Object.values(TRANS_FIELDS).forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
}

// 1回のAPI呼び出しで複数言語をまとめて取得
async function transMulti(text, from, targets) {
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, from, to: targets })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.degraded) showToast('Geminiが利用できないため、翻訳の精度が低いか一部が空欄の可能性があります');
    return data.translations || {};
  } catch (e) {
    console.warn('translate error', e);
    showToast('翻訳に失敗しました');
    return {};
  }
}

// 予約・実行中の自動翻訳を無効にする（実行中の結果は捨てられる）
function cancelTrans() {
  clearTimeout(transTimer);
  transJob = null;
  document.getElementById('transSpin').style.display = 'none';
}

function schedTrans() {
  cancelTrans();
  const word = document.getElementById('fw').value.trim();
  const key = transKey(word, document.getElementById('fl').value);
  if (key !== lastTransKey) {
    clearTransFields();
    lastTransKey = key;
  }
  if (word) transTimer = setTimeout(autoTrans, 700);
}

function onWordInput(e) {
  if (e?.isComposing) return; // 日本語入力の変換中は待つ（確定時に compositionend で呼ばれる）
  const word = document.getElementById('fw').value.trim();
  if (!word) manualLang = false;
  const langEl = document.getElementById('fl');
  const detected = detectLang(word);
  if (word && !manualLang && langEl.value !== detected) {
    langEl.value = detected;
    setupTransFields(detected);
  }
  schedTrans();
}

function onLangChange() {
  manualLang = true;
  setupTransFields(document.getElementById('fl').value);
  schedTrans();
}

// 空の翻訳フィールドを埋める。手入力された値は上書きしない
function autoTrans() {
  const word = document.getElementById('fw').value.trim();
  const lang = document.getElementById('fl').value;
  const empty = transTargets(lang).filter(t => !document.getElementById(TRANS_FIELDS[t])?.value.trim());
  if (!word || !empty.length) return;

  const job = { key: transKey(word, lang) };
  transJob = job;
  document.getElementById('transSpin').style.display = 'inline-block';
  job.promise = transMulti(word, lang, empty).then(result => {
    if (transJob !== job) return; // 待っている間に単語が変わった・閉じられた
    for (const t of empty) {
      const el = document.getElementById(TRANS_FIELDS[t]);
      if (el && !el.value.trim() && result[t]) el.value = result[t];
    }
    transJob = null;
    document.getElementById('transSpin').style.display = 'none';
    // 新規追加なら、保存を待たずに画像を検索しておく
    if (!editId) prefetchImg(lang === 'en' ? word : document.getElementById(TRANS_FIELDS.en).value.trim());
  });
}
