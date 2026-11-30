// The treasure hunt on top of the 3D scene, made for children:
//   top centre  ⭐ score (bounces when it grows) and how many treats are found of all (x/50)
//   top left    the friend (emoji + name), and under it 🧹 brooms and the friend's 💖 energy
//   right edge  left free: the collected treats stand there as little 3D models (item-shelf.js)
//   centre      pop-ups ("+1 🍭 막대사탕!"), "🧹 needed" hints, the banner when the friend waits,
//               and a speech bubble at the bottom for what the friend says
// plus small cheerful sounds made with Web Audio (no sound files). Unreal (RBBadaBridge) runs the
// game; this only shows it. Styles: css/game-extra.css (plus the base .hud rules in bada.css).

import { audioContext } from './audio.js';
import { ITEMS, COLLECT_KINDS } from './friends.js';

// lang: 'ko' | 'en', or a function returning it (the page follows the site's 한/EN switch live);
// it is read whenever text is shown, and setLang() repaints what is already on screen.
export function createHud({ stage, lang }) {
  let langNow = typeof lang === 'function' ? null : lang;
  const L = () => (langNow ?? (typeof lang === 'function' ? lang() : 'ko')) === 'en' ? 'en' : 'ko';
  const T = (ko, en) => (L() === 'ko' ? ko : en);

  const root = document.createElement('div');
  root.className = 'hud';
  root.hidden = true;
  root.innerHTML = `
    <div class="hud__left">
      <div class="hud__friend"><span class="hud__friend-emoji"></span><span class="hud__friend-name"></span></div>
      <div class="hud__status">
        <span class="hud__tools" role="status">
          <span aria-hidden="true">🧹</span><b class="hud__tools-num">0</b>
        </span>
        <span class="hud__energy" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
          <span class="hud__energy-icon" aria-hidden="true">💖</span>
          <span class="hud__energy-bar"><span class="hud__energy-fill"></span></span>
          <span class="hud__energy-stale" hidden></span>
        </span>
      </div>
    </div>
    <div class="hud__center">
      <div class="hud__score" role="status" aria-live="polite">
        <span class="hud__score-icon" aria-hidden="true">⭐</span>
        <span class="hud__score-num">0</span>
        <span class="hud__score-unit"></span>
      </div>
      <div class="hud__total"></div>
      <div class="hud__meet" hidden></div>
    </div>
    <div class="hud__hint" hidden></div>
    <div class="hud__pops" aria-hidden="true"></div>
    <div class="hud__bubble" hidden></div>`;
  stage.append(root);

  const q = (s) => root.querySelector(s);
  const scoreBox = q('.hud__score');
  const scoreNum = q('.hud__score-num');
  const totalBox = q('.hud__total');
  const toolsBox = q('.hud__tools');
  const toolsNum = q('.hud__tools-num');
  const energyBox = q('.hud__energy');
  const energyFill = q('.hud__energy-fill');
  const energyStale = q('.hud__energy-stale');
  const meetBox = q('.hud__meet');
  const hintBox = q('.hud__hint');
  const pops = q('.hud__pops');
  const bubble = q('.hud__bubble');

  let shownFriend = null;
  let meetFriend = null;

  // Labels that stay on screen (repainted on a language switch).
  function paintLabels() {
    q('.hud__score-unit').textContent = T('점', 'pts');
    toolsBox.setAttribute('aria-label', T('빗자루', 'Brooms'));
    energyBox.setAttribute('aria-label', T('친구의 기운', 'Your friend’s energy'));
    totalBox.setAttribute('aria-label', T('찾은 선물', 'Treats found'));
    if (shownFriend) {
      q('.hud__friend-emoji').textContent = shownFriend.emoji;
      q('.hud__friend-name').textContent = shownFriend.name[L()] ?? shownFriend.name.ko;
    }
    if (meetFriend) {
      // The name may carry the level ("포근이 Lv.2"); the banner uses the bare name, so the Korean
      // particle follows the name itself (포근이를, not "포근이 Lv.2를").
      const bare = (n) => String(n ?? '').replace(/\s*Lv\.?\s*\d+\s*$/i, '');
      meetBox.textContent = T(`${meetFriend.emoji} ${bare(meetFriend.name.ko)}를 만나러 가요! 노란 화살표를 따라가요 →`,
        `${meetFriend.emoji} Go meet ${bare(meetFriend.name.en)}! Follow the yellow arrow →`);
    }
  }

  let bubbleTimer = 0;
  let hintTimer = 0;
  let muted = false;
  let tools = 0;
  let energy = 100;

  // ---------- sounds ----------
  function tone(freq, start, dur, { type = 'sine', gain = 0.18, slideTo } = {}) {
    const ctx = audioContext();
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  function noise(start, dur, { from = 900, to = 200, gain = 0.25, q: quality = 1 } = {}) {
    const ctx = audioContext();
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + start;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = quality;
    filter.frequency.setValueAtTime(from, t0);
    filter.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start(t0);
  }
  const SOUNDS = {
    pick: () => { tone(1046, 0, 0.12); tone(1318, 0.08, 0.18); },
    star: () => [1046, 1318, 1568, 2093].forEach((f, i) => tone(f, i * 0.07, 0.22, { gain: 0.15 })),
    sparkle: () => [1568, 2093, 2637, 3136, 2637, 3136].forEach((f, i) => tone(f, i * 0.06, 0.25, { type: 'triangle', gain: 0.12 })),
    set: () => [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => tone(f, i * 0.09, 0.28, { type: 'triangle', gain: 0.14 })),
    sweep: () => { noise(0, 0.5, { from: 3000, to: 700, gain: 0.18, q: 0.8 }); tone(784, 0.4, 0.15); tone(1046, 0.5, 0.25); },
    oops: () => { tone(392, 0, 0.18, { type: 'square', gain: 0.06 }); tone(311, 0.16, 0.28, { type: 'square', gain: 0.06 }); },
    balloon: () => { tone(330, 0, 0.6, { type: 'sine', gain: 0.12, slideTo: 990 }); tone(1318, 0.55, 0.3, { gain: 0.1 }); },
    level: () => [523, 784, 1046, 1568].forEach((f, i) => tone(f, i * 0.12, 0.35, { type: 'triangle', gain: 0.15 })),
    meet: () => [659, 784, 988, 1318, 1568].forEach((f, i) => tone(f, i * 0.14, 0.5, { type: 'sine', gain: 0.13 })),
  };
  function play(name) { try { SOUNDS[name]?.(); } catch { /* no audio */ } }

  // ---------- pieces ----------
  function pop(text, kind = '') {
    const p = document.createElement('div');
    p.className = `hud__pop${kind ? ` hud__pop--${kind}` : ''}`;
    p.textContent = text;
    pops.append(p);
    setTimeout(() => p.remove(), 1600);
  }

  function bounce(el) {
    el.classList.remove('is-bounce');
    void el.offsetWidth; // restart the animation
    el.classList.add('is-bounce');
  }

  function setScore(n) {
    if (String(n) === scoreNum.textContent) return;
    scoreNum.textContent = String(n);
    bounce(scoreBox);
  }

  function setTools(n) {
    const v = Math.max(0, Number(n) || 0);
    toolsBox.classList.toggle('is-empty', v === 0);
    if (v === tools && toolsNum.textContent === String(v)) return;
    const grew = v > tools;
    tools = v;
    toolsNum.textContent = String(v);
    if (grew) bounce(toolsBox);
  }

  function hint(text, ms = 3600) {
    hintBox.textContent = text;
    hintBox.hidden = false;
    bounce(hintBox);
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hintBox.hidden = true; }, ms);
  }

  const itemName = (kind) => ITEMS[kind]?.[L()] ?? kind;
  paintLabels();

  return {
    show() { root.hidden = false; },
    hide() {
      root.hidden = true;
      meetBox.hidden = true;
      hintBox.hidden = true;
    },
    setMuted(m) { muted = m; },
    setLang(next) {
      if (typeof lang !== 'function' && (next === 'ko' || next === 'en')) langNow = next; // a function stays the source
      paintLabels();
    },
    // friend.name may already carry the level ("포근이 Lv.2")
    setFriend(friend) {
      shownFriend = friend;
      root.style.setProperty('--friend', friend.color);
      paintLabels();
    },
    setScore,

    // have = {star: n, …}; only the 🧹 count and the "x/50" total are shown here (the treats
    // themselves stand on the shelf at the right).
    setCollection(have = {}, total = 10, brooms = 0) {
      const all = COLLECT_KINDS.length * (Number(total) || 10);
      const found = COLLECT_KINDS.reduce((n, k) => n + Math.min(Number(total) || 10, Math.max(0, Number(have[k]) || 0)), 0);
      totalBox.textContent = `🎁 ${found}/${all}`;
      totalBox.classList.toggle('is-done', found >= all);
      setTools(brooms);
    },

    item(kind, points, score) {
      setScore(score);
      if (kind === 'poop' || kind === 'golden_poop') {
        pop(`🧹 +${points} ${T('깨끗!', 'All clean!')}`, kind === 'golden_poop' ? 'big' : '');
        play('sweep');
        if (kind === 'golden_poop') setTimeout(() => play('sparkle'), 450);
        return;
      }
      if (kind === 'balloon') {
        pop(`+${points} 🎈 ${itemName('balloon')}!`, 'big');
        play('balloon');
        return;
      }
      const info = ITEMS[kind] || { emoji: '🎉', ko: '찾았다', en: 'Found it' };
      pop(`+${points} ${info.emoji} ${info[L()]}!`, kind === 'star' ? 'big' : '');
      play(kind === 'star' ? 'star' : 'pick');
    },

    // why: 'gift' (every 3 🎁), 'balloon' (one blown up) or the kind whose 10 are complete
    toolEarned(kind, brooms) {
      setTools(brooms);
      if (kind === 'balloon') {
        // Right after the balloon's own "+3 🎈" pop and sound: a moment later.
        setTimeout(() => { pop('🎈 → 🧹+1', 'big'); play('set'); }, 900);
        return;
      }
      if (kind === 'gift') pop('🎁×3 → 🧹+1', 'big');
      else pop(`${ITEMS[kind]?.emoji ?? '🎁'} ×10 ${T('완성!', 'complete!')} 🧹+1`, 'big');
      play('set');
    },

    needTool() {
      hint(T('🧹 빗자루가 있어야 똥을 치울 수 있어요! 🎁 선물 상자 3개를 모으면 생겨요', '🧹 You need a broom to clean up! Find 3 🎁 gift boxes to get one'));
      bounce(toolsBox);
      play('oops');
    },

    // value 0..100; stale = how many poops have been lying too long (they drain it)
    setEnergy(value, stale = 0) {
      const v = Math.max(0, Math.min(100, Number(value) || 0));
      energyFill.style.width = `${v}%`;
      energyBox.setAttribute('aria-valuenow', String(Math.round(v)));
      energyBox.classList.toggle('is-low', v < 40);
      energyBox.classList.toggle('is-mid', v >= 40 && v < 70);
      energyBox.classList.toggle('is-draining', stale > 0);
      q('.hud__energy-icon').textContent = stale > 0 ? '💔' : '💖';
      energyStale.hidden = !(stale > 0);
      energyStale.textContent = stale > 1 ? `💩×${stale}` : '💩';
      if (v > energy + 4) bounce(energyBox);
      energy = v;
    },

    // Everything is found: the friend is waiting under the yellow arrow.
    meet(friend) {
      meetFriend = friend || null;
      if (!friend) { meetBox.hidden = true; return; }
      paintLabels();
      meetBox.hidden = false;
      bounce(meetBox);
      play('meet');
    },

    levelUp(level) {
      pop(`⬆️ Lv.${level}!`, 'big');
      play('level');
    },

    say(text, ms = 4500) {
      bubble.textContent = text;
      bubble.hidden = false;
      bounce(bubble);
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => { bubble.hidden = true; }, ms);
    },
  };
}
