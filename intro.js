// Launch intro, part 2: the overlay is in index.html (so it covers the window from the first moment), the animation is in
// intro.css, and intro-start.js starts it once the picture is ready. This file only takes the overlay away again: when its
// fade has finished, or at once when you click or press a key.
(() => {
  const el = document.getElementById('launchIntro');
  if (!el) return;
  const back = el.querySelector('.li-back');
  let gone = false;
  let fallback = 0;
  const remove = () => {
    if (gone) return;
    gone = true;
    clearTimeout(fallback);
    window.removeEventListener('keydown', skip, true);
    window.removeEventListener('pointerdown', skip, true);
    el.remove();
  };
  function skip() {
    if (gone) return;
    el.classList.add('go', 'leaving');
    setTimeout(remove, 280);
  }
  window.addEventListener('keydown', skip, true);
  window.addEventListener('pointerdown', skip, true);
  // the dark base is the last thing to fade: when it is done, the intro is done
  if (back) back.addEventListener('animationend', (e) => { if (e.animationName === 'li-back-away') remove(); });
  fallback = setTimeout(remove, 6000);                       // safety
})();
