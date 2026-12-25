// srs.js - 復習の間隔（間隔反復）・学習記録・1日の目標

const INTERVALS = [1, 3, 7, 14, 30, 60, 120]; // 「わかった」が続いたときの次の復習までの日数
const NEW_PER_DAY = 20; // 「今日の復習」に出す未学習の単語の上限（1日あたり）

// 端末の日付で YYYY-MM-DD を返す。offset は今日からの日数
function dayKey(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 学習記録 { 日付: { n: 回答数, w: 新しく学習を始めた単語数 } }
let studyLog = readStore('fc_log', {});

function addLog(isNew) {
  const d = studyLog[dayKey()] ||= { n: 0, w: 0 };
  d.n++;
  if (isNew) d.w++;
  localStorage.setItem('fc_log', JSON.stringify(studyLog));
}

const isNewWord = w => !w.srs.due;
const isDue = w => !!w.srs.due && w.srs.due <= dayKey();
const isWeak = w => w.stats.t > 0 && w.stats.c / w.stats.t < 0.6;

// 今日の復習に出す単語（復習日が来たもの＋未学習のもの）
function reviewWords(pool) {
  const left = Math.max(0, NEW_PER_DAY - (studyLog[dayKey()]?.w || 0));
  return [...shuffle(pool.filter(isDue)), ...pool.filter(isNewWord).slice(0, left)];
}

// 次に「わかった」を押したときの復習までの日数。復習日より前なら予定は変えないので null
function nextInterval(w) {
  return isNewWord(w) || isDue(w) ? INTERVALS[Math.min(w.srs.step, INTERVALS.length - 1)] : null;
}

// カードの自己評価を記録し、次の復習日を決める
function gradeWord(w, correct) {
  const isNew = isNewWord(w);
  const days = nextInterval(w);
  w.stats.t++;
  if (correct) w.stats.c++;
  if (!correct) w.srs = { step: 0, due: dayKey() };
  else if (days) w.srs = { step: Math.min(w.srs.step + 1, INTERVALS.length), due: dayKey(days) };
  addLog(isNew);
  save();
}

// クイズの結果。間違えた単語は今日の復習に回す（正解しても間隔は延ばさない）
function gradeQuiz(w, correct) {
  const isNew = isNewWord(w);
  w.stats.t++;
  if (correct) w.stats.c++;
  else if (!isNew && !isDue(w)) w.srs = { step: Math.max(0, w.srs.step - 1), due: dayKey() };
  addLog(false);
  save();
}

// 今日（まだなら昨日）まで続いている学習日数
function streakDays() {
  let n = 0;
  for (let i = studyLog[dayKey()]?.n ? 0 : -1; studyLog[dayKey(i)]?.n; i--) n++;
  return n;
}

function getGoal() {
  const n = parseInt(localStorage.getItem('fc_goal'), 10);
  return n > 0 ? n : 20;
}

function setGoal(v) {
  const n = Math.min(999, Math.max(1, parseInt(v, 10) || 20));
  localStorage.setItem('fc_goal', n);
  renderStats();
}

// 学習画面の上に出す「今日の復習・目標・連続日数」
function renderToday() {
  const n = studyLog[dayKey()]?.n || 0;
  const goal = getGoal();
  document.getElementById('todayBar').innerHTML = `
    <span>📅 今日の復習 <b>${reviewWords(words).length}</b>語</span>
    <span>🎯 目標 <b>${n}</b> / ${goal}回${n >= goal ? ' 達成！' : ''}</span>
    <span>🔥 <b>${streakDays()}</b>日連続</span>
    <div class="prog-bar"><div class="prog-fill" style="width:${Math.min(100, Math.round(n / goal * 100))}%"></div></div>`;
}
