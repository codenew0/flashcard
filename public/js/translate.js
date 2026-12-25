// translate.js - 翻訳APIの呼び出し（Cloudflare Worker経由でAPIキーを隠す）

const TRANS_FIELDS = { en: 'fen', ja: 'fja', zh: 'fzh', hira: 'ffuri' };
const EXTRA_FIELDS = { pinyin: 'fpinyin', example: 'fex', exampleTr: 'fextr' };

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
  Object.values({ ...TRANS_FIELDS, ...EXTRA_FIELDS }).forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
}

// 1回のAPI呼び出しで複数言語の訳と、ピンイン・例文をまとめて取得。zh は登録済みの中国語訳
async function transMulti(text, from, targets, zh = '') {
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, from, to: targets, extra: true, zh })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.degraded) showToast('Geminiが利用できないため、翻訳の精度が低いか一部が空欄の可能性があります');
    const { pinyin, example, exampleTr } = data;
    return { ...data.translations, pinyin, example, exampleTr };
  } catch (e) {
    console.warn('translate error', e);
    showToast('翻訳に失敗しました');
    return {};
  }
}

// ピンインがどの中国語に対するものかを覚えておく（中国語訳だけ直されたときに古いピンインを残さないため）
let pinyinFor = { zh: '', pinyin: '' };
function currentZh() {
  return (document.getElementById('fl').value === 'zh' ? document.getElementById('fw') : document.getElementById(TRANS_FIELDS.zh)).value.trim();
}
function markPinyin() {
  pinyinFor = { zh: currentZh(), pinyin: document.getElementById(EXTRA_FIELDS.pinyin).value.trim() };
}
function validPinyin() {
  const p = document.getElementById(EXTRA_FIELDS.pinyin).value.trim();
  const zh = currentZh();
  return !zh || (p === pinyinFor.pinyin && zh !== pinyinFor.zh) ? '' : p;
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

// 空の翻訳・ピンイン・例文を埋める。手入力された値は上書きしない
function autoTrans() {
  const word = document.getElementById('fw').value.trim();
  const lang = document.getElementById('fl').value;
  const empty = transTargets(lang).filter(t => !document.getElementById(TRANS_FIELDS[t])?.value.trim());
  if (!word || !empty.length) return;

  const job = { key: transKey(word, lang) };
  transJob = job;
  document.getElementById('transSpin').style.display = 'inline-block';
  const zh = document.getElementById(TRANS_FIELDS.zh)?.value.trim() || '';
  job.promise = transMulti(word, lang, empty, zh).then(result => {
    if (transJob !== job) return; // 待っている間に単語が変わった・閉じられた
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el && !el.value.trim() && v) el.value = v;
    };
    for (const t of empty) set(TRANS_FIELDS[t], result[t]);
    // 待っている間に中国語訳が手入力されたら、ピンインは合わないので使わない
    const zhNow = lang === 'zh' ? word : document.getElementById(TRANS_FIELDS.zh).value.trim();
    if (zhNow === (lang === 'zh' ? word : zh || result.zh)) set(EXTRA_FIELDS.pinyin, result.pinyin);
    // 例文と訳は組なので、例文が空のときだけ両方を入れる
    if (!document.getElementById(EXTRA_FIELDS.example).value.trim()) {
      set(EXTRA_FIELDS.example, result.example);
      set(EXTRA_FIELDS.exampleTr, result.exampleTr);
    }
    markPinyin();
    transJob = null;
    document.getElementById('transSpin').style.display = 'none';
    // 新規追加なら、保存を待たずに画像を検索しておく
    if (!editId) prefetchImg(lang === 'en' ? word : document.getElementById(TRANS_FIELDS.en).value.trim());
  });
}
