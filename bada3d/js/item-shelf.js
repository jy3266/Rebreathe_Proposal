// The collection shelf on the right of the 3D scene: one little 3D model per kind of treat
// (the same Meshy models as in the Unreal park, slimmed for the web: media/items/*.glb), turning
// and bobbing gently, with "3/10" under it. Kinds not found yet are faint ghosts, so the child
// knows what to look for; picking one up makes its model jump and spin; a full set of 10 glows
// gold. Balloons (blown by the child after cleaning a poop) get a slot of their own once the
// first one is blown.
//
// One WebGL canvas draws every slot (each slot is a viewport over its own box). three.js comes
// from the CDN through the import map in index.html; if WebGL or the CDN is unavailable the slots
// show the emoji instead. The canvas ignores the pointer, so look-around touches pass through.

import { ITEMS } from './friends.js';

const MODEL_URL = (kind) => new URL(`../media/items/${kind}.glb`, import.meta.url).href;
const SPIN = 0.7; // rad/s
const POP_MS = 700;

export function createShelf({ stage, kinds, lang, total = 10 }) {
  // lang: 'ko' | 'en', or a function returning it (the page language can change while open).
  const L = () => (typeof lang === 'function' ? lang() : lang);
  const T = (ko, en) => (L() === 'ko' ? ko : en);
  const all = [...kinds, 'balloon'];
  const root = document.createElement('div');
  root.className = 'shelf';
  root.hidden = true;
  root.setAttribute('role', 'status');
  root.setAttribute('aria-label', T('모은 선물', 'Treats found'));
  root.innerHTML = all.map((k) => `
    <div class="shelf__slot${k === 'balloon' ? ' shelf__slot--balloon' : ''}" data-kind="${k}" data-n="0"${k === 'balloon' ? ' hidden' : ''}>
      <span class="shelf__emoji" aria-hidden="true">${ITEMS[k]?.emoji || '❓'}</span>
      <span class="shelf__count"></span>
    </div>`).join('') + '<canvas class="shelf__canvas" aria-hidden="true"></canvas>';
  stage.append(root);

  const canvas = root.querySelector('canvas');
  const slots = Object.fromEntries(all.map((k) => [k, {
    el: root.querySelector(`[data-kind="${k}"]`),
    n: 0,
    pop: 0, // time the last pop started
    model: null,
    ghost: true,
    phase: Math.random() * Math.PI * 2,
  }]));

  function label(k) {
    const s = slots[k];
    const name = ITEMS[k]?.[L()] || k;
    s.el.querySelector('.shelf__count').textContent = k === 'balloon' ? `×${s.n}` : `${s.n}/${total}`;
    s.el.dataset.n = String(s.n);
    s.el.classList.toggle('is-full', k !== 'balloon' && s.n >= total);
    s.el.setAttribute('aria-label', k === 'balloon' ? `${name} ${s.n}` : `${name} ${s.n}/${total}`);
  }
  all.forEach(label);

  // ---------- three.js ----------
  let three = null; // { THREE, renderer, items: { kind: { scene, camera, pivot, mats } } }
  let loading = null;
  let raf = 0;
  let visible = false;
  let lastTime = 0;

  async function init() {
    if (loading) return loading;
    loading = (async () => {
      const THREE = await import('three');
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setClearColor(0x000000, 0);
      renderer.setScissorTest(true);
      three = { THREE, renderer, items: {} };
      const loader = new GLTFLoader();
      await Promise.all(all.map(async (k) => {
        try {
          const gltf = await loader.loadAsync(MODEL_URL(k));
          three.items[k] = stageFor(THREE, gltf.scene);
          slots[k].el.classList.add('has-model');
          applyGhost(k);
        } catch (err) {
          console.warn('[shelf] model', k, err);
        }
      }));
      root.classList.add('is-3d');
      resize();
      start();
    })().catch((err) => {
      console.warn('[shelf] 3D unavailable, emoji only', err);
      three = null;
    });
    return loading;
  }

  // A scene per kind: the model centred and scaled to a unit size, soft light from the front.
  function stageFor(THREE, model) {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(1.5, 2.5, 3);
    scene.add(sun);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(center);
    const pivot = new THREE.Group();
    pivot.add(model);
    pivot.scale.setScalar(1.6 / Math.max(size.x, size.y, size.z));
    scene.add(pivot);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 0.35, 3.6);
    camera.lookAt(0, 0, 0);
    // Keep the original materials and a faint copy for "not found yet".
    const mats = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const orig = o.material;
      const ghost = orig.clone();
      ghost.transparent = true;
      ghost.opacity = 0.28;
      ghost.depthWrite = false;
      if (ghost.color) ghost.color.multiplyScalar(0.55);
      mats.push({ mesh: o, orig, ghost });
    });
    return { scene, camera, pivot, mats };
  }

  function applyGhost(k) {
    const item = three?.items[k];
    if (!item) return;
    const ghost = slots[k].n === 0;
    item.mats.forEach((m) => { m.mesh.material = ghost ? m.ghost : m.orig; });
  }

  function resize() {
    if (!three) return;
    const r = root.getBoundingClientRect();
    three.renderer.setSize(Math.max(1, r.width), Math.max(1, r.height), false);
    canvas.style.width = `${r.width}px`;
    canvas.style.height = `${r.height}px`;
  }
  new ResizeObserver(resize).observe(root);

  function frame(now) {
    raf = 0;
    if (!visible || !three || document.hidden) return;
    const t = now / 1000;
    const dt = lastTime ? Math.min(0.1, t - lastTime) : 0;
    lastTime = t;
    const { renderer } = three;
    const box = root.getBoundingClientRect();
    renderer.setScissor(0, 0, box.width, box.height);
    renderer.clear();
    for (const k of all) {
      const item = three.items[k];
      const s = slots[k];
      if (!item || s.el.hidden) continue;
      const r = s.el.getBoundingClientRect();
      const x = r.left - box.left;
      const y = box.bottom - r.bottom; // WebGL counts from the bottom
      const w = r.width;
      const h = r.height - 18; // leave the count label below the model
      if (w < 4 || h < 4) continue;
      // Turning and bobbing; a pickup makes it jump and spin once.
      const popT = s.pop ? (now - s.pop) / POP_MS : 1;
      const pop = popT < 1 ? Math.sin(popT * Math.PI) : 0;
      const full = s.n >= total && k !== 'balloon';
      item.pivot.rotation.y += dt * SPIN * (full ? 1.8 : s.n ? 1 : 0.5) + (popT < 1 ? dt * 10 * (1 - popT) : 0);
      item.pivot.position.y = Math.sin(t * 2 + s.phase) * 0.08 + pop * 0.35;
      item.pivot.rotation.z = Math.sin(t * 1.3 + s.phase) * 0.08;
      const base = item.pivot.userData.base ?? (item.pivot.userData.base = item.pivot.scale.x);
      item.pivot.scale.setScalar(base * (1 + pop * 0.45));
      item.camera.aspect = w / h;
      item.camera.updateProjectionMatrix();
      renderer.setViewport(x, y + 18, w, h);
      renderer.setScissor(x, y + 18, w, h);
      renderer.render(item.scene, item.camera);
    }
    start();
  }
  function start() {
    if (!raf && visible) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { lastTime = 0; start(); });

  return {
    show() {
      root.hidden = false;
      visible = true;
      init();
      start();
    },
    hide() {
      root.hidden = true;
      visible = false;
    },
    /** have: { kind: n }, balloons: number blown so far */
    set(have = {}, balloons) {
      for (const k of kinds) {
        const n = Math.max(0, Number(have[k]) || 0);
        if (n !== slots[k].n) {
          const grew = n > slots[k].n;
          slots[k].n = n;
          label(k);
          applyGhost(k);
          if (grew) this.bump(k);
        }
      }
      if (balloons !== undefined) {
        const n = Math.max(0, Number(balloons) || 0);
        if (n !== slots.balloon.n) {
          const grew = n > slots.balloon.n;
          slots.balloon.n = n;
          slots.balloon.el.hidden = n === 0;
          label('balloon');
          applyGhost('balloon');
          if (grew) this.bump('balloon');
        }
      }
    },
    /** The model jumps and spins (a pickup). */
    bump(kind) {
      const s = slots[kind];
      if (!s) return;
      s.pop = performance.now();
      s.el.classList.remove('is-pop');
      void s.el.offsetWidth;
      s.el.classList.add('is-pop');
      start();
    },
  };
}
