// speech.js - 発音の読み上げ（ブラウザの音声合成を使うのでAPIキー不要）

const SPEECH_LANGS = { en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };
const canSpeak = 'speechSynthesis' in window;
if (canSpeak) speechSynthesis.getVoices(); // 声の一覧は遅れて読み込まれるので先に要求しておく

function findVoice(lang) {
  const tag = v => v.lang.replace('_', '-').toLowerCase();
  const voices = speechSynthesis.getVoices();
  return voices.find(v => tag(v) === SPEECH_LANGS[lang].toLowerCase()) || voices.find(v => tag(v).startsWith(lang));
}

// quiet: true なら声がなくても通知しない
function speak(text, lang, quiet = false) {
  if (!canSpeak || !text) return;
  const voice = findVoice(lang);
  if (!voice && !quiet && speechSynthesis.getVoices().length) {
    showToast(`この端末には${{ en: '英語', ja: '日本語', zh: '中国語' }[lang]}の音声がありません`);
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = SPEECH_LANGS[lang];
  if (voice) u.voice = voice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

function stopSpeech() {
  if (canSpeak) speechSynthesis.cancel();
}

function speakBtn(text, lang) {
  if (!canSpeak || !text) return '';
  return `<button class="spk" data-lang="${esc(lang)}" data-text="${esc(text)}" title="発音を聞く" aria-label="発音を聞く"
    onclick="event.stopPropagation();speak(this.dataset.text,this.dataset.lang)">🔊</button>`;
}

const autoSpeakOn = () => localStorage.getItem('fc_autospeak') === '1';
function setAutoSpeak(on) {
  localStorage.setItem('fc_autospeak', on ? '1' : '0');
  if (on && studyQ[sIdx]) speak(studyQ[sIdx].word, studyQ[sIdx].lang);
}
