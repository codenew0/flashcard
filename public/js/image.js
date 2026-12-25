// image.js - 画像取得（Cloudflare Worker経由でAPIキーを隠す）

// 画像の検索語: Pixabayは英語検索なので、日本語・中国語は英語訳を使う
function imgQuery(w) {
  return w.lang === 'en' ? w.word : (w.translations?.en || w.word);
}

// { url, index, total } を返す。該当なしは url: null、通信エラーは null
async function getImg(query, skip = 0) {
  try {
    const res = await fetch(`/api/image?q=${encodeURIComponent(query)}&skip=${skip}`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } catch (e) {
    console.warn('image fetch error', e);
    return null;
  }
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
  const reached = await loadImage(w.id, w.imageSkip || 0, null);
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
    </div>`;
  }
  return `<div class="fc-img-box">${noImgHtml(w.id, w.word)}</div>`;
}

const imgBusy = new Set(); // 連打による多重リクエストを防ぐ

// skip番目の画像を取得して単語に設定する。doneMsg が null なら通知しない。
// 検索自体ができたら（該当なしも含めて）true を返す
async function loadImage(wordId, skip, doneMsg) {
  const w = words.find(x => x.id === wordId);
  if (!w || imgBusy.has(wordId)) return false;
  imgBusy.add(wordId);
  const btn = document.getElementById('retry-' + wordId);
  if (btn) { btn.textContent = '取得中...'; btn.disabled = true; }

  const result = await getImg(imgQuery(w), skip);
  imgBusy.delete(wordId);

  if (result?.url) {
    const same = result.url === w.imageUrl;
    w.imageUrl = result.url;
    w.imageSkip = result.index;
    save();
    // 表示中のカードだけを更新する（めくった状態を保つため全体は描き直さない）
    const box = document.querySelector('#study-area .fc-img-box');
    if (box && studyQ[sIdx]?.id === wordId) box.outerHTML = imgBoxHtml(w);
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
