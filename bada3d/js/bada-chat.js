// Voice conversation with the walking friend (the child picks 🐻 포근이, 🐱 살랑이 or 🦉 호호 on the
// start card; friends.js), on top of the 3D walk with its little game (game-hud.js):
//   mic (voice.js detects one utterance) -> Worker /stt (Whisper) -> Worker /chat (Claude)
//   -> the friend's voice (speech-out.js: Worker /tts, else speechSynthesis), then listen again.
// Unreal (RBBadaBridge) walks the chosen friend along, scatters items to pick up, keeps the score
// and runs the poop game; its events arrive through the bridge and are shown in the HUD.
// On phones and tablets the scene gets touch controls (touch-controls.js).
// A child who would rather write opens ⌨️: typed lines go straight to /chat, and the microphone
// stays paused until 🎤 is tapped or ⌨️ is closed.
// The child may talk in Korean or English whatever the page language: /stt detects which, Claude
// answers in the child's language, and each spoken sentence gets a Korean or English voice.
// Each step is mirrored to Unreal through the bridge (Bada turns to the child, bobs while talking).

import { CONFIG } from './config.js';
import { createBridge } from './ue-bridge.js';
import { createMic } from './voice.js';
import { renderReport } from './report-view.js';
import { FRIENDS, FRIEND_IDS, ITEMS, GAME_LINES, COLLECT_KINDS } from './friends.js';
import { unlockAudio } from './audio.js';
import { createSpeechOut } from './speech-out.js';
import { createHud } from './game-hud.js';
import { createTouchControls, prefersTouch } from './touch-controls.js';
import { runIntro } from './intro.js';
import { createBreath } from './breathe.js';
import { createShelf } from './item-shelf.js';
import { playFilm, filmSrc } from './film.js';
import { loadProgress, saveProgress, forgetProgress, friendState, addClean, addMemory } from './progress.js';

// The page language can change while the page is open (the proposal site's 한/EN switch reaches
// this page in its iframe: setPageLang below), so texts are always picked at the moment they are shown.
const T = (ko, en) => (CONFIG.lang === 'ko' ? ko : en);

// The friend chosen on the start card (remembered for the next visit).
let friendId = (() => {
  try {
    const saved = localStorage.getItem('bada.friend');
    return FRIEND_IDS.includes(saved) ? saved : 'bear';
  } catch { return 'bear'; }
})();
const friend = () => FRIENDS[friendId];
// Saved on this device between visits (progress.js): the friend's level and hunt, memories, caregiver.
const progress = loadProgress();
let fstate = friendState(progress, friendId);
let profile = {}; // { age, gender } from the caregiver card (optional)
let saveTimer = 0;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveProgress(progress), 400);
}
const friendName = () => friend().name[CONFIG.lang];
const opening = () => {
  // A child who comes back (이어 하기) is greeted as an old friend; the friend's memory notes go to /chat.
  if (progress.visits > 1) {
    const hi = friendId === 'bear' ? T('허허, 또 와 줬구나! 정말 반갑다.', 'Ho ho, you came back! So good to see you.') : T('와, 또 와 줘서 정말 기뻐!', 'Yay, you came back! I am so happy.');
    return playMode === 'talk'
      ? `${hi} ${T('오늘은 어떤 하루였어?', 'How was your day today?')}`
      : `${hi} ${T('지난번에 모은 선물은 그대로 있어. 걸으면서 오늘 이야기 들려줄래?', 'The treats you found last time are still yours. Tell me about today as you walk?')}`;
  }
  return friend().opening[playMode === 'talk' ? 'talk' : 'walk'][CONFIG.lang];
};

// Same risk words as the 2D demo (game.js). Used only to show the caregiver notice on screen;
// Bada's spoken reply is handled by Claude's own safety instructions.
const SAFETY_KO = ['죽고', '죽을', '죽어버', '자살', '사라지고싶', '없어지고싶', '살기싫',
  '자해', '칼로', '맞았', '때려요', '아저씨가', '비밀이라고', '학대', '피가나'];
const SAFETY_EN = ['kill myself', 'want to die', 'wanna die', 'suicide', 'end my life',
  'want to disappear', 'not want to live', 'hurt myself', 'cut myself', 'self harm', 'self-harm',
  'hits me', 'hit me', 'beat me', 'abuse', 'touched me', 'not to tell anyone', 'keep it a secret'];

const el = {
  stage: document.getElementById('stage'),
  status: document.getElementById('stream-status'),
  log: document.getElementById('chat-log'),
  mic: document.getElementById('mic-btn'),
  voiceStatus: document.getElementById('voice-status'),
  voice: document.getElementById('voice-btn'),
  safety: document.getElementById('safety-notice'),
  start: document.getElementById('start-btn'),
  startOverlay: document.getElementById('start-overlay'),
  micPick: document.getElementById('mic-pick'),
  micSelect: document.getElementById('mic-select'),
  startForm: document.getElementById('start-form'),
  email: document.getElementById('report-email'),
  consent: document.getElementById('report-consent'),
  startError: document.getElementById('start-error'),
  finish: document.getElementById('finish-btn'),
  reportPanel: document.getElementById('report-panel'),
  reportStatus: document.getElementById('report-status'),
  reportBody: document.getElementById('report-body'),
  reportClose: document.getElementById('report-close'),
  reportAgain: document.getElementById('report-again'),
  typeBtn: document.getElementById('type-btn'),
  typeForm: document.getElementById('type-form'),
  typeInput: document.getElementById('type-input'),
  typeSend: document.getElementById('type-send'),
  hint: document.querySelector('.chat__hint'),
};

// Static page text: Korean in the HTML, English in data-en / data-en-* attributes. The Korean is
// kept in data-ko-* the first time, so the page can switch back.
function paintStatic() {
  const en = CONFIG.lang === 'en';
  document.title = en ? 'Walk Together' : '함께 걷기';
  document.documentElement.lang = CONFIG.lang;
  const swap = (sel, read, write, enKey, koKey) => document.querySelectorAll(sel).forEach((n) => {
    if (n.dataset[koKey] === undefined) n.dataset[koKey] = read(n);
    write(n, en ? n.dataset[enKey] : n.dataset[koKey]);
  });
  swap('[data-en]', (n) => n.innerHTML, (n, v) => { n.innerHTML = v; }, 'en', 'ko');
  swap('[data-en-aria-label]', (n) => n.getAttribute('aria-label') || '', (n, v) => n.setAttribute('aria-label', v), 'enAriaLabel', 'koAriaLabel');
  swap('[data-en-placeholder]', (n) => n.placeholder, (n, v) => { n.placeholder = v; }, 'enPlaceholder', 'koPlaceholder');
}
if (CONFIG.lang !== 'ko') paintStatic();

const history = []; // [{ role, content }] sent to the Worker
let voiceOn = true;
let typing = false; // ⌨️ is open
let bridge;
let mic = null;

// ---------- UI helpers ----------

function addBubble(role, text) {
  const div = document.createElement('div');
  div.className = `bubble bubble--${role}`;
  const who = document.createElement('span');
  who.className = 'bubble__who';
  who.textContent = role === 'user' ? T('나', 'Me') : role === 'system' ? '' : `${friend().emoji} ${friendName()}`;
  const body = document.createElement('p');
  body.textContent = text;
  div.append(who, body);
  el.log.append(div);
  el.log.scrollTop = el.log.scrollHeight;
  return body;
}

const STATUS_TEXT = () => ({
  'chat-only': T('대화 전용 모드', 'Chat-only mode'),
  connecting: T('3D 화면 연결 중…', 'Connecting to the 3D scene…'),
  connected: T('연결됨', 'Connected'),
  playing: '',
  'click-to-play': T('화면을 한 번 눌러 재생해 주세요', 'Tap the scene once to play'),
  disconnected: T('연결이 끊겼어요. 새로고침해 주세요', 'Disconnected. Please reload.'),
  failed: T('3D 화면에 연결하지 못했어요', 'Could not connect to the 3D scene'),
  // Eagle 3D Streaming (cloud)
  'cloud-starting': T('클라우드에서 3D 공원을 여는 중… (1~2분 걸릴 수 있어요)', 'Opening the 3D park in the cloud… (may take 1–2 minutes)'),
  // Eagle reports position 1 even when nobody else is walking (it is assigning a cloud GPU),
  // so only a later position means other people are ahead.
  queued: (n) => (n > 1
    ? T(`다른 분이 먼저 산책 중이에요. 대기 ${n}번째`, `Others are walking right now. You are #${n} in line`)
    : T('클라우드에서 3D 공원을 준비하는 중… (1~2분 걸릴 수 있어요)', 'Getting the 3D park ready in the cloud… (may take 1–2 minutes)')),
});
let lastStatus = null;
function setStatus(s, extra) {
  if (s === 'ended') {
    endWalk(extra);
    return;
  }
  lastStatus = [s, extra];
  const t = STATUS_TEXT()[s];
  el.status.textContent = typeof t === 'function' ? t(extra) : (t ?? s);
  el.status.hidden = !el.status.textContent;
  if (s === 'playing') streamPlaying = true;
  if (s === 'disconnected' || s === 'failed') stopGame();
}

// ---------- Ending a cloud walk ----------
// The cloud stream bills every open minute, so a walk ends after a quiet spell or when the
// player ends the session; the start card then offers a fresh walk (page reload).
const IDLE_END_MS = 5 * 60 * 1000;
// The friend tells the child they can fly this long after the hunt starts.
const FLY_TIP_MS = 45 * 1000;
let started = false;
let walkEnded = false;
let finished = false; // "산책 마치기": the conversation is over, never listen again
let lastActivity = Date.now();
const touch = () => { lastActivity = Date.now(); };

function endWalk(reason) {
  if (walkEnded) return;
  walkEnded = true;
  mic?.pause();
  stopSpeaking();
  stopGame();
  bridge?.stop?.();
  el.status.hidden = true;
  againPaint = () => {
    showAgainCard(T('산책을 잠시 쉬고 있어요', 'The walk is resting'), reason
      ? T(`3D 연결이 끝났어요 (${reason}). 다시 걸으려면 아래 버튼을 눌러 주세요.`, `The 3D session ended (${reason}). Press below to walk again.`)
      : T('한동안 조용해서 3D 산책을 멈췄어요. 모은 선물과 레벨은 그대로예요. 다시 걸으려면 아래 버튼을 눌러 주세요.',
        'It was quiet for a while, so the 3D walk paused. Your treats and level are saved. Press below to walk again.'));
    el.start.textContent = T('▶ 이어서 하기', '▶ Carry on');
  };
  againPaint();
  // The walk is over: the caregiver who gave an email still gets the report (no film: the child
  // has gone quiet or the connection ended).
  if (reportEmail && reportState === 'idle' && childTurns() >= 1) {
    finished = true;
    el.finish.hidden = true;
    el.reportPanel.hidden = false;
    makeReport();
  }
}

if (CONFIG.stream === 'e3ds') {
  setInterval(() => {
    const idle = state === 'listening' || state === 'paused' || state === 'nomic';
    if (started && !walkEnded && idle && Date.now() - lastActivity > IDLE_END_MS) endWalk();
  }, 15000);
}

// The child may speak either language, so check both word lists.
function isRisk(text) {
  const flat = text.replace(/\s/g, '');
  const lower = text.toLowerCase();
  return SAFETY_KO.some((w) => flat.includes(w)) || SAFETY_EN.some((w) => lower.includes(w));
}

// ---------- Balloon breathing (breathe.js) ----------
// Claude starts a reply with [[breathe]] when the child is upset, angry, swearing or saying hurtful
// things about themselves or others (prompt.ts). The marker is stripped from what is shown and
// spoken; once the reply has been said, the balloon breathing overlay opens and listens to the
// child's real breath. A short list of rough words is a backup in case Claude does not ask.
const BREATHE_MARK = /\[\[\s*breathe\s*\]\]/i;
const BREATHE_GAP_MS = 3 * 60 * 1000;
const ROUGH_KO = ['씨발', '시발', 'ㅅㅂ', '씨바', '개새', '병신', 'ㅂㅅ', '존나', '좆', '닥쳐', '꺼져', '미친놈', '미친년',
  '죽여버', '패버', '때려주고싶', '다싫어', '짜증나죽', '열받아', '빡쳐', '빡친', '나같은건', '나는바보', '내가싫어'];
const ROUGH_EN = ['fuck', 'shit', 'bitch', 'shut up', 'i hate everyone', 'i hate myself', 'i hate you', 'stupid idiot'];
let pendingBreathe = false;
let breathing = false;
let lastBreatheAt = 0;

function visibleReply(raw, final) {
  let t = raw.replace(/\[\[\s*breathe\s*\]\]\s*/gi, '');
  if (!final) t = t.replace(/\[\[?[a-z\s]*\]?$/i, ''); // a marker still arriving
  return t.replace(/^\s+/, '');
}

function isRough(text) {
  const flat = text.replace(/\s/g, '');
  const lower = text.toLowerCase();
  return ROUGH_KO.some((w) => flat.includes(w)) || ROUGH_EN.some((w) => lower.includes(w));
}

// ---------- Conversation state (shown on the mic button) ----------

const VOICE_TEXT = {
  off: ['', ''],
  starting: ['마이크를 켜는 중…', 'Turning on the microphone…'],
  listening: ['듣고 있어요. 편하게 말해 보세요', "I'm listening — go ahead and talk"],
  hearing: ['듣는 중… 말을 마치면 {name}(이)가 대답해요', 'Listening… {name} answers when you finish'],
  transcribing: ['무슨 말인지 알아듣는 중…', 'Catching your words…'],
  thinking: ['{name}(이)가 생각하고 있어요…', '{name} is thinking…'],
  speaking: ['{name}(이)가 말하고 있어요 · 🎤 를 누르면 바로 말할 수 있어요', '{name} is talking · tap 🎤 to talk right away'],
  paused: ['잠시 쉬는 중 · 🎤 를 누르면 다시 들어요', 'Paused · tap 🎤 to listen again'],
  missed: ['잘 못 들었어요. 한 번 더 말해 줄래요?', "I didn't catch that. Could you say it again?"],
  nomic: ['마이크를 쓸 수 없어요. 허용한 뒤 🎤 를 누르거나 ⌨️ 로 써 주세요', 'No microphone. Allow it and tap 🎤, or write with ⌨️'],
  error: ['연결이 잠깐 끊겼어요. 🎤 를 눌러 다시 말해 주세요', 'Connection hiccup. Tap 🎤 and say it again'],
  typing: ['글로 써서 보내 보세요 · 🎤 를 누르면 말로도 할 수 있어요', 'Write to {name} · tap 🎤 to talk instead'],
  breathing: ['풍선을 부는 중이에요 · 마이크에 후우 불어 보세요', 'Blowing the balloon · blow into the microphone'],
  film: ['', ''],
};
let state = 'off';

// '{name}(이)가' -> '포근이가' / '호호가': Korean picks 이가 or 가 by the last syllable.
function withName(text) {
  const name = friendName();
  const last = name.charCodeAt(name.length - 1);
  const batchim = last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 !== 0;
  return text.replaceAll('{name}(이)가', name + (batchim ? '이가' : '가')).replaceAll('{name}', name);
}

function setState(s, textKey = s) {
  state = s;
  el.mic.dataset.state = s;
  el.mic.setAttribute('aria-pressed', String(s === 'listening' || s === 'hearing'));
  const t = VOICE_TEXT[textKey] || VOICE_TEXT.off;
  el.voiceStatus.textContent = withName(T(t[0], t[1]));
}

let levelFrame = 0;
function setLevel(level) {
  if (levelFrame) return;
  levelFrame = requestAnimationFrame(() => {
    levelFrame = 0;
    el.mic.style.setProperty('--level', level.toFixed(3));
  });
}

// ---------- Speech out ----------

let replyStreaming = false;
// A new line can be sent only once the friend's reply has fully arrived (the history must alternate).
function setReplyStreaming(on) {
  replyStreaming = on;
  if (el.typeSend) el.typeSend.disabled = on;
}
let replyId = 0;
let silencedReply = -1; // the child talked over this reply: show the rest, don't speak it

const speech = createSpeechOut({
  worker: CONFIG.worker,
  pageLang: CONFIG.lang,
  onStart(sentence) {
    touch();
    showCaption(sentence);
    document.querySelector('.app')?.classList.add('is-speaking');
    bridge?.send({ bada: 'speak_start', text: sentence });
    if (['off', 'starting', 'transcribing', 'thinking'].includes(state)) setState('speaking');
  },
  onIdle() {
    bridge?.send({ bada: 'speak_end' });
    hideCaption(1500);
    document.querySelector('.app')?.classList.remove('is-speaking');
    afterBadaTurn();
  },
});

// In the big screen the chat is folded away, so what the friend says shows as a caption over the
// scene (the sentence being spoken).
const captionEl = document.getElementById('stage-caption');
let captionTimer = 0;
function showCaption(text) {
  if (!captionEl) return;
  clearTimeout(captionTimer);
  captionEl.textContent = text;
  captionEl.hidden = false;
}
function hideCaption(afterMs = 0) {
  if (!captionEl) return;
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => { captionEl.hidden = true; }, afterMs);
}

// Which voice reads a sentence: Korean if it has Hangul, English if it has Latin letters.
function languageOf(text) {
  if (/[ㄱ-ㆎ가-힣]/.test(text)) return 'ko';
  if (/[a-z]/i.test(text)) return 'en';
  return CONFIG.lang;
}

function speak(sentence, forReply = replyId) {
  if (!voiceOn || !sentence.trim() || forReply === silencedReply) return;
  speech.speak(sentence, { lang: languageOf(sentence), reply: forReply, friend: friendId });
}

function stopSpeaking() {
  if (speech.busy) bridge?.send({ bada: 'speak_end' });
  speech.stop();
  hideCaption();
}

// Once Bada has finished (reply fully streamed and spoken), it is the child's turn again.
function afterBadaTurn() {
  if (finished || replyStreaming || speech.busy || breathing) return;
  if (pendingBreathe) {
    // Claude asked for balloon breathing ([[breathe]]): it starts once the reply has been said.
    pendingBreathe = false;
    runBreath('calm');
    return;
  }
  if (typing) {
    // The child is writing: the microphone opens only when 🎤 is tapped.
    if (!mic?.active) setState('paused', 'typing');
    return;
  }
  if (!mic) {
    setState('nomic');
    return;
  }
  if (state === 'paused' || mic.active) return;
  setTimeout(() => {
    if (!replyStreaming && !speech.busy && state !== 'paused' && !mic.active) listen();
  }, 350); // a short breath so the tail of Bada's voice is not recorded
}

// Split streamed text into sentences so speech can start before the reply is finished.
// Very short pieces ("응!", "좋아~", "Okay!") are read together with the sentence after them: each
// piece is a voice of its own, and a string of tiny ones sounded choppy.
const MIN_SPOKEN = 12; // letters, not counting spaces
function takeSentences(buffer, flush) {
  const out = [];
  const re = /[^.!?。…~\n]+[.!?。…~\n]+["'”’)]*\s*/g;
  let m;
  let last = 0;
  while ((m = re.exec(buffer))) {
    const piece = buffer.slice(last, re.lastIndex).trim();
    if (piece.replace(/\s/g, '').length < MIN_SPOKEN) continue; // wait for the next sentence
    out.push(piece);
    last = re.lastIndex;
  }
  let rest = buffer.slice(last);
  if (flush && rest.trim()) {
    out.push(rest.trim());
    rest = '';
  }
  return { sentences: out.filter(Boolean), rest };
}

// ---------- Speech in ----------

function listen() {
  if (finished || breathing) return;
  if (!mic) {
    setState('nomic');
    return;
  }
  if (replyStreaming) silencedReply = replyId; // talking over Bada: she stops and listens
  stopSpeaking();
  mic.listen();
}

async function onUtterance(wav) {
  setState('transcribing');
  bridge?.send({ bada: 'listen_end' });
  let text = '';
  try {
    // Korean or English, detected per utterance; the page language decides when unsure.
    const res = await fetch(`${CONFIG.worker}/stt?lang=auto&hint=${CONFIG.lang}`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wav,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    text = ((await res.json()).text || '').trim();
  } catch (err) {
    console.error('Speech-to-text failed', err);
    setState('paused', 'error');
    return;
  }
  if (!text) {
    mic.listen();
    setState('listening', 'missed');
    return;
  }
  converse(text);
}

// ---------- Talking to the Worker ----------

async function converse(text, { typed = false } = {}) {
  addBubble('user', text);
  history.push({ role: 'user', content: text });

  const risk = isRisk(text);
  if (risk) {
    el.safety.hidden = false;
    bridge?.send({ bada: 'safety' });
  }
  // Rough words: Claude is told so (it usually offers balloon breathing itself); if it does not,
  // the page starts it anyway after the reply (at most every few minutes; never over safety).
  const rough = !risk && isRough(text) && Date.now() - lastBreatheAt > BREATHE_GAP_MS;
  const notes = gameNotes();
  if (rough) notes.push('아이가 화가 나서 거친 말을 했어. 혼내지 말고 마음을 알아준 뒤, 같이 풍선 숨쉬기를 하자고 해 줘.');

  setState('thinking');
  setReplyStreaming(true);
  const id = ++replyId;
  const body = addBubble('assistant', '…');
  let reply = '';
  let raw = '';
  let used = 0; // characters of the shown reply already handed to speech
  let pending = '';

  try {
    const res = await fetch(`${CONFIG.worker}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history, character: friendId, mode: playMode, notes, profile, memory: progress.memory, level: fstate.level, visits: progress.visits }),
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      raw += decoder.decode(value, { stream: true });
      // [[breathe]] (Claude's cue to start balloon breathing) is never shown or spoken.
      reply = visibleReply(raw, false);
      pending += reply.slice(used);
      used = reply.length;
      body.textContent = reply || '…';
      el.log.scrollTop = el.log.scrollHeight;
      const { sentences, rest } = takeSentences(pending, false);
      sentences.forEach((s) => speak(s, id));
      pending = rest;
    }
    reply = visibleReply(raw, true);
    pending += reply.slice(used);
    body.textContent = reply || '…';
    takeSentences(pending, true).sentences.forEach((s) => speak(s, id));
    if ((BREATHE_MARK.test(raw) || rough) && !risk && !finished) pendingBreathe = true;
  } catch (err) {
    console.error(err);
    reply = T('미안, 지금은 연결이 잘 안 돼. 잠시 후에 다시 말해 줄래?',
      'Sorry, I cannot hear you well right now. Could you try again in a moment?');
    body.textContent = reply;
    history.pop(); // the child can simply say it again
    if (typed && !el.typeInput.value) el.typeInput.value = text; // or send the same words again
    setReplyStreaming(false);
    speak(reply, id);
    afterBadaTurn(); // no-op while the apology is being spoken; continues when it ends
    return;
  }

  history.push({ role: 'assistant', content: reply.trim() || '…' });
  setReplyStreaming(false);
  afterBadaTurn(); // continues now if nothing is being spoken, otherwise when speech ends
}

// ---------- Microphone ----------
// Chrome remembers a ranking of microphones per profile and may pick a virtual input with nothing
// behind it (Oculus/Meta headset audio, NDI webcam audio, ...): the page then hears pure digital
// silence and "듣고 있어요" never changes. voice.js reports such a device, and it is swapped for the
// next one here (likely-physical microphones first). The picker under the mic button shows which
// microphone is in use and lets the visitor choose another.

const LIKELY_VIRTUAL = /virtual|oculus|meta quest|ndi|stereo mix|cable|vb-audio|voicemeeter|steam streaming|obs/i;
const silentMics = new Set(); // labels (or ids) of devices that delivered nothing
let switchingMic = false;

const micKey = (d) => d.label || d.deviceId;

// Real devices only: 'default' / 'communications' are aliases listed again under their own id.
async function inputDevices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'audioinput' && d.deviceId &&
    d.deviceId !== 'default' && d.deviceId !== 'communications');
}

// opts.previousId: the microphone in use before the visitor picked this one (to go back to it).
async function openMic(deviceId, opts = {}) {
  const m = await createMic({
    deviceId,
    onState: (s) => {
      if (m && m !== mic) return; // a microphone that is being replaced
      setState(s);
      if (s === 'hearing') {
        touch();
        stopSpeaking();
        bridge?.send({ bada: 'listen_start' });
      }
    },
    onLevel: setLevel,
    onUtterance,
    onSilentInput: () => onSilentMic(m, opts),
  });
  return m;
}

// Swap in another microphone, keeping whatever the conversation was doing.
async function replaceMic(deviceId, opts) {
  const old = mic;
  const wasListening = !!old?.active;
  const next = await openMic(deviceId, opts); // throws if the device cannot be opened
  old?.pause();
  mic = next;
  old?.close();
  if (wasListening) mic.listen();
  renderMicPicker();
}

// A silent microphone is never worth keeping, however it was chosen (by the browser, or by a
// picker change, even an accidental one): go back to the one used before, else try the others.
async function onSilentMic(dead, { previousId } = {}) {
  if (dead !== mic || switchingMic) return;
  silentMics.add(micKey(dead));
  renderMicPicker();
  switchingMic = true;
  try {
    const candidates = (await inputDevices())
      .filter((d) => d.deviceId !== dead.deviceId && !silentMics.has(micKey(d)) &&
        !(d.label && dead.label.endsWith(d.label))) // "Default - X" is X itself
      .sort((a, b) => (b.deviceId === previousId) - (a.deviceId === previousId) ||
        LIKELY_VIRTUAL.test(a.label) - LIKELY_VIRTUAL.test(b.label));
    for (const d of candidates) {
      try {
        await replaceMic(d.deviceId);
        console.info('[mic] silent input', dead.label, '-> switched to', d.label);
        addBubble('system', d.deviceId === previousId
          ? T('🎤 고른 마이크에서는 소리가 들어오지 않아서 원래 마이크로 돌아왔어요.',
            '🎤 No sound came from that microphone, so I went back to the previous one.')
          : T(`🎤 소리가 들어오지 않는 마이크라서 "${d.label || '다른 마이크'}"(으)로 바꿨어요.`,
            `🎤 That microphone was silent, so I switched to "${d.label || 'another microphone'}".`));
        return; // if this one is silent too, its own check moves on to the next
      } catch (err) {
        console.warn('[mic] could not open', d.label, err);
        silentMics.add(micKey(d));
      }
    }
    addBubble('system', T(
      '마이크에서 소리가 들어오지 않아요. 마이크가 연결돼 있는지 확인하고, 아래 "마이크"에서 골라 주세요.',
      'No sound is coming from the microphone. Check that one is connected and pick it under "Mic" below.'));
  } finally {
    switchingMic = false;
  }
}

async function renderMicPicker() {
  if (!el.micPick || !el.micSelect) return; // an older cached index.html without the picker
  if (!mic) { el.micPick.hidden = true; return; }
  let devices = [];
  try { devices = await inputDevices(); } catch { /* ignore */ }
  if (!devices.length) { el.micPick.hidden = true; return; }
  el.micSelect.replaceChildren(...devices.map((d) => {
    const silent = silentMics.has(micKey(d)) ? T(' (소리 없음)', ' (silent)') : '';
    const o = new Option((d.label || T('마이크', 'Microphone')) + silent, d.deviceId);
    o.selected = d.deviceId === mic.deviceId || (!!d.label && mic.label.endsWith(d.label));
    return o;
  }));
  el.micPick.hidden = false;
}

async function startMic() {
  setState('starting');
  try {
    mic = await openMic();
  } catch (err) {
    console.error('Microphone unavailable', err);
    mic = null;
    // Permission refused: nothing else will work. Otherwise (device busy or gone) try the others.
    if (err?.name !== 'NotAllowedError' && err?.name !== 'SecurityError') {
      for (const d of await inputDevices().catch(() => [])) {
        try { mic = await openMic(d.deviceId); break; } catch { silentMics.add(micKey(d)); }
      }
    }
    if (!mic) {
      setState('nomic');
      return false;
    }
  }
  renderMicPicker();
  return true;
}

// The device in use, resolved to its own id (a microphone the browser picked reports 'default').
async function currentDeviceId() {
  if (!mic) return undefined;
  if (mic.deviceId && mic.deviceId !== 'default' && mic.deviceId !== 'communications') return mic.deviceId;
  const devices = await inputDevices().catch(() => []);
  return devices.find((d) => d.label && mic.label.endsWith(d.label))?.deviceId;
}

el.micSelect?.addEventListener('change', async () => {
  const id = el.micSelect.value;
  returnFocusToScene(el.micSelect); // keys go back to walking, not to the picker
  try {
    await replaceMic(id, { previousId: await currentDeviceId() });
  } catch (err) {
    console.error('Could not open the chosen microphone', err);
    addBubble('system', T('그 마이크를 열 수 없어요. 다른 것을 골라 주세요.', 'Could not open that microphone. Please pick another one.'));
    renderMicPicker();
  }
});
navigator.mediaDevices?.addEventListener?.('devicechange', () => renderMicPicker());

// ---------- Wiring ----------

// The mic button: talk over Bada, pause / resume listening, or retry the microphone.
el.mic.addEventListener('click', async () => {
  if (finished) return;
  if (state === 'nomic' || !mic) {
    if (await startMic()) listen();
    return;
  }
  if (state === 'speaking') { listen(); return; }
  if (state === 'listening' || state === 'hearing') {
    mic.pause();
    bridge?.send({ bada: 'listen_end' });
    setState('paused');
    return;
  }
  if (state === 'paused') listen();
});

el.voice.addEventListener('click', () => {
  voiceOn = !voiceOn;
  if (!voiceOn && speech.busy) {
    stopSpeaking();
    afterBadaTurn();
  }
  el.voice.textContent = voiceOn ? T('🔊 목소리 켬', '🔊 Voice on') : T('🔈 목소리 끔', '🔈 Voice off');
  el.voice.setAttribute('aria-pressed', String(voiceOn));
});

// ---------- Typing (⌨️) ----------
// For a child who cannot or would rather not talk (a quiet room, no microphone, shyness).
// While it is open the microphone does not reopen on its own after Bada answers, so it does not
// pick up the room while the child writes; 🎤 still listens once when tapped.

function setTyping(on) {
  typing = on;
  el.typeForm.hidden = !on;
  el.typeBtn.setAttribute('aria-pressed', String(on));
  if (on) {
    if (mic?.active) {
      mic.pause();
      bridge?.send({ bada: 'listen_end' });
    }
    if (!['transcribing', 'thinking', 'speaking'].includes(state)) setState('paused', 'typing');
    el.typeInput.focus();
    return;
  }
  returnFocusToScene(el.typeBtn); // back to walking
  if (!started || finished || walkEnded) return;
  if (!mic) setState('nomic');
  else if (!replyStreaming && !speech.busy && !mic.active) listen(); // back to talking
}

function sendTyped() {
  const text = el.typeInput.value.trim();
  if (!text || !started || finished || walkEnded || replyStreaming) return;
  el.typeInput.value = '';
  touch();
  if (mic?.active) {
    mic.pause();
    bridge?.send({ bada: 'listen_end' });
  }
  stopSpeaking(); // writing over Bada works like talking over her
  converse(text, { typed: true });
}

if (el.typeBtn && el.typeForm && el.typeInput) {
  el.typeBtn.addEventListener('click', () => setTyping(!typing));

  // Enter sends. With a Korean IME the Enter that commits the last syllable arrives while still
  // composing; sending then would clear the box before that syllable lands (it would reappear
  // alone). So wait for the composition to end, and take the value only after that.
  let sendAfterComposition = false;
  el.typeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      returnFocusToScene(el.typeInput); // walk again without closing the box
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault(); // no implicit form submit: the cases are handled here
    // Only isComposing: some mobile keyboards report keyCode 229 for every key, even with no
    // composition (no compositionend would follow), and Safari ends the composition before this.
    if (e.isComposing) {
      sendAfterComposition = true;
      return;
    }
    sendTyped();
  });
  el.typeInput.addEventListener('compositionend', () => {
    if (!sendAfterComposition) return;
    sendAfterComposition = false;
    setTimeout(sendTyped, 0); // an Enter right after may already have sent it: then the box is empty
  });
  el.typeInput.addEventListener('input', touch); // writing is activity (the cloud idle timer)
  el.typeForm.addEventListener('submit', (e) => {
    e.preventDefault(); // the Send button
    sendTyped();
    el.typeInput.focus();
  });
  // Keys typed here are text, not walking: Pixel Streaming reads keys on `document`, and the
  // window handler below would hand focus back to the scene.
  ['keydown', 'keyup', 'keypress'].forEach((type) => el.typeForm.addEventListener(type, (e) => e.stopPropagation()));
}

// Keys belong to the walk. A click leaves focus on the chat control that was clicked, and the
// browser would then let walking keys operate it: arrows or a letter pick another microphone in
// the picker (W jumps to "Webcam …", a silent virtual input), Space presses the focused button
// (pausing the microphone). So while a chat control has focus, a walking key or a letter is
// swallowed and focus goes back to the 3D scene; the character still moves, because Pixel
// Streaming has already read the key on `document` before this window listener runs.
// Walking keys must not scroll the outer page either (the proposal site embeds this page).
const WALK_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D']);
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageUp', 'PageDown', 'Home', 'End']);

function returnFocusToScene(control) {
  control?.blur();
  bridge?.focus?.(); // the cloud player is an iframe and only gets keys while focused
}

// ---------- Page language (the proposal site's 한/EN switch) ----------
// The site tells this page (in its iframe) with an 'rb-lang' event. Before the walk starts the page
// simply reloads in the other language (nothing is lost: the cloud stream opens only on start);
// during a walk everything switches in place, so the stream and the conversation carry on.
// The friend answers in whatever language the child speaks either way.
let againPaint = null; // repaints the "다시 하기" card in the current language

function setPageLang(lang) {
  lang = lang === 'en' ? 'en' : 'ko';
  if (lang === CONFIG.lang) return;
  if (!started) {
    const u = new URL(location.href);
    if (lang === 'en') u.searchParams.set('lang', 'en');
    else u.searchParams.delete('lang');
    location.replace(u.href);
    return;
  }
  CONFIG.lang = lang;
  paintStatic();
  renderFriendPicker();
  hud.setLang?.(lang);
  hud.setFriend(friendWithLevel());
  applyMode();
  if (state !== 'off') setState(state);
  if (lastStatus) setStatus(...lastStatus);
  // Texts that changed after load (the static pass would put the first version back).
  el.voice.textContent = voiceOn ? T('🔊 목소리 켬', '🔊 Voice on') : T('🔈 목소리 끔', '🔈 Voice off');
  if (!finished) el.finish.textContent = T('⏸ 잠시 쉬기', '⏸ Take a break');
  setBig(appEl.classList.contains('is-big'));
  againPaint?.();
}
addEventListener('rb-lang', (e) => setPageLang(e.detail));

// ---------- Big screen (⛶ on the scene) ----------
// Phones show little of the scene next to the chat. The big screen folds the chat down to the
// microphone (the friend's words become captions) and asks for real full screen where the browser
// has it (Android, desktop; inside the site's iframe too, which allows it), turning a phone sideways
// if it can. iPhone Safari has no full screen for pages, so there it is the big layout alone.
// ?big=1 opens in it (the site's "전체 화면" button uses that on iPhone); the site can also switch
// it from outside with an 'rb-big' event on this window.
const appEl = document.querySelector('.app');
const bigBtn = document.getElementById('big-btn');
let bigByFullscreen = false;
const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const canFullscreen = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);

function setBig(on) {
  appEl.classList.toggle('is-big', on);
  bigBtn?.setAttribute('aria-pressed', String(on));
  if (bigBtn) bigBtn.textContent = on ? '↙' : '⛶';
  bigBtn?.setAttribute('aria-label', on ? T('작게 보기', 'Smaller screen') : T('크게 보기', 'Big screen'));
}

async function toggleBig() {
  const on = !appEl.classList.contains('is-big');
  setBig(on);
  if (on && canFullscreen() && !fullscreenElement()) {
    try {
      const root = document.documentElement;
      await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen());
      bigByFullscreen = true;
      // A walk is easier to see sideways; only some phones allow turning the screen (and only in
      // full screen), so a refusal is fine.
      if (matchMedia('(orientation: portrait)').matches) await screen.orientation?.lock?.('landscape').catch(() => {});
    } catch { /* the big layout still applies */ }
  } else if (!on && fullscreenElement()) {
    bigByFullscreen = false;
    try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* ignore */ }
  }
}

bigBtn?.addEventListener('click', () => {
  toggleBig();
  returnFocusToScene(bigBtn); // Space or arrows must walk, not press this button again
});
['fullscreenchange', 'webkitfullscreenchange'].forEach((type) => document.addEventListener(type, () => {
  // Leaving full screen (back gesture, Esc) also leaves the big screen it was opened with.
  if (!fullscreenElement() && bigByFullscreen) {
    bigByFullscreen = false;
    setBig(false);
  }
}));
addEventListener('rb-big', (e) => setBig(!!e.detail));
if (new URLSearchParams(location.search).get('big') === '1') setBig(true);

window.addEventListener('keydown', (e) => {
  const control = e.target.closest?.('.chat select, .chat button');
  if (control && !e.altKey && !e.ctrlKey && !e.metaKey &&
      (WALK_KEYS.has(e.key) || (control.tagName === 'SELECT' && e.key.length === 1))) {
    e.preventDefault();
    returnFocusToScene(control);
    return;
  }
  if (SCROLL_KEYS.has(e.key) && !e.target.closest?.('input, textarea, select, button')) e.preventDefault();
});

// ---------- The friend and the walk game ----------
// After the caregiver card the child picks a friend (portrait cards) and how to play: 함께 걷기 or
// 대화 하기. When the walk starts, the page says hello to Unreal (repeating until it answers, since a
// cloud build may still be loading); a build that knows the game answers "ready" with its
// abilities ("touch,game,collect,…") and then reports the treasure hunt: treats found (10 of each
// kind hidden in the park), brooms earned, poops, the friend's energy, balloons to blow, and finally
// the meeting with the friend. Older builds never answer that way, and then the page simply has no
// HUD or touch controls.

const SESSION = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const hud = createHud({ stage: el.stage, lang: CONFIG.lang });
const shelf = createShelf({ stage: el.stage, kinds: COLLECT_KINDS, lang: () => CONFIG.lang });
const breath = createBreath({
  stage: el.stage,
  lang: () => CONFIG.lang,
  send: (msg) => bridge?.send(msg),
  deviceId: () => currentDeviceId(),
});
const touchPad = createTouchControls({
  stage: el.stage,
  lang: CONFIG.lang,
  send: (msg) => bridge?.send(msg),
  onUse: touch, // walking counts as activity for the cloud idle timer
});
let ueReady = false;
let ueCaps = [];
let helloTimer = 0;
let streamPlaying = false;
const game = {
  score: 0, found: 0, lastItem: '', events: [],
  have: {}, total: 10, tools: 0, balloons: 0, energy: 100, stale: 0, allFound: false, met: false,
};
// How the child plays (picked on the choice screen after the caregiver card):
//   'walk' = 함께 걷기: find the treats hidden in the park (10 of each), clean up poops, then meet
//            the friend, who waits at the end of the walk (it no longer follows the child)
//   'talk' = 대화 하기: the friend stands facing the child; no game, a bigger chat and captions
let playMode = 'walk';

const friendImg = (id) => `media/friend-${id}.jpg`;

function renderFriendPicker() {
  const box = document.getElementById('friend-pick');
  if (!box) return;
  box.replaceChildren(...FRIEND_IDS.map((id) => {
    const f = FRIENDS[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'friend';
    b.style.setProperty('--friend', f.color);
    b.setAttribute('aria-pressed', String(id === friendId));
    b.innerHTML = `<img class="friend__img" src="${friendImg(id)}" alt="" width="240" height="300">` +
      `<span class="friend__name">${f.emoji} ${f.name[CONFIG.lang]}</span>` +
      (progress.friends[id]?.level > 1 || progress.friends[id]?.cleaned ? `<span class="friend__level">Lv.${progress.friends[id].level}</span>` : '') +
      `<span class="friend__about">${f.about[CONFIG.lang]}</span>`;
    b.addEventListener('click', () => {
      friendId = id;
      try { localStorage.setItem('bada.friend', id); } catch { /* private mode */ }
      renderFriendPicker();
      applyFriend();
    });
    return b;
  }));
}

// The chosen friend everywhere on the page (HUD, status texts; Unreal on the next hello).
const friendWithLevel = () => ({ ...friend(), name: { ko: `${friend().name.ko} Lv.${fstate.level}`, en: `${friend().name.en} Lv.${fstate.level}` } });
function applyFriend() {
  fstate = friendState(progress, friendId);
  hud.setFriend(friendWithLevel());
  document.documentElement.style.setProperty('--friend', friend().color);
  const portrait = document.getElementById('talk-portrait');
  if (portrait) portrait.src = friendImg(friendId);
  if (ueReady) bridge?.send({ bada: 'character', value: friendId });
  if (state !== 'off') setState(state);
}

// 함께 걷기 / 대화 하기 (the page layout follows: .app.is-talk has a bigger chat and captions).
function applyMode() {
  appEl.classList.toggle('is-talk', playMode === 'talk');
  appEl.classList.toggle('is-walk', playMode === 'walk');
  appEl.classList.toggle('no-stream', CONFIG.stream === 'none' || !bridge);
  // Eagle's player has its own ⚙ button in the scene's bottom-right corner: ours keep clear of it.
  appEl.classList.toggle('is-e3ds', CONFIG.stream === 'e3ds');
  if (el.hint) {
    el.hint.textContent = playMode === 'talk'
      ? T('말을 마치면 친구가 대답해요 · 영어로 말해도 돼요', 'Just talk — your friend answers when you pause · Korean works too')
      : T('방향키로 걸으며 공원에 숨은 선물을 모아요 · 말을 마치면 친구가 대답해요',
        'Walk with the arrow keys and find the hidden treats · your friend answers when you pause');
  }
  if (ueReady) bridge?.send({ bada: 'mode', value: playMode });
}

function startGame() {
  if (helloTimer || ueReady) return;
  let tries = 0;
  const hello = () => {
    if (ueReady || walkEnded || ++tries > 160) { // a cloud start can take a couple of minutes
      clearInterval(helloTimer);
      helloTimer = 0;
      return;
    }
    // The cloud player drops messages until the build listens; the studio stream until it plays.
    if (streamPlaying || CONFIG.stream === 'e3ds') bridge?.send({ bada: 'hello', session: SESSION, character: friendId, mode: playMode, progress: savedHunt() });
  };
  hello();
  helloTimer = setInterval(hello, 1500);
}

// The hunt so far for this friend (progress.js), so Unreal places only the treats still hidden.
function savedHunt() {
  return { have: fstate.have, tools: fstate.tools, balloons: fstate.balloons, score: fstate.score, energy: fstate.energy };
}

function stopGame() {
  clearInterval(helloTimer);
  helloTimer = 0;
  touchPad.disable();
  hud.hide();
  shelf.hide();
  breath.cancel();
}

// The treasure hunt in words, for the friend's replies (Worker /chat `notes`).
const itemName = (k) => ITEMS[k]?.[CONFIG.lang] || k;
function gameNotes() {
  if (!ueReady || playMode !== 'walk') return [];
  const notes = [];
  if (ueCaps.includes('collect')) {
    const parts = COLLECT_KINDS.map((k) => `${ITEMS[k].ko} ${game.have[k] || 0}/${game.total}`);
    notes.push(`모은 선물: ${parts.join(', ')}. 빗자루 ${game.tools}개, 불어서 날려 보낸 풍선 ${game.balloons}개, 점수 ${game.score}점, 네 기운 ${game.energy}/100.`);
    if (game.stale) notes.push(`공원에 오래 치우지 않은 똥이 ${game.stale}개 있어서 네 기운이 빠지고 있어.`);
    if (game.met) notes.push('아이가 선물을 다 모아서 드디어 너를 만났어.');
    else if (game.allFound) notes.push('아이가 선물을 전부 모았어! 이제 너를 만나러 오는 중이야.');
  } else if (game.found) {
    notes.push(`아이가 지금까지 아이템 ${game.found}개를 주워서 점수가 ${game.score}점이야. 방금 주운 건 ${game.lastItem}.`);
  }
  return notes.concat(game.events.slice(-4));
}
function noteEvent(text) {
  game.events.push(text);
  if (game.events.length > 8) game.events.shift();
}

// The friend says something about the game: always in the bubble over the scene and the chat log;
// aloud only when that does not cut into the conversation (nobody is talking or thinking).
function announce(line, vars = {}) {
  let text = line[CONFIG.lang];
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, v);
  hud.say(`${friend().emoji} ${text}`);
  addBubble('game', text);
  if (!voiceOn || finished || walkEnded || replyStreaming || speech.busy || breathing) return;
  if (state !== 'listening') return; // talking, thinking, typing or paused: just the bubble
  mic?.pause();
  bridge?.send({ bada: 'listen_end' });
  setState('speaking');
  speak(text, -2); // when it ends, afterBadaTurn() listens again
}

// The breathing overlay takes the microphone: the conversation pauses (nothing is sent to speech
// recognition) and resumes when the balloon is done or closed.
async function runBreath(kind, opts = {}) {
  if (breathing || finished || walkEnded) return 'cancel';
  breathing = true;
  lastBreatheAt = Date.now();
  if (mic?.active) {
    mic.pause();
    bridge?.send({ bada: 'listen_end' });
  }
  if (!speech.busy) setState('paused', 'breathing');
  touch();
  let result = 'cancel';
  try {
    result = kind === 'balloon'
      ? await breath.balloon({ id: opts.id, color: friend().color })
      : await breath.calm({ color: friend().color });
  } finally {
    breathing = false;
    touch();
  }
  if (kind === 'calm') {
    if (result === 'done') {
      noteEvent('아이와 같이 풍선 숨쉬기를 세 번 다 했어. 그리고 네가 "지금 마음은 좀 어때?" 하고 물었어.');
      const line = { ko: '정말 잘했어. 숨을 쉬고 나니까 지금 마음은 좀 어때?', en: 'You did so well. How does your heart feel now?' };
      addBubble('assistant', line[CONFIG.lang]);
      if (voiceOn && !finished) {
        setState('speaking');
        speak(line[CONFIG.lang], -4); // listening resumes when it has been said
        return result;
      }
    } else {
      noteEvent('풍선 숨쉬기를 하다가 아이가 그만하고 싶어 했어. 괜찮다고 해 줘.');
    }
  }
  afterBadaTurn();
  if (!speech.busy && !replyStreaming && mic && !mic.active && !typing && !finished) listen();
  return result;
}

// Unreal's responses. The cloud player may deliver the same response twice, so an identical
// message within a second is ignored (every real game event carries a new score or value).
let lastRaw = '';
let lastRawAt = 0;
let needToolAt = 0;
function onUnrealMessage(raw) {
  let msg = raw;
  if (typeof msg === 'string') {
    try { msg = JSON.parse(msg); } catch { return; }
  }
  if (!msg || typeof msg !== 'object' || typeof msg.bada !== 'string') return;
  const key = JSON.stringify(msg);
  if (key === lastRaw && Date.now() - lastRawAt < 1000) return;
  lastRaw = key;
  lastRawAt = Date.now();
  console.debug('[from UE]', key);

  switch (msg.bada) {
    case 'ready': {
      const caps = String(msg.value || '').split(',');
      if (!caps.includes('game') || ueReady) return;
      ueReady = true;
      ueCaps = caps;
      clearInterval(helloTimer);
      helloTimer = 0;
      bridge?.send({ bada: 'mode', value: playMode });
      if (playMode === 'talk') break; // no game, HUD or touch walking while talking face to face
      hud.setFriend(friendWithLevel());
      hud.setScore(Number(msg.score) || 0);
      hud.show();
      if (caps.includes('collect')) shelf.show();
      const canRun = caps.includes('run');
      const canFly = caps.includes('fly');
      const touchOn = caps.includes('touch') && prefersTouch();
      if (touchOn) {
        touchPad.enable();
        touchPad.setAbilities({ run: canRun, fly: canFly });
        if (el.hint) {
          el.hint.textContent = canFly
            ? T('왼쪽을 밀면 걷고, 오른쪽을 밀면 둘러봐요 · 🏃 달리기 · 🪽 꾹 누르면 날아요', 'Slide left to walk, right to look · 🏃 run · hold 🪽 to fly')
            : T('왼쪽을 밀면 걷고, 오른쪽을 밀면 둘러봐요 · 숨은 선물을 찾아봐요!', 'Slide left to walk, slide right to look · find the hidden treats!');
        }
      } else if (el.hint) {
        el.hint.textContent = canFly
          ? T('방향키로 걷고 마우스로 둘러봐요 · Shift 달리기 · Space 꾹 누르면 날아요', 'Arrow keys to walk, mouse to look · Shift to run · hold Space to fly')
          : T('방향키로 걷고 마우스로 둘러봐요 · 숨은 선물을 찾아봐요!', 'Walk with the arrow keys, look with the mouse · find the hidden treats!');
      }
      if (caps.includes('meet')) announce(GAME_LINES.hunt);
      if (canFly) {
        // A little later, once the child has started looking around: you can fly!
        setTimeout(() => {
          if (!ueReady || playMode !== 'walk' || finished || walkEnded) return;
          noteEvent('아이에게 부엉이처럼 날 수 있다고(🪽 버튼이나 스페이스 키를 꾹) 알려 줬어.');
          announce(touchOn ? GAME_LINES.canFly : GAME_LINES.canFlyKeys);
        }, FLY_TIP_MS);
      }
      break;
    }
    case 'collection': {
      const have = msg.value && typeof msg.value === 'object' ? msg.value : {};
      game.have = Object.fromEntries(COLLECT_KINDS.map((k) => [k, Math.max(0, Number(have[k]) || 0)]));
      game.total = Number(msg.total) || game.total;
      game.tools = Number(msg.tools) || 0;
      if (msg.balloons !== undefined) game.balloons = Number(msg.balloons) || 0;
      if (msg.score !== undefined) game.score = Number(msg.score) || game.score;
      shelf.set(game.have, game.balloons);
      hud.setScore(game.score);
      Object.assign(fstate, { have: { ...game.have }, tools: game.tools, balloons: game.balloons, score: game.score });
      saveSoon();
      hud.setCollection?.(game.have, game.total, game.tools);
      break;
    }
    case 'item': {
      const kind = String(msg.value || '');
      const points = Number(msg.points) || 0;
      game.score = Number(msg.score) || 0;
      if (kind !== 'toilet') {
        game.found++;
        game.lastItem = ITEMS[kind]?.ko || kind;
      }
      hud.item(kind, points, game.score);
      if (COLLECT_KINDS.includes(kind)) shelf.bump(kind);
      if (kind === 'poop' || kind === 'golden_poop') {
        noteEvent(`아이가 빗자루로 공원의 ${kind === 'golden_poop' ? '황금똥' : '똥'}을 깨끗이 치웠어.`);
        // Every third cleaned poop (the toilet emptied three times) the friend grows a level.
        if (addClean(fstate)) {
          hud.setFriend(friendWithLevel());
          hud.levelUp?.(fstate.level);
          noteEvent(`아이가 똥을 세 번 치워 줘서 네가 레벨 ${fstate.level}로 자랐어!`);
          announce(GAME_LINES.levelUp, { level: String(fstate.level) });
        }
        fstate.score = game.score;
        saveProgress(progress);
      }
      if (kind === 'balloon') {
        noteEvent('아이가 똥을 치우고 받은 풍선을 자기 숨으로 빵빵하게 불어서 하늘로 날려 보냈어.');
        announce(GAME_LINES.balloonDone);
      }
      touch();
      break;
    }
    case 'tool_earned': {
      const kind = String(msg.value || '');
      game.tools = Number(msg.tools) || game.tools + 1;
      hud.toolEarned?.(kind, game.tools, Number(msg.count) || 0);
      // A broom comes with every 3 🎁 gifts, each balloon blown up, or a full set of another kind.
      if (kind === 'gift') {
        noteEvent('아이가 선물 상자를 세 개 더 모아서 빗자루를 얻었어.');
        announce(GAME_LINES.toolFromGifts);
      } else if (kind === 'balloon') {
        noteEvent('아이가 풍선을 다 불어 날려 보내서 빗자루를 하나 더 얻었어.');
        // The balloon's own line ("빵빵한 풍선이다!") is said just before; the bubble tells the rest.
        hud.say(`${friend().emoji} ${GAME_LINES.toolFromBalloon[CONFIG.lang]}`);
        addBubble('game', GAME_LINES.toolFromBalloon[CONFIG.lang]);
      } else {
        noteEvent(`아이가 ${ITEMS[kind]?.ko || kind}을(를) 10개 다 모아서 빗자루를 얻었어.`);
        announce(GAME_LINES.toolEarned, { item: itemName(kind) });
      }
      break;
    }
    case 'need_tool':
      hud.needTool?.();
      if (Date.now() - needToolAt > 20000) {
        needToolAt = Date.now();
        announce(GAME_LINES.needTool);
      }
      break;
    case 'poop_new':
      noteEvent(msg.value === 'golden' ? '공원에 반짝이는 황금똥이 나타났어.' : '공원 길에 누가 똥을 싸 놓고 갔어.');
      break;
    case 'energy': {
      const value = Math.max(0, Math.min(100, Number(msg.value) || 0));
      const stale = Number(msg.stale) || 0;
      if (stale > game.stale) announce(GAME_LINES.stale);
      if (value < 40 && game.energy >= 40) announce(GAME_LINES.tired);
      if (value >= 70 && game.energy < 40 && !stale) announce(GAME_LINES.energyBack);
      game.energy = value;
      game.stale = stale;
      fstate.energy = value;
      saveSoon();
      hud.setEnergy?.(value, stale);
      break;
    }
    case 'balloon_found':
      announce(GAME_LINES.balloonFound);
      runBreath('balloon', { id: msg.id });
      break;
    case 'all_found':
      if (game.allFound) break;
      game.allFound = true;
      hud.meet?.(friend());
      noteEvent('아이가 공원의 선물을 전부 모았어! 이제 너를 만나러 와.');
      announce(GAME_LINES.allDone);
      break;
    case 'met':
      if (game.met || finished) break;
      game.met = true;
      finishWalk({ ending: 'end' });
      break;
    default:
      break;
  }
}

renderFriendPicker();
applyFriend();
runIntro({ lang: CONFIG.lang, onTap: unlockAudio });

// ---------- Caregiver report ----------
// The optional email given at the start receives the "마음 리포트" (Worker /report) when the walk
// ends: by "산책 마치기", after a quiet spell in the cloud, or — if the page is simply closed — by a
// last beacon. Without an email the report is only shown here.

const EMAIL_RE = /^[^\s@<>()"',;:]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
let reportEmail = '';
let reportState = 'idle'; // idle | working | done
let lastReport = null;
const childTurns = () => history.filter((m) => m.role === 'user').length;

function reportStatus(text, kind = '') {
  el.reportStatus.textContent = text;
  el.reportStatus.className = 'report__status' + (kind ? ` is-${kind}` : '');
}

// Ending the walk with a short film (film.js):
//   'end' — every treat found and the friend met: the child and the friend turn into light and fly
//           up into the sunset together (media/films/end-<friend>.mp4)
//   'bye' — the walk ends before that (🏁, or 대화 하기 finished): the friend waves "나중에 또 봐"
//           (media/films/bye-<friend>.mp4)
// The heart report is written while the film plays and shown after it.
let filmPlaying = false;

async function finishWalk({ ending = 'bye' } = {}) {
  if (reportState === 'working' || filmPlaying) return;
  if (reportState === 'done' && lastReport) { el.reportPanel.hidden = false; return; }
  const talked = childTurns() >= 1;
  finished = true; // no more listening
  walkEnded = true; // the quiet-spell timer stops; "다시 걷기" starts over
  pendingBreathe = false;
  mic?.pause();
  stopSpeaking();
  setState('paused', 'film');
  bridge?.send({ bada: 'speak_end' });
  stopGame();
  bridge?.stop?.(); // the cloud stream bills by the minute
  el.finish.hidden = true;
  const bye = ending === 'end'
    ? T('드디어 만났다! 선물을 다 모아 줘서 정말 고마워. 우리 같이 반짝반짝 날아가자!',
      'We finally meet! Thank you for finding every treat. Let us fly up together, all sparkly!')
    : T('오늘 같이 있어 줘서 고마워. 네 마음 이야기, 잘 들었어. 나중에 또 봐!',
      'Thank you for being with me today. I loved hearing about your day. See you later!');
  addBubble('assistant', bye);
  if (talked) makeReport(); // written while the film plays

  filmPlaying = true;
  await playFilm({
    src: filmSrc(ending, friendId),
    poster: filmSrc(ending, friendId).replace(/\.mp4$/, '.jpg'),
    caption: ending === 'end'
      ? T('🎉 선물을 다 모았어요! 함께 반짝반짝 날아가요 ✨', '🎉 You found every treat! Flying up together ✨')
      : T(`${friend().emoji} 나중에 또 봐! 👋`, `${friend().emoji} See you later! 👋`),
    lang: CONFIG.lang,
    onStart: () => { if (voiceOn) speak(bye, -5); },
  });
  filmPlaying = false;

  // Every treat found: this park is done. The next park (a new map) is not built yet, so the next
  // visit starts a fresh hunt in the same park; the friend's level and memories carry on.
  if (ending === 'end') {
    fstate.rounds = (Number(fstate.rounds) || 0) + 1;
    fstate.parks = (Number(fstate.parks) || 0) + 1;
    fstate.have = {};
    fstate.energy = 100;
  }
  saveProgress(progress);

  // Behind the report (or on its own): the card to come back with.
  againPaint = () => {
    const lv = `${friend().emoji} ${friendName()} Lv.${fstate.level}`;
    showAgainCard(
      ending === 'end' ? T('🎉 선물을 모두 모았어요!', '🎉 You found every treat!') : T('⏸ 잠시 쉬어 가요', '⏸ Taking a break'),
      ending === 'end'
        ? T(`🗺️ 다음 공원은 곧 열려요! 그때까지는 이 공원에 새 선물이 숨겨져 있어요. 기다리고 있을게요 · ${lv}`,
          `🗺️ The next park opens soon! Until then, new treats are hidden in this park. ${lv} will be waiting.`)
        : T(`모은 선물과 레벨은 그대로 남아 있어요. 언제든 이어서 해요! 기다리고 있을게요 · ${lv}`,
          `Your treats and level are saved. Come back any time and carry on! ${lv} will be waiting.`),
    );
    el.start.textContent = T('▶ 이어서 하기', '▶ Carry on');
  };
  againPaint();
  if (talked) el.reportPanel.hidden = false;
}

// The caregiver card again, as "다시 하기" (a reload starts a fresh session).
function showAgainCard(title, text) {
  const card = el.startOverlay.querySelector('.start__card');
  card.querySelector('h2').textContent = title;
  card.querySelector('.start__lead').textContent = text;
  el.start.textContent = T('🎤 다시 하기', '🎤 Play again');
  el.startForm.classList.add('is-again');
  showStep('care');
  el.startOverlay.hidden = false;
}

async function makeReport() {
  reportState = 'working';
  el.reportBody.innerHTML = `<div class="report__loading"><i></i>${T('친구와 나눈 이야기를 읽고 마음 리포트를 만들고 있어요… (30초쯤 걸려요)', 'Reading the talk with your friend and writing the heart report… (about 30 seconds)')}</div>`;
  reportStatus('');
  try {
    const res = await fetch(`${CONFIG.worker}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: reportEmail || undefined, consent: !!reportEmail, lang: CONFIG.lang, messages: history, profile }),
    });
    const data = await res.json().catch(() => ({}));
    // The friend's note of today for next time (이어 하기), kept on this device only.
    if (data.memory) {
      addMemory(progress, data.memory);
      saveProgress(progress);
    }
    if (!res.ok || !data.report) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    lastReport = data.report;
    el.reportBody.innerHTML = renderReport(data.report, CONFIG.lang);
    if (data.emailed) reportStatus(T(`📧 ${reportEmail} 로 리포트를 보냈어요.`, `📧 The report was sent to ${reportEmail}.`), 'ok');
    else if (!reportEmail) reportStatus(T('이메일을 넣지 않아서 이 화면에서만 보여 드려요.', 'No email was given, so the report is shown here only.'));
    else if (data.mailError === 'not-configured') reportStatus(T('이메일 보내기 설정이 아직 끝나지 않아, 이번에는 이 화면에서만 보여 드려요.', 'Email sending is not set up yet, so this time the report is shown here only.'), 'warn');
    else reportStatus(T('이메일을 보내지 못했어요. 이 화면의 리포트를 확인해 주세요.', 'The email could not be sent. Please read the report here.'), 'warn');
    reportState = 'done';
  } catch (err) {
    console.error('Report failed', err);
    reportState = 'idle';
    el.finish.hidden = false;
    el.finish.textContent = T('🔁 리포트 다시 만들기', '🔁 Try the report again');
    el.reportBody.innerHTML = '';
    reportStatus(err.status === 429
      ? T('오늘 만들 수 있는 리포트 수를 넘었어요. 내일 다시 해 주세요.', 'The daily report limit was reached. Please try again tomorrow.')
      : T('리포트를 만들지 못했어요. 잠시 뒤 위의 버튼으로 다시 시도해 주세요.', 'The report could not be made. Please try again in a moment.'), 'warn');
  }
}

el.finish?.addEventListener('click', () => {
  el.finish.blur();
  // After a failed report the button retries it (the walk is already over).
  if (finished && reportState === 'idle' && childTurns() >= 1) {
    el.finish.hidden = true;
    el.reportPanel.hidden = false;
    makeReport();
    return;
  }
  finishWalk({ ending: 'bye' });
});
el.reportClose?.addEventListener('click', () => {
  el.reportPanel.hidden = true;
  if (reportState === 'done') {
    el.finish.hidden = false;
    el.finish.textContent = T('📄 리포트 보기', '📄 View report');
  }
});
el.reportAgain?.addEventListener('click', () => location.reload());

// Closing the page mid-walk: still send the report to the given email (fire and forget).
// text/plain keeps it a simple request; a beacon body must stay under ~64 KB.
addEventListener('pagehide', () => {
  if (!reportEmail || reportState !== 'idle' || childTurns() < 2) return;
  let messages = history.slice(-40);
  let body = JSON.stringify({ email: reportEmail, consent: true, lang: CONFIG.lang, messages, profile });
  while (new Blob([body]).size > 60000 && messages.length > 4) {
    messages = messages.slice(4);
    body = JSON.stringify({ email: reportEmail, consent: true, lang: CONFIG.lang, messages, profile });
  }
  if (navigator.sendBeacon?.(`${CONFIG.worker}/report`, new Blob([body], { type: 'text/plain' }))) reportState = 'done';
});

// Typing the email must not also walk the character (Pixel Streaming reads keys on `document`).
['keydown', 'keyup', 'keypress'].forEach((type) => el.startForm?.addEventListener(type, (e) => e.stopPropagation()));

// The start is two screens: the caregiver card (optional email for the heart report), then the
// choice screen like the original design art — the three friends and two big buttons,
// "대화 하기" and "함께 걷기". Pressing one of those starts (a tap is needed before the browser
// lets the page speak, play the stream or use the microphone).
function showStep(step) {
  el.startOverlay.dataset.step = step;
  document.getElementById('start-care').hidden = step !== 'care';
  document.getElementById('start-choose').hidden = step !== 'choose';
}

el.startForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (walkEnded) {
    location.reload(); // a fresh walk: new stream session, new conversation
    return;
  }
  const email = el.email.value.trim();
  const problem = email && !EMAIL_RE.test(email)
    ? T('이메일 주소를 다시 확인해 주세요.', 'Please check the email address.')
    : email && !el.consent.checked
      ? T('리포트를 받으려면 동의에 체크해 주세요. 받지 않으려면 이메일 칸을 비워 두세요.', 'To get the report, please tick the consent box. Leave the email empty to skip it.')
      : '';
  if (problem) {
    el.startError.textContent = problem;
    el.startError.hidden = false;
    return;
  }
  el.startError.hidden = true;
  reportEmail = email;
  const age = Number(document.getElementById('child-age')?.value) || undefined;
  const gender = document.getElementById('child-gender')?.value || undefined;
  profile = { ...(age ? { age } : {}), ...(gender ? { gender } : {}) };
  // Kept on this device only when asked (for "이어 하기"); otherwise anything kept before is dropped.
  progress.caregiver = document.getElementById('remember-me')?.checked
    ? { email, consent: !!(email && el.consent.checked), ...profile }
    : null;
  saveProgress(progress);
  unlockAudio(); // a tap: unlock sound already
  renderFriendPicker();
  showStep('choose');
  document.getElementById('start-choose')?.querySelector('.friend[aria-pressed="true"]')?.focus();
});

// Coming back: the caregiver card is filled in from what this device remembers.
(function restoreCaregiver() {
  const c = progress.caregiver;
  const forget = document.getElementById('forget-btn');
  const known = progress.visits > 0 || c || progress.memory.length;
  if (c) {
    if (c.email) el.email.value = c.email;
    el.consent.checked = !!c.consent;
    if (c.age) document.getElementById('child-age').value = String(c.age);
    if (c.gender) document.getElementById('child-gender').value = c.gender;
    document.getElementById('remember-me').checked = true;
  }
  if (progress.visits > 0) {
    el.startOverlay.querySelector('#start-care h2').textContent = T('다시 만나서 반가워요! 🐻🐱🦉', 'Welcome back! 🐻🐱🦉');
  }
  if (forget && known) {
    forget.hidden = false;
    forget.addEventListener('click', () => {
      forgetProgress();
      location.reload();
    });
  }
})();
document.getElementById('choose-back')?.addEventListener('click', () => showStep('care'));
['keydown', 'keyup', 'keypress'].forEach((type) => document.getElementById('start-choose')?.addEventListener(type, (e) => e.stopPropagation()));
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => beginWalk(b.dataset.mode)));

async function beginWalk(mode) {
  if (started) return;
  playMode = mode === 'talk' ? 'talk' : 'walk';
  applyMode();
  el.startForm.classList.add('is-again');
  el.finish.hidden = false;
  // Not an end but a break: progress stays on this device, and the caregiver gets the report.
  el.finish.textContent = T('⏸ 잠시 쉬기', '⏸ Take a break');
  started = true;
  progress.visits++;
  saveProgress(progress);
  touch();
  unlockAudio(); // inside the tap: phones allow sound from now on
  el.startOverlay.hidden = true;
  applyFriend();
  bridge?.play();
  startGame();
  document.activeElement?.blur?.();
  // The greeting comes first in the log and the history even while the browser is still asking
  // for the microphone: a child may already be typing (⌨️) during that prompt.
  addBubble('assistant', opening());
  history.push({ role: 'assistant', content: opening() });
  const micReady = await startMic(); // asks for microphone permission here
  if (childTurns() === 0) {
    // Spoken only now, so that the microphone can take over when the greeting ends. If the child
    // has written meanwhile, the conversation has moved on: don't say hello over it.
    if (voiceOn && speech.available) speak(opening());
    else if (micReady && !typing) listen();
  }
  if (!micReady) addBubble('system', T(
    '친구와 말로 이야기하려면 마이크가 필요해요. 주소창 옆의 마이크 아이콘에서 허용한 뒤 아래 🎤 를 누르거나, 위의 ⌨️ 키보드로 써 주세요.',
    'To talk with your friend, allow the microphone from the icon next to the address bar and tap 🎤 below, or write with ⌨️ above.'));
}

(async () => {
  document.documentElement.lang = CONFIG.lang;
  try {
    bridge = await createBridge(CONFIG, el.stage, setStatus);
  } catch (err) {
    console.error('Stream setup failed', err);
    setStatus('failed');
  }
  bridge?.onResponse(onUnrealMessage);
  // Local testing only: send raw messages to Unreal from the console, e.g.
  // __bada.send({ bada: 'config', poopMeters: 20 }).
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    // recv(msg) plays a message as if Unreal had sent it (page tests without a build).
    window.__bada = { send: (msg) => bridge?.send(msg), recv: (msg) => onUnrealMessage(msg), calm: () => runBreath('calm'), game, progress, get ready() { return ueReady; } };
  }
})();
