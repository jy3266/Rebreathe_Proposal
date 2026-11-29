// Balloons blown with the child's real breath.
//
//   balloon(): a balloon the child got for cleaning up a poop. Blow until it is big (about 2–3
//              seconds of steady blowing in all), then it floats away and counts in the game.
//   calm():    "풍선 숨쉬기" when the child is upset or angry (Claude starts it with [[breathe]]):
//              three rounds of "코로 스으읍" (3 s) and "입으로 후우우" (blowing fills a third of
//              the balloon each round); the full balloon floats up into the sky.
//
// Listening: a separate microphone stream with noise suppression and auto gain OFF (Chrome's
// noise suppression would remove the very whooshing sound of blowing). Blowing on a microphone is
// loud, broadband, noise-like sound (flat spectrum, strong low-frequency wind rumble), while
// talking is harmonic; noise-like sound inflates at full speed, voiced sound ("후~") at half
// speed, so a child who hums along still gets there. Nothing is recorded or sent anywhere.
// Without a microphone (refused, none, or it hears nothing), pressing and holding the balloon
// (or the button under it) blows too. Unreal follows along: balloon_blow / breathe messages.

import { audioContext } from './audio.js';

const BALLOON_SECONDS = 2.6; // steady strong blowing needed for one balloon
const CALM_ROUNDS = 3;
const INHALE_MS = 3000;
const EXHALE_MIN_MS = 2000;
const EXHALE_MAX_MS = 6500;
const ROUND_SECONDS = 1.6; // strong blowing per calm round (a third of the balloon)
const SEND_EVERY_MS = 200;

export function createBreath({ stage, lang, send, deviceId }) {
  // lang: 'ko' | 'en', or a function returning it (the page language can change while open).
  const T = (ko, en) => ((typeof lang === 'function' ? lang() : lang) === 'ko' ? ko : en);

  const root = document.createElement('div');
  root.className = 'breath';
  root.hidden = true;
  root.innerHTML = `
    <div class="breath__card" role="dialog" aria-modal="false" aria-live="polite">
      <button class="breath__close" type="button" aria-label="${T('그만하기', 'Stop')}">✕</button>
      <p class="breath__title"></p>
      <div class="breath__stage">
        <div class="breath__ring" aria-hidden="true"></div>
        <div class="breath__balloon" aria-hidden="true">
          <svg viewBox="0 0 100 150" focusable="false">
            <path class="breath__string" d="M50 112 C 44 124, 56 134, 48 148" />
            <path class="breath__knot" d="M45 112 L55 112 L50 104 Z" />
            <ellipse class="breath__skin" cx="50" cy="56" rx="38" ry="48" />
            <ellipse class="breath__shine" cx="36" cy="36" rx="8" ry="13" />
          </svg>
        </div>
        <div class="breath__sparkles" aria-hidden="true"></div>
      </div>
      <p class="breath__cue"></p>
      <div class="breath__meter" aria-hidden="true"><i></i></div>
      <div class="breath__dots" aria-hidden="true"></div>
      <button class="breath__tap" type="button">${T('👆 꾹 누르고 있으면 불어져요', '👆 Press and hold to blow')}</button>
    </div>`;
  stage.append(root);

  const q = (s) => root.querySelector(s);
  const title = q('.breath__title');
  const cue = q('.breath__cue');
  const meter = q('.breath__meter i');
  const dots = q('.breath__dots');
  const balloonEl = q('.breath__balloon');
  const ring = q('.breath__ring');
  const tapBtn = q('.breath__tap');
  const closeBtn = q('.breath__close');
  const sparkles = q('.breath__sparkles');

  let running = null; // { cancel() }
  let pressing = false;

  // ---------- sounds (Web Audio, no files) ----------
  function chime(freqs, gap = 0.09, gain = 0.12) {
    const ctx = audioContext();
    if (!ctx) return;
    freqs.forEach((f, i) => {
      const t0 = ctx.currentTime + i * gap;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
      osc.connect(amp).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.65);
    });
  }

  // ---------- listening for breath ----------
  async function openEar() {
    let media;
    try {
      const id = await deviceId?.();
      media = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(id ? { deviceId: { exact: id } } : {}),
          echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1,
        },
      });
    } catch (err) {
      console.info('[breath] no microphone for blowing', err?.name || err);
      return null;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(media);
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    an.smoothingTimeConstant = 0.3;
    src.connect(an);
    const time = new Float32Array(an.fftSize);
    const freq = new Float32Array(an.frequencyBinCount);
    const binHz = ctx.sampleRate / an.fftSize;
    const lo = Math.max(1, Math.round(120 / binHz));
    const mid = Math.round(400 / binHz);
    const hi = Math.min(freq.length - 1, Math.round(7000 / binHz));
    let floor = 0.003;
    let heard = 0; // frames with any signal (a dead virtual input gives exact zeros)
    let frames = 0;

    return {
      // 0..1: how hard the child is blowing right now.
      strength() {
        an.getFloatTimeDomainData(time);
        let sum = 0;
        for (let i = 0; i < time.length; i++) sum += time[i] * time[i];
        const rms = Math.sqrt(sum / time.length);
        frames++;
        if (rms > 1e-5) heard++;
        an.getFloatFrequencyData(freq);
        let logSum = 0;
        let linSum = 0;
        let low = 0;
        let all = 0;
        for (let i = lo; i <= hi; i++) {
          const p = 10 ** (freq[i] / 10) + 1e-12;
          logSum += Math.log(p);
          linSum += p;
          all += p;
          if (i < mid) low += p;
        }
        const n = hi - lo + 1;
        const flatness = Math.exp(logSum / n) / (linSum / n);
        const lowShare = low / all;
        const threshold = Math.max(0.012, floor * 3.5);
        if (rms < threshold) floor = floor * 0.97 + rms * 0.03; // the room, when nobody blows
        let s = Math.min(1, Math.max(0, (rms / threshold - 1) / 2.5));
        if (s > 0 && !(flatness > 0.18 || lowShare > 0.45)) s *= 0.5; // voiced, not a whoosh
        return s;
      },
      // A microphone that has delivered only digital silence (virtual devices) is not listening.
      get dead() { return frames > 45 && heard < frames * 0.2; },
      close() {
        try { src.disconnect(); } catch { /* ignore */ }
        media.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => {});
      },
    };
  }

  // ---------- drawing ----------
  function setFill(f) {
    root.style.setProperty('--fill', f.toFixed(3));
  }
  function setLevel(s) {
    meter.style.width = `${Math.round(s * 100)}%`;
    balloonEl.classList.toggle('is-blowing', s > 0.05);
  }
  function burstSparkles() {
    sparkles.replaceChildren(...Array.from({ length: 12 }, (_, i) => {
      const s = document.createElement('i');
      s.style.setProperty('--a', `${i * 30}deg`);
      s.textContent = i % 3 ? '✦' : '⭐';
      return s;
    }));
    root.classList.remove('is-burst');
    void root.offsetWidth;
    root.classList.add('is-burst');
  }
  function renderDots(done, total) {
    dots.replaceChildren(...Array.from({ length: total }, (_, i) => {
      const d = document.createElement('span');
      d.className = i < done ? 'is-done' : '';
      return d;
    }));
  }

  function open({ color, kind }) {
    tapBtn.textContent = T('👆 꾹 누르고 있으면 불어져요', '👆 Press and hold to blow');
    closeBtn.setAttribute('aria-label', T('그만하기', 'Stop'));
    root.style.setProperty('--balloon', color || '#ff6b8a');
    root.dataset.kind = kind;
    root.classList.remove('is-away', 'is-burst', 'is-in', 'is-out', 'is-tapmode');
    setFill(0);
    setLevel(0);
    root.hidden = false;
  }
  function close() {
    root.hidden = true;
    root.classList.remove('is-in', 'is-out');
  }

  // Press-and-hold blowing (always available; the main way without a microphone).
  const press = (on) => (e) => {
    if (e.cancelable) e.preventDefault();
    pressing = on;
  };
  [tapBtn, balloonEl].forEach((n) => {
    n.addEventListener('pointerdown', press(true));
    n.addEventListener('pointerup', press(false));
    n.addEventListener('pointerleave', press(false));
    n.addEventListener('pointercancel', press(false));
  });
  // Keyboard: holding Space or Enter on the button blows too.
  tapBtn.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pressing = true; } });
  tapBtn.addEventListener('keyup', () => { pressing = false; });
  ['keydown', 'keyup', 'keypress'].forEach((t) => root.addEventListener(t, (e) => e.stopPropagation()));
  closeBtn.addEventListener('click', () => running?.cancel());

  // One animation loop for both exercises. tick(dt, strength) returns true when finished.
  function loop(ear, tick) {
    return new Promise((resolve) => {
      let last = performance.now();
      let raf = 0;
      let stopped = false;
      let quietSince = performance.now();
      const step = (now) => {
        if (stopped) return;
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        let s = ear ? ear.strength() : 0;
        if (ear?.dead) root.classList.add('is-tapmode');
        else if (s > 0.05) root.classList.remove('is-tapmode'); // breath heard: the microphone works after all
        if (pressing) s = Math.max(s, 0.85);
        if (s > 0.05) quietSince = now;
        // No breath heard for a while: make the press-and-hold button obvious.
        if (now - quietSince > 6000) root.classList.add('is-tapmode');
        setLevel(s);
        if (tick(dt, s, now)) {
          stopped = true;
          resolve('done');
          return;
        }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      running = {
        cancel() {
          stopped = true;
          cancelAnimationFrame(raf);
          resolve('cancel');
        },
      };
    });
  }

  async function finishAway(text) {
    cue.textContent = text;
    setLevel(0);
    burstSparkles();
    chime([784, 988, 1175, 1568], 0.08, 0.14);
    root.classList.add('is-away'); // the balloon floats up and away
    await new Promise((r) => setTimeout(r, 2200));
  }

  return {
    get active() { return !!running; },

    /** The balloon for a cleaned poop. Resolves 'blown' or 'cancel'. */
    async balloon({ id, color } = {}) {
      if (running) return 'cancel';
      open({ color, kind: 'balloon' });
      title.textContent = T('🎈 풍선을 불어 봐요!', '🎈 Blow up the balloon!');
      cue.textContent = T('입으로 후우우~ 길게 불어요', 'Blow out long and slow: whoooo');
      renderDots(0, 0);
      const ear = await openEar();
      if (!ear) root.classList.add('is-tapmode');
      let fill = 0;
      let lastSent = 0;
      const result = await loop(ear, (dt, s, now) => {
        fill = Math.min(1, fill + (s * dt) / BALLOON_SECONDS);
        setFill(fill);
        if (now - lastSent > SEND_EVERY_MS) {
          lastSent = now;
          send?.({ bada: 'balloon_blow', id, value: Number(fill.toFixed(2)) });
        }
        return fill >= 1;
      });
      ear?.close();
      pressing = false;
      if (result === 'done') {
        send?.({ bada: 'balloon_blown', id });
        await finishAway(T('빵빵해졌다! 🎈 잘했어요!', 'So big! 🎈 Well done!'));
      } else {
        send?.({ bada: 'balloon_cancel', id });
      }
      running = null;
      close();
      return result === 'done' ? 'blown' : 'cancel';
    },

    /** Calm balloon breathing, three rounds. Resolves 'done' or 'cancel'. */
    async calm({ color } = {}) {
      if (running) return 'cancel';
      open({ color, kind: 'calm' });
      title.textContent = T('🎈 같이 풍선 숨쉬기', '🎈 Balloon breathing together');
      renderDots(0, CALM_ROUNDS);
      send?.({ bada: 'breathe', value: 'start' });
      const ear = await openEar();
      if (!ear) root.classList.add('is-tapmode');
      let fill = 0;
      let round = 0;
      let phase = 'in';
      let phaseStart = performance.now();
      let roundGot = 0;
      let lastSent = 0;
      let count = 0;
      const enter = (p, now) => {
        phase = p;
        phaseStart = now;
        root.classList.toggle('is-in', p === 'in');
        root.classList.toggle('is-out', p === 'out');
        send?.({ bada: 'breathe', value: p });
        chime(p === 'in' ? [523, 659] : [659, 523], 0.12, 0.08);
      };
      enter('in', performance.now());
      const result = await loop(ear, (dt, s, now) => {
        const t = now - phaseStart;
        if (phase === 'in') {
          const left = Math.max(1, Math.ceil((INHALE_MS - t) / 1000));
          if (left !== count) {
            count = left;
            cue.textContent = T(`코로 스으읍~ 숨을 들이마셔요 ${'·'.repeat(4 - left)}${left}`,
              `Breathe in through your nose… ${left}`);
          }
          if (t >= INHALE_MS) {
            roundGot = 0;
            enter('out', now);
            cue.textContent = T('입으로 후우우~ 풍선을 불어요', 'Now blow out slowly: whoooo');
          }
          return false;
        }
        // Exhale: blowing fills this round's third of the balloon.
        roundGot = Math.min(ROUND_SECONDS, roundGot + s * dt);
        const target = (round + roundGot / ROUND_SECONDS) / CALM_ROUNDS;
        fill = Math.max(fill, target);
        setFill(fill);
        if (now - lastSent > SEND_EVERY_MS) {
          lastSent = now;
          send?.({ bada: 'breathe', value: 'out', level: Number(fill.toFixed(2)) });
        }
        const filled = roundGot >= ROUND_SECONDS;
        if ((filled && t >= EXHALE_MIN_MS) || t >= EXHALE_MAX_MS) {
          round++;
          fill = round / CALM_ROUNDS; // never "failing": the round counts anyway
          setFill(fill);
          renderDots(round, CALM_ROUNDS);
          if (round >= CALM_ROUNDS) return true;
          enter('in', now);
          count = 0;
        }
        return false;
      });
      ear?.close();
      pressing = false;
      if (result === 'done') {
        root.classList.remove('is-in', 'is-out');
        await finishAway(T('잘했어요! 마음이 조금 가벼워졌나요? 🎈', 'Well done! Does your heart feel a little lighter? 🎈'));
      }
      send?.({ bada: 'breathe', value: 'end' });
      running = null;
      close();
      return result;
    },

    cancel() { running?.cancel(); },
  };
}
