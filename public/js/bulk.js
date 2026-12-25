// bulk.js - 単語をまとめて追加

const BULK_SIZE = 10; // 1回の翻訳でまとめて送る数（サーバー側の上限と同じ）
let bulkRun = 0; // 開閉するたびに増える。処理中のキャンセル検出に使う

function openBulk() {
  bulkRun++;
  document.getElementById('bulkText').value = '';
  document.getElementById('bulkMsg').textContent = '';
  bulkBusy(false);
  fillAllDecks();
  document.getElementById('bulkModal').classList.add('open');
  document.getElementById('bulkText').focus();
}

function closeBulk() {
  bulkRun++;
  document.getElementById('bulkModal').classList.remove('open');
}

function bulkBusy(on) {
  const btn = document.getElementById('bulkBtn');
  btn.disabled = on;
  btn.textContent = on ? '追加中...' : '追加';
  document.getElementById('bulkText').readOnly = on;
}

async function saveBulk() {
  const run = bulkRun;
  const area = document.getElementById('bulkText');
  const msg = document.getElementById('bulkMsg');
  const forced = document.getElementById('bulkLang').value;
  const deck = document.getElementById('bulkDeck').value.trim() || 'デフォルト';
  const known = new Set(words.map(w => w.lang + '|' + w.word));
  const todo = [];
  let skipped = 0;
  for (const line of area.value.split('\n')) {
    const text = line.trim().slice(0, 200);
    if (!text) continue;
    const from = forced === 'auto' ? detectLang(text) : forced;
    if (known.has(from + '|' + text)) { skipped++; continue; }
    known.add(from + '|' + text);
    todo.push({ text, from });
  }
  const skipNote = skipped ? `（登録済み${skipped}件はスキップ）` : '';
  if (!todo.length) { msg.textContent = '追加する単語がありません' + skipNote; return; }

  bulkBusy(true);
  const total = todo.length;
  const failed = [];
  const added = [];
  for (let i = 0; i < total; i += BULK_SIZE) {
    msg.textContent = `翻訳中... ${i} / ${total}`;
    const items = todo.slice(i, i + BULK_SIZE);
    const results = await bulkTranslate(items);
    if (run !== bulkRun) break; // 閉じられた。追加済みの分は残す
    items.forEach((item, n) => {
      const r = results?.[n];
      if (!r) { failed.push(item.text); return; }
      const w = normalizeWord({
        word: item.text, lang: item.from, deck, translations: r, furigana: r.hira,
        pinyin: r.pinyin, example: r.example, exampleTr: r.exampleTr,
      });
      words.push(w);
      added.push(w);
    });
    save();
  }
  if (added.length) {
    refreshPage();
    loadImagesSlowly(added);
  }
  if (run !== bulkRun) return;
  bulkBusy(false);
  if (failed.length) {
    area.value = failed.join('\n');
    msg.textContent = `${added.length}件追加しました。残り${failed.length}件は翻訳できませんでした。少し待ってから「追加」を押してください`;
  } else {
    closeBulk();
    showToast(`${added.length}件追加しました${skipNote}`);
  }
}

async function bulkTranslate(items) {
  try {
    const res = await fetch('/api/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.json()).results;
  } catch (e) {
    console.warn('bulk error', e);
    return null;
  }
}

// Pixabayの連続アクセス制限を避けて、画像を1件ずつ取得する
async function loadImagesSlowly(list) {
  for (const w of list) {
    if (w.imageUrl || !words.includes(w)) continue;
    await loadImage(w.id, 0, null);
    await new Promise(r => setTimeout(r, 4000));
  }
}
