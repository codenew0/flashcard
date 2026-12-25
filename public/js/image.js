// image.js - 画像取得（Cloudflare Worker経由でAPIキーを隠す）

// 画像の検索語: Pixabayは英語検索なので、日本語・中国語は英語訳を使う
function imgQuery(w) {
  return w.lang === 'en' ? w.word : (w.translations?.en || w.word);
}

// 画像URLからPixabayの画像IDを取り出す（/img/123 または旧形式の cdn.pixabay.com/…-123_640.jpg）
function pixabayId(url) {
  return /^\/img\/(\d+)$/.exec(url || '')?.[1]
    || /^https:\/\/cdn\.pixabay\.com\/.*-(\d+)_\d+\.\w+$/.exec(url || '')?.[1]
    || '';
}

// 画像はサーバー側でKVに保存され、url は /img/ID になる。idを渡すとその画像を優先する。
// { url, index, total } を返す。該当なしは url: null、通信エラーは null
async function getImg(query, skip = 0, id = '') {
  try {
    const res = await fetch(`/api/image?q=${encodeURIComponent(query)}&skip=${skip}` + (id ? `&id=${id}` : ''));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } catch (e) {
    console.warn('image fetch error', e);
    return null;
  }
}

// Pixabayの回数制限で検索に10秒以上かかることがあるため、単語の入力中に先に検索しておく
const prefetched = new Map(); // 検索語 → getImg の Promise
function prefetchImg(query) {
  if (query && !prefetched.has(query)) prefetched.set(query, getImg(query));
}

// 先に検索した結果があれば1回だけ使う。失敗していたら検索し直す
async function firstImg(query) {
  const early = prefetched.get(query);
  prefetched.delete(query);
  return (early && await early) || getImg(query);
}

// 画像なし時のプレースホルダーHTML
function noImgHtml(id, word) {
  return `<div class="img-placeholder">
    <div class="ph-word">${esc(word)}</div>
    <div class="ph-hint">画像なし</div>
    <button class="retry-img-btn" id="retry-${esc(id)}" onclick="event.stopPropagation();retryImage('${esc(id)}')">画像を取得</button>
  </div>`;
}

// 画像がない・読み込めない（期限切れURLなど）単語の画像を自動で取り直す。
// 該当画像がない単語を何度も検索しないよう単語ごとに1回だけ。通信エラーなら30秒後に再挑戦できる
const autoTried = new Set();
async function autoLoadImage(w) {
  if (autoTried.has(w.id)) return;
  autoTried.add(w.id);
  const reached = await loadImage(w.id, w.imageSkip || 0, null, pixabayId(w.imageUrl));
  if (!reached) setTimeout(() => autoTried.delete(w.id), 30000);
}

function imgErr(imgEl, wordId) {
  const w = words.find(x => x.id === wordId);
  imgEl.parentNode.innerHTML = noImgHtml(wordId, w?.word || '');
  if (w) autoLoadImage(w);
}

// 画像ボックスのHTML生成
function imgBoxHtml(w) {
  if (w.imageUrl) {
    return `<div class="fc-img-box">
      <img src="${esc(w.imageUrl)}" alt="${esc(w.word)}"
        onerror="imgErr(this, '${esc(w.id)}')">
      <button class="next-img-btn" onclick="event.stopPropagation();nextImage('${esc(w.id)}')" title="次の画像">&#8635;</button>
      <a class="img-credit" href="https://pixabay.com/" target="_blank" rel="noopener" onclick="event.stopPropagation()">Pixabay</a>
    </div>`;
  }
  return `<div class="fc-img-box">${noImgHtml(w.id, w.word)}</div>`;
}

// 自動取得が通信エラーや回数制限で失敗したら、30秒後に取り直す（同じ検索語で3回まで）
const imgRetries = new Map(); // 「単語ID|検索語」→ { count, timer }
function scheduleRetry(wordId, query) {
  const key = wordId + '|' + query;
  const r = imgRetries.get(key) || { count: 0, timer: null };
  if (r.timer || r.count >= 3) return;
  r.count++;
  r.timer = setTimeout(() => {
    r.timer = null;
    const w = words.find(x => x.id === wordId);
    // 待っている間に取得できた・削除された・編集されたなら何もしない
    if (!w || imgRetries.get(key) !== r || imgQuery(w) !== query) return;
    loadImage(wordId, w.imageSkip || 0, null, pixabayId(w.imageUrl));
  }, 30000);
  imgRetries.set(key, r);
}

const imgBusy = new Set(); // 連打による多重リクエストを防ぐ

// skip番目の画像を取得して単語に設定する。doneMsg が null なら通知しない。
// 検索自体ができたら（該当なしも含めて）true を返す
async function loadImage(wordId, skip, doneMsg, id = '') {
  const w = words.find(x => x.id === wordId);
  if (!w || imgBusy.has(wordId)) return false;
  imgBusy.add(wordId);
  const btn = document.getElementById('retry-' + wordId);
  if (btn) { btn.textContent = '取得中...'; btn.disabled = true; }

  const query = imgQuery(w);
  const result = await (skip || id ? getImg(query, skip, id) : firstImg(query));
  imgBusy.delete(wordId);
  // 待っている間に単語が編集されたら、新しい検索語で取り直す
  if (imgQuery(w) !== query) return loadImage(wordId, 0, doneMsg);

  if (result) imgRetries.delete(wordId + '|' + query);
  else if (!doneMsg) scheduleRetry(wordId, query);

  if (result?.url) {
    const same = result.url === w.imageUrl;
    w.imageUrl = result.url;
    w.imageSkip = result.index;
    save();
    // 表示中のカードだけを更新する（めくった状態を保つため全体は描き直さない）
    const box = document.querySelector('#study-area .fc-img-box');
    if (box && studyQ[sIdx]?.id === wordId) box.outerHTML = imgBoxHtml(w);
    if (document.getElementById('page-words').classList.contains('active')) renderList();
    if (doneMsg) showToast(same ? 'ほかの画像が見つかりませんでした' : doneMsg);
    return true;
  }
  const btnNow = document.getElementById('retry-' + wordId);
  if (btnNow) { btnNow.textContent = '再取得'; btnNow.disabled = false; }
  if (doneMsg) {
    showToast(result ? `「${imgQuery(w)}」の画像が見つかりませんでした` : '画像の取得に失敗しました。少し待ってからお試しください');
  }
  return !!result;
}

function retryImage(wordId) {
  return loadImage(wordId, 0, '画像を取得しました');
}

// 次の画像に変更（最後まで行ったら最初に戻る）
function nextImage(wordId) {
  const w = words.find(x => x.id === wordId);
  if (w) return loadImage(wordId, (w.imageSkip || 0) + 1, '画像を変更しました');
}

// 以前の形式（Pixabayへの直リンク）で保存された画像を、KVに保存したものへ順番に切り替える
async function migrateImages() {
  for (const w of words.filter(x => /^https:\/\/([\w-]+\.)?pixabay\.com\//.test(x.imageUrl || ''))) {
    if (!await loadImage(w.id, w.imageSkip || 0, null, pixabayId(w.imageUrl))) return; // 失敗したら次回の起動時に続ける
    await new Promise(r => setTimeout(r, 4000)); // Pixabayの連続アクセス制限を避ける
  }
}
