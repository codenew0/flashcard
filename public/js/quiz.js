// quiz.js - クイズモード

const QUIZ_LANG = { en: '英語', ja: '日本語', zh: '中国語' };
let quizQ = [];        // [{ w, type }]
let qIdx = 0;
let qScore = { c: 0, t: 0 };
let qMissed = [];      // 間違えた単語
let qAnswered = false;
let quizTimer = null;

// 問題文に使う訳（学習者は日本語話者なので日本語訳を優先）
function quizMeaning(w) {
  const t = w.translations || {};
  return t.ja || t.en || t.zh || '';
}

// 同じ意味の単語（apple と りんご など）か。選択肢に正解が2つ並ぶのを防ぐ
function sameMeaning(a, b) {
  const text = (w, l) => (w.lang === l ? w.word : w.translations?.[l] || '').toLowerCase();
  return LANGS.some(l => text(a, l) && text(a, l) === text(b, l));
}

// その単語で出題できる種類
function quizTypes(w) {
  return ['meaning', 'reverse', w.imageUrl && 'image', canSpeak && 'listen', 'typing'].filter(Boolean);
}

function startQuiz(list = null) {
  fillDecks('quizDeck');
  const dv = document.getElementById('quizDeck').value;
  const type = document.getElementById('quizType').value;
  // 訳のない単語は答えがそのまま問題文になるので出題しない
  let pool = list || words.filter(w => (dv === 'all' || (w.deck || 'デフォルト') === dv) && quizMeaning(w));
  if (!list && pool.length < 4) { showToast('クイズには翻訳のある単語が4つ以上必要です'); return; }
  if (type === 'listen' && !canSpeak) { showToast('このブラウザは音声の読み上げに対応していません'); return; }
  if (type !== 'mix') pool = pool.filter(w => quizTypes(w).includes(type));
  if (!pool.length) { showToast('画像のある単語がまだありません'); return; }
  clearTimeout(quizTimer);
  quizQ = shuffle(pool).slice(0, 10).map(w => ({ w, type: type === 'mix' ? shuffle(quizTypes(w))[0] : type }));
  qIdx = 0;
  qScore = { c: 0, t: 0 };
  qMissed = [];
  renderQuiz();
}

function renderQuiz() {
  clearTimeout(quizTimer);
  // 出題中に削除された単語は飛ばす
  while (qIdx < quizQ.length && !words.includes(quizQ[qIdx].w)) quizQ.splice(qIdx, 1);
  if (qIdx >= quizQ.length) { showQuizEnd(); return; }
  const { w } = quizQ[qIdx];
  let { type } = quizQ[qIdx];
  const answerOf = x => type === 'reverse' ? quizMeaning(x) : x.word;

  // 誤答: 正解にもなり得る単語と同じ表記を除き、正解と同じ言語を優先する
  const used = new Set([answerOf(w), type === 'reverse' ? w.word : quizMeaning(w)]);
  const others = shuffle(words).filter(x => {
    const a = answerOf(x);
    if (x === w || !a || used.has(a) || sameMeaning(x, w)) return false;
    used.add(a);
    return true;
  });
  const wrongs = [...others.filter(x => x.lang === w.lang), ...others.filter(x => x.lang !== w.lang)].slice(0, 3);
  if (!wrongs.length) type = 'typing'; // 選択肢を作れない
  quizQ[qIdx].type = type;
  qAnswered = false;

  const lang = QUIZ_LANG[w.lang];
  const label = {
    meaning: `この意味の${lang}は？`, typing: `この意味の${lang}を入力してください`,
    reverse: 'この単語の意味は？', image: `この画像の${lang}は？`, listen: '聞こえた単語は？',
  }[type];
  const question = {
    meaning: () => `<div class="quiz-q">${esc(quizMeaning(w))}</div>`,
    typing: () => `<div class="quiz-q">${esc(quizMeaning(w))}</div>`,
    reverse: () => `<div class="quiz-q">${esc(w.word)} ${speakBtn(w.word, w.lang)}</div>`,
    image: () => `<img class="quiz-img" src="${esc(w.imageUrl)}" alt="" onerror="this.outerHTML='<div class=\\'quiz-q\\'>'+esc(quizMeaning(quizQ[qIdx].w))+'</div>'">`,
    listen: () => `<div class="quiz-q">${speakBtn(w.word, w.lang).replace('class="spk"', 'class="spk spk-big"')}</div>`,
  }[type]();
  const answers = type === 'typing'
    ? `<form class="quiz-form" onsubmit="event.preventDefault();ansTyping()">
        <input type="text" id="quizInput" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${lang}で入力">
        <button class="btn btn-primary" type="submit">答える</button>
        <button class="btn" type="button" onclick="ansTyping(true)">わからない</button>
      </form>`
    : `<div class="quiz-grid">${shuffle([...wrongs, w]).map(c =>
        `<div class="qc" data-id="${esc(c.id)}" onclick="ansQ(this)">${esc(answerOf(c))}</div>`).join('')}</div>`;

  document.getElementById('quiz-area').innerHTML = `
    <div style="text-align:center;font-size:12px;color:var(--text3);margin-bottom:4px;">${qIdx + 1} / ${quizQ.length}</div>
    <div class="prog-bar" style="max-width:480px;margin:0 auto 1.5rem;">
      <div class="prog-fill" style="width:${Math.round(qIdx / quizQ.length * 100)}%"></div>
    </div>
    <div style="text-align:center;font-size:13px;color:var(--text2);">${label}</div>
    ${question}
    <div class="quiz-furi" id="quizFuri"></div>
    ${answers}`;
  if (type === 'listen') speak(w.word, w.lang);
  if (type === 'typing') document.getElementById('quizInput').focus();
}

function ansQ(el) {
  if (qAnswered) return;
  const { w } = quizQ[qIdx];
  const correct = el.dataset.id === w.id;
  document.querySelectorAll('.qc').forEach(c => {
    c.style.pointerEvents = 'none';
    if (c.dataset.id === w.id) c.classList.add('correct');
  });
  if (!correct) el.classList.add('wrong');
  finishQ(correct);
}

// 表記ゆれ（全角半角・大文字小文字・記号・カタカナ）を無視して比べるための形
function typingKey(s) {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s\p{P}]/gu, '');
}

function ansTyping(giveUp = false) {
  if (qAnswered) return;
  const input = document.getElementById('quizInput');
  const typed = input.value.trim();
  if (!typed && !giveUp) return;
  const { w } = quizQ[qIdx];
  // 記号だけの単語は記号を除くと空になるので、そのまま比べる
  const key = s => typingKey(s) || s;
  const correct = !giveUp && [w.word, w.lang === 'ja' ? w.furigana : ''].filter(Boolean).some(a => key(a) === key(typed));
  input.disabled = true;
  input.classList.add(correct ? 'ok' : 'ng');
  finishQ(correct);
}

function finishQ(correct) {
  qAnswered = true;
  const { w, type } = quizQ[qIdx];
  qScore.t++;
  if (correct) qScore.c++;
  else qMissed.push(w);
  if (words.includes(w)) gradeQuiz(w, correct);
  // 読みは答えのヒントになるので、回答後に表示する
  const reading = w.lang === 'ja' ? w.furigana : w.lang === 'zh' ? w.pinyin : '';
  const answer = type === 'typing' && !correct ? `正解: ${w.word}` : type === 'listen' || type === 'image' ? quizMeaning(w) : '';
  document.getElementById('quizFuri').textContent = [answer, reading].filter(Boolean).join('　');
  if (type !== 'listen' && autoSpeakOn()) speak(w.word, w.lang, true);
  quizTimer = setTimeout(() => { qIdx++; renderQuiz(); }, correct ? 1100 : 2500);
}

function showQuizEnd() {
  const pct = qScore.t ? Math.round(qScore.c / qScore.t * 100) : 0;
  const e = pct >= 80 ? '🎉' : pct >= 50 ? '👍' : '📚';
  const missed = qMissed.filter(w => words.includes(w));
  document.getElementById('quiz-area').innerHTML = `
    <div style="text-align:center;padding:2rem 0;">
      <div style="font-size:3rem;margin-bottom:1rem;">${e}</div>
      <div style="font-family:'Shippori Mincho',serif;font-size:2.2rem;margin-bottom:0.5rem;">${qScore.c} / ${qScore.t}</div>
      <div style="font-size:1.2rem;color:var(--accent);margin-bottom:1.5rem;">${pct}% 正解</div>
      ${missed.length ? `<div class="quiz-missed">${missed.map(w =>
        `<div><b>${esc(w.word)}</b> ${speakBtn(w.word, w.lang)}<span>${esc(quizMeaning(w))}</span></div>`).join('')}</div>
      <button class="btn btn-primary" onclick="retryMissed()">間違えた${missed.length}問をもう一度</button>` : ''}
      <button class="btn ${missed.length ? '' : 'btn-primary'}" onclick="startQuiz()">新しいクイズ</button>
    </div>`;
}

function retryMissed() {
  startQuiz(qMissed.filter(w => words.includes(w)));
}
