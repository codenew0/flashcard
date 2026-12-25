// io.js - インポート・エクスポート

function download(content, type, name) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportJSON() {
  download(JSON.stringify(words, null, 2), 'application/json', 'flashcards.json');
  showToast('JSONをエクスポートしました');
}

function exportCSV() {
  const rows = [['単語', '言語', 'デッキ', '英語訳', '日本語訳', '中国語訳', 'ふりがな', 'メモ', 'ピンイン', '例文', '例文の訳']];
  words.forEach(w => rows.push([
    w.word, w.lang, w.deck || '',
    w.translations?.en || '', w.translations?.ja || '', w.translations?.zh || '',
    w.furigana || '', w.memo || '', w.pinyin || '', w.example || '', w.exampleTr || ''
  ]));
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  download('\uFEFF' + csv, 'text/csv;charset=utf-8', 'flashcards.csv');
  showToast('CSVをエクスポートしました');
}

// CSVを行・列に分解する（引用符内のカンマ・改行・"" に対応）
function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function csvToWords(text) {
  const rows = parseCSV(text.replace(/^\uFEFF/, ''));
  if (rows[0]?.[0]?.trim() === '単語') rows.shift();
  return rows.map(c => ({
    word: c[0], lang: c[1]?.trim().toLowerCase(), deck: c[2]?.trim() || 'インポート',
    translations: { en: c[3], ja: c[4], zh: c[5] },
    furigana: c[6], memo: c[7], pinyin: c[8], example: c[9], exampleTr: c[10],
  }));
}

// 登録済みの単語（同じid、または単語・言語・デッキが同じ）を除いて追加する
function mergeWords(list) {
  const key = w => JSON.stringify([w.word, w.lang, w.deck]);
  const ids = new Set(words.map(w => w.id));
  const keys = new Set(words.map(key));
  let added = 0, skipped = 0;
  for (const raw of list) {
    const w = normalizeWord(raw);
    if (!w) continue;
    if (ids.has(w.id) || keys.has(key(w))) { skipped++; continue; }
    ids.add(w.id);
    keys.add(key(w));
    words.push(w);
    added++;
  }
  return { added, skipped };
}

async function doImport(e) {
  const input = e.target;
  const file = input.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const list = file.name.toLowerCase().endsWith('.json')
      ? JSON.parse(text.replace(/^\uFEFF/, ''))
      : csvToWords(text);
    if (!Array.isArray(list)) throw new Error('配列ではありません');
    const { added, skipped } = mergeWords(list);
    if (added) { save(); fillAllDecks(); }
    showToast(`${added}件インポートしました` + (skipped ? `（登録済み${skipped}件はスキップ）` : ''));
  } catch (err) {
    console.warn('import error', err);
    showToast('インポートに失敗しました');
  } finally {
    input.value = ''; // 同じファイルをもう一度選べるようにする
  }
}
