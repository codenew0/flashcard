// study.js - フラッシュカード学習

let studyQ = [];
let sIdx = 0;
let studyDone = 0;        // この回で「わかった」にした数
let studyTouched = false; // カードをめくる・評価するなど、学習を始めたか

function initStudy() {
  fillDecks('studyDeck');
  const dv = document.getElementById('studyDeck').value;
  const mode = document.getElementById('studyMode').value;
  const pool = dv === 'all' ? words : words.filter(w => (w.deck || 'デフォルト') === dv);
  studyQ = mode === 'review' ? reviewWords(pool) : shuffle(mode === 'weak' ? pool.filter(isWeak) : pool);
  sIdx = 0;
  studyDone = 0;
  studyTouched = false;
  document.getElementById('autoSpeak').checked = autoSpeakOn();
  renderCard();
}

function setStudyMode(mode) {
  document.getElementById('studyMode').value = mode;
  initStudy();
}

function renderStudyEnd() {
  const mode = document.getElementById('studyMode').value;
  let icon = '🎉', title = `${studyDone}語を学習しました`, note = '';
  if (!words.length) { icon = '📝'; title = '単語を追加してください'; }
  else if (mode === 'review') {
    title = '今日の復習は終わりです';
    const next = words.filter(w => !isNewWord(w) && !isDue(w)).map(w => w.srs.due).sort()[0];
    if (next) note = `次の復習: ${next === dayKey(1) ? '明日' : next.slice(5).replace('-', '/')}（${words.filter(w => w.srs.due === next).length}語）`;
  } else if (!studyDone) {
    title = mode === 'weak' ? '苦手な単語はありません' : 'このデッキに単語がありません';
    if (mode === 'weak') note = '正答率が60%未満の単語がここに出ます';
  }
  document.getElementById('study-area').innerHTML = `
    <div style="text-align:center;padding:3rem 1rem;">
      <div style="font-size:3rem;margin-bottom:1rem;">${icon}</div>
      <div style="font-size:1.2rem;margin-bottom:0.5rem;">${title}</div>
      <div style="font-size:13px;color:var(--text2);margin-bottom:1.5rem;">${note}</div>
      ${words.length ? `<button class="btn btn-primary" onclick="setStudyMode('all')">すべての単語を学習</button>
      <button class="btn" onclick="nav('quiz')">クイズをする</button>`
      : '<button class="btn btn-primary" onclick="openAdd()">＋ 単語を追加</button>'}
    </div>`;
}

function exampleHtml(w) {
  if (!w.example) {
    return `<button class="retry-img-btn" id="exBtn" onclick="event.stopPropagation();fillExample('${esc(w.id)}')">✨ 例文を追加</button>`;
  }
  return `<div class="fc-example">
    <div>${esc(w.example)} ${speakBtn(w.example, w.lang)}</div>
    ${w.exampleTr ? `<div class="fc-example-tr">${esc(w.exampleTr)}</div>` : ''}
  </div>`;
}

function cardBackHtml(w) {
  const backTrans = Object.entries(w.translations || {}).map(([k, v]) => `
    <div class="fc-trans-row">
      <div class="fc-trans-lang">${k === 'en' ? '🇺🇸 English' : k === 'ja' ? '🇯🇵 日本語' : '🇨🇳 中文'}</div>
      <div class="fc-trans-val ${k === 'ja' ? 'ja' : ''}">${esc(v)} ${speakBtn(v, k)}</div>
      ${k === 'zh' && w.pinyin ? `<div class="fc-pinyin">${esc(w.pinyin)}</div>` : ''}
    </div>`).join('');
  return `${backTrans || '<div style="color:var(--text3)">翻訳なし</div>'}
    ${exampleHtml(w)}
    ${w.memo ? `<div style="font-size:12px;color:var(--text2);margin-top:0.75rem;">💬 ${esc(w.memo)}</div>` : ''}`;
}

function renderCard() {
  renderToday();
  if (!studyQ.length) { stopSpeech(); renderStudyEnd(); return; }
  const w = studyQ[sIdx];
  const rate = w.stats.t > 0 ? Math.round(w.stats.c / w.stats.t * 100) : null;
  const days = nextInterval(w);
  const reading = w.lang === 'zh' ? w.pinyin : w.furigana;
  document.getElementById('study-area').innerHTML = `
    <div class="fc-scene">
      <div class="fc" id="fc" onclick="flipCard()">
        <div class="fc-face">
          ${imgBoxHtml(w)}
          ${reading ? `<div class="fc-furi">${esc(reading)}</div>` : ''}
          <div class="fc-word">${esc(w.word)} ${speakBtn(w.word, w.lang)}</div>
          ${w.deck ? `<div class="fc-badge-row"><span class="badge badge-${esc(w.lang)}">${esc(w.deck)}</span></div>` : ''}
          <div class="fc-hint">タップして翻訳を見る</div>
        </div>
        <div class="fc-face fc-back">
          <div class="fc-back-inner" id="fcBack">${cardBackHtml(w)}</div>
        </div>
      </div>
    </div>
    <div class="rating-btns" id="ratingBtns" style="display:none;">
      <button class="rb rb-hard" onclick="rate(false)">難しい 😓<small>今日もう一度</small></button>
      <button class="rb rb-easy" onclick="rate(true)">わかった ✓<small>${days ? `次は${days}日後` : '予定どおり'}</small></button>
    </div>
    <div class="study-meta">残り ${studyQ.length}語${rate !== null ? ' | 正答率 ' + rate + '%' : ' | 新しい単語'}</div>
    <div class="study-nav">
      <button class="btn btn-sm" onclick="moveCard(-1)">← 前</button>
      <button class="btn btn-sm" onclick="moveCard(1)">次 →</button>
    </div>
    <div class="study-keys">スペース: めくる　←: 難しい　→: わかった　S: 発音</div>`;
  if (!w.imageUrl) autoLoadImage(w);
  if (autoSpeakOn()) speak(w.word, w.lang, true);
}

function moveCard(step) {
  sIdx = (sIdx + step + studyQ.length) % studyQ.length;
  renderCard();
}

const cardFlipped = () => !!document.getElementById('fc')?.classList.contains('flipped');

function flipCard() {
  studyTouched = true;
  document.getElementById('fc').classList.toggle('flipped');
  const rb = document.getElementById('ratingBtns');
  if (rb) rb.style.display = 'flex';
}

function rate(correct) {
  const [w] = studyQ.splice(sIdx, 1);
  if (!w) return;
  studyTouched = true;
  if (words.includes(w)) gradeWord(w, correct);
  // 「難しい」は数枚あとにもう一度出す
  if (correct) studyDone++;
  else studyQ.splice(Math.min(sIdx + 4, studyQ.length), 0, w);
  if (sIdx >= studyQ.length) sIdx = 0;
  renderCard();
}

// 例文のない単語に、あとから例文（とピンイン）を付ける
async function fillExample(id) {
  const w = words.find(x => x.id === id);
  const btn = document.getElementById('exBtn');
  if (!w || btn?.disabled) return;
  if (btn) { btn.disabled = true; btn.textContent = '作成中...'; }
  const r = await transMulti(w.word, w.lang, [], w.translations.zh || '');
  if (r.example && words.includes(w)) {
    w.example = r.example;
    w.exampleTr = r.exampleTr || '';
    if (!w.pinyin && (w.lang === 'zh' || w.translations.zh)) w.pinyin = r.pinyin || '';
    save();
  } else if (!r.example) {
    showToast('例文を作れませんでした。少し待ってからお試しください');
  }
  // めくった状態を保つため、表示中のカードの裏面だけを更新する
  if (studyQ[sIdx]?.id === id && document.getElementById('fcBack')) {
    document.getElementById('fcBack').innerHTML = cardBackHtml(w);
  }
}

// スワイプ: 右=わかった、左=難しい（めくる前は、まずめくる）
let swipe = null;
const studyArea = document.getElementById('study-area');
studyArea.addEventListener('touchstart', e => {
  const scene = e.target.closest('.fc-scene');
  swipe = scene && e.touches.length === 1 ? { scene, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0 } : null;
}, { passive: true });
studyArea.addEventListener('touchmove', e => {
  if (!swipe) return;
  const dx = e.touches[0].clientX - swipe.x, dy = e.touches[0].clientY - swipe.y;
  swipe.dx = Math.abs(dx) > Math.abs(dy) * 1.5 ? dx : 0;
  swipe.scene.style.transform = swipe.dx ? `translateX(${swipe.dx}px) rotate(${swipe.dx / 30}deg)` : '';
}, { passive: true });
studyArea.addEventListener('touchend', e => {
  if (!swipe) return;
  const { scene, dx } = swipe;
  swipe = null;
  scene.style.transform = '';
  if (Math.abs(dx) < 70) return;
  e.preventDefault(); // 続けてクリック扱いになり、裏返るのを防ぐ
  if (cardFlipped()) rate(dx > 0);
  else flipCard();
});
studyArea.addEventListener('touchcancel', () => {
  if (swipe) swipe.scene.style.transform = '';
  swipe = null;
});

// キーボード操作
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
  if (e.target.closest('input,select,textarea') || document.querySelector('.modal-bg.open')) return;
  if (document.getElementById('page-quiz').classList.contains('active')) {
    if (/^[1-4]$/.test(e.key)) document.querySelectorAll('#quiz-area .qc')[e.key - 1]?.click();
    return;
  }
  if (!document.getElementById('page-study').classList.contains('active') || !studyQ.length) return;
  if (e.key === ' ' || e.key === 'Enter') {
    if (e.target.closest('button,a')) return; // 選択中のボタンの操作を優先する
    e.preventDefault();
    flipCard();
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    if (cardFlipped()) rate(e.key === 'ArrowRight');
    else flipCard();
  } else if (e.key.toLowerCase() === 's') {
    speak(studyQ[sIdx].word, studyQ[sIdx].lang);
  }
});
