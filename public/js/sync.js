// sync.js - 端末間の同期（ログイン不要。同じ「同期コード」を入れた端末どうしで単語を共有する）
// サーバーのデータを取得 → この端末のデータと統合 → 変わっていれば保存、の順に行う

const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'; // 見間違えやすい文字（0 o 1 l i）を除く
const CODE_LEN = 24;
let syncTimer = null;
let syncing = null;
let syncAgain = false;

const syncCode = () => localStorage.getItem('fc_sync_code') || '';

function newSyncCode() {
  let s = '';
  while (s.length < CODE_LEN) {
    for (const b of crypto.getRandomValues(new Uint8Array(CODE_LEN))) {
      // 偏りが出ないよう、割り切れない範囲は捨てる
      if (b < 248 && s.length < CODE_LEN) s += CODE_CHARS[b % 31];
    }
  }
  return s;
}

function syncFetch(code, options = {}) {
  return fetch('/api/sync', { cache: 'no-store', ...options, headers: { 'X-Sync-Code': code } });
}

const syncData = () => ({ words, deleted, log: studyLog });

// 内容を比べるための、並び順に左右されない形
function syncKey(d) {
  const sorted = o => Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1);
  return JSON.stringify([d.words.map(w => [w.id, w.upd, snapOf(w)]).sort((a, b) => a[0] < b[0] ? -1 : 1), sorted(d.deleted), sorted(d.log).map(([k, v]) => [k, v.n, v.w])]);
}

// サーバーのデータはほかの端末が書いたものなので、インポートと同じように整える
function cleanSync(raw) {
  const num = v => Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  const d = { words: [], deleted: {}, log: {} };
  const seen = new Set();
  for (const x of Array.isArray(raw?.words) ? raw.words : []) {
    const w = normalizeWord(x);
    if (w && w.id === x.id && !seen.has(w.id)) { seen.add(w.id); d.words.push(w); }
  }
  for (const [id, t] of Object.entries(raw?.deleted || {})) if (/^[\w-]+$/.test(id) && num(t)) d.deleted[id] = num(t);
  for (const [k, v] of Object.entries(raw?.log || {})) if (/^\d{4}-\d\d-\d\d$/.test(k)) d.log[k] = { n: num(v?.n), w: num(v?.w) };
  return d;
}

// リモートのデータをこの端末のデータに統合する。単語ごとに、あとから変更されたほうを採用する
function mergeSync(remote) {
  for (const [id, t] of Object.entries(remote.deleted)) deleted[id] = Math.max(deleted[id] || 0, t);

  const local = new Map(words.map(w => [w.id, w]));
  const remoteIds = new Set(remote.words.map(w => w.id));
  for (const r of remote.words) {
    const w = local.get(r.id);
    if (!w) { words.push(r); local.set(r.id, r); continue; }
    // 学習中のカードが参照しているので、置き換えずに中身だけ書き換える
    if (r.upd > w.upd || (r.upd === w.upd && snapOf(r) > snapOf(w))) Object.assign(w, r);
  }

  words = words.filter(w => !(deleted[w.id] >= w.upd));

  // 別々の端末で登録した同じ単語は1つにする（学習回数の多いほうを残す）
  const localOnly = w => !remoteIds.has(w.id);
  const byKey = new Map();
  for (const w of words) {
    const k = JSON.stringify([w.word, w.lang, w.deck]);
    const o = byKey.get(k);
    if (!o || localOnly(o) === localOnly(w)) { if (!o) byKey.set(k, w); continue; }
    const keepNew = w.stats.t !== o.stats.t ? w.stats.t > o.stats.t : w.id < o.id;
    deleted[(keepNew ? o : w).id] = Date.now();
    if (keepNew) byKey.set(k, w);
  }

  words = words.filter(w => !(deleted[w.id] >= w.upd));
  for (const w of words) delete deleted[w.id]; // 削除のあとに変更された単語は残す
  const old = Date.now() - 180 * 24 * 60 * 60 * 1000;
  for (const id in deleted) if (deleted[id] < old) delete deleted[id];

  for (const [k, v] of Object.entries(remote.log)) {
    const l = studyLog[k] || { n: 0, w: 0 };
    studyLog[k] = { n: Math.max(l.n, v.n), w: Math.max(l.w, v.w) };
  }
}

async function runSync(code, mustExist) {
  const res = await syncFetch(code);
  if (code !== syncCode() && !mustExist) return;
  if (res.status === 404 && mustExist) throw new Error('not found');
  if (!res.ok && res.status !== 404) throw new Error('HTTP ' + res.status);
  const remote = cleanSync(res.ok ? await res.json() : null);

  if (markChanges()) persist();
  const before = syncKey(syncData());
  mergeSync(remote);
  const after = syncKey(syncData());
  if (after !== before) {
    snaps = new Map(words.map(w => [w.id, snapOf(w)])); // 統合による変更には変更時刻を付けない
    persist();
    localStorage.setItem('fc_log', JSON.stringify(studyLog));
    refreshPage();
  }
  if (after !== syncKey(remote) || !res.ok) {
    const put = await syncFetch(code, { method: 'PUT', body: JSON.stringify(syncData()) });
    if (!put.ok) throw new Error('HTTP ' + put.status);
  }
  localStorage.setItem('fc_sync_last', Date.now());
}

// 同時に2つ走らないようにする。実行中に呼ばれたら、終わったあとにもう一度行う
async function syncNow(manual = false) {
  clearTimeout(syncTimer);
  syncTimer = null;
  if (!syncCode()) return;
  if (syncing) { syncAgain = true; return syncing; }
  renderSync('同期中...');
  syncing = runSync(syncCode(), false).then(() => true, e => { console.warn('sync error', e); return false; });
  const ok = await syncing;
  syncing = null;
  renderSync(ok ? '' : '同期できませんでした。あとで自動的にやり直します');
  if (manual) showToast(ok ? '同期しました' : '同期できませんでした');
  if (syncAgain) { syncAgain = false; scheduleSync(); }
}

// 変更のたびに送るとKVの無料枠（1日1000回）を使い切るので、20秒まとめる
function scheduleSync() {
  if (!syncCode()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 20000);
}

function startSync() {
  renderSync();
  syncNow();
  document.addEventListener('visibilitychange', () => {
    // 閉じる前に未送信の変更を送る。戻ってきたら、ほかの端末の変更を取り込む
    const last = Number(localStorage.getItem('fc_sync_last')) || 0;
    if (document.hidden ? syncTimer : Date.now() - last > 60000) syncNow();
  });
}

async function createSync() {
  localStorage.setItem('fc_sync_code', newSyncCode());
  await syncNow(true);
}

async function joinSync() {
  const code = document.getElementById('syncInput').value.toLowerCase().replace(/[^0-9a-z]/g, '');
  if (code.length !== CODE_LEN) { showToast('同期コードは24文字です'); return; }
  renderSync('接続中...');
  try {
    await runSync(code, true);
    localStorage.setItem('fc_sync_code', code);
    renderSync();
    showToast('同期を始めました');
  } catch (e) {
    console.warn('sync join error', e);
    renderSync();
    showToast(e.message === 'not found'
      ? 'コードが見つかりません。作った直後なら1分ほど待ってください'
      : '接続できませんでした');
  }
}

function leaveSync() {
  if (!confirm('この端末の同期をやめますか？ 単語はこの端末に残ります。')) return;
  clearTimeout(syncTimer);
  localStorage.removeItem('fc_sync_code');
  renderSync();
}

async function copySyncCode() {
  try {
    await navigator.clipboard.writeText(syncCode());
    showToast('コピーしました');
  } catch (e) {
    showToast('コピーできませんでした。コードを選択してコピーしてください');
  }
}

function renderSync(status = '') {
  const last = Number(localStorage.getItem('fc_sync_last'));
  const code = syncCode();
  document.getElementById('syncBox').innerHTML = code ? `
    <div class="sync-code">${code.match(/.{4}/g).join('-')}</div>
    <div class="sync-note">ほかの端末でこのコードを入力すると、単語と学習記録が共有されます。<b>コードを知っている人は中身を見たり変えたりできる</b>ので、人に教えないでください。</div>
    <div class="sync-note">${esc(status) || (last ? '最終同期: ' + new Date(last).toLocaleString('ja-JP') : '')}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-primary" onclick="syncNow(true)">今すぐ同期</button>
      <button class="btn" onclick="copySyncCode()">コードをコピー</button>
      <button class="btn btn-danger" onclick="leaveSync()">同期をやめる</button>
    </div>` : `
    <div class="sync-note">スマホとPCなど、複数の端末で同じ単語帳を使えます。ログインは不要です。${esc(status)}</div>
    <button class="btn btn-primary" onclick="createSync()" style="margin-bottom:1rem;">この端末で同期コードを作る</button>
    <label for="syncInput">ほかの端末で作ったコードを入力</label>
    <div style="display:flex;gap:8px;">
      <input type="text" id="syncInput" placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx" autocomplete="off" autocapitalize="off" spellcheck="false">
      <button class="btn" onclick="joinSync()" style="white-space:nowrap;">接続</button>
    </div>`;
}
