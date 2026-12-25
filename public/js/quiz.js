// quiz.js - クイズモード

let quizQ = [];
let qIdx = 0;
let qScore = { c: 0, t: 0 };
let qCorrectId = null;
let quizTimer = null;

// 問題文に使う訳（学習者は日本語話者なので日本語訳を優先）
function quizMeaning(w) {
  const t = w.translations || {};
  return t.ja || t.en || t.zh || '';
}

function startQuiz() {
  fillDecks('quizDeck');
  const dv = document.getElementById('quizDeck').value;
  // 訳のない単語は答えがそのまま問題文になるので出題しない
  const pool = words.filter(w => (dv === 'all' || (w.deck || 'デフォルト') === dv) && quizMeaning(w));
  if (pool.length < 4) { showToast('クイズには翻訳のある単語が4つ以上必要です'); return; }
  clearTimeout(quizTimer);
  quizQ = shuffle(pool).slice(0, 10);
  qIdx = 0;
  qScore = { c: 0, t: 0 };
  renderQuiz();
}

function renderQuiz() {
  if (qIdx >= quizQ.length) { showQuizEnd(); return; }
  const w = quizQ[qIdx];
  const question = quizMeaning(w);
  const qLabel = `この意味の${{ en: '英語', ja: '日本語', zh: '中国語' }[w.lang]}は？`;
  // 誤答: 正解にもなり得る単語と同じ表記を除き、正解と同じ言語を優先する
  const used = new Set([w.word, question]);
  const others = shuffle(words).filter(x => {
    if (x.id === w.id || used.has(x.word) || quizMeaning(x) === question) return false;
    used.add(x.word);
    return true;
  });
  const wrongs = [...others.filter(x => x.lang === w.lang), ...others.filter(x => x.lang !== w.lang)].slice(0, 3);
  const choices = shuffle([...wrongs, w]);
  const pct = Math.round(qIdx / quizQ.length * 100);
  qCorrectId = w.id;

  document.getElementById('quiz-area').innerHTML = `
    <div style="text-align:center;font-size:12px;color:var(--text3);margin-bottom:4px;">${qIdx + 1} / ${quizQ.length}</div>
    <div class="prog-bar" style="max-width:480px;margin:0 auto 1.5rem;">
      <div class="prog-fill" style="width:${pct}%"></div>
    </div>
    <div style="text-align:center;font-size:13px;color:var(--text3);">${qLabel}</div>
    <div class="quiz-q">${esc(question)}</div>
    <div class="quiz-furi" id="quizFuri"></div>
    <div class="quiz-grid">
      ${choices.map(c => `<div class="qc" data-id="${esc(c.id)}" onclick="ansQ(this)">${esc(c.word)}</div>`).join('')}
    </div>`;
}

function ansQ(el) {
  const chosen = el.getAttribute('data-id');
  document.querySelectorAll('.qc').forEach(c => { c.style.pointerEvents = 'none'; });
  qScore.t++;
  if (chosen === qCorrectId) { el.classList.add('correct'); qScore.c++; }
  else {
    el.classList.add('wrong');
    document.querySelectorAll('.qc').forEach(c => {
      if (c.getAttribute('data-id') === qCorrectId) c.classList.add('correct');
    });
  }
  const wo = words.find(x => x.id === qCorrectId);
  if (wo) {
    wo.stats = wo.stats || { c: 0, t: 0 };
    wo.stats.t++;
    if (chosen === qCorrectId) wo.stats.c++;
    save();
    // ふりがなは答えのヒントになるので、回答後に表示する
    document.getElementById('quizFuri').textContent = wo.lang === 'ja' ? (wo.furigana || '') : '';
  }
  quizTimer = setTimeout(() => { qIdx++; renderQuiz(); }, 1100);
}

function showQuizEnd() {
  const pct = Math.round(qScore.c / qScore.t * 100);
  const e = pct >= 80 ? '🎉' : pct >= 50 ? '👍' : '📚';
  document.getElementById('quiz-area').innerHTML = `
    <div style="text-align:center;padding:3rem;">
      <div style="font-size:3rem;margin-bottom:1rem;">${e}</div>
      <div style="font-family:'Shippori Mincho',serif;font-size:2.2rem;margin-bottom:0.5rem;">${qScore.c} / ${qScore.t}</div>
      <div style="font-size:1.2rem;color:var(--accent);margin-bottom:2rem;">${pct}% 正解</div>
      <button class="btn btn-primary" onclick="startQuiz()">もう一度</button>
    </div>`;
}
