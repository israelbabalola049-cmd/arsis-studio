// Launch intro, part 1: starts the intro only once the picture is loaded and decoded, so the picture is there from the very
// first moment instead of popping in halfway. Until then only the dark base is drawn. This file runs right after the intro
// markup in index.html (intro.js, at the end of the page, takes the intro away again).
(() => {
  const el = document.getElementById('launchIntro');
  if (!el) return;
  const img = el.querySelector('.li-pic');
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    requestAnimationFrame(() => el.classList.add('go'));
  };
  if (img && img.decode) img.decode().then(start, start);   // loaded and ready to draw (or failed: start anyway)
  else start();
  setTimeout(start, 1500);                                   // safety: never wait longer than this
})();
