// A short closing film over the whole page (made with Higgsfield, media/films/):
//   end-<friend>.mp4  every treat found and the friend met: the child and the friend turn into
//                     light and fly up into the sunset sky together
//   bye-<friend>.mp4  the walk ends before that: the friend waves "see you later"
// A caption sits on the film; "건너뛰기" skips it. Resolves when the film ends or is skipped
// (also when it cannot play at all).

export function filmSrc(kind, friendId) {
  return new URL(`../media/films/${kind}-${friendId}.mp4`, import.meta.url).href;
}

export function playFilm({ src, poster, caption, lang, onStart }) {
  const T = (ko, en) => (lang === 'ko' ? ko : en);
  const root = document.createElement('div');
  root.className = 'film';
  root.innerHTML = `
    <video class="film__video" playsinline preload="auto"></video>
    <p class="film__caption"></p>
    <button class="film__skip" type="button">${T('건너뛰기 ⏭', 'Skip ⏭')}</button>`;
  const video = root.querySelector('video');
  video.src = src;
  if (poster) video.poster = poster;
  video.volume = 0.75; // the friend's voice speaks over the music
  root.querySelector('.film__caption').textContent = caption || '';
  (document.querySelector('.app') || document.body).append(root);
  requestAnimationFrame(() => root.classList.add('is-in'));

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.pause();
      root.classList.remove('is-in');
      setTimeout(() => { root.remove(); resolve(); }, 450);
    };
    root.querySelector('.film__skip').addEventListener('click', finish, { once: true });
    video.addEventListener('ended', finish);
    video.addEventListener('error', finish);
    // The caption grows in once the film is well under way.
    video.addEventListener('timeupdate', () => {
      if (video.duration && video.currentTime > video.duration * 0.35) root.classList.add('is-caption');
    });
    const p = video.play();
    if (p && p.catch) {
      // Sound refused (no tap yet): play muted rather than not at all.
      p.catch(() => { video.muted = true; video.play().catch(finish); });
    }
    onStart?.();
    // Never get stuck on a film that stalls.
    setTimeout(finish, 20000);
  });
}
