// The friend's voice. Each sentence is read by a natural neural voice (Worker POST /tts) and
// played in order through Web Audio; while one plays, the next ones are already being fetched.
// When /tts is unavailable (no AI Gateway credits yet, offline, an error) that sentence is read by
// the browser's own speechSynthesis instead, and /tts is left alone for a minute, so the
// conversation never waits on it.
//
// Smooth speech (2026-11-30, "TTS가 아직 좀 버벅이는것 같아"): each sentence's audio comes with its
// own silence at both ends (about 0.05-0.15 s before, 0.2-0.3 s after), and the next sentence used
// to start only on the previous one's `ended` event, which a page busy with the video stream can
// deliver late. Together that made uneven pauses, as if the friend kept faltering. Now the silence
// is trimmed and every sentence is scheduled on the audio clock right after the one before it, with
// one even pause. A slow sentence (long ones can take 8 s to make) is also waited for longer
// instead of switching to the robotic browser voice in the middle of a reply.

import { audioContext } from './audio.js';

const FETCH_TIMEOUT_MS = 12000;
const DOWN_MS = 60_000;
// The browser voice is the same for every friend, so it at least sounds a little different.
const SYNTH_PITCH = { bear: 0.85, cat: 1.3, owl: 1.0 };
const PAUSE_S = 0.22; // between the sentences of one reply
const PAUSE_APART_S = 0.4; // between separate things said (a reply after a game line)
const SILENT = 0.004; // quieter than this counts as silence (about -48 dB)
const KEEP_BEFORE_S = 0.03; // kept before the first sound, so soft onsets are not clipped
const KEEP_AFTER_S = 0.06; // and after the last one, for the natural decay

/** The part of the audio with the voice in it: { offset, duration } in seconds. */
export function speakingPart(buffer) {
  const data = buffer.getChannelData(0);
  let a = 0;
  while (a < data.length && Math.abs(data[a]) < SILENT) a++;
  if (a >= data.length) return { offset: 0, duration: buffer.duration };
  let b = data.length - 1;
  while (b > a && Math.abs(data[b]) < SILENT) b--;
  const rate = buffer.sampleRate;
  const offset = Math.max(0, a / rate - KEEP_BEFORE_S);
  const end = Math.min(buffer.duration, (b + 1) / rate + KEEP_AFTER_S);
  return { offset, duration: Math.max(0.05, end - offset) };
}

export function createSpeechOut({ worker, pageLang, onStart, onIdle }) {
  const synth = window.speechSynthesis;
  const voices = { ko: null, en: null };
  let queue = []; // sentences waiting, scheduled or playing, in order
  let gen = 0; // bumped by stop(); work of a stopped queue is ignored
  let downUntil = 0;
  let failures = 0;
  let last = { reply: null, text: '' }; // previous sentence (smoother intonation)
  let playhead = 0; // audio-clock time at which the last scheduled sentence ends
  let lastReply = null; // reply of the sentence scheduled last (which pause comes next)

  // Prefer the natural-sounding online voices Chrome/Edge provide, in the main region
  // (ko-KR, en-US), then any voice of that region, then any voice of the language.
  function bestVoice(list, region) {
    const natural = (v) => /Natural|Online|Google/i.test(v.name);
    const inRegion = (v) => v.lang.replace('_', '-').toLowerCase() === region;
    return list.find((v) => natural(v) && inRegion(v)) || list.find(inRegion) || list.find(natural) || list[0] || null;
  }
  function pickVoices() {
    const all = synth.getVoices();
    voices.ko = bestVoice(all.filter((v) => v.lang.toLowerCase().startsWith('ko')), 'ko-kr');
    voices.en = bestVoice(all.filter((v) => v.lang.toLowerCase().startsWith('en')), 'en-us');
  }
  if (synth) {
    pickVoices();
    synth.addEventListener?.('voiceschanged', pickVoices);
  }

  function neuralReady() {
    return !!audioContext() && Date.now() >= downUntil;
  }

  function fetchVoice(item) {
    const ctrl = new AbortController();
    item.abort = () => ctrl.abort();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    return fetch(`${worker}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: item.text, lang: item.lang, prev: item.prev || undefined, character: item.friend }),
      signal: ctrl.signal,
    })
      .then((res) => {
        if (res.status === 503) downUntil = Date.now() + DOWN_MS; // not set up (credits)
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => new Promise((resolve, reject) => audioContext().decodeAudioData(buf, resolve, reject)))
      .then((audio) => { failures = 0; return audio; })
      .catch((err) => {
        if (item.gen === gen) {
          console.warn('[voice] neural voice unavailable, using the browser voice:', err?.message || err);
          if (++failures >= 2) downUntil = Date.now() + DOWN_MS;
        }
        return null;
      })
      .finally(() => clearTimeout(timer));
  }

  function speak(text, { lang = pageLang, reply = null, friend = 'cat' } = {}) {
    if (!text.trim() || (!audioContext() && !synth)) return false;
    const item = { text, lang, reply, friend, gen, prev: last.reply === reply && reply !== null ? last.text : '' };
    last = { reply, text };
    queue.push(item);
    Promise.resolve(neuralReady() ? fetchVoice(item) : null).then((buffer) => {
      if (item.gen !== gen) return; // stopped meanwhile
      item.buffer = buffer;
      item.ready = true;
      advance();
    });
    return true;
  }

  // Starts (or schedules) every sentence that can go now, keeping the order: a neural sentence is
  // queued on the audio clock right behind the one before it; a browser-voice sentence waits until
  // everything before it has been heard, and everything after it waits for it.
  function advance() {
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (item.started) {
        if (item.synth) return;
        continue;
      }
      if (!item.ready) return;
      if (item.buffer) {
        scheduleBuffer(item);
        continue;
      }
      if (i === 0) playSynth(item);
      return;
    }
  }

  function finished(item) {
    if (item.done) return;
    item.done = true;
    clearTimeout(item.watchdog);
    if (item.gen !== gen) return;
    while (queue.length && queue[0].done) queue.shift();
    if (queue.length) {
      advance();
    } else {
      playhead = 0;
      lastReply = null;
      onIdle?.();
    }
  }

  function scheduleBuffer(item) {
    const ctx = audioContext();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const { offset, duration } = speakingPart(item.buffer);
    const now = ctx.currentTime;
    const pause = item.reply !== null && item.reply === lastReply ? PAUSE_S : PAUSE_APART_S;
    const when = Math.max(now + 0.03, playhead ? playhead + pause : 0);
    const src = ctx.createBufferSource();
    src.buffer = item.buffer;
    src.connect(ctx.destination);
    src.onended = () => finished(item);
    src.start(when, offset, duration);
    item.started = true;
    item.stop = () => { try { src.stop(); } catch { /* not started */ } };
    playhead = when + duration;
    lastReply = item.reply;
    const wait = (when - now) * 1000;
    item.startTimer = setTimeout(() => { if (item.gen === gen) onStart?.(item.text); }, wait);
    item.watchdog = setTimeout(() => finished(item), wait + duration * 1000 + 2500);
  }

  function playSynth(item) {
    item.started = true;
    item.synth = true;
    if (!synth) { finished(item); return; }
    const u = new SpeechSynthesisUtterance(item.text);
    u.lang = item.lang === 'ko' ? 'ko-KR' : 'en-US';
    if (voices[item.lang]) u.voice = voices[item.lang];
    u.rate = 1.0;
    u.pitch = SYNTH_PITCH[item.friend] ?? 1.1;
    // Some browsers occasionally never fire `end`; don't let that freeze the conversation.
    item.watchdog = setTimeout(() => finished(item), 4000 + item.text.length * (item.lang === 'ko' ? 320 : 130));
    u.onstart = () => onStart?.(item.text);
    u.onend = u.onerror = () => finished(item);
    synth.speak(u);
  }

  return {
    speak,
    /** Silences everything queued or playing (no onIdle). */
    stop() {
      gen++;
      queue.forEach((item) => {
        item.abort?.();
        item.stop?.();
        clearTimeout(item.watchdog);
        clearTimeout(item.startTimer);
      });
      queue = [];
      playhead = 0;
      lastReply = null;
      if (synth) synth.cancel();
    },
    get busy() { return queue.length > 0; },
    get available() { return !!(audioContext() || synth); },
  };
}
