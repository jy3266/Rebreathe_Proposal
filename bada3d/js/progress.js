// "이어 하기": what stays on this device between visits, so a child can come back and keep raising
// their friend (like a virtual pet), and nothing of it leaves the device except as noted:
//   per friend  level (one up for every 3 poops cleaned), poops cleaned, treats found this round
//               (sent to Unreal in hello so the hunt continues), brooms, balloons, score, energy,
//               rounds and parks completed
//   memory      the last three short notes the report wrote for the friend ("지난번에 … 했어"),
//               sent with each /chat request so the friend can ask how things went
//   caregiver   email + consent and the child's age / sex, only when "이 기기에 기억하기" is ticked
// "기록 지우기" on the caregiver card removes all of it.

const KEY = 'bada.progress.v1';
export const CLEANS_PER_LEVEL = 3;

const blankFriend = () => ({
  level: 1, cleaned: 0, have: {}, tools: 0, balloons: 0, score: 0, energy: 100, rounds: 0, parks: 0,
});

export function loadProgress() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* private mode or broken */ }
  if (!p || typeof p !== 'object') p = {};
  p.friends = p.friends && typeof p.friends === 'object' ? p.friends : {};
  p.memory = Array.isArray(p.memory) ? p.memory.filter((m) => typeof m === 'string').slice(-3) : [];
  p.visits = Number(p.visits) || 0;
  p.caregiver = p.caregiver && typeof p.caregiver === 'object' ? p.caregiver : null;
  return p;
}

export function saveProgress(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* full or private mode */ }
}

export function forgetProgress() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** The saved state of one friend (created on first use). */
export function friendState(p, id) {
  const f = { ...blankFriend(), ...(p.friends[id] || {}) };
  f.have = f.have && typeof f.have === 'object' ? f.have : {};
  p.friends[id] = f;
  return f;
}

/** A cleaned poop: returns true when the friend levels up. */
export function addClean(f) {
  f.cleaned = (Number(f.cleaned) || 0) + 1;
  const level = 1 + Math.floor(f.cleaned / CLEANS_PER_LEVEL);
  const up = level > f.level;
  f.level = Math.max(f.level, level);
  return up;
}

export function addMemory(p, note) {
  const text = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!text) return;
  p.memory = [...p.memory, text].slice(-3);
}
