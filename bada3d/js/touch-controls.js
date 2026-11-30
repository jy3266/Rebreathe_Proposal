// Touch controls for phones and tablets, over the 3D scene.
//   left part of the scene:  a thumb joystick appears where the thumb lands -> walk
//   right part of the scene: drag -> look around (turn)
//   🏃 button:  tap to run fast, tap again to walk
//   🪽 button:  hold to fly up (the child's avatar is an owl), let go to glide down
// Both work at once (two thumbs). They go to Unreal as UIInteraction messages, which both stream
// paths forward unchanged (studio PC and Eagle 3D Streaming):
//   { bada: 'move', x, y }        x = right, y = forward, each -1..1; repeated while held
//   { bada: 'look', yaw, pitch }  degrees to turn now (yaw > 0 = right, pitch > 0 = up)
//   { bada: 'run', value }        true while running
//   { bada: 'fly', value }        true while held (repeated; Unreal lets go after 0.8 s without one)
// On a keyboard the same is Shift (run) and Space held (fly); Unreal reads those keys itself.
// RBBadaBridge (Unreal) walks the player and turns the camera. Builds without that code don't
// answer "touch" to hello, and then the controls are never shown.

const JOY_RADIUS = 56; // px: how far the knob travels
const DEADZONE = 0.12;
const MOVE_REPEAT_MS = 150; // Unreal stops walking 600 ms after the last move message
const LOOK_FLUSH_MS = 33; // ~30 messages a second at most
const LOOK_DEG_PER_WIDTH = 240; // a drag across the whole scene turns this far
const PITCH_SHARE = 0.6; // looking up and down is slower than turning
const FLY_REPEAT_MS = 250;

/** True on devices whose main pointer is a finger (phones, tablets). `?touch=1|0` overrides. */
export function prefersTouch() {
  const forced = new URLSearchParams(location.search).get('touch');
  if (forced === '1') return true;
  if (forced === '0') return false;
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
}

/**
 * @param {{ stage: HTMLElement, send: (msg: object) => void, lang: 'ko'|'en',
 *           onUse?: () => void }} opts   onUse: called whenever the child walks or looks around
 */
export function createTouchControls({ stage, send, lang, onUse }) {
  const T = (ko, en) => (lang === 'ko' ? ko : en);

  const pad = document.createElement('div');
  pad.className = 'touch';
  pad.hidden = true;
  pad.setAttribute('aria-hidden', 'true');
  pad.innerHTML = `
    <div class="touch__stick" hidden><div class="touch__knob"></div></div>
    <div class="touch__hint">
      <span class="touch__hint-walk">👈 ${T('여기를 밀면 걸어요', 'Slide here to walk')}</span>
      <span class="touch__hint-look">${T('여기를 밀면 둘러봐요', 'Slide here to look')} 👉</span>
    </div>`;
  stage.append(pad);
  const stick = pad.querySelector('.touch__stick');
  const knob = pad.querySelector('.touch__knob');
  const hint = pad.querySelector('.touch__hint');

  // 🏃 run (a switch) and 🪽 fly (held), beside the look area; shown only when the build has them.
  const btns = document.createElement('div');
  btns.className = 'touch-btns';
  btns.hidden = true;
  btns.innerHTML = `
    <button type="button" class="touch-btn touch-btn--fly" hidden aria-label="${T('꾹 누르면 날아요', 'Hold to fly')}"><span aria-hidden="true">🪽</span></button>
    <button type="button" class="touch-btn touch-btn--run" hidden aria-pressed="false" aria-label="${T('빨리 달리기', 'Run fast')}"><span aria-hidden="true">🏃</span></button>`;
  stage.append(btns);
  const runBtn = btns.querySelector('.touch-btn--run');
  const flyBtn = btns.querySelector('.touch-btn--fly');
  let running = false;
  let flyId = null;
  let flyTimer = 0;

  let enabled = false;
  let joy = null; // { id, x0, y0, x, y }
  let lookId = null;
  let lookLast = null;
  let lookAcc = { x: 0, y: 0 };
  let lookTimer = 0;
  let moveTimer = 0;
  let lastMove = { x: 0, y: 0 };
  let used = false;

  // Every walk or look counts as activity (the cloud walk ends after a quiet spell); the hint
  // fades after the first one.
  function markUsed() {
    onUse?.();
    if (used) return;
    used = true;
    setTimeout(() => hint.classList.add('is-gone'), 1500);
  }

  // ---------- walking ----------
  function joyVector() {
    if (!joy) return { x: 0, y: 0 };
    let dx = (joy.x - joy.x0) / JOY_RADIUS;
    let dy = (joy.y - joy.y0) / JOY_RADIUS;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    if (len < DEADZONE) return { x: 0, y: 0 };
    return { x: +dx.toFixed(2), y: +(-dy).toFixed(2) }; // screen up = forward
  }

  function sendMove() {
    const v = joyVector();
    if (v.x !== lastMove.x || v.y !== lastMove.y || v.x || v.y) send({ bada: 'move', ...v });
    if (v.x || v.y) onUse?.();
    lastMove = v;
  }

  function drawStick() {
    if (!joy) { stick.hidden = true; return; }
    const box = pad.getBoundingClientRect();
    stick.hidden = false;
    stick.style.left = `${joy.x0 - box.left}px`;
    stick.style.top = `${joy.y0 - box.top}px`;
    let dx = joy.x - joy.x0;
    let dy = joy.y - joy.y0;
    const len = Math.hypot(dx, dy);
    if (len > JOY_RADIUS) { dx *= JOY_RADIUS / len; dy *= JOY_RADIUS / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  function endJoy() {
    joy = null;
    clearInterval(moveTimer);
    moveTimer = 0;
    lastMove = { x: 0, y: 0 };
    send({ bada: 'move', x: 0, y: 0 });
    drawStick();
  }

  // ---------- looking ----------
  function flushLook() {
    lookTimer = 0;
    if (!lookAcc.x && !lookAcc.y) return;
    const k = LOOK_DEG_PER_WIDTH / Math.max(pad.clientWidth, 320);
    send({ bada: 'look', yaw: +(lookAcc.x * k).toFixed(2), pitch: +(-lookAcc.y * k * PITCH_SHARE).toFixed(2) });
    lookAcc = { x: 0, y: 0 };
  }

  // ---------- pointer events (touch and pen only; a mouse keeps its usual control) ----------
  function isFinger(e) { return e.pointerType === 'touch' || e.pointerType === 'pen'; }

  pad.addEventListener('pointerdown', (e) => {
    if (!enabled || !isFinger(e)) return;
    e.preventDefault();
    const box = pad.getBoundingClientRect();
    const leftSide = e.clientX - box.left < box.width * 0.45;
    if (leftSide && !joy) {
      joy = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
      pad.setPointerCapture(e.pointerId);
      drawStick();
      clearInterval(moveTimer);
      moveTimer = setInterval(sendMove, MOVE_REPEAT_MS);
    } else if (lookId === null) {
      lookId = e.pointerId;
      lookLast = { x: e.clientX, y: e.clientY };
      pad.setPointerCapture(e.pointerId);
    }
  });

  pad.addEventListener('pointermove', (e) => {
    if (!enabled) return;
    if (joy && e.pointerId === joy.id) {
      joy.x = e.clientX;
      joy.y = e.clientY;
      drawStick();
      if (Math.hypot(joy.x - joy.x0, joy.y - joy.y0) > JOY_RADIUS * DEADZONE) markUsed();
    } else if (e.pointerId === lookId) {
      lookAcc.x += e.clientX - lookLast.x;
      lookAcc.y += e.clientY - lookLast.y;
      lookLast = { x: e.clientX, y: e.clientY };
      if (!lookTimer) lookTimer = setTimeout(flushLook, LOOK_FLUSH_MS);
      markUsed();
    }
  });

  function onUp(e) {
    if (joy && e.pointerId === joy.id) endJoy();
    if (e.pointerId === lookId) {
      clearTimeout(lookTimer);
      flushLook();
      lookId = null;
    }
  }
  pad.addEventListener('pointerup', onUp);
  pad.addEventListener('pointercancel', onUp);
  pad.addEventListener('lostpointercapture', onUp);
  // No long-press menu, text selection or double-tap zoom on the scene.
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- run and fly ----------
  function setRunning(on) {
    if (running === on) return;
    running = on;
    runBtn.setAttribute('aria-pressed', String(on));
    runBtn.classList.toggle('is-on', on);
    send({ bada: 'run', value: on });
  }
  runBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setRunning(!running);
    markUsed();
  });

  function endFly() {
    if (flyId === null) return;
    flyId = null;
    clearInterval(flyTimer);
    flyTimer = 0;
    flyBtn.classList.remove('is-on');
    send({ bada: 'fly', value: false });
  }
  flyBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (flyId !== null) return;
    flyId = e.pointerId;
    try { flyBtn.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    flyBtn.classList.add('is-on');
    send({ bada: 'fly', value: true });
    clearInterval(flyTimer);
    flyTimer = setInterval(() => { send({ bada: 'fly', value: true }); onUse?.(); }, FLY_REPEAT_MS);
    markUsed();
  });
  const flyUp = (e) => { if (e.pointerId === flyId) endFly(); };
  flyBtn.addEventListener('pointerup', flyUp);
  flyBtn.addEventListener('pointercancel', flyUp);
  flyBtn.addEventListener('lostpointercapture', flyUp);
  for (const b of [runBtn, flyBtn]) {
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => e.preventDefault());
  }

  // ---------- the cloud player's own ⚙ settings ----------
  // Eagle 3D Streaming draws a ⚙ button in the scene's bottom-right corner, inside its iframe, and
  // its menu (quality, volume, fullscreen…) opens as a row along the bottom of the scene: all under
  // this pad, so on phones none of it could be tapped. Nothing tells this page when that menu opens
  // (no message, and the iframe does not take focus), so it is a mode of its own: our ⚙ sits on top
  // of Eagle's; tapping it moves the pad, the buttons and the item shelf out of the way, so every tap
  // reaches the player (its ⚙ is right under the finger), until "게임으로 돌아가기".
  const gearBtn = document.createElement('button');
  gearBtn.type = 'button';
  gearBtn.className = 'touch-gear';
  gearBtn.hidden = true;
  gearBtn.setAttribute('aria-label', T('화면 설정', 'Screen settings'));
  gearBtn.innerHTML = '<span aria-hidden="true">⚙️</span>';
  const menuBar = document.createElement('div');
  menuBar.className = 'touch-menubar';
  menuBar.hidden = true;
  menuBar.innerHTML = `
    <span>${T('오른쪽 아래 ⚙ 를 한 번 더 누르면 화면 설정(화질·소리·전체 화면)이 열려요', 'Tap the ⚙ at the bottom right once more for the screen settings (quality, sound, fullscreen)')}</span>
    <button type="button">${T('✕ 게임으로 돌아가기', '✕ Back to the game')}</button>`;
  stage.append(gearBtn, menuBar);
  let menuOpen = false;
  function setMenuOpen(open) {
    if (menuOpen === open) return;
    menuOpen = open;
    if (open) {
      if (joy) endJoy();
      lookId = null;
      endFly();
    }
    stage.classList.toggle('is-player-menu', open);
    menuBar.hidden = !open;
  }
  gearBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(true);
  });
  gearBtn.addEventListener('click', (e) => e.preventDefault());
  menuBar.querySelector('button').addEventListener('click', () => setMenuOpen(false));

  return {
    enable() {
      if (enabled) return;
      enabled = true;
      pad.hidden = false;
      btns.hidden = false;
      gearBtn.hidden = false; // shown only over the cloud player (bada.css)
    },
    disable() {
      if (!enabled) return;
      if (joy) endJoy();
      lookId = null;
      endFly();
      setRunning(false);
      enabled = false;
      pad.hidden = true;
      btns.hidden = true;
      setMenuOpen(false);
      gearBtn.hidden = true;
    },
    /** Which buttons the build supports (from its "ready" caps). Running starts off. */
    setAbilities({ run = false, fly = false } = {}) {
      runBtn.hidden = !run;
      flyBtn.hidden = !fly;
      running = true; // force the message: Unreal may still think the old page held it
      setRunning(false);
    },
    get enabled() { return enabled; },
  };
}
