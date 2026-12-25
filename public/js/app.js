// app.js - ナビゲーションと初期化

function nav(p) {
  document.querySelectorAll('.page').forEach(x => x.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(x => x.classList.remove('active'));
  document.querySelectorAll('.bottom-nav-item').forEach(x => x.classList.remove('active'));
  document.getElementById('page-' + p).classList.add('active');
  const map = { study: 0, quiz: 1, words: 2, stats: 3, io: 5 }; // 4番目は「単語を追加」
  document.querySelectorAll('.nav-item')[map[p]]?.classList.add('active');
  const bn = document.getElementById('bn-' + p);
  if (bn) bn.classList.add('active');
  if (p === 'study') initStudy();
  if (p === 'words') renderList();
  if (p === 'stats') renderStats();
  if (p === 'quiz') fillDecks('quizDeck');
  // スマホでページ切り替え時にトップにスクロール
  document.querySelector('.main')?.scrollTo(0, 0);
  window.scrollTo(0, 0);
}

// 初期サンプルデータ（初回のみ。全削除した後に復活させない）
if (isFirstVisit) {
  words = [
    { id: uid(), word: 'apple', lang: 'en', deck: '食べ物', memo: 'a red fruit', furigana: '',
      translations: { ja: 'りんご', zh: '苹果' },
      stats: { c: 0, t: 0 } },
    { id: uid(), word: 'りんご', lang: 'ja', deck: '食べ物', memo: '', furigana: 'りんご',
      translations: { en: 'apple', zh: '苹果' },
      stats: { c: 0, t: 0 } },
    { id: uid(), word: 'ocean', lang: 'en', deck: '自然', memo: 'large body of salt water', furigana: '',
      translations: { ja: '海', zh: '海洋' },
      stats: { c: 0, t: 0 } },
    { id: uid(), word: '山', lang: 'ja', deck: '自然', memo: '', furigana: 'やま',
      translations: { en: 'mountain', zh: '山' },
      stats: { c: 0, t: 0 } },
  ];
  save();
}

fillAllDecks();
initStudy();
migrateImages();
