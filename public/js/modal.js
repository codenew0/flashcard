// modal.js - 単語追加・編集モーダル

let editId = null;
let modalSeq = 0; // モーダルを開閉するたびに増える。保存処理中のキャンセル検出に使う

function resetSaveBtn() {
  const btn = document.getElementById('saveBtn');
  btn.textContent = '保存';
  btn.disabled = false;
}

function openAdd(id = null) {
  const w = id ? words.find(x => x.id === id) : null;
  cancelTrans();
  modalSeq++;
  editId = w ? w.id : null;
  const lang = w?.lang || 'en';
  document.getElementById('modalTitle').textContent = w ? '単語を編集' : '単語を追加';
  document.getElementById('fw').value = w?.word || '';
  document.getElementById('fl').value = lang;
  document.getElementById('fd').value = w?.deck || '';
  document.getElementById('fmemo').value = w?.memo || '';
  document.getElementById('ffuri').value = w?.furigana || '';
  document.getElementById('fex').value = w?.example || '';
  document.getElementById('fextr').value = w?.exampleTr || '';
  document.getElementById('fpinyin').value = w?.pinyin || '';
  setupTransFields(lang, w);
  markPinyin();
  manualLang = !!w; // 編集時は登録済みの言語を尊重する
  lastTransKey = w ? transKey(w.word, lang) : '';
  resetSaveBtn();
  fillAllDecks();
  document.getElementById('addModal').classList.add('open');
}

function closeAdd() {
  cancelTrans();
  modalSeq++;
  editId = null;
  document.getElementById('addModal').classList.remove('open');
}

function setupTransFields(lang, w = null) {
  document.getElementById('furiGroup').style.display = lang === 'ja' ? 'block' : 'none';
  const info = { en: ['英語訳', 'English'], ja: ['日本語訳', '日本語'], zh: ['中国語訳', '中文'] };
  document.getElementById('transFields').innerHTML = transTargets(lang).filter(t => t !== 'hira').map(t =>
    `<div class="form-group"><label>${info[t][0]}</label><input type="text" id="${TRANS_FIELDS[t]}" placeholder="${info[t][1]}" value="${esc(w?.translations?.[t])}"></div>`
  ).join('');
}

async function saveWord() {
  const val = id => document.getElementById(id)?.value.trim() || '';
  const word = val('fw');
  if (!word) { showToast('単語を入力してください'); return; }

  const seq = modalSeq;
  const id = editId;
  const btn = document.getElementById('saveBtn');
  btn.disabled = true;

  try {
    const lang = document.getElementById('fl').value;
    const targets = transTargets(lang);

    // 自動翻訳が未完了なら、予約中のものは今すぐ実行し、終わるまで待つ
    btn.textContent = '翻訳中...';
    clearTimeout(transTimer);
    if (!transJob) autoTrans();
    if (transJob) await transJob.promise;
    if (seq !== modalSeq) return; // 待っている間にキャンセルされた
    if (val('fw') !== word || document.getElementById('fl').value !== lang) {
      showToast('単語が変更されたため、保存を中断しました');
      return;
    }

    const translations = {};
    for (const t of targets) {
      if (t !== 'hira' && val(TRANS_FIELDS[t])) translations[t] = val(TRANS_FIELDS[t]);
    }
    const old = id ? words.find(x => x.id === id) : null;
    const data = {
      word, lang, translations,
      deck: val('fd') || 'デフォルト',
      memo: val('fmemo'),
      furigana: lang === 'ja' ? val('ffuri') : '',
      pinyin: validPinyin(),
      example: val('fex'),
      exampleTr: val('fextr'),
      imageUrl: old?.imageUrl || null,
      imageSkip: old?.imageSkip || 0,
    };

    // 新規・画像なし・検索語が変わったときだけ画像を取り直す（選んだ画像を保つため）
    const needsImage = !old?.imageUrl || imgQuery(old) !== imgQuery(data);
    if (old && old.word !== word) {
      data.imageUrl = null; // 別の単語になったので古い画像は使わない
      data.imageSkip = 0;
    }

    let saved = old;
    if (old) {
      Object.assign(old, data);
    } else {
      saved = normalizeWord({ id: uid(), ...data });
      words.push(saved);
    }
    save();
    closeAdd();
    fillAllDecks();
    showToast(old ? '更新しました' : '追加しました');

    if (document.getElementById('page-words').classList.contains('active')) renderList();
    if (document.getElementById('page-stats').classList.contains('active')) renderStats();
    // 学習画面が開いていたら即座に表示
    if (document.getElementById('page-study').classList.contains('active')) {
      if (!old) {
        studyQ.push(saved);
        sIdx = studyQ.length - 1;
      }
      renderCard();
    }
    // 画像は保存後に裏で取得し、届いたらカードに表示する
    if (needsImage) loadImage(saved.id, 0, null);
  } finally {
    if (seq === modalSeq || !document.getElementById('addModal').classList.contains('open')) resetSaveBtn();
  }
}
