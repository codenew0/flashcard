// words.js - 単語一覧

function renderList() {
  fillAllDecks();
  const q = document.getElementById('searchQ').value.toLowerCase();
  const lf = document.getElementById('fLang').value;
  const df = document.getElementById('fDeck').value;
  let list = words.filter(w => {
    const mq = !q || w.word.toLowerCase().includes(q) ||
      Object.values(w.translations || {}).some(v => v.toLowerCase().includes(q));
    const ml = lf === 'all' || w.lang === lf;
    const md = df === 'all' || (w.deck || 'デフォルト') === df;
    return mq && ml && md;
  });

  const tbody = document.getElementById('wordTbody');
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:2rem;">見つかりません</td></tr>';
    return;
  }
  const langLabel = { en: 'English', ja: '日本語', zh: '中文' };
  tbody.innerHTML = list.map(w => {
    const rate = w.stats?.t > 0 ? Math.round(w.stats.c / w.stats.t * 100) : null;
    const tr = Object.entries(w.translations || {}).map(([k, v]) =>
      `<span class="badge badge-${esc(k)}">${esc(v)}</span>`).join('');
    const imgThumb = w.imageUrl
      ? `<img src="${esc(w.imageUrl)}" style="width:36px;height:36px;object-fit:cover;border-radius:4px;margin-right:8px;vertical-align:middle;" onerror="this.style.display='none'">`
      : '';
    return `<tr>
      <td><div style="display:flex;align-items:center;">${imgThumb}<div>
        <div style="font-weight:500;">${esc(w.word)} ${speakBtn(w.word, w.lang)}</div>
        ${w.furigana ? `<div style="font-size:11px;color:var(--accent);">${esc(w.furigana)}</div>` : ''}
        ${w.pinyin ? `<div style="font-size:11px;color:var(--accent);">${esc(w.pinyin)}</div>` : ''}
        ${w.memo ? `<div style="font-size:11px;color:var(--text3);">${esc(w.memo)}</div>` : ''}
      </div></div></td>
      <td><span class="badge badge-${esc(w.lang)}">${esc(langLabel[w.lang] || w.lang)}</span></td>
      <td style="font-size:13px;color:var(--text2);">${esc(w.deck || 'デフォルト')}</td>
      <td>${tr}</td>
      <td>${rate !== null
        ? `<div>${rate}%</div><div class="prog-bar" style="width:60px;"><div class="prog-fill" style="width:${rate}%"></div></div>`
          + (isNewWord(w) ? '' : `<div style="font-size:11px;color:var(--text3);margin-top:3px;">復習 ${isDue(w) ? '今日' : w.srs.due.slice(5).replace('-', '/')}</div>`)
        : '<span style="color:var(--text3);">未学習</span>'}</td>
      <td style="white-space:nowrap;">
        <button class="btn btn-sm" onclick="openAdd('${esc(w.id)}')" style="margin-right:4px;">✏️</button>
        <button class="btn btn-sm btn-danger" onclick="delWord('${esc(w.id)}')">🗑</button>
      </td>
    </tr>`;
  }).join('');
}

function delWord(id) {
  if (!confirm('削除しますか？')) return;
  words = words.filter(w => w.id !== id);
  save();
  renderList();
  showToast('削除しました');
}

// 裏で単語が増減したとき（同期・まとめて追加）に、表示中の画面を更新する
function refreshPage() {
  fillAllDecks();
  const active = p => document.getElementById('page-' + p).classList.contains('active');
  if (active('words')) renderList();
  if (active('stats')) renderStats();
  // 学習の途中ならカードはそのままにする
  if (active('study')) {
    if (!studyTouched || !studyQ.length) { initStudy(); return; }
    const current = studyQ[sIdx];
    studyQ = studyQ.filter(w => words.includes(w));
    sIdx = Math.max(0, studyQ.indexOf(current));
    if (studyQ[sIdx] === current) renderToday(); else renderCard();
  }
}

function renderStats() {
  const total = words.length;
  const studied = words.filter(w => w.stats?.t > 0).length;
  const tq = words.reduce((a, w) => a + (w.stats?.t || 0), 0);
  const tc = words.reduce((a, w) => a + (w.stats?.c || 0), 0);
  const ov = tq > 0 ? Math.round(tc / tq * 100) : 0;
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card"><div class="stat-val">${total}</div><div class="stat-lbl">総単語数</div></div>
    <div class="stat-card"><div class="stat-val">${studied}</div><div class="stat-lbl">学習済み</div></div>
    <div class="stat-card"><div class="stat-val">${tq}</div><div class="stat-lbl">総回答数</div></div>
    <div class="stat-card"><div class="stat-val">${ov}%</div><div class="stat-lbl">全体正答率</div></div>
    <div class="stat-card"><div class="stat-val">${streakDays()}日</div><div class="stat-lbl">連続学習</div></div>
    <div class="stat-card"><div class="stat-val">${studyLog[dayKey()]?.n || 0}</div><div class="stat-lbl">今日の回答数</div></div>
    <div class="stat-card"><div class="stat-val">${reviewWords(words).length}</div><div class="stat-lbl">今日の復習</div></div>
    <div class="stat-card"><div class="stat-val">${words.filter(w => w.srs.step >= 4).length}</div><div class="stat-lbl">定着（14日以上）</div></div>`;
  document.getElementById('goalInput').value = getGoal();
  const decks = getDecks();
  document.getElementById('deckProg').innerHTML = decks.map(d => {
    const dw = words.filter(w => (w.deck || 'デフォルト') === d);
    const ds = dw.filter(w => w.stats?.t > 0).length;
    const p = dw.length > 0 ? Math.round(ds / dw.length * 100) : 0;
    return `<div style="margin-bottom:1rem;">
      <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:3px;">
        <span>${esc(d)}</span><span style="color:var(--text2);">${ds}/${dw.length}</span>
      </div>
      <div class="prog-bar"><div class="prog-fill" style="width:${p}%"></div></div>
    </div>`;
  }).join('') || '<div style="color:var(--text3);font-size:13px;">デッキなし</div>';
}
